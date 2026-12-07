import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ssh2PtyTransport, SshPtyError, DEFAULT_TERM, expandHomePath } from '../host/ssh-pty.js';
import { FakeSsh2Client } from './ssh-terminal-harness.mjs';

test('Ssh2PtyTransport: defaults to 120x30 and opens a real shell channel with term/cols/rows', async () => {
  const client = new FakeSsh2Client();
  const transport = new Ssh2PtyTransport({
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    password: 'secret',
    clientFactory: () => client,
  });

  assert.equal(transport.cols, 120);
  assert.equal(transport.rows, 30);
  assert.equal(transport.term, DEFAULT_TERM);

  await transport.open();
  assert.equal(client.connectConfig.host, 'buildbox.example');
  assert.equal(client.connectConfig.username, 'dev');
  assert.equal(client.connectConfig.port, 2222);
  assert.equal(client.connectConfig.password, 'secret');
  assert.deepEqual(client.shellOptions, { term: DEFAULT_TERM, cols: 120, rows: 30 });
  assert.equal(client.connectConfig.readyTimeout, 10000);

  await transport.close();
  assert.equal(client.channel.ended, true);
  assert.equal(client.ended, true);
});

test('Ssh2PtyTransport: raw stdout and stderr arrive as Buffers and write/resize reach the channel', async () => {
  const client = new FakeSsh2Client();
  const transport = new Ssh2PtyTransport({
    host: 'h',
    user: 'u',
    cols: 100,
    rows: 40,
    clientFactory: () => client,
  });
  await transport.open();
  const chunks = [];
  const exits = [];
  transport.onData((chunk) => chunks.push(chunk));
  transport.onExit((event) => exits.push(event));

  client.channel.emit('data', Buffer.from('prompt$ ', 'utf8'));
  client.channel.stderr.emit('data', Buffer.from('warning\n', 'utf8'));
  assert.deepEqual(chunks.map((chunk) => chunk.toString('utf8')), ['prompt$ ', 'warning\n']);
  assert.ok(chunks.every(Buffer.isBuffer));

  assert.deepEqual(await transport.write('in\t'), { bytesWritten: 3 });
  assert.equal(client.channel.writes[0].toString('utf8'), 'in\t');

  transport.resize(132, 43);
  assert.deepEqual(client.channel.window, { rows: 43, cols: 132, height: 0, width: 0 });
  assert.equal(transport.cols, 132);
  assert.equal(transport.rows, 43);

  client.channel.emit('close', 0, null);
  assert.equal(exits.length, 1);
  assert.equal(exits[0].code, 0);
  await transport.close();
});

test('Ssh2PtyTransport: identity files are read locally and never put in argv', async () => {
  const client = new FakeSsh2Client();
  const reads = [];
  const transport = new Ssh2PtyTransport({
    host: 'h',
    user: 'u',
    identityFile: 'C:\\keys\\id_ed25519',
    clientFactory: () => client,
    readFile: async (path) => {
      reads.push(path);
      return Buffer.from('PRIVATE KEY');
    },
  });
  await transport.open();

  assert.deepEqual(reads, ['C:\\keys\\id_ed25519']);
  assert.equal(client.connectConfig.privateKey.toString('utf8'), 'PRIVATE KEY');
  assert.equal(Object.prototype.hasOwnProperty.call(client.connectConfig, 'password'), false);
  await transport.close();
});

test('Ssh2PtyTransport: the ~ shorthand from the login form expands before reading the key', async () => {
  const client = new FakeSsh2Client();
  const reads = [];
  const transport = new Ssh2PtyTransport({
    host: 'h',
    user: 'u',
    identityFile: '~/.ssh/id_ed25519',
    clientFactory: () => client,
    readFile: async (path) => {
      reads.push(path);
      return Buffer.from('PRIVATE KEY');
    },
  });
  assert.match(expandHomePath('~/.ssh/id_ed25519'), /[\\/]\.ssh[\\/]id_ed25519$/);
  await transport.open();
  assert.equal(reads[0].includes('~'), false);
  assert.match(reads[0], /[\\/]\.ssh[\\/]id_ed25519$/);
  await transport.close();
});

test('Ssh2PtyTransport: connect and shell failures use stable codes and clean up', async () => {
  const failingClient = new FakeSsh2Client({ shellError: new Error('pty refused') });
  const shellTransport = new Ssh2PtyTransport({
    host: 'h',
    user: 'u',
    clientFactory: () => failingClient,
  });
  await assert.rejects(shellTransport.open(), (error) => {
    assert.ok(error instanceof SshPtyError);
    assert.equal(error.code, 'ssh/shell-failed');
    assert.match(error.message, /pty refused/);
    return true;
  });

  const transport = new Ssh2PtyTransport({
    host: 'h',
    user: 'u',
    clientFactory: () => {
      throw new Error('no client');
    },
  });
  await assert.rejects(transport.open(), (error) => {
    assert.equal(error.code, 'ssh/connection-failed');
    return true;
  });
});

test('Ssh2PtyTransport: a late authentication error during teardown is contained', async () => {
  const client = new FakeSsh2Client();
  client.connect = () => {
    queueMicrotask(() => {
      const error = Object.assign(new Error('All configured authentication methods failed'), {
        level: 'client-authentication',
      });
      client.emit('error', error);
      // Simulate a second late EventEmitter error after the open promise has
      // already rejected and cleanup has run.
      queueMicrotask(() => client.emit('error', error));
    });
  };
  const transport = new Ssh2PtyTransport({
    host: 'reject.example',
    user: 'dev',
    password: 'wrong',
    clientFactory: () => client,
  });
  await assert.rejects(transport.open(), (error) => error.code === 'ssh/auth-failed');
  await new Promise((resolve) => setTimeout(resolve, 20));
});
