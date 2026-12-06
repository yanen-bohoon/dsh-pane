import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSerialFlashTool, registerSerialFlashTool } from '../host/flash-tool.js';
import { createSerialLogTool } from '../host/agent-tool.js';
import { SerialLogService } from '../host/serial-service.js';

const FIRMWARE = Buffer.from('firmware-image');
const FIRMWARE_SHA = createHash('sha256').update(FIRMWARE).digest('hex');

function createFileSystem(files = { 'C:\\firmware.bin': FIRMWARE }) {
  return {
    async stat(path) {
      if (!(path in files)) {
        const error = new Error('file not found');
        error.code = 'ENOENT';
        throw error;
      }
      return {
        isFile: () => true,
        size: files[path].byteLength,
      };
    },
    async readFile(path) {
      if (!(path in files)) {
        const error = new Error('file not found');
        error.code = 'ENOENT';
        throw error;
      }
      return files[path];
    },
  };
}

function createProcessRunner() {
  const calls = [];
  const queue = [];
  const runner = async (command, args, options) => {
    calls.push({ command, args, options });
    if (queue.length === 0) return { exitCode: 0, stdout: '', stderr: '' };
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { runner, calls, queue };
}

function createService() {
  const events = [];
  const approvalCalls = [];
  let active = true;
  let suspended = false;
  const session = {
    getInfo: () => ({ id: 'session-1', path: 'COM7', baudRate: 115200 }),
  };
  const service = {
    getActiveSession: () => (active ? session : null),
    isSuspended: () => suspended,
    async close(id) {
      events.push(`close:${id}`);
      active = false;
      return true;
    },
    // Pre-window annotations (plan, esptool missing) still go through here.
    appendWorkflowEvent(text, kind) {
      events.push(`workflow:${kind}:${text}`);
    },
    // The suspend/resume protocol itself is covered by serial-service.test.mjs.
    // This fake only proves the tool does its work inside the window.
    async withFlashSuspended(_label, work) {
      events.push('suspend');
      suspended = true;
      try {
        return await work({
          output: (text) => events.push(`flash-output:${text}`),
          event: (text, kind) => events.push(`workflow:${kind}:${text}`),
          markDeviceLost: (reason) => events.push(`device-lost:${reason}`),
        });
      } finally {
        suspended = false;
        active = true;
        events.push('resume');
      }
    },
    // The new no-approval flash path must never call this.
    async requestApproval(request) {
      approvalCalls.push(request);
      throw new Error('approval must not be requested');
    },
  };
  return { events, approvalCalls, service, session };
}

function createTool(overrides = {}) {
  const process = createProcessRunner();
  const service = createService();
  const tool = createSerialFlashTool({
    service: service.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
    ...overrides,
  });
  return { tool, process, service };
}

test('serial_flash plan: hashes firmware, returns preview, and does not run a process', async () => {
  const { tool, process, service } = createTool();

  const result = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
    expectedChip: 'esp32s3',
  }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'plan');
  assert.equal(result.firmwarePath, 'C:\\firmware.bin');
  assert.equal(result.size, FIRMWARE.length);
  assert.equal(result.sha256, FIRMWARE_SHA);
  assert.deepEqual(result.firmware, {
    path: 'C:\\firmware.bin',
    size: FIRMWARE.length,
    sha256: FIRMWARE_SHA,
  });
  assert.equal(result.port, 'COM7');
  assert.equal(result.chip, 'esp32s3');
  assert.equal(result.offset, '0x10000');
  assert.match(result.commandPreview, /^python -m esptool --chip esp32s3 --port COM7 --baud 115200 write_flash 0x10000 C:\\firmware\.bin$/);
  assert.equal(process.calls.length, 0);
  assert.equal(service.approvalCalls.length, 0);
  assert.equal(service.events.length, 0);
});

