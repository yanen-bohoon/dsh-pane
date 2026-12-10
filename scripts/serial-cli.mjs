#!/usr/bin/env node
/**
 * Local CLI for the IO Workbench serial proxy.
 *
 * Agent-written background scripts use this instead of opening a COM port:
 * every open/close/read/tail/write/status/flash operation is executed by the
 * plugin's Host process, which owns the port.
 *
 * Endpoint discovery: the plugin writes one fixed-location file per host instance
 * (`cli-<pid>-<token prefix>.json`, { url, token, pid }) under the user's data
 * directory, plus a copy of the first instance's file in the temp directory for
 * older CLIs; older hosts still write dsh-serial-log-cli.json into the temp
 * directory and remain supported.
 * Override with DSH_SERIAL_CLI_URL and DSH_SERIAL_CLI_TOKEN.
 *
 * Host missing: 既不静默失败，也不自己决定启动。默认以退出码 3 + 一条结构化 JSON
 * 告诉 Agent「需要宿主，先问 owner」；人记住过「直接开」才按偏好启动。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isInstanceDiscoveryFileName, isProcessAlive, probeHostHealth, resolveStableDiscoveryDirectory, stripAnsi } from '../host/serial-cli-bridge.js';

const DEFAULT_TAIL_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const MAX_TAIL_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_LAUNCH_WAIT_SECONDS = 60;
const LAUNCH_POLL_MS = 100;
const HEALTH_TIMEOUT_MS = 1500;
const APP_NAME = 'DeepSeek Harness';
const DISCOVERY_NAME = 'dsh-serial-log-cli.json';
const KNOWN_ACTIONS = ['status', 'open', 'close', 'read', 'write', 'ssh-open', 'ssh-write', 'tail', 'flash'];
const USAGE = 'usage: serial-cli.mjs <status|open|close|read|write|ssh-open|ssh-write|tail|flash|host status|open|remember> [--flag value]';
const SELF_PATH = fileURLToPath(import.meta.url);
// 绝对路径：Agent 的 cwd 未必是仓库根，相对路径复制出去就不可执行（评审 S7）。
const LAUNCH_COMMAND = `node "${SELF_PATH}" host open --app desktop`;
// spawnHost 能执行的东西：桌面端本体，以及测试替身（.mjs/.js 用当前 node 跑）。
const EXECUTABLE = /\.(exe|cmd|bat|com|mjs|js)$/i;
const UNINSTALL_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];

/**
 * `tail` must always be bounded: 0/negative/permanent streams are rejected and
 * the default lifetime is six hours, with a seven-day cap.
 *
 * @param {unknown} raw
 * @returns {number}
 */
function tailTimeout(raw) {  if (raw === undefined) return DEFAULT_TAIL_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('--timeout must be a positive integer in milliseconds; permanent streams are not allowed');
  }
  if (value > MAX_TAIL_TIMEOUT_MS) {
    throw new Error(`--timeout must not exceed ${MAX_TAIL_TIMEOUT_MS} (7 days)`);
  }
  return value;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  // `host` 是唯一带子命令的动作；其它动作的第一个位置参数都不是子命令。
  const sub = command === 'host' && rest[0] !== undefined && !rest[0].startsWith('--') ? rest.shift() : undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      index += 1;
    }
  }
  return { command, sub, flags };
}

/**
 * 固定目录里每个宿主实例一份 `cli-<pid>-<token 前 8 位>.json`，按「先发布的优先」排
 * （mtime 升序，同刻按文件名）。多实例时命令行因此固定连到最先启动的那个；它退出后
 * 后面那份立刻顶上，不会出现「明明还有宿主在跑却报没开」。
 */
