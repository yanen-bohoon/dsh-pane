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

function createApproval(outcome = 'allowed-once') {
  const requests = [];
  return {
    requests,
    service: {
      async request(request) {
        requests.push(request);
        return typeof outcome === 'function' ? outcome(request) : outcome;
      },
    },
  };
}

function createService() {
  const events = [];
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
    async suspendForFlash() {
      events.push('suspend');
      suspended = true;
      return session;
    },
    appendFlashOutput(text) {
      events.push(`flash-output:${text}`);
    },
    appendWorkflowEvent(text, kind) {
      events.push(`workflow:${kind}:${text}`);
    },
    async resumeAfterFlash() {
      events.push('resume');
      suspended = false;
      active = true;
      return session;
    },
  };
  return { events, service };
}

function createTool(overrides = {}) {
  const process = createProcessRunner();
  const approval = createApproval();
  const service = createService();
  const tool = createSerialFlashTool({
    service: service.service,
    approval: approval.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
    ...overrides,
  });
  return { tool, process, approval, service };
}

const EXEC = {
  agent: { id: 'agent-1' },
  callId: 'call-1',
  signal: new AbortController().signal,
};

test('serial_flash plan: hashes firmware, returns preview, and does not run a process', async () => {
  const { tool, process, approval, service } = createTool();

  const result = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
    expectedChip: 'esp32s3',
  }, EXEC);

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
  assert.match(result.commandPreview, /^python -m esptool --chip esp32s3 --port COM7 --baud 115200 write_flash --verify 0x10000 C:\\firmware\.bin$/);
  assert.equal(process.calls.length, 0);
  assert.equal(approval.requests.length, 0);
  assert.equal(service.events.length, 0);
});

test('serial_flash plan: uses the active session port and rejects missing/empty firmware and offsets', async () => {
  const { tool } = createTool();

  const activePort = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, EXEC);
  assert.equal(activePort.ok, true);
  assert.equal(activePort.port, 'COM7');

  const missingOffset = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    portPath: 'COM7',
  }, EXEC);
  assert.equal(missingOffset.ok, false);
  assert.equal(missingOffset.error.code, 'flash/invalid-plan');

  const invalidOffset = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: 'not-an-offset',
    portPath: 'COM7',
  }, EXEC);
  assert.equal(invalidOffset.ok, false);
  assert.equal(invalidOffset.error.code, 'flash/invalid-plan');

  const missingFile = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\missing.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, EXEC);
  assert.equal(missingFile.ok, false);
  assert.equal(missingFile.error.code, 'flash/firmware-missing');

  const empty = await tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\empty.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, EXEC);
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, 'flash/firmware-missing');
});

test('serial_flash probe: returns parsed chip information and passes process arguments as an array', async () => {
  const { tool, process, approval, service } = createTool();
  process.queue.push({
    exitCode: 0,
    stdout: 'Chip is ESP32-S3 (revision v0.2)\nMAC: aa:bb:cc:dd:ee:ff\nFlash size: 8MB',
    stderr: '',
  });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);

  assert.equal(result.ok, true);
  assert.equal(result.action, 'probe');
  assert.equal(result.chip, 'ESP32-S3');
  assert.equal(result.mac, 'aa:bb:cc:dd:ee:ff');
  assert.equal(result.flashSize, '8MB');
  assert.equal(result.exitCode, 0);
  assert.deepEqual(process.calls[0].args, ['-m', 'esptool', '--port', 'COM7', 'chip_id']);
  assert.equal(approval.requests.length, 0);
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
  assert.ok(service.events.some((event) => event.startsWith('workflow:plan:')));
  assert.ok(service.events.some((event) => event.startsWith('workflow:success:')));
  assert.ok(service.events.some((event) => event.startsWith('workflow:resume:')));
});

test('serial_flash probe: refuses to run without an active Host session', async () => {
  const { tool, process } = createTool({ service: { getActiveSession: () => null } });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/not-found');
  assert.equal(process.calls.length, 0);
});