test('serial_flash plan: uses the active session port and rejects missing/empty firmware and offsets', async () => {
  const { tool } = createTool();

  const activePort = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});
  assert.equal(activePort.ok, true);
  assert.equal(activePort.port, 'COM7');

  const missingOffset = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    portPath: 'COM7',
  }, {});
  assert.equal(missingOffset.ok, false);
  assert.equal(missingOffset.error.code, 'flash/invalid-plan');

  const invalidOffset = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: 'not-an-offset',
    portPath: 'COM7',
  }, {});
  assert.equal(invalidOffset.ok, false);
  assert.equal(invalidOffset.error.code, 'flash/invalid-plan');

  const missingFile = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\missing.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, {});
  assert.equal(missingFile.ok, false);
  assert.equal(missingFile.error.code, 'flash/firmware-missing');
});

test('serial_flash probe: returns parsed chip information and runs only while suspended', async () => {
  const { tool, process, service } = createTool();
  process.queue.push({
    exitCode: 0,
    stdout: 'Chip is ESP32-S3 (revision v0.2)\nMAC: aa:bb:cc:dd:ee:ff\nFlash size: 8MB',
    stderr: '',
  });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'probe');
  assert.equal(result.chip, 'ESP32-S3');
  assert.equal(result.mac, 'aa:bb:cc:dd:ee:ff');
  assert.equal(result.flashSize, '8MB');
  assert.deepEqual(process.calls[0].args, ['-m', 'esptool', '--port', 'COM7', 'chip_id']);
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
  assert.equal(service.approvalCalls.length, 0);
});

test('serial_flash probe: refuses to run without an active Host session', async () => {
  const { tool, process } = createTool({ service: { getActiveSession: () => null } });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/not-found');
  assert.equal(process.calls.length, 0);
});

test('serial_flash probe: timeout with parsed chip is a partial success; empty timeout is still timeout', async () => {
  const { tool, process } = createTool();
  process.queue.push({
    exitCode: null,
    stdout: 'Chip is ESP32-S3 (revision v0.2)\nMAC: aa:bb:cc:dd:ee:ff\n',
    stderr: '',
    timedOut: true,
  });

  const partial = await tool.execute({ action: 'probe', portPath: 'COM7' }, {});
  assert.equal(partial.ok, true);
  assert.equal(partial.chip, 'ESP32-S3');
  assert.equal(partial.partial, true);
  assert.equal(partial.timedOut, true);

  process.queue.push({ exitCode: null, stdout: '', stderr: '', timedOut: true });
  const timedOut = await tool.execute({ action: 'probe', portPath: 'COM7' }, {});
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error.code, 'flash/timeout');
});

test('serial_flash probe: reports esptool missing when the resolver has no tool', async () => {
  const { tool } = createTool({ resolveEsptool: async () => null });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/esptool-missing');
});

test('serial_flash flash: executes directly without approval, closes/suspends the active session, then resumes', async () => {
  const { tool, process, service } = createTool();
  process.queue.push({ exitCode: 0, stdout: 'wrote 12 bytes', stderr: '' });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
    verify: true,
  }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'flash');
  assert.equal(result.exitCode, 0);
  assert.equal(result.verification, 'passed');
  assert.equal(service.approvalCalls.length, 0);
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
  assert.ok(service.events.some((event) => event.startsWith('workflow:plan:')));
  assert.ok(service.events.some((event) => event.startsWith('workflow:success:')));
  const writeCall = process.calls.at(-1);
  assert.deepEqual(writeCall.args, [
    '-m', 'esptool',
    '--chip', 'esp32',
    '--port', 'COM7',
    '--baud', '115200',
    'write_flash',
    '0x10000',
    'C:\\firmware.bin',
  ]);
});

test('serial_flash flash: refuses without an active Host session and never opens a port', async () => {
  const { tool, process } = createTool({ service: { getActiveSession: () => null } });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/not-found');
  assert.equal(process.calls.length, 0);
});

test('serial_flash erase: executes directly without approval and never invokes write_flash', async () => {
  const { tool, process, service } = createTool();
  process.queue.push({ exitCode: 0, stdout: 'erased', stderr: '' });

  const result = await tool.execute({ action: 'erase', portPath: 'COM7' }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'erase');
  assert.deepEqual(process.calls[0].args, [
    '-m', 'esptool',
    '--chip', 'esp32',
    '--port', 'COM7',
    '--baud', '115200',
    'erase_flash',
  ]);
  assert.equal(process.calls.some((call) => call.args.includes('write_flash')), false);
  assert.equal(service.approvalCalls.length, 0);
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
});

