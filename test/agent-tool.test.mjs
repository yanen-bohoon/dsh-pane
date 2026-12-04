import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialLogTool, registerSerialLogTool } from '../host/agent-tool.js';

const PORTS = [
  {
    path: 'COM3',
    name: 'CP2102 USB to UART Bridge (COM3)',
    vendorId: '10C4',
    productId: 'EA60',
    kind: 'bridge',
    chip: 'CP210x',
    stableId: 'stable-1',
  },
];

class FakeSession {
  constructor({ lines = [], droppedLines = 0, stats = null } = {}) {
    this.lines = lines.map((line) => ({ ...line }));
    this.droppedLines = droppedLines;
    this.stats = stats ?? {
      totalBytes: this.lines.reduce((sum, line) => sum + Buffer.byteLength(line.text, 'utf8'), 0),
      totalLines: this.lines.length,
      currentBufferLines: this.lines.length,
      currentBufferBytes: this.lines.reduce((sum, line) => sum + Buffer.byteLength(line.text, 'utf8'), 0),
      droppedLines,
    };
    this.listeners = new Set();
    this.subscribeCalls = 0;
    this.unsubscribeCalls = 0;
  }

  getInfo() {
    return { id: 'session-1', path: 'COM3', baudRate: 115200, stableId: 'stable-1' };
  }

  getSnapshot() {
    return {
      type: 'snapshot',
      session: this.getInfo(),
      lines: this.lines.map((line) => ({ ...line })),
      droppedLines: this.droppedLines,
    };
  }

  getStats() {
    return this.stats;
  }

  subscribe(listener) {
    this.subscribeCalls += 1;
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      if (this.listeners.delete(listener)) this.unsubscribeCalls += 1;
    };
  }

  emit(frame) {
    for (const listener of this.listeners) listener(frame);
  }
}

function createService(session) {
  return { getActiveSession: () => session };
}

function createTool({ session = null, catalog = { list: async () => PORTS }, service } = {}) {
  return createSerialLogTool({
    catalog,
    service: service ?? createService(session),
  });
}

const LINES = [
  { text: 'I (10) APP: boot complete', hostTime: 100 },
  { text: 'E (20) WIFI: connect failed', hostTime: 200 },
  { text: 'garbage line', hostTime: 300 },
  { text: 'W (30) WIFI: retry', hostTime: 400 },
  { text: 'E (40) NET: error', hostTime: 500 },
];

test('serial_log: tool definition is read-only and exposes the four actions', () => {
  const tool = createTool({ session: new FakeSession() });

  assert.equal(tool.name, 'serial_log');
  assert.match(tool.description, /read-only/i);
  assert.match(tool.description, /without opening, closing, reconnecting, or writing/i);
  assert.deepEqual(tool.parameters.required, ['action']);
  assert.deepEqual(tool.parameters.properties.action.enum, ['ports', 'tail', 'search', 'wait']);
  assert.equal(tool.parameters.properties.limit.type, 'integer');
  assert.equal(tool.parameters.properties.timeoutMs.type, 'integer');
  assert.equal(typeof tool.output.render, 'function');
});

test('serial_log ports: lists catalog ports with the required fields', async () => {
  const tool = createTool({ session: new FakeSession() });

  const result = await tool.execute({ action: 'ports' }, {});

  assert.deepEqual(result, {
    ok: true,
    action: 'ports',
    ports: [{
      path: 'COM3',
      name: 'CP2102 USB to UART Bridge (COM3)',
      vid: '10C4',
      pid: 'EA60',
      kind: 'bridge',
      chip: 'CP210x',
      stableId: 'stable-1',
    }],
    totalPorts: 1,
  });
});

test('serial_log tail: filters by level/tag/query, takes the newest limit, and reports truncation', async () => {
  const tool = createTool({ session: new FakeSession({ lines: LINES }) });

  const result = await tool.execute({ action: 'tail', limit: 2 }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'tail');
  assert.equal(result.totalLines, 5);
  assert.equal(result.matchedLines, 5);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.lines.map((line) => line.text), [
    'W (30) WIFI: retry',
    'E (40) NET: error',
  ]);
  assert.deepEqual(result.timeRange, { from: 400, to: 500 });
  assert.equal(result.session.stableId, 'stable-1');
  assert.equal(result.port.path, 'COM3');
  assert.equal(result.droppedLines, 0);
  assert.equal(result.stats.totalLines, 5);

  const filtered = await tool.execute({ action: 'tail', level: 'error', tag: 'wifi', query: 'WIFI' }, {});
  assert.deepEqual(filtered.lines.map((line) => line.text), ['E (20) WIFI: connect failed']);
  assert.equal(filtered.matchedLines, 1);
  assert.equal(filtered.truncated, false);
});

