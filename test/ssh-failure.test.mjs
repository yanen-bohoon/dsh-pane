import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SSH_FAILURE_CODES, classifySsh2Error, classifySshStderr } from '../host/ssh-failure.js';

test('classifySshStderr: OpenSSH prose maps to the canonical codes', () => {
  const cases = [
    ['root@host: Permission denied (publickey,gssapi-keyex,gssapi-with-mic,password).', SSH_FAILURE_CODES.AUTH_FAILED],
    ['No supported authentication methods available', SSH_FAILURE_CODES.AUTH_FAILED],
    ['Host key verification failed.', SSH_FAILURE_CODES.HOST_KEY_VERIFICATION_FAILED],
    ['WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!', SSH_FAILURE_CODES.HOST_KEY_VERIFICATION_FAILED],
    ['ssh: Could not resolve hostname hw.invalid', SSH_FAILURE_CODES.HOST_NOT_FOUND],
    ['ssh: connect to host h port 22: Connection timed out', SSH_FAILURE_CODES.CONNECTION_FAILED],
    ['ssh: connect to host h port 22: Connection refused', SSH_FAILURE_CODES.CONNECTION_FAILED],
    ['something nobody has seen before', SSH_FAILURE_CODES.CONNECTION_FAILED],
  ];

  for (const [detail, expected] of cases) {
    assert.equal(classifySshStderr(detail), expected, detail);
  }

  assert.equal(classifySshStderr(undefined), SSH_FAILURE_CODES.CONNECTION_FAILED);
  assert.equal(classifySshStderr(null), SSH_FAILURE_CODES.CONNECTION_FAILED);
});

test('classifySsh2Error: a rejected password is auth-failed, a rejected key is repairable', () => {
  const rejected = Object.assign(new Error('All configured authentication methods failed'), {
    level: 'client-authentication',
  });

  assert.equal(classifySsh2Error(rejected), SSH_FAILURE_CODES.AUTH_FAILED);
  assert.equal(
    classifySsh2Error(rejected, { privateKey: true }),
    SSH_FAILURE_CODES.KEY_NOT_AUTHORIZED,
  );
});

test('classifySsh2Error: host-key refusals map to the verifier code', () => {
  const denied = Object.assign(new Error('Host denied (verification failed)'), { level: 'handshake' });

  assert.equal(classifySsh2Error(denied), SSH_FAILURE_CODES.HOST_KEY_VERIFICATION_FAILED);
});

test('classifySsh2Error: a name that did not resolve is host-not-found, a dead port is not', () => {
  assert.equal(
    classifySsh2Error(Object.assign(new Error('getaddrinfo ENOTFOUND db.internal'), { code: 'ENOTFOUND' })),
    SSH_FAILURE_CODES.HOST_NOT_FOUND,
  );

  // The host resolved; only the port refused. Reporting "host not found" here
  // sends the operator looking for a typo that is not there.
  for (const code of ['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE']) {
    assert.equal(
      classifySsh2Error(Object.assign(new Error(`network ${code}`), { code })),
      SSH_FAILURE_CODES.CONNECTION_FAILED,
      code,
    );
  }

  assert.equal(classifySsh2Error(new Error('no code at all')), SSH_FAILURE_CODES.CONNECTION_FAILED);
  assert.equal(classifySsh2Error(undefined), SSH_FAILURE_CODES.CONNECTION_FAILED);
});

test('every canonical code is one the Client error table knows', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const client = readFileSync(path.join(root, 'client.js'), 'utf8');

  for (const code of Object.values(SSH_FAILURE_CODES)) {
    assert.equal(
      client.includes(`'${code}': {`),
      true,
      `${code} has no entry in the Client error table, so it would render as the generic banner`,
    );
  }
});
