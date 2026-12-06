import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ssh2PtyTransport, computeHostKeyFingerprint } from '../host/ssh-pty.js';
import { FakeSsh2Client } from './ssh-terminal-harness.mjs';

test('Ssh2PtyTransport: accepts an in-memory OpenSSH private key and never exposes it through getInfo', async () => {
  const client = new FakeSsh2Client();
  const privateKey = '-----BEGIN OPENSSH PRIVATE KEY-----\nsecret-test-material\n-----END OPENSSH PRIVATE KEY-----\n';
  const transport = new Ssh2PtyTransport({
    host: 'managed.example',
    user: 'dev',
    privateKey,
    clientFactory: () => client,
  });
  await transport.open();
  assert.equal(Buffer.isBuffer(client.connectConfig.privateKey), true);
  assert.equal(client.connectConfig.privateKey.toString('utf8'), privateKey);
  assert.equal(Object.prototype.hasOwnProperty.call(client.connectConfig, 'password'), false);
  const info = transport.getInfo();
  assert.equal(JSON.stringify(info).includes('PRIVATE KEY'), false);
  assert.equal(Object.hasOwn(info, 'privateKey'), false);
  await transport.close();
  assert.equal(client.channel.ended, true);
});

test('Ssh2PtyTransport: hostVerifier receives the SHA256 fingerprint and supports async acceptance', async () => {
  const client = new FakeSsh2Client();
  const seen = [];
  const transport = new Ssh2PtyTransport({
    host: 'board.local',
    user: 'root',
    hostVerifier: async (fingerprint) => {
      seen.push(fingerprint);
      return true;
    },
    clientFactory: () => client,
  });
  await transport.open();
  const blob = Buffer.from('fake-host-key-blob', 'utf8');
  let verified = null;
  const result = client.connectConfig.hostVerifier(blob, (permitted) => {
    verified = permitted;
  });
  assert.equal(result, undefined, 'async verification must defer to the verify callback');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [computeHostKeyFingerprint(blob)]);
  assert.equal(verified, true);
  await transport.close();
});