test('serial_flash flash with expectedChip: probe and write both run in the suspended window', async () => {
  const { service: serviceBundle, events } = createService();
  const callsWhileSuspended = [];
  const calls = [];
  const processRunner = async (command, args) => {
    callsWhileSuspended.push(serviceBundle.isSuspended());
    calls.push(args);
    if (args.includes('chip_id')) {
      return { exitCode: 0, stdout: 'Chip is ESP32-S3', stderr: '' };
    }
    return { exitCode: 0, stdout: 'wrote firmware', stderr: '' };
  };
  const tool = createSerialFlashTool({
    service: serviceBundle,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    expectedChip: 'esp32s3',
  }, {});

  assert.equal(result.ok, true);
  assert.deepEqual(callsWhileSuspended, [true, true]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].includes('chip_id'), true);
  assert.equal(calls[1].includes('write_flash'), true);
  assert.ok(events.includes('suspend'));
  assert.ok(events.includes('resume'));
});

test('serial_flash flash: expected chip mismatch aborts the write and resumes', async () => {
  const { tool, process, service } = createTool();
  process.queue.push({ exitCode: 0, stdout: 'Chip is ESP32-S3 (revision v0.2)', stderr: '' });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
    expectedChip: 'esp32c3',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/chip-mismatch');
  assert.equal(process.calls.length, 1);
  assert.equal(process.calls[0].args.includes('write_flash'), false);
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
});

test('serial_flash flash expectedChip: a partial probe still allows the write', async () => {
  const { service: serviceBundle } = createService();
  const processRunner = async (_command, args) => {
    if (args.includes('chip_id')) {
      return { exitCode: null, stdout: 'Chip is ESP32-S3', stderr: '', timedOut: true };
    }
    return { exitCode: 0, stdout: 'wrote firmware', stderr: '' };
  };
  const tool = createSerialFlashTool({
    service: serviceBundle,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    expectedChip: 'esp32s3',
  }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'flash');
});

test('serial_flash: truncates process output to a bounded tail', async () => {
  const { tool, process } = createTool();
  process.queue.push({
    exitCode: 0,
    stdout: `${'start'.repeat(5000)}TAIL-MARKER`,
    stderr: 'ERR-TAIL',
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, {});

  assert.equal(result.ok, true);
  assert.ok(result.stdout.length <= 8 * 1024);
  assert.match(result.stdout, /TAIL-MARKER$/);
  assert.equal(result.stderr, 'ERR-TAIL');
  assert.equal(result.outputTruncated, true);
});

test('serial_flash: maps timeout and process failures to distinct error codes', async () => {
  const { tool, process } = createTool();
  process.queue.push({ exitCode: null, stdout: 'partial', stderr: '', timedOut: true });

  const timedOut = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, {});
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error.code, 'flash/timeout');

  const missingTool = createTool({ processRunner: async () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); } }).tool;
  const missing = await missingTool.execute({ action: 'probe', portPath: 'COM7' }, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'flash/esptool-missing');

  const busyProcess = createProcessRunner();
  busyProcess.queue.push({ exitCode: 1, stdout: '', stderr: 'Opening COM7: Access denied' });
  const busyService = createService();
  const busyTool = createSerialFlashTool({
    service: busyService.service,
    processRunner: busyProcess.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });
  const busy = await busyTool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, {});
  assert.equal(busy.ok, false);
  assert.equal(busy.error.code, 'flash/port-busy');
});

