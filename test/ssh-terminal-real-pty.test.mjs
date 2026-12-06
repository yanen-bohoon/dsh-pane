import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import ssh2 from 'ssh2';
import { Ssh2PtyTransport } from '../host/ssh-pty.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';

const { Server } = ssh2;

/**
 * A real loopback SSH server (no mock of the SSH protocol or PTY). The remote
 * shell prints a prompt, echoes input, and answers `in<Tab>` with `init` so the
 * default pure-JS transport is exercised end to end.
 */
function startLoopbackSshServer() {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const seenInputs = [];
  const server = new Server({ hostKeys: [privateKey] }, (client) => {
    client.on('authentication', (ctx) => {
      if (ctx.method === 'password' && ctx.username === 'test' && ctx.password === 'secret') ctx.accept();
      else ctx.reject();
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('pty', (acceptPty) => {
          if (typeof acceptPty === 'function') acceptPty();
        });
        session.on('shell', (acceptShell) => {
          const stream = acceptShell();
          stream.write('dev@test:~$ ');
          stream.on('data', (data) => {
            const text = data.toString('utf8');
            seenInputs.push(text);
            if (text.includes('\t')) stream.write('init\r\ndev@test:~$ ');
            else stream.write(text);
          });
        });
      });
    });
  });

  return {
    seenInputs,
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

function waitFor(predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('timed out waiting for loopback PTY output'));
        return;
      }
      setTimeout(tick, 10);
    };
    tick();
  });
}

test('Ssh2PtyTransport: real loopback SSH PTY echoes input and answers in<Tab> with init', async () => {  const loopback = startLoopbackSshServer();
  const port = await loopback.listen();
  const transport = new Ssh2PtyTransport({
    host: '127.0.0.1',
    user: 'test',
    port,
    password: 'secret',
    connectTimeoutMs: 3000,
    cols: 120,
    rows: 30,
  });

  const output = [];
  transport.onData((chunk) => output.push(chunk));
  try {
    await transport.open();
    await waitFor(() => Buffer.concat(output).toString('utf8').includes('dev@test:~$ '));

    assert.deepEqual(await transport.write('in\t'), { bytesWritten: 3 });
    await waitFor(() => Buffer.concat(output).toString('utf8').includes('init\r\n'));

    const text = Buffer.concat(output).toString('utf8');
    assert.match(text, /dev@test:~\$ init\r\n/);
    assert.deepEqual(loopback.seenInputs, ['in\t']);
    assert.equal(text.includes('[input]'), false);

    transport.resize(100, 40);
    assert.equal(transport.cols, 100);
    assert.equal(transport.rows, 40);
  } finally {
    await transport.close();
    await loopback.close();
  }
});

test('SshTerminalSession: real loopback SSH session taps raw output and the line transcript', async () => {
  const loopback = startLoopbackSshServer();
  const port = await loopback.listen();
  const session = new SshTerminalSession({
    id: 'ssh-real-1',
    host: '127.0.0.1',
    user: 'test',
    port,
    password: 'secret',
    connectTimeoutMs: 3000,
    cols: 100,
    rows: 40,
    transportFactory: (options) => new Ssh2PtyTransport(options),
  });
  const output = [];
  const unsubscribe = session.subscribeOutput((frame) => output.push(frame));
  try {
    await session.open();
    await waitFor(() => Buffer.concat(output.filter((frame) => frame.type === 'output').map((frame) => frame.chunk))
      .toString('utf8').includes('dev@test:~$ '));

    await session.write('in\t');
    await waitFor(() => Buffer.concat(output.filter((frame) => frame.type === 'output').map((frame) => frame.chunk))
      .toString('utf8').includes('init\r\n'));

    const raw = Buffer.concat(output.filter((frame) => frame.type === 'output').map((frame) => frame.chunk)).toString('utf8');
    assert.match(raw, /dev@test:~\$ init\r\n/);
    const transcript = session.getSnapshot().lines.map((line) => line.text);
    assert.ok(transcript.some((line) => line.includes('init')), `transcript: ${JSON.stringify(transcript)}`);
    assert.equal(transcript.some((line) => line.includes('[input]')), false);
  } finally {
    unsubscribe();
    await session.close();
    await loopback.close();
  }
});
