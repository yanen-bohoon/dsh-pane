import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { errorDetails, failure, operationErrorMessage } from '../host/operation-result.js';
import { createSerialLogRpcHandler } from '../host/rpc.js';
import { SerialPortTransport } from '../host/serial-transport.js';
import { createSerialCliBridge } from '../host/serial-cli-bridge.js';
import { CONNECTION_ERROR_INFO } from '../client-src/lib/error-copy.js';
import { en, zh } from '../client-src/lib/i18n.js';
import { connectionErrorInfo } from '../client-src/ui/log-view.js';
import {
  boot,
  byClass,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  sessionList,
} from './client-harness.mjs';

/**
 * 「断开没完成」这一件事的四个面：面板标题、正文、处置建议，以及 CLI/agent 的
 * JSON。它们必须说同一句话，且「句柄没交还」与「端口打不开」不能被讲成一件事。
 */

const translate = (key) => (typeof zh[key] === 'string' ? zh[key] : key);

const CLOSE_TIMEOUT_CODE = 'session/close-timeout';
const WORKER_CLOSE_TIMEOUT_CODE = 'session/worker-close-timeout';
const panelOf = (code) => connectionErrorInfo(translate, code);

const line = (value) => ({ text: value, hostTime: 1 });
const snapshotFrame = (lines = []) => ({
  type: 'snapshot',
  session: { id: 's1', path: 'COM18', baudRate: 115200 },
  lines,
  droppedLines: 0,
  streamSeq: 1,
  streamLines: lines.length,
  streamDroppedFrames: 0,
});

function emit(booted, frame) {
  const socket = booted.sockets.filter(item => item.path.includes('sessionId=s1')).at(-1);
  assert.ok(socket, 'missing stream for s1');
  socket.message(frame);
}

test('session/close-timeout：面板标题/正文/处置与主机文案是同一句话', () => {
  const panel = panelOf(CLOSE_TIMEOUT_CODE);
  const host = operationErrorMessage({ code: CLOSE_TIMEOUT_CODE });
  const key = CONNECTION_ERROR_INFO[CLOSE_TIMEOUT_CODE];

  assert.equal(panel.title, '串口关闭超时');
  assert.equal(panel.title, zh[key.title]);
  assert.equal(host, `串口关闭超时：${panel.body}`, '同一句 + 前缀；前缀是 9e9db7c 的原文，不许悄悄改掉');
  assert.equal(panel.body, zh[key.body]);
  assert.equal(panel.action, 'retry', '处置建议：稍后再试，不是「打开失败」的换端口');
  assert.notEqual(panel.title, translate('connectionError'), '不许落回通用「连接错误」');
  assert.notEqual(panel.body, translate('connectionFailed'), '不许落回「无法打开会话」');
  assert.doesNotMatch(panel.body, /无法打开会话/);
});

test('session/worker-close-timeout：子进程的文案与驱动不共句，中英都齐全', () => {
  const driver = panelOf(CLOSE_TIMEOUT_CODE);
  const worker = panelOf(WORKER_CLOSE_TIMEOUT_CODE);

  assert.notEqual(worker.title, driver.title);
  assert.notEqual(worker.body, driver.body);
  assert.match(worker.body, /子进程/);
  assert.doesNotMatch(worker.body, /驱动/);
  assert.equal(operationErrorMessage({ code: WORKER_CLOSE_TIMEOUT_CODE }), `串口关闭超时：${worker.body}`);

  for (const code of [CLOSE_TIMEOUT_CODE, WORKER_CLOSE_TIMEOUT_CODE]) {
    const entry = CONNECTION_ERROR_INFO[code];
    assert.ok(entry, `${code} 必须有面板文案`);
    assert.equal(typeof zh[entry.title], 'string', `${code} 中文标题`);
    assert.equal(typeof zh[entry.body], 'string', `${code} 中文正文`);
    assert.equal(typeof en[entry.title], 'string', `${code} 英文标题`);
    assert.equal(typeof en[entry.body], 'string', `${code} 英文正文`);
  }
  const enDriver = en[CONNECTION_ERROR_INFO[CLOSE_TIMEOUT_CODE].body];
  const enWorker = en[CONNECTION_ERROR_INFO[WORKER_CLOSE_TIMEOUT_CODE].body];
  assert.notEqual(enWorker, enDriver);
});

test('details：cause 透出，既有调用方不传 details 时结果一字不变', () => {
  assert.deepEqual(errorDetails({ details: { cause: 'SessionClosePending' } }), { cause: 'SessionClosePending' });
  assert.deepEqual(errorDetails({ cause: new Error('x') }), { cause: 'Error' });
  assert.equal(errorDetails(new Error('普通的错误')), undefined);
  assert.deepEqual(failure('a/b', 'message'), { ok: false, error: { code: 'a/b', message: 'message' } });
  assert.deepEqual(failure('a/b', 'message', { details: undefined }), {
    ok: false,
    error: { code: 'a/b', message: 'message' },
  });
});