test('serial_flash probe: esptool runs only while the active session is suspended', async () => {
  const { service: serviceBundle, events } = createService();
  const callsWhileSuspended = [];
  const processRunner = async () => {
    callsWhileSuspended.push(serviceBundle.isSuspended());
    return {
      exitCode: 0,
      stdout: 'Chip is ESP32-S3',
      stderr: '',
    };
  };
  const tool = createSerialFlashTool({
    service: serviceBundle,
    approval: createApproval().service,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);

  assert.equal(result.ok, true);
  assert.deepEqual(callsWhileSuspended, [true]);
  assert.ok(events.includes('suspend'));
  assert.ok(events.includes('resume'));
});

test('serial_flash probe: accepts parsed chip output from a timed-out process as partial success', async () => {
  const { tool, process } = createTool();
  process.queue.push({
    exitCode: null,
    stdout: 'Chip is ESP32-S3 (revision v0.2)\nMAC: aa:bb:cc:dd:ee:ff\n',
    stderr: '',
    timedOut: true,
  });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);

  assert.equal(result.ok, true);
  assert.equal(result.chip, 'ESP32-S3');
  assert.equal(result.partial, true);
  assert.equal(result.timedOut, true);
});

test('serial_flash probe: a timeout without chip information remains flash/timeout', async () => {
  const { tool, process } = createTool();
  process.queue.push({ exitCode: null, stdout: '', stderr: '', timedOut: true });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/timeout');
});

test('serial_flash flash expectedChip: a partial probe still allows the approved write', async () => {
  const { service } = createService();
  const processRunner = async (_command, args) => {
    if (args.includes('chip_id')) {
      return { exitCode: null, stdout: 'Chip is ESP32-S3', stderr: '', timedOut: true };
    }
    return { exitCode: 0, stdout: 'wrote firmware', stderr: '' };
  };
  const tool = createSerialFlashTool({
    service,
    approval: createApproval('allowed-once').service,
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
  }, EXEC);

  assert.equal(result.ok, true);
  assert.equal(result.action, 'flash');
});

test('serial_flash probe: reports esptool missing when the resolver has no tool', async () => {
  const { tool } = createTool({ resolveEsptool: async () => null });

  const result = await tool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/esptool-missing');
});