function instanceDiscoveryFiles(directory = resolveStableDiscoveryDirectory()) {
  let names;
  try {
    names = fs.readdirSync(directory);
  } catch {
    return [];
  }
  return names
    .filter(isInstanceDiscoveryFileName)
    .map((name) => path.join(directory, name))
    .map((file) => {
      try {
        return { file, mtimeMs: fs.statSync(file).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((entry) => entry !== null)
    .sort((left, right) => left.mtimeMs - right.mtimeMs || left.file.localeCompare(right.file))
    .map((entry) => entry.file);
}

/**
 * 接头文件的候选位置。
 *
 * 固定目录（`%LOCALAPPDATA%\dsh-serial-log\`，其它平台见 `resolveStableDiscoveryDirectory`）
 * 排第一：宿主写在那里，跟 TEMP 是否被重定向无关，工人沙箱也照样读得到；目录里每个
 * 实例一份，逐个判活。后面的临时目录候选是给**还没升级的宿主**留的——老宿主仍按
 * os.tmpdir() 写，照样能用。
 *
 * 显式设了 DSH_SERIAL_CLI_DISCOVERY_FILE 就只认它（测试和高级用户要的就是「别去别处找」）。
 */
function discoveryCandidates() {
  const override = process.env.DSH_SERIAL_CLI_DISCOVERY_FILE;
  if (typeof override === 'string' && override.trim() !== '') return [override];
  const candidates = instanceDiscoveryFiles();
  candidates.push(path.join(os.tmpdir(), DISCOVERY_NAME));
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Temp', DISCOVERY_NAME));
  if (process.env.USERPROFILE) candidates.push(path.join(process.env.USERPROFILE, 'AppData', 'Local', 'Temp', DISCOVERY_NAME));
  if (process.env.SystemRoot) candidates.push(path.join(process.env.SystemRoot, 'Temp', DISCOVERY_NAME));
  return [...new Set(candidates)];
}

/** 偏好文件只记「人怎么选的」，不含任何 token/url；测试用 DSH_SERIAL_LAUNCHER_PREFS 重定向。 */
function prefsFile() {
  const override = process.env.DSH_SERIAL_LAUNCHER_PREFS;
  if (typeof override === 'string' && override.trim() !== '') return override;
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'dsh-serial-log', 'launcher.json');
  }
  return path.join(os.homedir(), '.dsh-serial-log', 'launcher.json');
}

function readPrefs() {
  try {
    const parsed = JSON.parse(fs.readFileSync(prefsFile(), 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 读单个接头文件。stat → 读 → stat 两次要一致：中途被改写时拿到的内容和 mtime
 * 会对不上，宁可不认，也别把「旧 pid + 新时间戳」这种组合当成新写的文件。
 */
function readDiscoveryFile(file) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const before = fs.statSync(file).mtimeMs;
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const after = fs.statSync(file).mtimeMs;
      if (before !== after) continue;
      if (typeof parsed.url !== 'string' || typeof parsed.token !== 'string') return null;
      return { file, url: parsed.url, token: parsed.token, pid: parsed.pid, mtimeMs: after };
    } catch {
      return null;
    }
  }
  return null;
}

/** 候选位置上所有能解析的接头文件，按候选顺序。 */
function readDiscoveries() {
  const found = [];
  for (const file of discoveryCandidates()) {
    const parsed = readDiscoveryFile(file);
    if (parsed !== null) found.push(parsed);
  }
  return found;
}

/** 宿主的 /health 免 token：三态（alive / dead / unknown，见 probeHostHealth）。 */
async function healthPid(file) {
  return probeHostHealth(file.url, { timeoutMs: HEALTH_TIMEOUT_MS });
}

/**
 * 判活的唯一入口。
 *
 * - `alive`：端点应了，pid 以它为准（文件里的 pid 可能过期，但那个 url 上确实有宿主
 *   在应答——判「没开」会引导去启动第二个实例，比误判「在跑」危险）。
 * - `dead`：确认那个端点**不是我们的宿主**（HTTP 答了，但不是 /health 的 JSON），或者
 *   确实没有人在听（连接被拒、主机/名字不可达、URL 本身非法）。这里**不**退回「pid
 *   活着就算活」：残留文件里的 pid 被无关进程复用时，那会让命令行永久报「在跑」、
 *   `host open` 永不启动（评审 S1 实测）。
 * - `unknown`：问了没回（超时）。拿不到证据时才回退「进程还活着吗」这条旁证——只回退
 *   超时这一类。否则宿主越忙（事件循环被卡 >1.5 秒）越容易被判没开，每跑一次 `host
 *   open` 就再开一个窗口（评审 B3 实测的发射循环）。
 *
 * `unknown` + pid 也不在 = 死文件；`unknown` + pid 活着 = 按活着处理（保守方向）。
 */
async function resolveHost(file, { health = healthPid } = {}) {
  const probe = await health(file);
  if (probe.state === 'dead') return null;
  if (probe.state === 'alive') {
    return Number.isInteger(probe.pid) ? { ...file, pid: probe.pid } : file;
  }
  return isProcessAlive(file.pid) ? file : null;
}

/**
 * 逐个候选判活，第一个活着的胜出。
 *
 * 某个候选里只剩一份死文件时不能整体判「没开」——必须继续试下一个候选：会话私有 temp
 * 里躺着旧文件、而活宿主写在 %LOCALAPPDATA%\Temp 时，曾经会误报「没开」，进而
 * 让 Agent 去启动第二个桌面端。
 */
async function findLiveHost(options) {
  for (const file of readDiscoveries()) {
    const host = await resolveHost(file, options);
    if (host !== null) return host;
  }
  return null;
}

async function liveHost(options) {
  if (process.env.DSH_SERIAL_CLI_URL) {
    return { url: process.env.DSH_SERIAL_CLI_URL, token: process.env.DSH_SERIAL_CLI_TOKEN ?? '' };
  }
  return findLiveHost(options);
}

function hostInfo(host) {
  const info = { running: true, url: host.url };
  if (host.pid !== undefined) info.pid = host.pid;
  return info;
}

function hostNotRunning(action) {
  return {
    ok: false,
    error: 'host-not-running',
    action,
    // 规矩得跟着产物走：AGENTS.md 不入库，这段文案是 Agent 一定拿得到的载体。
    prompt: `Agent 想用串口插件（${action}），但桌面端宿主没在运行。请先把这件事告诉 owner 并等他同意，同意后才执行 ${LAUNCH_COMMAND}；不要自己决定启动。`,
    canLaunch: ['desktop'],
    launchCommand: LAUNCH_COMMAND,
  };
}

/**
 * 用临时文件收子进程输出。管道在受限环境（由 IDE 派出的工人就跑在里面）会 EPERM，
 * 文件不会，所以探测命令必须走这条路，否则装着的桌面端也会被当成找不到。
 */
function runCaptured(command, args) {
  const capture = path.join(os.tmpdir(), `dsh-serial-probe-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
  const fd = fs.openSync(capture, 'w');
  try {
    execFileSync(command, args, { stdio: ['ignore', fd, 'ignore'], windowsHide: true, timeout: 20000 });
  } catch {
    // 命令不存在或返回非零都到这里；reg 没命中时返回 1，但能读到「0 match」。
  } finally {
    fs.closeSync(fd);
  }
  try {
    return fs.readFileSync(capture, 'utf8');
  } finally {
    fs.rmSync(capture, { force: true });
  }
}

/** 卸载项里的 DisplayIcon 才指向 exe；`@` 表示资源占位，其它字段（InstallLocation）不能执行。 */
function parseDisplayIcons(output) {
  const found = [];
  for (const line of String(output).split(/\r?\n/)) {
    const match = /DisplayIcon\s+REG_\w+\s+(.+)$/i.exec(line);
    if (match === null) continue;
    const value = match[1].split(',')[0].trim();
    // `@` 开头是资源引用（图标资源 id），不是可执行文件路径。
    if (value !== '' && !value.startsWith('@')) found.push(value);
  }
  return found;
}

function registryAppPath({ query = (key) => runCaptured('reg', ['query', key, '/s', '/f', APP_NAME, '/d']), exists = fs.existsSync } = {}) {
  for (const key of UNINSTALL_KEYS) {
    const hit = parseDisplayIcons(query(key)).find((candidate) => exists(candidate));
    if (hit !== undefined) return hit;
  }
  return null;
}

/** 开始菜单里名字带产品名的 .lnk 才可能是桌面端；目标路径只有 Windows COM 解析得出来。 */
function shortcutNames(names) {
  return names.filter((name) => typeof name === 'string'
    && name.toLowerCase().endsWith('.lnk')
    && name.includes(APP_NAME));
}

function resolveShortcut(shortcut) {
  return runCaptured('powershell', [
    '-NoProfile', '-NonInteractive', '-Command',
    `(New-Object -ComObject WScript.Shell).CreateShortcut('${shortcut.replaceAll("'", "''")}').TargetPath`,
  ]).trim();
}

function shortcutAppPath(directory, {
  readdir = (target) => fs.readdirSync(target, { recursive: true }),
  resolve = resolveShortcut,
  exists = fs.existsSync,
} = {}) {
  let names;
  try {
    names = readdir(directory);
  } catch {
    return null;
  }
  for (const name of shortcutNames(names)) {
    const target = resolve(path.join(directory, name));
    if (target !== '' && exists(target)) return target;
  }
  return null;
}

/**
 * 探测桌面端可执行文件：偏好 appPath → DSH_SERIAL_APP_PATH → 卸载项 DisplayIcon → 开始菜单 .lnk。
 * **逐级回退**，命中即返回；显式路径失效也要继续往下试（契约要的是顺序，不是「只认一条」）。
 * `tried` 里用 `registry:` / `start-menu:` / `platform:` 前缀把「位置」和具体路径分开。
 */
function findAppPath({
  prefs = readPrefs(),
  envPath = process.env.DSH_SERIAL_APP_PATH,
  platform = process.platform,
  exists = fs.existsSync,
  registry = () => registryAppPath({ exists }),
  shortcut = (directory) => shortcutAppPath(directory, { exists }),
} = {}) {
  const tried = [];
  const explicit = [];
  if (typeof prefs?.appPath === 'string' && prefs.appPath.trim() !== '') explicit.push(prefs.appPath);
  if (envPath) explicit.push(envPath);
  for (const candidate of explicit) {
    tried.push(candidate);
    if (exists(candidate)) return { path: candidate };
  }
  if (platform !== 'win32') {
    tried.push('platform: 注册表与开始菜单探测只在 Windows 上有实现');
    return { tried };
  }
  for (const key of UNINSTALL_KEYS) tried.push(`registry:${key}`);
  const fromRegistry = registry();
  if (fromRegistry !== null) return { path: fromRegistry };

  const programs = path.join(
    process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft', 'Windows', 'Start Menu', 'Programs',
  );
  tried.push(`start-menu:${programs}`);
  const fromShortcut = shortcut(programs);
  return fromShortcut === null ? { tried } : { path: fromShortcut };
}

/** 要执行的启动器：测试/高级用户可以用 DSH_SERIAL_CLI_LAUNCHER 顶替真实桌面端。 */
function launcherPath() {
  const stub = process.env.DSH_SERIAL_CLI_LAUNCHER;
  if (typeof stub === 'string' && stub.trim() !== '') {
    return fs.existsSync(stub) ? { path: stub } : { tried: [stub] };
  }
  return findAppPath();
}

/**
 * 启动宿主时把被重定向的 TEMP/TMP 还原成用户真实的临时目录。
 *
 * 否则「由工人拉起来的宿主」会继承会话私有 temp，把接头文件写进一个别的会话再也
 * 看不到的地方——本卡的多候选只能兜住 CLI 这一侧，兜不住宿主自己写错位置。
 */
function launcherEnv() {
  const stable = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Temp')
    : os.tmpdir();
  return { ...process.env, TEMP: stable, TMP: stable };
}

/** `.mjs`/`.js` 替身用当前 node 跑，`.cmd`/`.bat` 得走 shell；真正桌面端直接执行。 */
function spawnHost(executable) {
  const extension = path.extname(executable).toLowerCase();
  const byNode = extension === '.mjs' || extension === '.js';
  const child = spawn(byNode ? process.execPath : executable, byNode ? [executable] : [], {
    env: launcherEnv(),
    detached: true,
    stdio: 'ignore',
    shell: extension === '.cmd' || extension === '.bat',
    windowsHide: true,
  });
  // 启动失败时 spawn 只在事件里报错；吞掉不是静默成功——等不到活着的接头文件就是 timeout。
  child.on('error', () => {});
  child.unref();
  return child;
}

/** 和启动前**每一份**快照都不同（路径、pid、url、mtime 全看），才算这一次启动写出来的。 */
function isNewDiscovery(current, before) {
  return before.every((old) => current.file !== old.file
    || current.pid !== old.pid
    || current.url !== old.url
    || current.mtimeMs !== old.mtimeMs);
}

/** 只认这一次启动写出的、并且确实活着的接头文件：旧文件永远不算成功。 */
async function waitForNewHost(before, seconds, { read = readDiscoveries, resolve = resolveHost } = {}) {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    // 新宿主可能写在别的候选位置上（它自己的 TEMP 已经还原成稳定目录），所以逐个看。
    for (const current of read()) {
      if (!isNewDiscovery(current, before)) continue;
      // 用判活后的结果（/health 的 pid 才是真的），不是文件里写的那份。
      const host = await resolve(current);
      if (host !== null) return host;
    }
    if (Date.now() >= deadline) return null;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, LAUNCH_POLL_MS));
  }
}

