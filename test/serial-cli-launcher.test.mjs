import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createSerialCliBridge } from '../host/serial-cli-bridge.js';
import {
  discoveryCandidates,
  findAppPath,
  hostNotRunning,
  isNewDiscovery,
  launcherEnv,
  parseDisplayIcons,
  processAlive,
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

test('serial-cli unit: processAlive 把 EPERM 当活着，只有 ESRCH 才算死', () => {
  assert.equal(processAlive(process.pid), true);
  // 工人沙箱里对被别的用户启动的宿主就是 EPERM：当成死会让「宿主在跑」变成退出码 3。
  assert.equal(processAlive(14068, () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); }), true);
  assert.equal(processAlive(999999, () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }); }), false);
  // 认不出的错误码宁可当作活着：误判「在跑」最多白问一次，误判「没开」会弹第二个桌面端。
  assert.equal(processAlive(1234, () => { throw Object.assign(new Error('what'), { code: 'EACCES' }); }), true);
  assert.equal(processAlive(1234, () => undefined), true);
  assert.equal(processAlive(0), false);
  assert.equal(processAlive(-1), false);
  assert.equal(processAlive('42'), false);
  assert.equal(processAlive(1.5), false);
});

test('serial-cli unit: resolveHost 以 /health 为准，连不上时退回文件 + pid 存活', async () => {
  const file = { file: 'x.json', url: 'http://127.0.0.1:1', token: 't', pid: 111, mtimeMs: 1 };
  const deny = () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); };
  const gone = () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }); };

  assert.equal((await resolveHost(file, { health: async () => ({ pid: 111 }) })).pid, 111);
  // pid 对不上：文件旧了，但那个 url 上确实有宿主在应答——判「没开」会引导去启动第二个实例。
  assert.equal((await resolveHost(file, { health: async () => ({ pid: 222 }) })).pid, 222);
  // /health 连不上（沙箱里就是这条路）：EPERM 的 pid 仍然算在跑。
  assert.equal(await resolveHost(file, { health: async () => null, kill: deny }), file);
  assert.equal(await resolveHost(file, { health: async () => null, kill: gone }), null);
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
    assert.equal(candidates[0], path.join(os.tmpdir(), DISCOVERY_NAME));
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
