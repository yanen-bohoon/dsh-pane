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
 * 沙箱里子进程接不了管道（spawn EPERM），所以让 git 把 stdout 写进临时文件再读回来。
 * 读的是字节而不是字符串：路径与值里可能有中文。
 */
function gitStdout(args) {
  const out = path.join(os.tmpdir(), `dsh-git-${process.pid}-${Math.random().toString(16).slice(2)}.bin`);
  const fd = openSync(out, 'w');
  const spawned = spawnSync('git', args, { cwd: root, stdio: ['ignore', fd, 'ignore'] });
  closeSync(fd);
  try {
    assert.equal(spawned.error, undefined, `git ${args[0]} 没能启动：${spawned.error?.code ?? ''}`);
    assert.equal(spawned.status, 0, `git ${args[0]} 退出码 ${spawned.status}`);
    return readFileSync(out);
  } finally {
    unlinkSync(out);
  }
}

function trackedFiles() {
  return gitStdout(['ls-files', '-z']).toString('utf8').split('\0').filter(Boolean);
}

/**
 * 判「属性真实生效」只能问 git，不能翻 .gitattributes 文本：删掉一行冗余规则、行为不变却能让文本断言变红，
 * 那种锁是空锁。-z 让路径/属性名/值都以 NUL 分隔，路径里有空格也不用转义。
 */
function effectiveAttributes(patterns, paths) {
  const fields = gitStdout(['check-attr', '-z', ...patterns, '--', ...paths]).toString('utf8').split('\0');
  const table = new Map();
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const [file, attribute, value] = [fields[i], fields[i + 1], fields[i + 2]];
    if (!table.has(file)) table.set(file, new Map());
    table.get(file).set(attribute, value);
  }
  return table;
}

/**
 * 文本/二进制由用例自己按字节判（前 8000 字节里出现 NUL 就算二进制，与 git 的判定口径一致）。
 * 不能拿 .gitattributes 自己的值来分类：那样「把 png 标成文本」也照样绿，守卫就成了自证循环。
 */
function isBinary(relative) {
  return readBytes(relative).subarray(0, 8000).includes(0);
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
  // 成对的 CRLF 挡不住孤立 CR：CR-only 的客户副本 includes(CRLF) 为 false，守卫会绿，
  // 而构建会因为找不到 region 标记直接抛错，所以「CR 必须紧跟 LF」也单独扫一遍。
  const loneCr = [];
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0d && bytes[i + 1] !== 0x0a) loneCr.push(i);
  }
  assert.equal(
    loneCr.length,
    0,
    `client.js 有 ${loneCr.length} 处孤立 CR（首个在偏移 ${loneCr[0]}）：多半是编辑器按 CR 存盘，git restore -- client.js 取回快照再重跑构建`,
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

// 样本断言只钉了几条规则，新增一种文件类型忘了钉照样绿；这条按「全部被跟踪文件」批量问 git，
// 把「未钉文件的回流」堵住。文本要 text=set + eol=lf，二进制要 text/diff 都是 unset（= binary）。
test('每个被跟踪文本文件都被钉住（text + eol=lf），二进制被标成 binary', () => {
  const files = trackedFiles();
  const table = effectiveAttributes(['text', 'eol', 'diff'], files);

  const text = [];
  const binary = [];
  for (const file of files) (isBinary(file) ? binary : text).push(file);
  assert.ok(text.length > 0 && binary.length > 0, `分类结果不合理：文本 ${text.length} 个、二进制 ${binary.length} 个`);

  const describe = (file, key) => {
    const value = table.get(file)?.get(key);
    return value === undefined ? '缺失' : value;
  };

  const offenders = [];
  for (const file of text) {
    if (describe(file, 'text') !== 'set') {
      offenders.push(`${file}: text=${describe(file, 'text')}（新增文件类型时到 .gitattributes 补一条 text eol=lf）`);
    } else if (describe(file, 'eol') !== 'lf') {
      offenders.push(`${file}: eol=${describe(file, 'eol')}（应为 lf）`);
    }
  }
  for (const file of binary) {
    if (describe(file, 'text') !== 'unset' || describe(file, 'diff') !== 'unset') {
      offenders.push(`${file}: 二进制没标 binary（text=${describe(file, 'text')} diff=${describe(file, 'diff')}）`);
    }
  }

  assert.deepEqual(offenders, [], `这些被跟踪文件的行尾/编码策略没钉住：\n  ${offenders.join('\n  ')}`);
});

// 读的是 ls-files --eol 的 i/ 字段（索引里存的那份），不是工作副本：工作副本是不是 CRLF 只反映这台机器
// 检出时的 core.autocrlf，不代表仓库。这条同时挡住两件事：CRLF 入库（i/crlf）、单 CR 入库
// （git 把带孤立 CR 的文本当二进制原样存，报 i/-text，不再归一化）。
test('被跟踪的文本文件在仓库里存的就是 LF（挡住 CRLF 与单 CR 入库）', () => {
  const rows = gitStdout(['ls-files', '--eol', '-z']).toString('utf8').split('\0').filter(Boolean);
  const offenders = [];

  for (const row of rows) {
    const tab = row.indexOf('\t');
    const indexEol = row.slice(0, tab).trim().split(/\s+/)[0];
    const file = row.slice(tab + 1);
    const head = readBytes(file).subarray(0, 8000);
    if (head.length === 0 || head.includes(0)) continue; // 空文件没有行尾可谈；二进制不要求 LF
    if (indexEol !== 'i/lf') offenders.push(`${file}: 仓库里存的是 ${indexEol}（应为 i/lf）`);
  }

  assert.deepEqual(offenders, [], `这些文本文件入库的行尾不是纯 LF：\n  ${offenders.join('\n  ')}`);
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