test('serial_log tail: preserves flash and agent source markers from the shared buffer', async () => {
  const session = new FakeSession({
    lines: [
      { text: 'esptool line', hostTime: 100, source: 'flash' },
      { text: '[start] flashing', hostTime: 200, source: 'agent' },
      { text: 'I (30) APP: serial line', hostTime: 300 },
    ],
  });
  const tool = createTool({ session });

  const tail = await tool.execute({ action: 'tail', limit: 10 }, {});
  assert.equal(tail.ok, true);
  assert.deepEqual(tail.lines.map((line) => [line.text, line.source]), [
    ['esptool line', 'flash'],
    ['[start] flashing', 'agent'],
    ['I (30) APP: serial line', undefined],
  ]);

  const search = await tool.execute({ action: 'search', query: 'flashing' }, {});
  assert.equal(search.matches[0].source, 'agent');
});

test('serial_log search: returns bounded matches with original indices and totalMatches', async () => {
  const tool = createTool({ session: new FakeSession({ lines: LINES }) });

  const result = await tool.execute({ action: 'search', query: 'wifi', limit: 1 }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'search');
  assert.deepEqual(result.matches, [{ index: 1, text: 'E (20) WIFI: connect failed', hostTime: 200 }]);
  assert.equal(result.totalMatches, 2);
  assert.equal(result.truncated, true);
  assert.equal(result.droppedLines, 0);
});

test('serial_log wait: matches an existing buffered line immediately', async () => {
  const session = new FakeSession({ lines: LINES });
  const tool = createTool({ session });

  const result = await tool.execute({ action: 'wait', query: 'wifi' }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'wait');
  assert.equal(result.matched, true);
  assert.equal(result.matches.length, 2);
  assert.equal(session.subscribeCalls, 0);
});

test('serial_log wait: watches data frames and cleans up the subscription on a match', async () => {
  const session = new FakeSession();
  const tool = createTool({ session });

  const pending = tool.execute({ action: 'wait', query: 'panic', timeoutMs: 1000 }, {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  session.emit({
    type: 'data',
    lines: [{ text: 'E (1) PANIC: boom', hostTime: 600 }],
  });
  const result = await pending;

  assert.equal(result.ok, true);
  assert.equal(result.matched, true);
  assert.deepEqual(result.matches.map((match) => match.text), ['E (1) PANIC: boom']);
  assert.equal(session.unsubscribeCalls, 1);
});

test('serial_log wait: returns timeout and cleans up when no matching line arrives', async () => {
  const session = new FakeSession();
  const tool = createTool({ session });

  const result = await tool.execute({ action: 'wait', query: 'never', timeoutMs: 1000 }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'wait');
  assert.equal(result.matched, false);
  assert.equal(result.timeout, true);
  assert.equal(session.unsubscribeCalls, 1);
});

test('serial_log wait: honors an aborted exec signal and cleans up', async () => {
  const session = new FakeSession();
  const tool = createTool({ session });
  const controller = new AbortController();

  const pending = tool.execute({ action: 'wait', query: 'never', timeoutMs: 1000 }, { signal: controller.signal });
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  const result = await pending;

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'tool/aborted');
  assert.equal(session.unsubscribeCalls, 1);
});

test('serial_log wait: requires a query, level, or tag', async () => {
  const tool = createTool({ session: new FakeSession() });

  const result = await tool.execute({ action: 'wait' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'tool/invalid-arguments');
});

test('serial_log: session actions return the connection guidance when no session is active', async () => {
  const tool = createTool({ session: null, service: { getActiveSession: () => null } });

  for (const action of ['tail', 'search', 'wait']) {
    const result = await tool.execute({ action, query: 'x' }, {});
    assert.equal(result.ok, false, action);
    assert.equal(result.error.code, 'session/not-found', action);
    assert.equal(result.error.message, '请先在 Serial Log 面板连接设备', action);
  }
});

test('serial_log: registration uses the optional tools service and the expected effect label', () => {
  const session = new FakeSession();
  const tool = createTool({ session });
  let registered = null;
  let services = null;
  let effectLabel = null;
  const toolsCtx = {
    effect(callback, label) {
      effectLabel = label;
      const disposer = callback();
      return disposer;
    },
    tools: {
      register(definition) {
        registered = definition;
        return () => {};
      },
    },
  };
  const ctx = {
    inject(serviceNames, callback) {
      services = serviceNames;
      callback(toolsCtx);
    },
  };

  registerSerialLogTool(ctx, {
    catalog: { list: async () => PORTS },
    service: createService(session),
  });

  assert.deepEqual(services, ['tools']);
  assert.equal(effectLabel, 'serial-log: agent tool');
  assert.equal(registered.name, tool.name);
});

test('serial_log: registration is a no-op when the optional tools service is unavailable', () => {
  const ctx = {
    inject() {
      // The optional service never appears; Cordis leaves the plugin active.
    },
  };

  assert.doesNotThrow(() => registerSerialLogTool(ctx, {
    catalog: { list: async () => PORTS },
    service: createService(new FakeSession()),
  }));
});