test('serial_flash: flash output and AI timeline share the serial buffer visible to serial_log', async () => {
  class SessionTransport {
    constructor() {
      this.dataListener = null;
      this.closeListener = null;
      this.opened = false;
      this.closed = false;
    }

    async open() {
      this.opened = true;
    }

    async close() {
      this.closed = true;
    }

    onData(listener) {
      this.dataListener = listener;
      return () => {
        this.dataListener = null;
      };
    }

    onError() {
      return () => {};
    }

    onClose(listener) {
      this.closeListener = listener;
      return () => {
        this.closeListener = null;
      };
    }

    async setSignals() {}
  }

  const transports = [];
  const service = new SerialLogService({
    transportFactory: () => {
      const transport = new SessionTransport();
      transports.push(transport);
      return transport;
    },
  });
  const session = await service.open({ path: 'COM7', baudRate: 115200 });
  const processRunner = async (_command, _args, options) => {
    options.onStdout('Flashing...\n');
    options.onStderr('warning\n');
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  const tool = createSerialFlashTool({
    service,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});

  assert.equal(result.ok, true);
  const snapshot = session.getSnapshot();
  assert.ok(snapshot.lines.some((line) => line.source === 'flash' && line.text === 'Flashing...'));
  assert.ok(snapshot.lines.some((line) => line.source === 'flash' && line.text === 'warning'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'plan'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'start'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'success'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'resume'));
  assert.equal(session.getState(), 'connected');
  assert.equal(transports.length, 2, 'suspend must close and resume must reopen the same session');

  const serialLog = createSerialLogTool({
    service,
    catalog: { list: async () => [{ path: 'COM7', name: 'COM7', stableId: null, vendorId: null, productId: null, kind: 'bridge', chip: 'CP210x' }] },
  });
  const tail = await serialLog.execute({ action: 'tail', limit: 50 }, {});
  assert.equal(tail.ok, true);
  assert.ok(tail.lines.some((line) => line.text === 'Flashing...' && line.source === 'flash'));
  assert.ok(tail.lines.some((line) => line.source === 'agent'));
});

test('serial_flash probe: output and workflow events are visible in the shared serial buffer', async () => {
  class ProbeTransport {
    constructor() {
      this.closeListener = null;
    }

    async open() {}

    async close() {}

    onData() {
      return () => {};
    }

    onError() {
      return () => {};
    }

    onClose(listener) {
      this.closeListener = listener;
      return () => {
        this.closeListener = null;
      };
    }

    async setSignals() {}
  }

  const service = new SerialLogService({ transportFactory: () => new ProbeTransport() });
  const session = await service.open({ path: 'COM7', baudRate: 115200 });
  const processRunner = async (_command, _args, options) => {
    options.onStdout('Chip is ESP32-S3\nMAC: aa:bb:cc:dd:ee:ff\n');
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  const tool = createSerialFlashTool({
    service,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({ action: 'probe' }, {});

  assert.equal(result.ok, true);
  assert.equal(result.chip, 'ESP32-S3');
  const snapshot = session.getSnapshot();
  assert.ok(snapshot.lines.some((line) => line.source === 'flash' && line.text.includes('Chip is ESP32-S3')));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'plan'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'start'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'success'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'resume'));
  assert.equal(session.getState(), 'connected');

  const serialLog = createSerialLogTool({ service, catalog: { list: async () => [] } });
  const tail = await serialLog.execute({ action: 'tail', limit: 50 }, {});
  assert.ok(tail.lines.some((line) => line.source === 'flash' && line.text.includes('Chip is ESP32-S3')));
  assert.ok(tail.lines.some((line) => line.source === 'agent' && line.kind === 'success'));
});

test('serial_flash: registration uses the optional tools service without throwing when absent', () => {
  let registered = null;
  let effectLabel = null;
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['tools']);
      callback({
        effect(callbackFn, label) {
          effectLabel = label;
          return callbackFn();
        },
        tools: {
          register(tool) {
            registered = tool;
            return () => {};
          },
        },
      });
    },
  };

  registerSerialFlashTool(ctx, { service: createService().service });
  assert.equal(registered.name, 'serial_flash');
  assert.equal(effectLabel, 'serial-log: flash tool');
  assert.doesNotThrow(() => registerSerialFlashTool({ inject() {} }, {}));
  assert.doesNotThrow(() => registerSerialFlashTool({}, {}));
});
