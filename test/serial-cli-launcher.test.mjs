import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';
import {
  createSerialCliBridge,
  instanceDiscoveryFile,
  instanceDiscoveryFileName,
  isProcessAlive,
  resolveStableDiscoveryDirectory,
} from '../host/serial-cli-bridge.js';
import {
  discoveryCandidates,
  findAppPath,
  hostNotRunning,
  instanceDiscoveryFiles,
  isNewDiscovery,
  launcherEnv,
  parseDisplayIcons,
  registryAppPath,
  resolveHost,
  runCaptured,
  shortcutAppPath,
  tailTimeout,
  waitForNewHost,
} from '../scripts/serial-cli.mjs';

const CLI = path.join(import.meta.dirname, '..', 'scripts', 'serial-cli.mjs');
const STUB_PID = 424242;
const DISCOVERY_NAME = 'dsh-serial-log-cli.json';

// ---------------------------------------------------------------------------
// 纯函数：直接测，不碰真注册表、不碰真宿主
// ---------------------------------------------------------------------------

test('serial-cli unit: isProcessAlive 把 EPERM 当活着，只有 ESRCH 才算死', () => {
  assert.equal(isProcessAlive(process.pid), true);
  // 工人沙箱里对被别的用户启动的宿主就是 EPERM：当成死会让宿主把自己的活文件当残留覆盖掉。
  assert.equal(isProcessAlive(14068, () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); }), true);
  assert.equal(isProcessAlive(999999, () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }); }), false);
  // 认不出的错误码宁可当作活着：误判「在跑」最多多打一次 /health，误判「没开」会弹第二个桌面端。
  assert.equal(isProcessAlive(1234, () => { throw Object.assign(new Error('what'), { code: 'EACCES' }); }), true);
  assert.equal(isProcessAlive(1234, () => undefined), true);
  assert.equal(isProcessAlive(0), false);
  assert.equal(isProcessAlive(-1), false);
  assert.equal(isProcessAlive('42'), false);
  assert.equal(isProcessAlive(1.5), false);
});

test('serial-cli unit: resolveHost 三态——alive 认 /health、dead 判死、unknown 才回退 pid', async () => {
  const file = { file: 'x.json', url: 'http://127.0.0.1:1', token: 't', pid: process.pid, mtimeMs: 1 };

  assert.equal((await resolveHost(file, { health: async () => ({ state: 'alive', pid: 111 }) })).pid, 111);
  // pid 对不上：文件旧了，但那个 url 上确实有宿主在应答——判「没开」会引导去启动第二个实例。
  assert.equal((await resolveHost(file, { health: async () => ({ state: 'alive', pid: 222 }) })).pid, 222);
  // dead：那个端点确实没人。不再看 pid —— 残留文件 + pid 被无关进程复用不再误报（评审 S1）。
  assert.equal(await resolveHost(file, { health: async () => ({ state: 'dead' }) }), null);
  // unknown：只有「问了没回」这一类回退「pid 还活着」，否则宿主越忙越容易被再开一个窗口（评审 B3）。
  assert.equal((await resolveHost(file, { health: async () => ({ state: 'unknown' }) })).pid, process.pid);
  assert.equal(await resolveHost({ ...file, pid: 999999 }, { health: async () => ({ state: 'unknown' }) }), null);
});

test('serial-cli unit: 固定目录按平台解析（Windows LOCALAPPDATA，其它平台 XDG_RUNTIME_DIR 退化 ~/.local/state）', () => {
  assert.equal(
    resolveStableDiscoveryDirectory({ env: { LOCALAPPDATA: 'C:\\local' }, platform: 'win32', home: 'C:\\home' }),
    path.join('C:\\local', 'dsh-serial-log'),
  );
  // LOCALAPPDATA 缺失（极简环境）时退化到 <home>\AppData\Local，而不是报错或写别处。
  assert.equal(
    resolveStableDiscoveryDirectory({ env: {}, platform: 'win32', home: 'C:\\home' }),
    path.join('C:\\home', 'AppData', 'Local', 'dsh-serial-log'),
  );
  // 其它平台先找标准目录，找不到再退化。
  assert.equal(
    resolveStableDiscoveryDirectory({ env: { XDG_RUNTIME_DIR: '/run/user/1000' }, platform: 'linux', home: '/home/dev' }),
    path.join('/run/user/1000', 'dsh-serial-log'),
  );
  assert.equal(
    resolveStableDiscoveryDirectory({ env: {}, platform: 'darwin', home: '/Users/dev' }),
    path.join('/Users/dev', '.local', 'state', 'dsh-serial-log'),
  );
  assert.equal(
    resolveStableDiscoveryDirectory({ env: { XDG_RUNTIME_DIR: '  ' }, platform: 'linux', home: '/home/dev' }),
    path.join('/home/dev', '.local', 'state', 'dsh-serial-log'),
  );
});

test('serial-cli unit: 实例文件名带 pid 与 token 前缀，同一进程的两个实例不会互相顶掉', () => {
  const first = instanceDiscoveryFile({ pid: 4242, token: 'aaaaaaaa-1111-2222-3333-444444444444', directory: '/d' });
  const second = instanceDiscoveryFile({ pid: 4242, token: 'bbbbbbbb-1111-2222-3333-444444444444', directory: '/d' });
  assert.equal(path.basename(first), 'cli-4242-aaaaaaaa.json');
  assert.equal(path.basename(second), 'cli-4242-bbbbbbbb.json');
  assert.notEqual(first, second);
  // 非 UUID 的 token（测试/高级用法）也能落到合法名字上，且不含路径分隔符。
  assert.equal(path.basename(instanceDiscoveryFile({ pid: 7, token: 'second-token', directory: '/d' })), 'cli-7-secondto.json');
  assert.equal(path.basename(instanceDiscoveryFile({ pid: 7, token: '---', directory: '/d' })), 'cli-7-anon.json');
  assert.ok(instanceDiscoveryFiles('/definitely/not/here').length === 0);
});