test('RPC：关闭超时与打不开端口在结果和日志里是两件事', async () => {
  const lines = [];
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => [] },
    logger: { warn: (line) => lines.push(line) },
    service: {
      async open() {
        throw Object.assign(new Error('Opening COM19: Access denied'), {
          code: 'session/open-failed',
          details: { cause: 'PortOpenFailed' },
        });
      },
      async close() {
        throw Object.assign(new Error('Serial port close timed out'), {
          code: CLOSE_TIMEOUT_CODE,
          details: { cause: 'SessionClosePending' },
        });
      },
    },
  });

  const closed = await handler('session/close', { sessionId: 'serial-log-1' }, undefined, {});
  assert.equal(closed.error.code, CLOSE_TIMEOUT_CODE);
  assert.equal(closed.error.message, `串口关闭超时：${zh[CONNECTION_ERROR_INFO[CLOSE_TIMEOUT_CODE].body]}`);
  assert.deepEqual(closed.error.details, { cause: 'SessionClosePending' });

  const opened = await handler('session/open', { path: 'COM19', baudRate: 115200 }, undefined, {});
  assert.equal(opened.error.code, 'session/open-failed');
  assert.deepEqual(opened.error.details, { cause: 'PortOpenFailed' });

  assert.equal(lines.length, 2);
  assert.equal(lines[0], '[serial-log] session/close failed: code=session/close-timeout cause=SessionClosePending');
  assert.equal(lines[1], '[serial-log] session/open failed: code=session/open-failed cause=PortOpenFailed');
});

test('串口关闭超时：传输层错误自带 cause，不再只有一句英文', async () => {
  const port = Object.assign(new EventEmitter(), {
    isOpen: true,
    open(callback) { callback(null); },
    set(_options, callback) { callback(null); },
    flush(callback) { callback(null); },
    // 驱动永远不回话：句柄没有交还。
    close() {},
    destroy() {},
  });
  const transport = new SerialPortTransport({
    path: 'COM18',
    portFactory: () => port,
    nativePurge: () => false,
    closeTimeoutMs: 20,
  });
  await transport.open();
  await assert.rejects(transport.close(), (error) => {
    assert.equal(error.code, CLOSE_TIMEOUT_CODE);
    assert.deepEqual(error.details, { cause: 'SessionClosePending' });
    assert.equal(operationErrorMessage(error), `串口关闭超时：${zh[CONNECTION_ERROR_INFO[CLOSE_TIMEOUT_CODE].body]}`);
    return true;
  });
});

test('面板：session/close-timeout 渲染出串口没断开的标题、正文与重试', async (t) => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  t.after(() => booted.logModel.dispose());

  // Host 通告：会话停在 error，原因就是这次没断成的关闭超时。
  const hostCopy = zh[CONNECTION_ERROR_INFO[CLOSE_TIMEOUT_CODE].body];
  emit(booted, snapshotFrame([line('before')]));
  emit(booted, { type: 'state', state: 'error', code: CLOSE_TIMEOUT_CODE, message: hostCopy });

  const tree = renderPanel(booted).tree;
  const [error] = byClass(tree, 'dsl-pane-error');
  assert.ok(error, '面板必须画出这条错误');
  const text = flattenText(error);
  t.diagnostic('面板渲染文本：' + text);
  assert.match(text, /串口关闭超时/, '标题');
  assert.match(text, /驱动仍握有串口句柄/, '正文');
  assert.match(text, /请稍后再试一次；仍然失败请重新插拔设备或重启宿主。/, '正文的处置');
  assert.match(text, new RegExp(zh.retry), '处置建议：按钮说重试');
  assert.match(text, /session\/close-timeout · 驱动仍握有串口句柄/, '同一句还带 code 与原因');
  assert.doesNotMatch(text, /无法打开会话/);
  assert.doesNotMatch(text, /连接错误/);
});

test('CLI 出口：中文可读文案 + code + cause 一起给', async (t) => {
  const discoveryFile = path.join(os.tmpdir(), `dsh-serial-log-close-timeout-${randomUUID()}.json`);
  const bridge = createSerialCliBridge({
    discoveryFile,
    service: {
      async close() {
        throw Object.assign(new Error('Serial port close timed out'), {
          code: CLOSE_TIMEOUT_CODE,
          details: { cause: 'SessionClosePending' },
        });
      },
    },
  });
  t.after(() => bridge.dispose());
  const endpoint = await bridge.ready;

  const response = await fetch(`${endpoint.url}/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-serial-log-token': endpoint.token },
    body: JSON.stringify({ action: 'close', sessionId: 'serial-log-1' }),
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, CLOSE_TIMEOUT_CODE);
  assert.equal(body.error.message, `串口关闭超时：${zh[CONNECTION_ERROR_INFO[CLOSE_TIMEOUT_CODE].body]}`);
  assert.deepEqual(body.error.details, { cause: 'SessionClosePending' });
});