async function launchAndWait(seconds) {
  const before = readDiscoveries();
  const launcher = launcherPath();
  if (launcher.path === undefined) {
    return { failure: { ok: false, error: 'host-launch-failed', reason: 'not-found', tried: launcher.tried } };
  }
  spawnHost(launcher.path);
  const host = await waitForNewHost(before, seconds);
  if (host === null) {
    return { failure: { ok: false, error: 'host-launch-failed', reason: 'timeout', tried: [launcher.path] } };
  }
  return { host };
}

function waitSeconds(flags) {
  if (flags.wait === undefined) return DEFAULT_LAUNCH_WAIT_SECONDS;
  const value = Number(flags.wait);
  if (!Number.isFinite(value) || value < 0) throw new Error('--wait must be a non-negative number of seconds');
  return value;
}

function rememberHost(flags) {
  if (flags.ask !== undefined && flags.ask !== 'always') {
    console.error('--ask only supports always');
    return 64;
  }
  if (flags.ask === 'always' && flags.yes === true) {
    console.error('--ask always 和 --yes 是反的：一次只能选「每次问」或「直接启动」');
    return 64;
  }
  let located;
  if (typeof flags.path === 'string' && flags.path !== '') {
    // 记错一条路径就是把后面所有动作永久变成 4（评审 S1），所以先验证再落盘。
    if (!fs.existsSync(flags.path)) {
      console.error(`--path does not exist: ${flags.path}`);
      return 64;
    }
    if (!EXECUTABLE.test(flags.path)) {
      console.error(`--path is not an executable this CLI can launch (.exe/.cmd/.bat/.mjs/.js): ${flags.path}`);
      return 64;
    }
    located = { path: flags.path };
  } else {
    located = launcherPath();
    if (located.path === undefined) {
      console.log(JSON.stringify({ ok: false, error: 'host-launch-failed', reason: 'not-found', tried: located.tried }));
      return 4;
    }
  }
  // 静默自动启动是「人明确说过以后不用问」才配有的权限：必须显式 --yes（评审 S8）。
  const silent = flags.yes === true;
  const preference = {
    app: 'desktop',
    appPath: located.path,
    askBeforeLaunch: !silent,
    rememberedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
  fs.writeFileSync(prefsFile(), `${JSON.stringify(preference, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    remember: { app: preference.app, appPath: preference.appPath, askBeforeLaunch: preference.askBeforeLaunch },
  }));
  console.error(silent
    ? `已记住：以后宿主没在运行时会直接静默启动 ${preference.appPath}，不再询问任何人。`
    : '只记住了路径：以后宿主没在运行时仍然会先问。要让以后直接静默启动，加 --yes（owner 明确说过「以后不用问」时才许带）。');
  return 0;
}

async function hostCommand(sub, flags) {
  if (flags.app !== undefined && flags.app !== 'desktop') {
    // 网页端不在本卡范围：只认桌面端，别让人以为还有别的选项。
    console.error('--app only supports desktop');
    return 64;
  }
  if (sub === 'status') {
    const host = await liveHost();
    console.log(JSON.stringify({ ok: true, host: host === null ? { running: false } : hostInfo(host) }));
    return 0;
  }
  if (sub === 'open') {
    const current = await liveHost();
    if (current !== null) {
      console.log(JSON.stringify({ ok: true, already: true, host: hostInfo(current) }));
      return 0;
    }
    const { host, failure } = await launchAndWait(waitSeconds(flags));
    if (failure !== undefined) {
      console.log(JSON.stringify(failure));
      return 4;
    }
    console.log(JSON.stringify({ ok: true, launched: true, host: hostInfo(host) }));
    return 0;
  }
  if (sub === 'remember') return rememberHost(flags);
  console.error('usage: serial-cli.mjs host <status|open|remember> [--app desktop] [--wait seconds] [--path exe] [--yes] [--ask always]');
  return 64;
}

/** 宿主没在跑：按记住的选择直接启动，否则退出码 3 让 Agent 去问人。 */
async function ensureHost(action) {
  const prefs = readPrefs();
  if (prefs?.askBeforeLaunch !== false) {
    console.log(JSON.stringify(hostNotRunning(action)));
    return { code: 3 };
  }
  const { host, failure } = await launchAndWait(DEFAULT_LAUNCH_WAIT_SECONDS);
  if (failure !== undefined) {
    console.log(JSON.stringify(failure));
    return { code: 4 };
  }
  // 直接启动是记过的选择，但每次都要说清楚，别让它变成静默行为（stdout 留给 JSON）。
  console.error(`[host] 宿主没在运行，已按记住的选择启动桌面端（${host.url}），继续执行 ${action}。`);
  return { endpoint: host };
}

async function rpc(endpoint, payload) {
  const response = await fetch(`${endpoint.url}/rpc`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-serial-log-token': endpoint.token,
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json();
  return { status: response.status, body };
}

async function tail(endpoint, flags) {
  const params = new URLSearchParams({
    sessionId: flags.session ?? '',
    pattern: flags.pattern ?? '',
    matchMode: flags.mode === 'regex' ? 'regex' : 'substring',
    timeoutMs: String(tailTimeout(flags.timeout)),
    maxMatches: String(flags.max ?? 1),
  });
  const response = await fetch(`${endpoint.url}/stream?${params.toString()}`, {
    headers: { 'x-serial-log-token': endpoint.token },
  });
  if (!response.ok) {
    console.log(await response.text());
    return 1;
  }
  let matched = 0;
  let timedOut = false;
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (line === '') continue;
      const event = JSON.parse(line);
      if (event.type === 'match') {
        matched += 1;
        console.log(stripAnsi(event.line?.text ?? JSON.stringify(event.line)));
      } else if (event.type === 'timeout') {
        timedOut = true;
      } else if (event.type === 'done') {
        // Stream finished after the requested number of matches.
      }
    }
  }
  return matched > 0 ? 0 : (timedOut ? 2 : 1);
}

async function main() {
  const { command, sub, flags } = parseArgs(process.argv.slice(2));
  if (command === 'host') return hostCommand(sub, flags);
  // 拼错的命令不许被「宿主没开」掩盖成 3：那会让 Agent 去问 owner 要不要开桌面端（评审 S4）。
  if (!KNOWN_ACTIONS.includes(command)) {
    console.error(USAGE);
    return 64;
  }

  let endpoint = await liveHost();
  if (endpoint === null) {
    const ensured = await ensureHost(command);
    if (ensured.code !== undefined) return ensured.code;
    endpoint = ensured.endpoint;
  }

  if (command === 'status') {
    const { body } = await rpc(endpoint, { action: 'status', dshSessionId: flags['dsh-session'] });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'open') {
    const { body } = await rpc(endpoint, {
      action: 'open',
      portPath: flags.port,
      baudRate: flags.baud === undefined ? undefined : Number(flags.baud),
      presencePolicy: flags['presence-policy'],
      stableId: flags['stable-id'],
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'ssh-open') {
    const { body } = await rpc(endpoint, {
      action: 'ssh-open',
      host: flags.host,
      user: flags.user,
      port: flags.port === undefined ? undefined : Number(flags.port),
      identityFile: flags['identity-file'],
      password: flags.password,
      profileId: flags.profile,
      dshSessionId: flags['dsh-session'],
      projectKey: flags['project-key'],
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'close') {
    const { body } = await rpc(endpoint, { action: 'close', sessionId: flags.session });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'read') {
    const { body } = await rpc(endpoint, {
      action: 'read',
      sessionId: flags.session,
      limit: flags.limit === undefined ? undefined : Number(flags.limit),
    });
    if (Array.isArray(body.lines)) {
      body.lines = body.lines.map((line) => (
        line !== null && typeof line === 'object' && typeof line.text === 'string'
          ? { ...line, text: stripAnsi(line.text) }
          : line
      ));
    }
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'write') {
    const { body } = await rpc(endpoint, {
      action: 'write',
      sessionId: flags.session,
      data: flags.data,
      source: 'agent',
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'ssh-write') {
    const { body } = await rpc(endpoint, {
      action: 'ssh-write',
      sessionId: flags.session,
      data: flags.data,
      dshSessionId: flags['dsh-session'],
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'flash') {
    let args = {};
    if (typeof flags.json === 'string') args = JSON.parse(flags.json);
    const { body } = await rpc(endpoint, { action: 'flash', arguments: args });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'tail') {
    return tail(endpoint, flags);
  }
  console.error(USAGE);
  return 64;
}

const isDirectRun = process.argv[1] !== undefined
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  // 不能 process.exit()：宿主判活要先打一次 /health，动作再打一次 /rpc，两条 fetch 之后
  // 强退会在 Windows/Node 24 上触发 libuv 断言（uv async handle closing），退出码变成
  // 0xC0000409 这种东西。设 exitCode 让事件循环自然收尾，实测 200ms 内正常退出。
  main().then((code) => {
    process.exitCode = code;
  }, (error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

export {
  tailTimeout,
  parseDisplayIcons,
  findAppPath,
  registryAppPath,
  shortcutAppPath,
  shortcutNames,
  resolveHost,
  findLiveHost,
  discoveryCandidates,
  instanceDiscoveryFiles,
  readDiscoveries,
  runCaptured,
  launcherEnv,
  isNewDiscovery,
  waitForNewHost,
  hostNotRunning,
  LAUNCH_COMMAND,
};