test('serial_flash flash: panel service approval is preferred over DSH approval and needs no exec agent', async () => {
  const bundle = createService();
  const approvalRequests = [];
  bundle.service.requestApproval = async (request) => {
    approvalRequests.push(request);
    return 'allowed-once';
  };
  const process = createProcessRunner();
  process.queue.push({ exitCode: 0, stdout: 'wrote firmware', stderr: '' });
  const tool = createSerialFlashTool({
    service: bundle.service,
    approval: null,
    processRunner: process.runner,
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
  assert.equal(approvalRequests.length, 1);
  assert.equal(approvalRequests[0].sessionId, 'session-1');
  assert.match(approvalRequests[0].reason, /firmware\.bin/);
  assert.ok(bundle.events.includes('suspend'));
});

test('serial_flash flash: panel rejection and timeout never execute or suspend', async () => {
  for (const [outcome, code] of [
    ['rejected', 'flash/approval-rejected'],
    ['timeout', 'flash/approval-timeout'],
  ]) {
    const bundle = createService();
    bundle.service.requestApproval = async () => outcome;
    const process = createProcessRunner();
    const tool = createSerialFlashTool({
      service: bundle.service,
      approval: null,
      processRunner: process.runner,
      fileSystem: createFileSystem(),
      resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
      now: () => 1000,
    });

    const result = await tool.execute({
      action: 'flash',
      firmwarePath: 'C:\\firmware.bin',
      offset: '0x10000',
    }, {});

    assert.equal(result.ok, false, outcome);
    assert.equal(result.error.code, code, outcome);
    assert.equal(process.calls.length, 0, outcome);
    assert.equal(bundle.events.includes('suspend'), false, outcome);
  }
});

test('serial_flash flash: rejected, cancelled, and unavailable approvals never execute or close the session', async () => {
  for (const [outcome, code] of [
    ['rejected', 'flash/approval-rejected'],
    ['cancelled', 'flash/approval-cancelled'],
    ['unavailable', 'flash/approval-unavailable'],
  ]) {
    const approval = createApproval(outcome);
    const service = createService();
    const process = createProcessRunner();
    const tool = createSerialFlashTool({
      service: service.service,
      approval: approval.service,
      processRunner: process.runner,
      fileSystem: createFileSystem(),
      resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
      now: () => 1000,
    });

    const result = await tool.execute({
      action: 'flash',
      firmwarePath: 'C:\\firmware.bin',
      offset: '0x10000',
      portPath: 'COM7',
    }, EXEC);

    assert.equal(result.ok, false, outcome);
    assert.equal(result.error.code, code, outcome);
    assert.equal(process.calls.length, 0, outcome);
    assert.equal(service.events.some((event) => event === 'suspend'), false, outcome);
    assert.equal(service.events.some((event) => event.startsWith('close:')), false, outcome);
    assert.equal(approval.requests.length, 1, outcome);
  }
});

test('serial_flash flash: allowed-once closes the session before running write_flash and reports verification', async () => {
  const approval = createApproval('allowed-once');
  const service = createService();
  const process = createProcessRunner();
  process.queue.push({ exitCode: 0, stdout: 'wrote 12 bytes', stderr: '' });
  const tool = createSerialFlashTool({
    service: service.service,
    approval: approval.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
    verify: true,
  }, EXEC);

  assert.equal(result.ok, true);
  assert.equal(result.action, 'flash');
  assert.equal(result.exitCode, 0);
  assert.equal(result.verification, 'passed');
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
  assert.match(service.events.at(-1), /^workflow:resume:/);
  assert.ok(service.events.some((event) => event.startsWith('workflow:plan:')));
  assert.ok(service.events.some((event) => event.startsWith('workflow:success:')));
  assert.ok(service.events.some((event) => event.includes('wrote 12 bytes')));
  const writeCall = process.calls.at(-1);
  assert.deepEqual(writeCall.args, [
    '-m', 'esptool',
    '--chip', 'esp32',
    '--port', 'COM7',
    '--baud', '115200',
    'write_flash',
    '--verify',
    '0x10000',
    'C:\\firmware.bin',
  ]);
  assert.equal(approval.requests.length, 1);
  assert.match(approval.requests[0].reason, /SHA-256/);
  assert.match(approval.requests[0].reason, /0x10000/);
});

test('serial_flash erase: requires its own approval and never invokes write_flash', async () => {
  const approval = createApproval('allowed-once');
  const process = createProcessRunner();
  process.queue.push({ exitCode: 0, stdout: 'erased', stderr: '' });
  const service = createService();
  const tool = createSerialFlashTool({
    service: service.service,
    approval: approval.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({ action: 'erase', portPath: 'COM7' }, EXEC);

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
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
  assert.match(service.events.at(-1), /^workflow:resume:/);
  assert.equal(approval.requests.length, 1);
  assert.doesNotMatch(approval.requests[0].reason, /firmware/i);
});

test('serial_flash flash with expectedChip: probe and write both run only while suspended', async () => {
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
  const approval = createApproval('allowed-once');
  const tool = createSerialFlashTool({
    service: serviceBundle,
    approval: approval.service,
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
  }, EXEC);

  assert.equal(result.ok, true);
  assert.deepEqual(callsWhileSuspended, [true, true]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].includes('chip_id'), true);
  assert.equal(calls[1].includes('write_flash'), true);
  assert.equal(approval.requests.length, 1);
  assert.ok(events.includes('suspend'));
  assert.ok(events.includes('resume'));
});

test('serial_flash flash: detects expected-chip mismatch after approval while suspended, then resumes', async () => {
  const approval = createApproval('allowed-once');
  const process = createProcessRunner();
  process.queue.push({ exitCode: 0, stdout: 'Chip is ESP32-S3 (revision v0.2)', stderr: '' });
  const service = createService();
  const tool = createSerialFlashTool({
    service: service.service,
    approval: approval.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
    expectedChip: 'esp32c3',
  }, EXEC);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/chip-mismatch');
  assert.equal(approval.requests.length, 1);
  assert.equal(process.calls.length, 1);
  assert.equal(process.calls[0].args.includes('write_flash'), false);
  assert.ok(service.events.includes('suspend'));
  assert.ok(service.events.includes('resume'));
});

test('serial_flash: truncates process output to a bounded tail', async () => {
  const approval = createApproval('allowed-once');
  const process = createProcessRunner();
  process.queue.push({
    exitCode: 0,
    stdout: `${'start'.repeat(5000)}TAIL-MARKER`,
    stderr: 'ERR-TAIL',
  });
  const tool = createSerialFlashTool({
    service: createService().service,
    approval: approval.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, EXEC);

  assert.equal(result.ok, true);
  assert.ok(result.stdout.length <= 8 * 1024);
  assert.match(result.stdout, /TAIL-MARKER$/);
  assert.equal(result.stderr, 'ERR-TAIL');
  assert.equal(result.outputTruncated, true);
});

test('serial_flash: maps timeout and process failures to distinct error codes', async () => {
  const approval = createApproval('allowed-once');
  const process = createProcessRunner();
  process.queue.push({ exitCode: null, stdout: 'partial', stderr: '', timedOut: true });
  const tool = createSerialFlashTool({
    service: createService().service,
    approval: approval.service,
    processRunner: process.runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const timedOut = await tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    portPath: 'COM7',
  }, EXEC);
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error.code, 'flash/timeout');

  const missingTool = createTool({ processRunner: async () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); } }).tool;
  const missing = await missingTool.execute({ action: 'probe', portPath: 'COM7' }, EXEC);
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'flash/esptool-missing');

  const busyProcess = createProcessRunner();
  busyProcess.queue.push({ exitCode: 1, stdout: '', stderr: 'Opening COM7: Access denied' });
  const busyTool = createSerialFlashTool({
    service: createService().service,
    approval: createApproval('allowed-once').service,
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
  }, EXEC);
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
  const approval = createApproval('allowed-once');
  const processRunner = async (_command, _args, options) => {
    options.onStdout('Flashing...\n');
    options.onStderr('warning\n');
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  const tool = createSerialFlashTool({
    service,
    approval: approval.service,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const pendingExecution = tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, EXEC);
  let pendingApproval = null;
  for (let attempt = 0; attempt < 100 && pendingApproval === null; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    pendingApproval = session.getPendingApproval();
  }
  assert.ok(pendingApproval, 'panel pending approval must be published before execution');
  assert.equal(service.resolveApproval(pendingApproval.token, 'allow-once'), true);
  const result = await pendingExecution;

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
    approval: createApproval().service,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await tool.execute({ action: 'probe' }, EXEC);

  assert.equal(result.ok, true);
  assert.equal(result.chip, 'ESP32-S3');
  const snapshot = session.getSnapshot();
  assert.ok(snapshot.lines.some((line) => line.source === 'flash' && line.text.includes('Chip is ESP32-S3')));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'plan'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'start'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'success'));
  assert.ok(snapshot.lines.some((line) => line.source === 'agent' && line.kind === 'resume'));
  assert.equal(session.getState(), 'connected');

  const serialLog = createSerialLogTool({
    service,
    catalog: { list: async () => [] },
  });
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

  registerSerialFlashTool(ctx, {
    service: createService().service,
    approval: createApproval().service,
    processRunner: createProcessRunner().runner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  assert.equal(registered.name, 'serial_flash');
  assert.equal(effectLabel, 'serial-log: flash tool');

  assert.doesNotThrow(() => registerSerialFlashTool({ inject() {} }, {}));
  assert.doesNotThrow(() => registerSerialFlashTool({}, {}));
});
