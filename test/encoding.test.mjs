import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIENT_REGIONS } from '../scripts/build-client.mjs';
import { ESP_LOG_SOURCE } from '../scripts/sync-esp-log.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CRLF = Buffer.from([0x0d, 0x0a]);

/** 必须读原始字节：用 'utf8' 读会把 BOM 藏成 U+FEFF、把坏字节替换成 U+FFFD，问题就看不见了。 */
function readBytes(relative) {
  return readFileSync(path.join(root, relative));
}

function bomOf(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf8';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf16le';
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf16be';
  return null;
}

/** 递归列出某目录下全部 .js / .mjs 源文件（相对仓库根，正斜杠）。 */
function sourceFiles(dir, out = []) {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(relative, out);
    else if (/\.(?:js|mjs)$/.test(entry.name)) out.push(relative);
  }
  return out;
}

/**
 * 判「属性真实生效」只能问 git，不能翻 .gitattributes 文本：删掉一行冗余规则、行为不变却能让文本断言变红，
 * 那种锁是空锁。沙箱里子进程接不了管道（spawn EPERM），所以让 git 把结果写进临时文件再读回来。
 */
function effectiveAttributes(patterns, paths) {
  const out = path.join(os.tmpdir(), `dsh-attrs-${process.pid}-${Math.random().toString(16).slice(2)}.txt`);
  const fd = openSync(out, 'w');
  const spawned = spawnSync('git', ['check-attr', ...patterns, '--', ...paths], {
    cwd: root,
    stdio: ['ignore', fd, 'ignore'],
  });
  closeSync(fd);
  try {
    assert.equal(spawned.error, undefined, `git check-attr 没能启动：${spawned.error?.code ?? ''}`);
    assert.equal(spawned.status, 0, `git check-attr 退出码 ${spawned.status}`);
    const table = new Map();
    for (const line of readFileSync(out, 'utf8').split('\n')) {
      if (line === '') continue;
      const [file, attribute, value] = line.split(': ');
      if (value === undefined) continue;
      if (!table.has(file)) table.set(file, new Map());
      table.get(file).set(attribute, value);
    }
    return table;
  } finally {
    unlinkSync(out);
  }
}

test('client.js 工作区副本无 BOM、无 NUL、不用 CRLF', () => {
  const bytes = readBytes('client.js');

  assert.equal(
    bomOf(bytes),
    null,
    `client.js 带 ${bomOf(bytes)} BOM：构建修不了编码问题，先 git restore -- client.js 取回快照再重跑构建`,
  );
  assert.equal(
    bytes.includes(0),
    false,
    'client.js 含 NUL 字节（多半是 UTF-16）：构建修不了编码问题，先 git restore -- client.js 取回快照再重跑构建',
  );
  assert.equal(
    bytes.includes(CRLF),
    false,
    'client.js 含 CRLF：这类行尾问题跑 node scripts/build-client.mjs 会按 LF 重写',
  );
});

// 会被内联进 client.js 的共享内核都要查：client-src 走生成区、host 里有 @esp-log 的来源和两个生成区来源，
// 根目录 index.js 是插件入口。host 漏掉时，host/esp-log.js 的 BOM 会被原样内联到产物中部，首字节断言抓不到。
test('会被内联进产物的源文件无 BOM（client-src / scripts / host / index.js）', () => {
  const files = ['client-src', 'scripts', 'host'].flatMap(dir => sourceFiles(dir));
  files.push('index.js');
  const scanned = new Set(files);

  for (const region of CLIENT_REGIONS) {
    assert.ok(scanned.has(region.file), `生成区来源 ${region.file} 不在 BOM 扫描范围内，新增 region 时扫描目录要跟着改`);
  }
  const espLog = path.relative(root, ESP_LOG_SOURCE).split(path.sep).join('/');
  assert.ok(scanned.has(espLog), `@esp-log 的来源 ${espLog} 不在 BOM 扫描范围内`);

  const offenders = files
    .map(relative => ({ relative, bom: bomOf(readBytes(relative)) }))
    .filter(entry => entry.bom !== null)
    .map(entry => `${entry.relative} (${entry.bom})`);

  assert.deepEqual(offenders, [], `这些源文件带了 BOM，会被原样内联进 client.js：${offenders.join(', ')}`);
});

test('.gitattributes 对产物与源码文本真实生效（text + eol=lf）', () => {
  const samples = [
    'client.js',
    'index.js',
    'scripts/build-client.mjs',
    'host/rpc.js',
    'test/encoding.test.mjs',
    'README.md',
    'locale/en.json',
    '.gitattributes',
  ];

  const table = effectiveAttributes(['text', 'eol'], samples);

  for (const file of samples) {
    const attributes = table.get(file);
    assert.ok(attributes !== undefined, `git check-attr 没有返回 ${file} 的属性`);
    assert.equal(attributes.get('text'), 'set', `${file} 的 text 属性没生效（应为 set）`);
    assert.equal(attributes.get('eol'), 'lf', `${file} 的 eol 不是 lf`);
  }
});

// Node 的默认写盘编码本来就是 utf8，这个参数在运行时行为上分不出来（评审的 M6 变异全绿就是这个原因），
// 所以只能锁源码文本：这里锁的是「显式」这个需求本身，不是某一行字的排版。
test('build-client.mjs 写 client.js 时显式指定 utf8', () => {
  const source = readFileSync(path.join(root, 'scripts/build-client.mjs'), 'utf8');
  const writes = source.match(/fs\.writeFileSync\([^)]*clientPath[^)]*\)/g) ?? [];

  assert.equal(writes.length, 1, `应当恰好有 1 处写 client.js，实测 ${writes.length} 处`);
  assert.match(writes[0], /'utf8'/, `写盘调用没有显式编码：${writes[0] ?? '(未匹配到)'}`);
});

// 构建产物与 client.js 中生成区、@esp-log 块是否一致，已分别由
// test/client-src-drift.test.mjs 与 test/esp-log-drift.test.mjs 覆盖，这里不再重写一遍。