test('serial-cli unit: 接头文件候选路径按顺序去重，显式覆盖只认自己', () => {
  const saved = { ...process.env };
  try {
    process.env.DSH_SERIAL_CLI_DISCOVERY_FILE = 'C:\\only\\here.json';
    assert.deepEqual(discoveryCandidates(), ['C:\\only\\here.json']);

    delete process.env.DSH_SERIAL_CLI_DISCOVERY_FILE;
    process.env.TEMP = 'C:\\tmp-redirected';
    process.env.LOCALAPPDATA = 'C:\\local';
    process.env.USERPROFILE = 'C:\\user';
    process.env.SystemRoot = 'C:\\Windows';
    const candidates = discoveryCandidates();
    // 固定目录里的实例文件排在最前；目录不存在时这一档为空，不影响后面的老位置。
    if (process.platform === 'win32') {
      assert.deepEqual(instanceDiscoveryFiles(), []);
      assert.equal(candidates[0], path.join(os.tmpdir(), DISCOVERY_NAME));
    }
    // 临时目录里的老位置仍然在，老宿主照样能用。
    assert.ok(candidates.includes(path.join(os.tmpdir(), DISCOVERY_NAME)));
    assert.ok(candidates.includes(path.join('C:\\local', 'Temp', DISCOVERY_NAME)));
    assert.ok(candidates.includes(path.join('C:\\user', 'AppData', 'Local', 'Temp', DISCOVERY_NAME)));
    assert.ok(candidates.includes(path.join('C:\\Windows', 'Temp', DISCOVERY_NAME)));
    assert.equal(new Set(candidates).size, candidates.length);
  } finally {
    for (const key of ['DSH_SERIAL_CLI_DISCOVERY_FILE', 'TEMP', 'LOCALAPPDATA', 'USERPROFILE', 'SystemRoot']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test('serial-cli unit: findAppPath 逐级回退，显式路径失效也继续往下试', () => {
  const exists = (candidate) => ['/env.exe', '/registry.exe', '/shortcut.exe'].includes(candidate);
  const calls = { registry: 0, shortcut: 0 };
  const registry = () => { calls.registry += 1; return '/registry.exe'; };
  const shortcut = () => { calls.shortcut += 1; return '/shortcut.exe'; };

  // 1. 偏好路径在：命中即返回，后面的来源一律不动。
  assert.deepEqual(
    findAppPath({ prefs: { appPath: '/env.exe' }, envPath: '', platform: 'win32', exists, registry, shortcut }),
    { path: '/env.exe' },
  );
  assert.deepEqual(calls, { registry: 0, shortcut: 0 });

  // 2. 偏好失效 → 继续试环境变量。
  assert.deepEqual(
    findAppPath({ prefs: { appPath: '/broken.exe' }, envPath: '/env.exe', platform: 'win32', exists, registry, shortcut }),
    { path: '/env.exe' },
  );
  // 3. 两个显式都失效 → 继续试注册表。
  assert.deepEqual(
    findAppPath({
      prefs: { appPath: '/broken.exe' }, envPath: '/also-broken.exe', platform: 'win32', exists, registry, shortcut,
    }),
    { path: '/registry.exe' },
  );
  assert.equal(calls.registry, 1);

  // 4. 注册表也不中 → 开始菜单。
  assert.deepEqual(
    findAppPath({
      prefs: null,
      envPath: '',
      platform: 'win32',
      exists,
      registry: () => null,
      shortcut,
    }),
    { path: '/shortcut.exe' },
  );

  // 5. 全链落空：tried 里既有具体路径，也有探测位置，且非空。
  const missed = findAppPath({
    prefs: { appPath: '/broken.exe' },
    envPath: '/also-broken.exe',
    platform: 'win32',
    exists: () => false,
    registry: () => null,
    shortcut: () => null,
  });
  assert.equal(missed.path, undefined);
  assert.ok(missed.tried.length >= 5);
  assert.deepEqual(missed.tried.slice(0, 2), ['/broken.exe', '/also-broken.exe']);
  assert.ok(missed.tried.some((entry) => entry.startsWith('registry:')));
  assert.ok(missed.tried.some((entry) => entry.startsWith('start-menu:')));
});

test('serial-cli unit: 非 Windows 上全链落空时 tried 也不许为空', () => {
  let registryCalled = false;
  const missed = findAppPath({
    prefs: null,
    envPath: '',
    platform: 'linux',
    exists: () => false,
    registry: () => { registryCalled = true; return null; },
  });
  assert.equal(registryCalled, false);
  assert.ok(missed.tried.length > 0);
  assert.ok(missed.tried.some((entry) => entry.startsWith('platform:')));
});

test('serial-cli unit: 注册表 DisplayIcon 解析（含 @ 占位与其它 REG 类型）', () => {
  const exe = process.execPath;
  assert.deepEqual(parseDisplayIcons(`
HKEY_CURRENT_USER\\...\\{guid}
    DisplayName    REG_SZ    DeepSeek Harness
    DisplayIcon    REG_SZ    ${exe},0
`), [exe]);
  assert.deepEqual(parseDisplayIcons('    DisplayIcon    REG_SZ    @C:\\app.exe,-101'), []);
  assert.deepEqual(parseDisplayIcons('    DisplayIcon    REG_EXPAND_SZ    %LOCALAPPDATA%\\x.exe'), ['%LOCALAPPDATA%\\x.exe']);
  assert.deepEqual(parseDisplayIcons('End of search: 0 match(es) found.'), []);

  // 第一条键没命中就换下一条；`@` 占位跳过；只有真实存在的路径才算命中。
  const queries = [];
  const hit = registryAppPath({
    exists: (candidate) => candidate === exe,
    query: (key) => {
      queries.push(key);
      return queries.length === 1
        ? '    DisplayIcon    REG_SZ    @C:\\app.exe,-101'
        : `    DisplayIcon    REG_SZ    ${exe},0`;
    },
  });
  assert.equal(hit, exe);
  assert.equal(queries.length, 2);
  assert.equal(registryAppPath({ exists: () => false, query: () => 'no matches' }), null);
});

test('serial-cli unit: 开始菜单只认名字里带产品名的 .lnk，并解析出存在的目标', () => {
  const exe = process.execPath;
  const resolved = [];
  const hit = shortcutAppPath('C:\\Start', {
    readdir: () => ['Other App.lnk', 'DeepSeek Harness.lnk', 'DeepSeek Harness.url'],
    resolve: (shortcut) => {
      resolved.push(shortcut);
      return exe;
    },
    exists: (target) => target === exe,
  });
  assert.equal(hit, exe);
  assert.deepEqual(resolved, [path.join('C:\\Start', 'DeepSeek Harness.lnk')]);

  assert.equal(shortcutAppPath('C:\\Start', { readdir: () => ['Other.lnk'], resolve: () => { throw new Error('no'); } }), null);
  assert.equal(shortcutAppPath('C:\\Start', { readdir: () => { throw new Error('missing'); } }), null);
});

test('serial-cli unit: runCaptured 在受限环境里也收得到子进程输出（管道会 EPERM）', () => {
  const text = runCaptured(process.execPath, ['-e', 'process.stdout.write("captured-ok")']);
  assert.equal(text.trim(), 'captured-ok');
  assert.equal(runCaptured(process.execPath, ['-e', 'process.exit(3)']).trim(), '');
});

test('serial-cli unit: 新鲜度按 文件/pid/url/mtime 一起判（对着启动前的每一份快照）', () => {
  const before = { file: 'a.json', url: 'http://x:1', pid: 1, mtimeMs: 10 };
  assert.equal(isNewDiscovery({ ...before }, []), true);
  assert.equal(isNewDiscovery({ ...before }, [before]), false);
  assert.equal(isNewDiscovery({ ...before, pid: 2 }, [before]), true);
  assert.equal(isNewDiscovery({ ...before, url: 'http://x:2' }, [before]), true);
  assert.equal(isNewDiscovery({ ...before, mtimeMs: 11 }, [before]), true);
  assert.equal(isNewDiscovery({ ...before, file: 'b.json' }, [before]), true);
  // 启动前有多份快照时，得和每一份都不同才算新。
  const other = { file: 'b.json', url: 'http://x:2', pid: 2, mtimeMs: 20 };
  assert.equal(isNewDiscovery({ ...before }, [before, other]), false);
  assert.equal(isNewDiscovery({ ...other }, [before, other]), false);
});

test('serial-cli unit: 旧接头文件即使还活着也不算「本次启动」', async () => {
  const old = { file: 'a.json', url: 'http://x:1', pid: 1, mtimeMs: 10 };
  const fresh = { ...old, pid: 2 };
  // 内容与启动前那份一模一样 → 只能等到超时，绝不能当成启动成功。
  assert.equal(await waitForNewHost([old], 0.2, { read: () => [old], resolve: async () => old }), null);
  // 换成了新文件就认，并用判活后的结果。
  assert.deepEqual(
    await waitForNewHost([old], 5, { read: () => [fresh], resolve: async () => ({ ...fresh, pid: 9 }) }),
    { ...fresh, pid: 9 },
  );
  // 启动前没有文件：任何能应答的接头文件都算新。
  assert.deepEqual(await waitForNewHost([], 5, { read: () => [old], resolve: async () => old }), old);
  // 新文件但进程没应答 → 继续等，不许提前返回。
  assert.equal(await waitForNewHost([old], 0.2, { read: () => [fresh], resolve: async () => null }), null);
  // 第一份是旧文件、第二份是这次写出的新文件（宿主写在别的候选位置上）→ 认第二份。
  assert.deepEqual(
    await waitForNewHost([old], 5, { read: () => [old, fresh], resolve: async () => fresh }),
    fresh,
  );
});

test('serial-cli unit: 启动宿主用的环境把 TEMP/TMP 还原成稳定目录', () => {
  const saved = { ...process.env };
  try {
    process.env.LOCALAPPDATA = 'C:\\local';
    process.env.TEMP = 'C:\\local\\Temp\\dsh-session-xyz';
    process.env.TMP = 'C:\\local\\Temp\\dsh-session-xyz';
    const env = launcherEnv();
    assert.equal(env.TEMP, path.join('C:\\local', 'Temp'));
    assert.equal(env.TMP, path.join('C:\\local', 'Temp'));
    // 其它变量照旧继承（PATH 之类不能丢；Windows 上键名大小写是 Path）。
    assert.equal(env.PATH ?? env.Path, process.env.PATH ?? process.env.Path);
  } finally {
    for (const key of ['LOCALAPPDATA', 'TEMP', 'TMP']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test('serial-cli unit: 退出码 3 的 JSON 结构与「先问 owner」规矩', () => {
  const body = hostNotRunning('status');
  assert.equal(body.ok, false);
  assert.equal(body.error, 'host-not-running');
  assert.equal(body.action, 'status');
  assert.deepEqual(body.canLaunch, ['desktop']);
  assert.equal(typeof body.prompt, 'string');
  assert.ok(body.prompt.includes('status'));
  // 规矩要跟着产物走：AGENTS.md 不入库，文案是 Agent 一定拿得到的载体。
  assert.match(body.prompt, /owner/);
  assert.match(body.prompt, /不要自己决定启动/);
  // launchCommand 必须是可直接执行的绝对路径（cwd 未必是仓库根）。
  assert.equal(typeof body.launchCommand, 'string');
  assert.ok(body.launchCommand.includes(CLI));
  assert.ok(body.launchCommand.includes('host open --app desktop'));
  assert.ok(path.isAbsolute(CLI.replaceAll('\\', path.sep)));
});

test('serial-cli unit: tail 超时上限没变（既有行为）', () => {
  assert.equal(tailTimeout(undefined), 6 * 60 * 60 * 1000);
  assert.throws(() => tailTimeout('0'), /positive integer/);
});

// ---------------------------------------------------------------------------
// 子进程：真实退出码与 stdout/stderr
// 每个用例一个独立临时目录：接头文件、偏好、替身计数器、子进程捕获都在这里，
// 绝不碰正在运行的宿主的真实接头文件。沙箱里不能开管道，捕获靠重定向到文件。
// ---------------------------------------------------------------------------

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'serial-cli-launcher-'));
  // 子进程的 TEMP 会指到这里（候选路径 + runCaptured 的探测文件），先建好。
  fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
  return {
    dir,
    discovery: path.join(dir, 'discovery.json'),
    prefs: path.join(dir, 'launcher.json'),
    counter: path.join(dir, 'launcher-runs.txt'),
    dispose: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function cliEnv(space, extra) {
  return {
    ...process.env,
    // 显式覆盖 = 只认它：用例既确定，也不会读到真实宿主的接头文件。
    DSH_SERIAL_CLI_DISCOVERY_FILE: space.discovery,
    DSH_SERIAL_LAUNCHER_PREFS: space.prefs,
    DSH_SERIAL_CLI_URL: '',
    DSH_SERIAL_CLI_TOKEN: '',
    DSH_SERIAL_APP_PATH: '',
    DSH_SERIAL_CLI_LAUNCHER: '',
    STUB_COUNTER: space.counter,
    STUB_DISCOVERY: '',
    STUB_URL: '',
    STUB_TOKEN: '',
    STUB_PID: String(STUB_PID),
    STUB_DELAY_MS: '0',
    // 别让候选路径扫到本机真实位置：全部指到临时目录（SystemRoot 不动，最后一个兜底）。
    TEMP: path.join(space.dir, 'tmp'),
    TMP: path.join(space.dir, 'tmp'),
    LOCALAPPDATA: path.join(space.dir, 'localappdata'),
    USERPROFILE: path.join(space.dir, 'userprofile'),
    APPDATA: path.join(space.dir, 'empty-appdata'),
    // 固定位置：Windows 看 LOCALAPPDATA，其它平台看 XDG_RUNTIME_DIR，都指到 space 里。
    XDG_RUNTIME_DIR: path.join(space.dir, 'xdg-runtime'),
    ...extra,
  };
}

function runCli(space, args, extra) {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const stdoutFile = path.join(space.dir, `${id}.stdout`);
    const stderrFile = path.join(space.dir, `${id}.stderr`);
    const stdout = fs.openSync(stdoutFile, 'w');
    const stderr = fs.openSync(stderrFile, 'w');
    const child = spawn(process.execPath, [CLI, ...args], {
      env: cliEnv(space, extra),
      stdio: ['ignore', stdout, stderr],
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      fs.closeSync(stdout);
      fs.closeSync(stderr);
      resolve({
        code,
        stdout: fs.readFileSync(stdoutFile, 'utf8').trim(),
        stderr: fs.readFileSync(stderrFile, 'utf8').trim(),
      });
    });
  });
}

/** 替身启动器：被调用就记一行（含它拿到的 TEMP/TMP），再按环境决定要不要写接头文件。 */
function writeStubLauncher(space) {
  const file = path.join(space.dir, `stub-launcher-${randomUUID()}.mjs`);
  fs.writeFileSync(file, `import fs from 'node:fs';
fs.appendFileSync(process.env.STUB_COUNTER, \`run\\t\${process.env.TEMP}\\t\${process.env.TMP}\\n\`);
await new Promise((resolve) => setTimeout(resolve, Number(process.env.STUB_DELAY_MS)));
if (process.env.STUB_DISCOVERY !== '') {
  fs.writeFileSync(process.env.STUB_DISCOVERY, JSON.stringify({
    url: process.env.STUB_URL,
    token: process.env.STUB_TOKEN,
    pid: Number(process.env.STUB_PID),
  }));
}
`, 'utf8');
  return file;
}

function launcherRuns(space) {
  try {
    return fs.readFileSync(space.counter, 'utf8').trim().split('\n').filter((line) => line !== '').length;
  } catch {
    return 0;
  }
}

/** 每次启动替身时它拿到的 [TEMP, TMP]。 */
function launcherTemps(space) {
  try {
    return fs.readFileSync(space.counter, 'utf8').trim().split('\n')
      .filter((line) => line !== '')
      .map((line) => line.split('\t').slice(1));
  } catch {
    return [];
  }
}

/** 接头文件指向一个活着的 pid（本测试进程），宿主就算「在跑」。 */
function writeLiveDiscovery(space, endpoint) {
  fs.writeFileSync(space.discovery, JSON.stringify({ url: endpoint.url, token: endpoint.token, pid: process.pid }));
}

function createFakeService() {
  // 桥把 listSessions 的返回值原样回传，所以这里给的就是面板看到的会话信息。
  return {
    listSessions: () => [{ id: 'serial-log-1', path: 'COM18', baudRate: 115200, state: 'connected' }],
    getSession: (id) => (id === 'serial-log-1' ? { getSnapshot: () => ({ lines: [{ text: 'RX_PKT ok' }] }) } : null),
    onLine: () => () => {},
  };
}

async function bootBridge(space) {
  // 桥自己写的接头文件放到旁边：测试用 space.discovery 决定「宿主在不在」。
  const bridge = createSerialCliBridge({
    service: createFakeService(),
    discoveryFile: path.join(space.dir, 'bridge-discovery.json'),
  });
  const endpoint = await bridge.ready;
  return { bridge, endpoint };
}

/**
 * 让「固定目录」与「老位置」都落进测试自己的临时目录：Windows 看 LOCALAPPDATA，
 * 其它平台看 XDG_RUNTIME_DIR，老位置跟着 TEMP 走（宿主双写两处，测试进程也得两处都指对）。
 * 改完必须 restore()，否则后面的用例会读到别人的路径。
 */
function redirectStableLocation(space) {
  const saved = { ...process.env };
  process.env.LOCALAPPDATA = path.join(space.dir, 'localappdata');
  process.env.XDG_RUNTIME_DIR = path.join(space.dir, 'xdg-runtime');
  process.env.TEMP = path.join(space.dir, 'tmp');
  process.env.TMP = path.join(space.dir, 'tmp');
  delete process.env.DSH_SERIAL_CLI_DISCOVERY_FILE;
  return {
    directory: resolveStableDiscoveryDirectory(),
    legacy: path.join(space.dir, 'tmp', DISCOVERY_NAME),
    restore: () => {
      for (const key of ['LOCALAPPDATA', 'XDG_RUNTIME_DIR', 'TEMP', 'TMP', 'DSH_SERIAL_CLI_DISCOVERY_FILE']) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    },
  };
}

/** 读一份 JSON 接头文件（不存在或坏掉就返回 null）。 */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** 固定目录里的实例文件（已排序，与命令行的扫描口径一致）。 */
function instanceFiles() {
  return instanceDiscoveryFiles();
}

test('serial-cli host: 宿主不在时 status 退出码 3，JSON 符合契约', async () => {
  const space = workspace();
  try {
    const result = await runCli(space, ['status']);
    assert.equal(result.code, 3);
    const body = JSON.parse(result.stdout);
    assert.equal(body.ok, false);
    assert.equal(body.error, 'host-not-running');
    assert.equal(body.action, 'status');
    assert.deepEqual(body.canLaunch, ['desktop']);
    assert.equal(typeof body.prompt, 'string');
    assert.ok(body.prompt.includes('status'));
    assert.equal(typeof body.launchCommand, 'string');
    assert.ok(body.launchCommand.includes('host open --app desktop'));
    // 契约要求 stdout 只有这一行。
    assert.equal(result.stdout.split('\n').length, 1);
    assert.equal(launcherRuns(space), 0);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 宿主不在时 read 也是退出码 3，不静默失败', async () => {
  const space = workspace();
  try {
    const result = await runCli(space, ['read', '--session', 'serial-log-1']);
    assert.equal(result.code, 3);
    assert.equal(JSON.parse(result.stdout).action, 'read');
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 未知动作是 64，不被「宿主没开」掩盖成 3', async () => {
  const space = workspace();
  try {
    const result = await runCli(space, ['bogus-action']);
    assert.equal(result.code, 64);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /usage/);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: status 两态都是退出码 0', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    const absent = await runCli(space, ['host', 'status']);
    assert.equal(absent.code, 0);
    assert.deepEqual(JSON.parse(absent.stdout), { ok: true, host: { running: false } });

    writeLiveDiscovery(space, endpoint);
    const present = await runCli(space, ['host', 'status']);
    assert.equal(present.code, 0);
    assert.deepEqual(JSON.parse(present.stdout), {
      ok: true,
      host: { running: true, url: endpoint.url, pid: process.pid },
    });
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 文件里的 pid 是死的、但 /health 应答的宿主仍算在跑（EPERM 那种情形）', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    // 沙箱里对真实宿主 process.kill 会 EPERM、pid 也可能早就不在；只要 url 上有人应答就不能判「没开」。
    fs.writeFileSync(space.discovery, JSON.stringify({ url: endpoint.url, token: endpoint.token, pid: 999999 }));
    const status = await runCli(space, ['host', 'status']);
    assert.equal(status.code, 0);
    assert.deepEqual(JSON.parse(status.stdout), {
      ok: true,
      host: { running: true, url: endpoint.url, pid: process.pid },
    });

    // 同一个状态下 open 绝不能重复启动。
    const opened = await runCli(space, ['host', 'open'], {
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
      STUB_URL: endpoint.url,
      STUB_TOKEN: endpoint.token,
    });
    assert.equal(opened.code, 0);
    assert.equal(JSON.parse(opened.stdout).already, true);
    assert.equal(launcherRuns(space), 0);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 接头文件在重定向 TEMP 之外时也能找到（候选路径起作用）', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    // 不设 DSH_SERIAL_CLI_DISCOVERY_FILE：模拟工人沙箱里 TEMP 被重定向，
    // 宿主写的文件在 %LOCALAPPDATA%\Temp 那一层。
    const outside = path.join(space.dir, 'localappdata', 'Temp', DISCOVERY_NAME);
    fs.mkdirSync(path.dirname(outside), { recursive: true });
    fs.writeFileSync(outside, JSON.stringify({ url: endpoint.url, token: endpoint.token, pid: process.pid }));

    const status = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(status.code, 0);
    assert.equal(JSON.parse(status.stdout).host.running, true);
    assert.equal(JSON.parse(status.stdout).host.url, endpoint.url);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 显式覆盖的接头文件只认它，不去别的候选位置捡', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    const outside = path.join(space.dir, 'localappdata', 'Temp', DISCOVERY_NAME);
    fs.mkdirSync(path.dirname(outside), { recursive: true });
    fs.writeFileSync(outside, JSON.stringify({ url: endpoint.url, token: endpoint.token, pid: process.pid }));

    // 覆盖指向一个不存在的路径 → 必须报「不在」，哪怕别的候选位置上有活宿主。
    const status = await runCli(space, ['host', 'status']);
    assert.equal(status.code, 0);
    assert.deepEqual(JSON.parse(status.stdout), { ok: true, host: { running: false } });
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 死文件在前、活宿主在后时仍然算在跑，open 也不启动（评审 F1）', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    // 候选 #1（会话私有 TEMP）里是死文件；候选 #2（%LOCALAPPDATA%\Temp）里是活宿主。
    // 判活必须逐个候选做，不能读到第一份「能解析」的就下结论。
    const dead = path.join(space.dir, 'tmp', DISCOVERY_NAME);
    fs.mkdirSync(path.dirname(dead), { recursive: true });
    fs.writeFileSync(dead, JSON.stringify({ url: 'http://127.0.0.1:1', token: 'stale', pid: 999999 }));
    const alive = path.join(space.dir, 'localappdata', 'Temp', DISCOVERY_NAME);
    fs.mkdirSync(path.dirname(alive), { recursive: true });
    fs.writeFileSync(alive, JSON.stringify({ url: endpoint.url, token: endpoint.token, pid: process.pid }));

    const status = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(status.code, 0);
    assert.deepEqual(JSON.parse(status.stdout), {
      ok: true,
      host: { running: true, url: endpoint.url, pid: process.pid },
    });

    const opened = await runCli(space, ['host', 'open'], {
      DSH_SERIAL_CLI_DISCOVERY_FILE: '',
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
      STUB_DISCOVERY: '',
      STUB_URL: endpoint.url,
      STUB_TOKEN: endpoint.token,
    });
    assert.equal(opened.code, 0);
    assert.equal(JSON.parse(opened.stdout).already, true);
    // 判错「没开」的代价是给 owner 弹第二个桌面端，所以替身一次都不许被调用。
    assert.equal(launcherRuns(space), 0);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 启动宿主时传给它的 TEMP/TMP 是稳定目录，不是会话私有 temp（评审 F1 另一半）', async () => {
  const space = workspace();
  try {
    const result = await runCli(space, ['host', 'open', '--wait', '1'], {
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
    });
    // 替身什么都不写 → 等满 --wait 按 timeout 收场；但环境已经传给它了。
    assert.equal(result.code, 4);
    assert.equal(launcherRuns(space), 1);
    const stable = path.join(space.dir, 'localappdata', 'Temp');
    const [temp, tmp] = launcherTemps(space)[0];
    assert.equal(temp, stable);
    assert.equal(tmp, stable);
    // 会话被重定向的 TEMP 不许漏给被启动的宿主，否则它会把接头文件写进只有本会话看得见的地方。
    assert.notEqual(temp, path.join(space.dir, 'tmp'));
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 启动后宿主把接头文件写在别的候选位置也算成功', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    // 候选 #1 有一份死文件；替身（模拟被启动的宿主）把新文件写在自己的稳定 temp 里。
    const dead = path.join(space.dir, 'tmp', DISCOVERY_NAME);
    fs.mkdirSync(path.dirname(dead), { recursive: true });
    fs.writeFileSync(dead, JSON.stringify({ url: 'http://127.0.0.1:1', token: 'stale', pid: 999999 }));
    const written = path.join(space.dir, 'localappdata', 'Temp', DISCOVERY_NAME);
    fs.mkdirSync(path.dirname(written), { recursive: true });

    const result = await runCli(space, ['host', 'open', '--wait', '20'], {
      DSH_SERIAL_CLI_DISCOVERY_FILE: '',
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
      STUB_DISCOVERY: written,
      STUB_URL: endpoint.url,
      STUB_TOKEN: endpoint.token,
      STUB_DELAY_MS: '150',
    });
    assert.equal(result.code, 0);
    const body = JSON.parse(result.stdout);
    assert.equal(body.launched, true);
    assert.equal(body.host.url, endpoint.url);
    assert.equal(body.host.pid, process.pid);
    assert.equal(launcherRuns(space), 1);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 宿主已在时 open 不再启动（替身计数器为 0）', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    writeLiveDiscovery(space, endpoint);
    const result = await runCli(space, ['host', 'open'], {
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
      STUB_DISCOVERY: space.discovery,
      STUB_URL: 'http://127.0.0.1:9',
      STUB_TOKEN: 'stub',
    });
    assert.equal(result.code, 0);
    const body = JSON.parse(result.stdout);
    assert.equal(body.already, true);
    assert.equal(body.launched, undefined);
    assert.equal(body.host.url, endpoint.url);
    assert.equal(launcherRuns(space), 0);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: open 用替身启动器成功，且不把旧接头文件当成成功', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    // 旧文件：宿主早就不在了（pid 死、url 也连不上），文件还在；不能拿它当「已启动」。
    fs.writeFileSync(space.discovery, JSON.stringify({
      url: 'http://127.0.0.1:1', token: 'stale', pid: 999999,
    }));
    const startedAt = Date.now();
    const result = await runCli(space, ['host', 'open', '--wait', '20'], {
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
      STUB_DISCOVERY: space.discovery,
      STUB_URL: endpoint.url,
      STUB_TOKEN: endpoint.token,
      STUB_DELAY_MS: '300',
    });
    assert.equal(result.code, 0);
    const body = JSON.parse(result.stdout);
    assert.equal(body.launched, true);
    assert.equal(body.host.url, endpoint.url);
    // 判活以 /health 为准，所以报的是真实应答的 pid，而不是替身随手写的那个。
    assert.equal(body.host.pid, process.pid);
    // 必须等这一次启动写出新文件，不能立刻把旧文件读回来当成功。
    assert.ok(Date.now() - startedAt >= 250, `open returned too early: ${Date.now() - startedAt}ms`);
    assert.equal(launcherRuns(space), 1);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 找不到可执行文件时退出码 4、reason=not-found、tried 非空', async () => {
  const space = workspace();
  try {
    const missing = path.join(space.dir, 'nowhere', `stub-${randomUUID()}.mjs`);
    const result = await runCli(space, ['host', 'open', '--wait', '5'], { DSH_SERIAL_CLI_LAUNCHER: missing });
    assert.equal(result.code, 4);
    const body = JSON.parse(result.stdout);
    assert.equal(body.ok, false);
    assert.equal(body.error, 'host-launch-failed');
    assert.equal(body.reason, 'not-found');
    assert.deepEqual(body.tried, [missing]);
    assert.equal(launcherRuns(space), 0);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 启动后等不到接头文件时退出码 4、reason=timeout', async () => {
  const space = workspace();
  try {
    const startedAt = Date.now();
    const result = await runCli(space, ['host', 'open', '--wait', '1'], {
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
    });
    assert.equal(result.code, 4);
    const body = JSON.parse(result.stdout);
    assert.equal(body.error, 'host-launch-failed');
    assert.equal(body.reason, 'timeout');
    assert.equal(body.tried.length, 1);
    assert.ok(Date.now() - startedAt >= 900);
    assert.equal(launcherRuns(space), 1);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: remember 不带 --yes 只记路径，仍然会问', async () => {
  const space = workspace();
  try {
    const stub = writeStubLauncher(space);
    const result = await runCli(space, ['host', 'remember', '--path', stub]);
    assert.equal(result.code, 0);
    const body = JSON.parse(result.stdout);
    assert.equal(body.ok, true);
    assert.equal(body.remember.app, 'desktop');
    assert.equal(body.remember.appPath, stub);
    assert.equal(body.remember.askBeforeLaunch, true);
    assert.match(result.stderr, /先问/);

    const raw = fs.readFileSync(space.prefs, 'utf8');
    const saved = JSON.parse(raw);
    assert.equal(saved.askBeforeLaunch, true);
    assert.match(saved.rememberedAt, /^\d{4}-\d{2}-\d{2}T/);
    // 偏好文件只记选择，不许把接头文件里的 token/url 带进来。
    assert.doesNotMatch(raw, /token|url/i);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: remember --yes 才写静默自动启动，--ask always 能改回 true', async () => {
  const space = workspace();
  try {
    const stub = writeStubLauncher(space);
    const silent = await runCli(space, ['host', 'remember', '--path', stub, '--yes']);
    assert.equal(silent.code, 0);
    assert.equal(JSON.parse(silent.stdout).remember.askBeforeLaunch, false);
    assert.match(silent.stderr, /静默启动/);

    const back = await runCli(space, ['host', 'remember', '--ask', 'always']);
    assert.equal(back.code, 0);
    assert.equal(JSON.parse(back.stdout).remember.askBeforeLaunch, true);
    assert.equal(JSON.parse(fs.readFileSync(space.prefs, 'utf8')).askBeforeLaunch, true);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: remember --path 指向不存在的文件是 64，且不写偏好', async () => {
  const space = workspace();
  try {
    const missing = path.join(space.dir, `gone-${randomUUID()}.mjs`);
    const result = await runCli(space, ['host', 'remember', '--path', missing]);
    assert.equal(result.code, 64);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /does not exist/);
    assert.equal(fs.existsSync(space.prefs), false);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: remember 不给 --path 且全链落空时是 4 且 tried 非空', async () => {
  const space = workspace();
  try {
    const missing = path.join(space.dir, `gone-${randomUUID()}.mjs`);
    const result = await runCli(space, ['host', 'remember'], { DSH_SERIAL_CLI_LAUNCHER: missing });
    assert.equal(result.code, 4);
    const body = JSON.parse(result.stdout);
    assert.equal(body.reason, 'not-found');
    assert.ok(body.tried.length > 0);
    assert.equal(fs.existsSync(space.prefs), false);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: --app 只支持 desktop', async () => {
  const space = workspace();
  try {
    const result = await runCli(space, ['host', 'status', '--app', 'web']);
    assert.equal(result.code, 64);
    assert.match(result.stderr, /only supports desktop/);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 偏好 askBeforeLaunch=false 时原动作自动启动并继续执行', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    const stub = writeStubLauncher(space);
    fs.writeFileSync(space.prefs, JSON.stringify({
      app: 'desktop', appPath: stub, askBeforeLaunch: false, rememberedAt: new Date().toISOString(),
    }, null, 2));
    const result = await runCli(space, ['status'], {
      DSH_SERIAL_CLI_LAUNCHER: stub,
      STUB_DISCOVERY: space.discovery,
      STUB_URL: endpoint.url,
      STUB_TOKEN: endpoint.token,
    });
    assert.equal(result.code, 0);
    assert.deepEqual(JSON.parse(result.stdout), {
      ok: true,
      action: 'status',
      sessions: [{ id: 'serial-log-1', path: 'COM18', baudRate: 115200, state: 'connected' }],
    });
    // 直接启动是记过的选择，但仍要用一行话说清楚这次操作。
    assert.match(result.stderr, /已按记住的选择启动桌面端/);
    assert.match(result.stderr, /继续执行 status/);
    assert.equal(launcherRuns(space), 1);
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

test('serial-cli host: 偏好仍在「问」时绝不自动启动（退出码 3、替身未被调用）', async () => {
  const space = workspace();
  try {
    const stub = writeStubLauncher(space);
    fs.writeFileSync(space.prefs, JSON.stringify({
      app: 'desktop', appPath: stub, askBeforeLaunch: true, rememberedAt: new Date().toISOString(),
    }, null, 2));
    const result = await runCli(space, ['status'], { DSH_SERIAL_CLI_LAUNCHER: stub });
    assert.equal(result.code, 3);
    assert.equal(JSON.parse(result.stdout).error, 'host-not-running');
    assert.equal(launcherRuns(space), 0);
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 偏好只记自动启动、但启动失败时仍是退出码 4，绝不假装成功', async () => {
  const space = workspace();
  try {
    fs.writeFileSync(space.prefs, JSON.stringify({
      app: 'desktop', appPath: path.join(space.dir, 'gone.exe'), askBeforeLaunch: false,
    }, null, 2));
    const result = await runCli(space, ['status'], {
      DSH_SERIAL_CLI_LAUNCHER: path.join(space.dir, 'gone.exe'),
    });
    assert.equal(result.code, 4);
    const body = JSON.parse(result.stdout);
    assert.equal(body.error, 'host-launch-failed');
    assert.equal(body.reason, 'not-found');
  } finally {
    space.dispose();
  }
});

test('serial-cli host: 宿主在时既有动作输出与 RPC 返回逐字一致', async () => {
  const space = workspace();
  const { bridge, endpoint } = await bootBridge(space);
  try {
    writeLiveDiscovery(space, endpoint);
    const call = async (payload) => {
      const response = await fetch(`${endpoint.url}/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-serial-log-token': endpoint.token },
        body: JSON.stringify(payload),
      });
      return JSON.stringify(await response.json());
    };

    const status = await runCli(space, ['status']);
    assert.equal(status.code, 0);
    assert.equal(status.stdout, await call({ action: 'status' }));

    const read = await runCli(space, ['read', '--session', 'serial-log-1']);
    assert.equal(read.code, 0);
    assert.equal(read.stdout, await call({ action: 'read', sessionId: 'serial-log-1' }));
  } finally {
    await bridge.dispose();
    space.dispose();
  }
});

// ---------------------------------------------------------------------------
// 固定目录（多实例各写各的）+ 过渡期双写老位置
// 宿主：%LOCALAPPDATA%\dsh-serial-log\cli-<pid>-<token 前 8 位>.json（其它平台见
//       resolveStableDiscoveryDirectory）+ %TEMP%\dsh-serial-log-cli.json（给老 CLI）
// 命令行：固定目录里逐个判活 → 老临时目录候选（老宿主照样能用）
// ---------------------------------------------------------------------------

test('serial-cli host: 默认写两处（固定目录里自己那份 + 老位置），内容逐字一致，目录与文件只有当前用户可读写', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  try {
    // 不传 discoveryFile：走默认，也就是「固定目录 + 老位置」双写。
    const bridge = createSerialCliBridge({ service: createFakeService() });
    const endpoint = await bridge.ready;
    try {
      const expected = { url: endpoint.url, token: endpoint.token, pid: process.pid };
      // 主位置：固定目录里本实例那份，文件名带 pid 与 token 前缀。
      assert.equal(bridge.discoveryFile, instanceDiscoveryFile({ token: bridge.token }));
      assert.ok(bridge.discoveryFile.startsWith(redirected.directory), `固定目录跑出测试目录: ${bridge.discoveryFile}`);
      assert.deepEqual(readJson(bridge.discoveryFile), expected);
      // 老位置：过渡期给还没升级的老 CLI 写的那份，内容与主位置逐字相同。
      assert.deepEqual(readJson(redirected.legacy), expected);
      assert.equal(
        fs.readFileSync(bridge.discoveryFile, 'utf8'),
        fs.readFileSync(redirected.legacy, 'utf8'),
      );
      // 目录里只有本实例一份（原子写不留 .tmp 残留），token 没落到别处。
      assert.deepEqual(fs.readdirSync(redirected.directory), [path.basename(bridge.discoveryFile)]);
      if (process.platform !== 'win32') {
        // Windows 上 mode 位不生效（由 %LOCALAPPDATA% 继承的用户 ACL 兜住），POSIX 才有 0700/0600。
        assert.equal(fs.statSync(redirected.directory).mode & 0o777, 0o700);
        assert.equal(fs.statSync(bridge.discoveryFile).mode & 0o777, 0o600);
      }
    } finally {
      await bridge.dispose();
    }
  } finally {
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 正常退出把两处都清掉，命令行随后报 host-not-running（退出码 3）', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  try {
    const bridge = createSerialCliBridge({ service: createFakeService() });
    await bridge.ready;
    assert.notEqual(readJson(bridge.discoveryFile), null);
    assert.notEqual(readJson(redirected.legacy), null);

    // 子进程按默认顺序找（不设 DSH_SERIAL_CLI_DISCOVERY_FILE）。
    const running = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(running.code, 0);
    assert.equal(JSON.parse(running.stdout).host.running, true);

    await bridge.dispose();
    assert.equal(fs.existsSync(bridge.discoveryFile), false);
    assert.equal(fs.existsSync(redirected.legacy), false);

    const stopped = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(stopped.code, 0);
    assert.deepEqual(JSON.parse(stopped.stdout), { ok: true, host: { running: false } });
    const action = await runCli(space, ['status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(action.code, 3);
    assert.equal(JSON.parse(action.stdout).error, 'host-not-running');
  } finally {
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 老位置与固定目录里的死文件（pid 不存在或 /health 对不上）都直接覆盖', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  const token = 'fixed-token-0000-1111-2222-333333333333';
  try {
    fs.mkdirSync(redirected.directory, { recursive: true });
    fs.mkdirSync(path.dirname(redirected.legacy), { recursive: true });
    // ① pid 不存在：固定目录里「自己那份」的旧残留 + 老位置，两处都该被覆盖。
    const ownFile = instanceDiscoveryFile({ token });
    fs.writeFileSync(ownFile, JSON.stringify({ url: 'http://127.0.0.1:1', token: 'stale', pid: 999999 }));
    fs.writeFileSync(redirected.legacy, JSON.stringify({ url: 'http://127.0.0.1:1', token: 'stale', pid: 999999 }));
    const first = createSerialCliBridge({ service: createFakeService(), token });
    const firstEndpoint = await first.ready;
    const expected = { url: firstEndpoint.url, token, pid: process.pid };
    assert.deepEqual(readJson(ownFile), expected);
    assert.deepEqual(readJson(redirected.legacy), expected);
    await first.dispose();
    assert.equal(fs.existsSync(ownFile), false);
    assert.equal(fs.existsSync(redirected.legacy), false);

    // ② pid 活着，但那个 url 上没人应答 → /health 对不上，同样算死文件。
    fs.writeFileSync(redirected.legacy, JSON.stringify({ url: 'http://127.0.0.1:1', token: 'stale', pid: process.pid }));
    const second = createSerialCliBridge({ service: createFakeService(), token });
    const secondEndpoint = await second.ready;
    assert.deepEqual(readJson(redirected.legacy), { url: secondEndpoint.url, token, pid: process.pid });
    await second.dispose();
  } finally {
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 别人的活文件不覆盖也不删；自己那份各写各的（多实例同进程）', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  try {
    const owner = createSerialCliBridge({ service: createFakeService() });
    const ownerEndpoint = await owner.ready;
    const ownerLegacy = fs.readFileSync(redirected.legacy, 'utf8');
    const ownerFile = owner.discoveryFile;

    // 第二个实例（另一个 token）启动：老位置是别人的活文件，不动；自己那份照写。
    const second = createSerialCliBridge({ service: createFakeService(), token: 'second-token' });
    const secondEndpoint = await second.ready;
    assert.notEqual(secondEndpoint.token, ownerEndpoint.token);
    assert.notEqual(second.discoveryFile, ownerFile);
    assert.equal(fs.readFileSync(redirected.legacy, 'utf8'), ownerLegacy);
    assert.deepEqual(readJson(second.discoveryFile), {
      url: secondEndpoint.url, token: 'second-token', pid: process.pid,
    });
    // 两个实例各一份：目录里两份都在（这正是 B1 的修法）。
    assert.deepEqual(instanceFiles().map((file) => path.basename(file)).sort(), [
      path.basename(ownerFile),
      path.basename(second.discoveryFile),
    ].sort());
    // 命令行扫目录逐个判活：两个都活着时连到先发布的那份（老位置也是它）。
    const both = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(both.code, 0);
    assert.deepEqual(JSON.parse(both.stdout).host, { running: true, url: ownerEndpoint.url, pid: process.pid });

    // 第二个实例退出：不许删别人的活文件，只清自己那份。
    await second.dispose();
    assert.equal(fs.readFileSync(redirected.legacy, 'utf8'), ownerLegacy);
    assert.notEqual(readJson(ownerFile), null);
    assert.equal(fs.existsSync(second.discoveryFile), false);

    // 主人退出才清自己那两处。
    await owner.dispose();
    assert.equal(fs.existsSync(redirected.legacy), false);
    assert.equal(fs.existsSync(ownerFile), false);
  } finally {
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 读不出来的坏文件不删（可能是别人正在原子替换中的产物）', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  try {
    const bridge = createSerialCliBridge({ service: createFakeService() });
    await bridge.ready;
    // 半截内容 = 另一个宿主的非原子写被截断的瞬间。
    fs.writeFileSync(redirected.legacy, '{"url":"http://127.0.0.1:5');
    await bridge.dispose();
    assert.equal(fs.readFileSync(redirected.legacy, 'utf8'), '{"url":"http://127.0.0.1:5');
    // 自己那份照常清掉。
    assert.equal(fs.existsSync(bridge.discoveryFile), false);
  } finally {
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 残留文件里的 pid 被无关活进程复用、端口连接被拒时不误报在跑，host open 能正常启动', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  const { bridge, endpoint } = await bootBridge(space);
  try {
    // 残留：文件名合法（是某个实例的），pid 是本测试进程（活着），url 是一个确实没人监听的端口
    // ——fetch 会得到 ECONNREFUSED（`dead`），S1 的修复必须保住。
    const port = await closedPort();
    fs.mkdirSync(redirected.directory, { recursive: true });
    const residue = path.join(redirected.directory, instanceDiscoveryFileName(process.pid, 'residue-0000'));
    fs.writeFileSync(residue, JSON.stringify({ url: `http://127.0.0.1:${port}`, token: 'stale', pid: process.pid }));

    const status = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(status.code, 0);
    assert.deepEqual(JSON.parse(status.stdout), { ok: true, host: { running: false } });
    const action = await runCli(space, ['status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(action.code, 3);
    assert.equal(JSON.parse(action.stdout).error, 'host-not-running');

    // 关键：不能因为残留文件就 already:true —— 那会让 `host open` 永不启动。
    const opened = await runCli(space, ['host', 'open', '--wait', '20'], {
      DSH_SERIAL_CLI_DISCOVERY_FILE: '',
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
      STUB_DISCOVERY: redirected.legacy,
      STUB_URL: endpoint.url,
      STUB_TOKEN: endpoint.token,
      STUB_DELAY_MS: '150',
    });
    assert.equal(opened.code, 0);
    assert.equal(JSON.parse(opened.stdout).launched, true);
    assert.equal(launcherRuns(space), 1);
  } finally {
    await bridge.dispose();
    redirected.restore();
    space.dispose();
  }
});

/** 一个此刻确实没人监听的端口：先 bind 一次拿到，再关掉；之后的 fetch 得到 ECONNREFUSED。 */
async function closedPort() {
  const server = http.createServer(() => {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * 「活但忙」的宿主端点：接受连接；`/health` 等 delayMs 才回（`Infinity` = 接受但不回包），
 * `/rpc` 立刻回。用来验证慢 /health 不会把活宿主判死、更不会因此再开一个窗口（评审 B3）。
 */
async function startSlowHost(delayMs) {
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/rpc')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, action: 'status', sessions: [] }));
      return;
    }
    if (delayMs === Infinity) return;
    setTimeout(() => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, pid: process.pid }));
    }, delayMs);
  });
  server.unref?.();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => {
      try {
        server.closeAllConnections?.();
      } catch {}
      server.unref?.();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/** 一个「端口答了，但答的不是我们的 /health」的端点：回指定的状态码与 body。 */
async function startFakeEndpoint({ status = 200, contentType = 'text/plain', body = 'not json' } = {}) {
  const server = http.createServer((request, response) => {
    response.writeHead(status, { 'content-type': contentType });
    response.end(body);
  });
  server.unref?.();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => {
      try {
        server.closeAllConnections?.();
      } catch {}
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

test('serial-cli host: 端口答了 200 但不是我们的 JSON（html/text/空/302）→ 判死，动作能正常启动（评审 M1）', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  const endpoints = [];
  try {
    fs.mkdirSync(redirected.directory, { recursive: true });
    const bodies = [
      ['html', 'text/html', '<html>not our host</html>'],
      ['text', 'text/plain', 'pong'],
      ['empty', 'application/json', ''],
      ['redirect', 'text/plain', ''],
    ];
    for (const [label, contentType, body] of bodies) {
      // 302 不给 Location：fetch 不会跟，原样返回那个 302（非 2xx）。
      const status = label === 'redirect' ? 302 : 200;
      const fake = await startFakeEndpoint({ status, contentType, body });
      endpoints.push(fake);
      const entry = path.join(redirected.directory, instanceDiscoveryFileName(process.pid, `fake-${label}`));
      fs.writeFileSync(entry, JSON.stringify({ url: fake.url, token: 'stale', pid: process.pid }));
      const probe = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
      assert.equal(probe.code, 0);
      assert.deepEqual(JSON.parse(probe.stdout), { ok: true, host: { running: false } }, label);
      fs.rmSync(entry, { force: true });
    }

    // 评审构造的那个死角：残留文件里 pid 被无关活进程复用 + 那个端口回 200 非 JSON。
    // 修之前这里会永久 running:true、host open 永远不启动。
    const fake = await startFakeEndpoint({});
    endpoints.push(fake);
    const residue = path.join(redirected.directory, instanceDiscoveryFileName(process.pid, 'deadlock0'));
    fs.writeFileSync(residue, JSON.stringify({ url: fake.url, token: 'stale', pid: process.pid }));

    const action = await runCli(space, ['status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(action.code, 3);
    assert.equal(JSON.parse(action.stdout).error, 'host-not-running');

    const { bridge, endpoint } = await bootBridge(space);
    try {
      const opened = await runCli(space, ['host', 'open', '--wait', '20'], {
        DSH_SERIAL_CLI_DISCOVERY_FILE: '',
        DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
        STUB_DISCOVERY: redirected.legacy,
        STUB_URL: endpoint.url,
        STUB_TOKEN: endpoint.token,
        STUB_DELAY_MS: '150',
      });
      assert.equal(opened.code, 0);
      assert.equal(JSON.parse(opened.stdout).launched, true);
      assert.equal(launcherRuns(space), 1);
    } finally {
      await bridge.dispose();
    }
  } finally {
    for (const fake of endpoints) await fake.close();
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 慢 /health（3 秒后才回、判活超时）但宿主进程活着 → 报在跑，host open 与静默自动启动都不再开窗口（评审 B3）', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  const slow = await startSlowHost(3000);
  try {
    // 真宿主在服务，只是忙着（3 秒才回 /health，超过命令行的 1.5 秒判活超时）。
    fs.mkdirSync(redirected.directory, { recursive: true });
    fs.writeFileSync(
      path.join(redirected.directory, instanceDiscoveryFileName(process.pid, 'slow-0000')),
      JSON.stringify({ url: slow.url, token: 'slow-token', pid: process.pid }),
    );

    const status = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(status.code, 0);
    assert.deepEqual(JSON.parse(status.stdout), {
      ok: true,
      host: { running: true, url: slow.url, pid: process.pid },
    });

    // 关键：不许因为「问了没回」就去启动。评审在这里实测过 1→2→3 的发射循环。
    const opened = await runCli(space, ['host', 'open', '--wait', '1'], {
      DSH_SERIAL_CLI_DISCOVERY_FILE: '',
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
    });
    assert.equal(opened.code, 0);
    assert.equal(JSON.parse(opened.stdout).already, true);
    assert.equal(launcherRuns(space), 0);

    // 静默自动启动那条路径（askBeforeLaunch:false）同样不许启动。
    fs.writeFileSync(space.prefs, JSON.stringify({
      app: 'desktop', appPath: writeStubLauncher(space), askBeforeLaunch: false,
    }, null, 2));
    const action = await runCli(space, ['status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(action.code, 0);
    assert.deepEqual(JSON.parse(action.stdout), { ok: true, action: 'status', sessions: [] });
    assert.equal(launcherRuns(space), 0);
  } finally {
    await slow.close();
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: /health 永不回包（unknown）→ 进程活着按在跑、进程不在按死文件', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  const mute = await startSlowHost(Infinity);
  try {
    fs.mkdirSync(redirected.directory, { recursive: true });
    const entry = path.join(redirected.directory, instanceDiscoveryFileName(process.pid, 'mute-0000'));
    fs.writeFileSync(entry, JSON.stringify({ url: mute.url, token: 'mute-token', pid: process.pid }));

    const alive = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(alive.code, 0);
    assert.deepEqual(JSON.parse(alive.stdout), {
      ok: true,
      host: { running: true, url: mute.url, pid: process.pid },
    });

    // 同一份文件、pid 改成一个不存在的 → unknown + pid 不在 = 死文件。
    const deadPid = 999999;
    fs.writeFileSync(entry, JSON.stringify({ url: mute.url, token: 'mute-token', pid: deadPid }));
    const dead = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(dead.code, 0);
    assert.deepEqual(JSON.parse(dead.stdout), { ok: true, host: { running: false } });

    const opened = await runCli(space, ['host', 'open', '--wait', '1'], {
      DSH_SERIAL_CLI_DISCOVERY_FILE: '',
      DSH_SERIAL_CLI_LAUNCHER: writeStubLauncher(space),
    });
    assert.equal(opened.code, 4);
    assert.equal(JSON.parse(opened.stdout).reason, 'timeout');
    assert.equal(launcherRuns(space), 1);
  } finally {
    await mute.close();
    redirected.restore();
    space.dispose();
  }
});

/** 替身宿主进程：用真的 createSerialCliBridge 起一个实例，写出接头文件后挂住，到点优雅退出。 */
function writeHostStub(space) {
  const bridgeUrl = pathToFileURL(path.join(import.meta.dirname, '..', 'host', 'serial-cli-bridge.js')).href;
  const file = path.join(space.dir, `host-stub-${randomUUID()}.mjs`);
  fs.writeFileSync(file, `import fs from 'node:fs';
import { createSerialCliBridge } from ${JSON.stringify(bridgeUrl)};
const bridge = createSerialCliBridge({ service: { listSessions: () => [], onLine: () => () => {} } });
const endpoint = await bridge.ready;
fs.writeFileSync(process.env.HOST_READY, JSON.stringify({
  url: endpoint.url, token: endpoint.token, pid: process.pid, discoveryFile: bridge.discoveryFile,
}));
setTimeout(async () => { await bridge.dispose(); process.exit(0); }, Number(process.env.HOST_LIFE_MS));
`, 'utf8');
  return file;
}

/** 等到某个文件出现且能解析（宿主 ready 的标志）。 */
async function waitForJson(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const parsed = readJson(file);
    if (parsed !== null) return parsed;
    if (Date.now() >= deadline) throw new Error(`timed out waiting for ${file}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** 等一个子进程自己退出。 */
function waitForExit(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child did not exit in time')), timeoutMs);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test('serial-cli host: 两个宿主实例同时发布，命令行打到活着的那个；先到者退出后仍能找到第二个', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  const stub = writeHostStub(space);
  const spawnHost = (readyFile, lifeMs) => spawn(process.execPath, [stub], {
    // 两个实例与命令行共用同一套「固定目录 + 老位置」，且都不设覆盖变量。
    env: { ...cliEnv(space, { DSH_SERIAL_CLI_DISCOVERY_FILE: '' }), HOST_READY: readyFile, HOST_LIFE_MS: String(lifeMs) },
    stdio: 'ignore',
    windowsHide: true,
  });
  const first = spawnHost(path.join(space.dir, 'ready-a.json'), 4000);
  let second = null;
  try {
    const hostA = await waitForJson(path.join(space.dir, 'ready-a.json'), 20000);
    second = spawnHost(path.join(space.dir, 'ready-b.json'), 60000);
    const hostB = await waitForJson(path.join(space.dir, 'ready-b.json'), 20000);
    assert.notEqual(hostA.pid, hostB.pid);
    assert.notEqual(hostA.discoveryFile, hostB.discoveryFile);

    // 两个实例各写各的：固定目录里两份都在，谁都不会因为「别人先到」而沉默（B1 的修法）。
    assert.deepEqual(instanceFiles().map((file) => path.basename(file)).sort(), [
      path.basename(hostA.discoveryFile),
      path.basename(hostB.discoveryFile),
    ].sort());
    // 老位置只有一份单文件：先到者占用，后到者不覆盖。
    assert.equal(readJson(redirected.legacy).pid, hostA.pid);

    // 两个都活着：命令行连到先发布的那个（先到者优先，README 有写）。
    const both = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(both.code, 0);
    assert.deepEqual(JSON.parse(both.stdout).host, { running: true, url: hostA.url, pid: hostA.pid });

    // 先到者正常退出：它自己那两处被清掉，命令行必须立刻找到还活着的第二个。
    await waitForExit(first, 30000);
    assert.equal(fs.existsSync(hostA.discoveryFile), false);
    assert.equal(fs.existsSync(redirected.legacy), false);

    const after = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(after.code, 0);
    assert.deepEqual(JSON.parse(after.stdout).host, { running: true, url: hostB.url, pid: hostB.pid });
    const action = await runCli(space, ['status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: '' });
    assert.equal(action.code, 0);
    assert.equal(JSON.parse(action.stdout).ok, true);
  } finally {
    first.kill();
    second?.kill();
    redirected.restore();
    space.dispose();
  }
});

test('serial-cli host: 设了 DSH_SERIAL_CLI_DISCOVERY_FILE 就只写/只读它，固定目录有活宿主也不捡', async () => {
  const space = workspace();
  const redirected = redirectStableLocation(space);
  try {
    // 宿主侧：覆盖变量在场时只写那一份，不往系统临时目录、也不往固定目录写。
    const override = path.join(space.dir, 'only-here.json');
    process.env.DSH_SERIAL_CLI_DISCOVERY_FILE = override;
    const bridge = createSerialCliBridge({ service: createFakeService() });
    const endpoint = await bridge.ready;
    assert.deepEqual(readJson(override), { url: endpoint.url, token: bridge.token, pid: process.pid });
    assert.equal(fs.existsSync(redirected.legacy), false);
    assert.deepEqual(instanceFiles(), []);
    await bridge.dispose();

    // 命令行侧：覆盖指向不存在的路径 → 必须报「不在」，哪怕固定目录里有活宿主。
    delete process.env.DSH_SERIAL_CLI_DISCOVERY_FILE;
    const alive = createSerialCliBridge({ service: createFakeService() });
    await alive.ready;
    try {
      const elsewhere = path.join(space.dir, 'nowhere.json');
      const status = await runCli(space, ['host', 'status'], { DSH_SERIAL_CLI_DISCOVERY_FILE: elsewhere });
      assert.equal(status.code, 0);
      assert.deepEqual(JSON.parse(status.stdout), { ok: true, host: { running: false } });
    } finally {
      await alive.dispose();
    }
  } finally {
    redirected.restore();
    space.dispose();
  }
});
