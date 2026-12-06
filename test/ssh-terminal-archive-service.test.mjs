import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';

class FakeTerminalSession {
  constructor(options) {
    this.id = options.id;
    this.host = options.host;
    this.user = options.user;
    this.port = options.port;
    this.transport = 'ssh';
    this.terminal = true;
    this.closed = false;
  }

  async open() {}

  async close() {
    this.closed = true;
  }

  getInfo() {
    return {
      id: this.id,
      transport: 'ssh',
      terminal: true,
      host: this.host,
      user: this.user,
      port: this.port,
      label: `${this.user}@${this.host}`,
      state: 'connected',
      cols: 100,
      rows: 30,
    };
  }

  getTranscriptLines() {
    return ['prompt$ echo archived', 'archived'];
  }

  async getScreenSnapshot() {
    return { cols: 100, rows: 30, lines: ['prompt$ echo archived', 'archived'], title: '' };
  }

  async getSerializedScreen() {
    return 'serialized';
  }
}

test('SerialLogService: closing a terminal records its transcript for History', async () => {
  const records = [];
  const service = new SerialLogService({
    createSshTerminalSession: options => new FakeTerminalSession(options),
    sshIdFactory: () => 'ssh-1',
    sshArchiveStore: {
      async record(value) {
        records.push(value);
        return value;
      },
      async get() {
        return records.at(-1) ?? null;
      },
    },
  });

  const session = await service.openSshTerminal({
    host: 'example.com',
    user: 'dev',
    origin: 'ai',
  });
  assert.equal(session.id, 'ssh-1');
  assert.equal(await service.close('ssh-1'), true);
  assert.equal(session.closed, true);
  assert.equal(records.length, 1);
  assert.equal(records[0].sessionId, 'ssh-1');
  assert.equal(records[0].origin, 'ai');
  assert.deepEqual(records[0].lines, ['prompt$ echo archived', 'archived']);
  assert.equal(records[0].ansi, 'serialized');
  assert.equal(await service.getSshTerminalArchive('ssh-1'), records[0]);
});
