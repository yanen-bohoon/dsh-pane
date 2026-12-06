import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import ssh2 from 'ssh2';
import { SshKeyStore } from '../host/ssh-key-store.js';
import { SshProfileStore } from '../host/ssh-profile-store.js';
import { HostKeyVerifier } from '../host/host-key-verifier.js';
import {
  Ssh2CommandRunner,
  SshBootstrapError,
  SshBootstrapService,
  buildAuthorizedKeysInstallCommand,
  buildAuthorizedKeysRemoveCommand,
} from '../host/ssh-bootstrap-service.js';
import { SshAuditLog } from '../host/ssh-profile-service.js';
import {
  createClock,
  createFakeDocumentStore,
  createFakeSecretStore,
} from './ssh-store-harness.mjs';

const FP1 = 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const FP2 = 'SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const { utils: ssh2Utils } = ssh2;

function publicKeyLineFromPrivateKey(privateKey) {
  const parsed = ssh2Utils.parseKey(privateKey);
  if (parsed instanceof Error) throw parsed;
  return `ssh-ed25519 ${parsed.getPublicSSH().toString('base64')}`;
}

/**
 * Deterministic fake SSH target. It authenticates exactly like a tiny sshd:
 * a one-time password OR a private key whose public half is present in the
 * fake `authorized_keys`. Install commands only append; the helper also
 * records every command so tests can prove cleanup and append-only behavior.
 */
class FakeSshTarget {
  constructor({
    password = 'secret',
    authorizedKeys = '',
    hostKeyFingerprint = FP1,
    reachable = true,
    installExitCode = 0,
  } = {}) {
    this.password = password;
    this.lines = authorizedKeys === '' ? [] : authorizedKeys.split('\n').filter((line) => line.length > 0);
    this.hostKeyFingerprint = hostKeyFingerprint;
    this.reachable = reachable;
    this.installExitCode = installExitCode;
    this.calls = [];
    this.installAttempts = 0;
    this.removeAttempts = 0;
  }

  get authorizedKeys() {
    return this.lines.join('\n');
  }

  set authorizedKeys(value) {
    this.lines = value === '' ? [] : value.split('\n').filter((line) => line.length > 0);
  }

  async run(auth, command, { signal } = {}) {
    this.calls.push({
      password: typeof auth.password === 'string' ? '[redacted]' : undefined,
      privateKey: auth.privateKey !== undefined ? '[redacted]' : undefined,
      command,
    });
    if (signal?.aborted === true) {
      throw new SshBootstrapError('ssh/bootstrap-cancelled', 'cancelled');
    }
    if (this.reachable !== true) {
      throw new SshBootstrapError('ssh/host-not-found', 'host unreachable');
    }
    if (typeof auth.hostVerifier === 'function') {
      const permitted = await auth.hostVerifier(this.hostKeyFingerprint);
      if (permitted === false) throw new SshBootstrapError('ssh/host-key-verification-failed', 'host denied');
    }

    if (typeof auth.password === 'string') {
      if (auth.password !== this.password) {
        throw new SshBootstrapError('ssh/authentication-failed', 'password rejected');
      }
    } else if (auth.privateKey !== undefined) {
      const expected = publicKeyLineFromPrivateKey(auth.privateKey);
      const authorized = this.lines.some((line) => line.split(/\s+/u).slice(0, 2).join(' ') === expected);
      if (!authorized) throw new SshBootstrapError('ssh/authentication-failed', 'key rejected');
    } else {
      throw new SshBootstrapError('ssh/authentication-failed', 'no credentials');
    }

    if (command.includes('grep -vxF') && command.includes('authorized_keys')) {
      this.removeAttempts += 1;
      const match = /'(ssh-[a-z0-9-]+ [A-Za-z0-9+/=]+[^']*)'/.exec(command);
      if (match) this.lines = this.lines.filter((line) => line !== match[1]);
      return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
    }
    if (command.includes('authorized_keys') && command.includes('>>')) {
      this.installAttempts += 1;
      if (this.installExitCode !== 0) {
        return { code: this.installExitCode, stdout: '', stderr: 'install failed', hostKeyFingerprint: this.hostKeyFingerprint };
      }
      const match = /'(ssh-[a-z0-9-]+ [A-Za-z0-9+/=]+[^']*)'/.exec(command);
      assert.ok(match, 'install command must contain a shell-quoted public key');
      const line = match[1];
      if (!this.lines.includes(line)) this.lines.push(line);
      return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
    }
    if (command === 'true') {
      return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
    }
    return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
  }
}

function createEnvironment({
  target = new FakeSshTarget({ authorizedKeys: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA747fmRMaDtYBTUveDZJnXSBANjbjQhZNy/UD5WNyge existing@board' }),
  start = 1000,
} = {}) {
  const clock = createClock(start);
  const secretStore = createFakeSecretStore();
  const keyStore = new SshKeyStore({
    secretStore,
    now: clock.now,
    idFactory: (() => {
      let next = 0;
      return () => `key-test-${++next}`;
    })(),
  });
  const profileDocuments = createFakeDocumentStore();
  const profileStore = new SshProfileStore({
    documentStore: profileDocuments,
    keyStore,
    now: clock.now,
    idFactory: (() => {
      let next = 0;
      return () => `profile-test-${++next}`;
    })(),
  });
  const hostKeyDocuments = createFakeDocumentStore();
  const hostKeyVerifier = new HostKeyVerifier({ documentStore: hostKeyDocuments, now: clock.now });
  const auditDocuments = createFakeDocumentStore();
  const audit = new SshAuditLog({ documentStore: auditDocuments, now: clock.now });
  const service = new SshBootstrapService({
    keyStore,
    profileStore,
    hostKeyVerifier,
    commandRunner: target,
    audit,
    now: clock.now,
  });
  return { service, target, keyStore, secretStore, profileStore, profileDocuments, hostKeyVerifier, hostKeyDocuments, auditDocuments, audit, clock };
}

test('SshBootstrapService: one password installs a managed key without overwriting authorized_keys, then verifies with the key', async () => {
  const env = createEnvironment();
  const result = await env.service.bootstrap({
    projectKey: 'project-a',
    host: '10.0.0.10',
    user: 'root',
    port: 22,
    password: 'secret',
  });

  assert.equal(result.profile.authMode, 'managed');
  assert.equal(result.profile.keyId, result.key.id);
  assert.equal(result.profile.keyState, 'ready');
  assert.equal(result.profile.hostKeyPolicy, 'dev-auto');
  assert.equal(result.profile.hostKeyFingerprint, FP1);
  assert.equal(result.key.state, 'active');
  assert.match(result.key.publicKey, /^ssh-ed25519 /u);

  assert.equal(env.target.lines.length, 2, 'the existing authorized_keys line is preserved');
  assert.match(env.target.lines[0], /existing@board$/u);
  assert.equal(env.target.lines[1], result.key.publicKey);
  assert.equal(env.target.installAttempts, 1);
  assert.ok(env.target.calls.some((call) => call.privateKey === '[redacted]' && call.command === 'true'));

  const storedProfile = await env.profileStore.get('project-a', result.profile.id);
  assert.equal(storedProfile.keyId, result.key.id);
  const profileText = JSON.stringify(env.profileDocuments.current);
  const secretText = JSON.stringify([...env.secretStore.secrets]);
  const auditText = JSON.stringify(env.auditDocuments.current);
  for (const text of [profileText, secretText, auditText]) {
    assert.equal(text.includes('secret'), false, 'the one-time password is never persisted');
  }
  assert.equal(secretText.includes('BEGIN OPENSSH PRIVATE KEY'), false);
  assert.equal(secretText.includes('BEGIN PRIVATE KEY'), false);

  const keys = await env.keyStore.listKeys();
  assert.equal(keys.length, 1);
  assert.equal(keys[0].id, result.key.id);
  assert.equal((await env.hostKeyVerifier.getFingerprint('10.0.0.10')).fingerprint, FP1);
  assert.equal((await env.audit.list({ projectKey: 'project-a' }))[0].type, 'ssh/key-installed');
});

test('SshBootstrapService: wrong password or failed key verification leaves no profile and no key behind', async () => {
  const wrongPassword = createEnvironment();
  await assert.rejects(
    wrongPassword.service.bootstrap({ projectKey: 'project-a', host: '10.0.0.1', user: 'root', password: 'wrong' }),
    (error) => {
      assert.equal(error.code, 'ssh/authentication-failed');
      assert.equal(error.details.cleanup.local, 'deleted');
      return true;
    },
  );
  assert.deepEqual(await wrongPassword.profileStore.list('project-a'), []);
  assert.deepEqual(await wrongPassword.keyStore.listKeys(), []);
  assert.equal(wrongPassword.target.authorizedKeys.includes('ssh-ed25519'), true, 'the seeded line stays untouched');

  const verificationFailure = createEnvironment();
  // Allow the password install but reject key authentication by clearing the
  // fake target right after the install command.
  const originalRun = verificationFailure.target.run.bind(verificationFailure.target);
  verificationFailure.target.run = async (auth, command, options) => {
    const result = await originalRun(auth, command, options);
    if (command.includes('authorized_keys') && command.includes('>>')) {
      verificationFailure.target.lines = [];
    }
    return result;
  };
  await assert.rejects(
    verificationFailure.service.bootstrap({ projectKey: 'project-a', host: '10.0.0.2', user: 'root', password: 'secret' }),
    (error) => {
      assert.equal(error.code, 'ssh/key-not-authorized');
      assert.equal(error.details.cleanup.local, 'deleted');
      return true;
    },
  );
  assert.deepEqual(await verificationFailure.profileStore.list('project-a'), []);
  assert.deepEqual(await verificationFailure.keyStore.listKeys(), []);
  assert.equal(verificationFailure.target.lines.includes('ssh-ed25519'), false, 'cleanup removed the installed public key');
});

test('SshBootstrapService: repair reinstalls an existing missing key and rotate switches keyId then retires the old key', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrap({
    projectKey: 'project-a',
    host: '10.0.0.3',
    user: 'root',
    password: 'secret',
  });
  const profileId = bootstrapped.profile.id;

  // Simulate reflash wiping authorized_keys: the profile key survives, only the
  // remote authorization is gone.
  env.target.lines = [];
  await env.profileStore.update('project-a', profileId, { keyState: 'key-missing' });
  const repaired = await env.service.repair({ projectKey: 'project-a', profileId, password: 'secret' });
  assert.equal(repaired.keyState, 'ready');
  assert.equal(repaired.keyId, bootstrapped.key.id, 'repair reuses the profile key');
  assert.equal(env.target.lines.includes(bootstrapped.key.publicKey), true);

  const rotated = await env.service.rotate({ projectKey: 'project-a', profileId, password: 'secret' });
  assert.equal(rotated.keyState, 'ready');
  assert.notEqual(rotated.keyId, bootstrapped.key.id);
  assert.equal((await env.keyStore.getPublicKey(bootstrapped.key.id)).state, 'retired');
  assert.equal((await env.keyStore.getPublicKey(rotated.keyId)).state, 'active');
  assert.equal(env.target.lines.includes(bootstrapped.key.publicKey), true, 'rotation appends the replacement key');
  assert.equal(env.target.lines.includes((await env.keyStore.getPublicKey(rotated.keyId)).publicKey), true);
});

test('SshBootstrapService: no password is BLOCKED before generating or touching a key', async () => {
  const env = createEnvironment();
  await assert.rejects(
    env.service.bootstrap({ projectKey: 'project-a', host: '10.0.0.4', user: 'root', password: '' }),
    (error) => {
      assert.equal(error.code, 'ssh/bootstrap-blocked');
      assert.equal(error.blocked, true);
      assert.equal(error.details.reason, 'password-required');
      return true;
    },
  );
  assert.deepEqual(await env.keyStore.listKeys(), []);
  assert.deepEqual(await env.profileStore.list('project-a'), []);
  assert.equal(env.target.calls.length, 0);

  const noPasswordRepair = createEnvironment();
  const bootstrapped = await noPasswordRepair.service.bootstrap({
    projectKey: 'project-a',
    host: '10.0.0.5',
    user: 'root',
    password: 'secret',
  });
  await assert.rejects(
    noPasswordRepair.service.repair({ projectKey: 'project-a', profileId: bootstrapped.profile.id, password: '' }),
    (error) => error.code === 'ssh/bootstrap-blocked' && error.blocked === true,
  );
});

test('SshBootstrapService: install failure rolls back the generated key and reports cleanup without secrets', async () => {
  const target = new FakeSshTarget({ authorizedKeys: '', installExitCode: 7 });
  const env = createEnvironment({ target });
  await assert.rejects(
    env.service.bootstrap({ projectKey: 'project-a', host: '10.0.0.6', user: 'root', password: 'secret' }),
    (error) => {
      assert.equal(error.code, 'ssh/key-install-failed');
      assert.equal(error.details.stage, 'install');
      assert.equal(error.details.exitCode, 7);
      assert.equal(error.message.includes('secret'), false);
      assert.equal(error.details.cleanup.local, 'deleted');
      return true;
    },
  );
  assert.deepEqual(await env.profileStore.list('project-a'), []);
  assert.deepEqual(await env.keyStore.listKeys(), []);
});

test('bootstrap command builders append without overwriting and remove only the exact key line', () => {
  const publicKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA747fmRMaDtYBTUveDZJnXSBANjbjQhZNy/UD5WNyge board';
  const install = buildAuthorizedKeysInstallCommand(publicKey);
  assert.match(install, /authorized_keys/u);
  assert.match(install, /grep -qxF/u);
  assert.match(install, />>/u);
  assert.equal(/(?<!>)> "\$HOME\/\.ssh\/authorized_keys"/u.test(install), false, 'install never truncates the file');
  assert.ok(install.includes(`'${publicKey}'`));

  const remove = buildAuthorizedKeysRemoveCommand(publicKey);
  assert.match(remove, /grep -vxF/u);
  assert.ok(remove.includes(`'${publicKey}'`));
});

class FakeCommandClient extends EventEmitter {
  constructor() {
    super();
    this.config = null;
    this.command = null;
    this.ended = false;
  }

  connect(config) {
    this.config = config;
    queueMicrotask(() => this.emit('ready'));
  }

  exec(command, callback) {
    this.command = command;
    const stream = new EventEmitter();
    stream.stderr = new EventEmitter();
    queueMicrotask(() => {
      callback(null, stream);
      queueMicrotask(() => {
        stream.emit('data', Buffer.from('ok', 'utf8'));
        stream.emit('exit', 0);
        stream.emit('close');
      });
    });
    return undefined;
  }

  end() {
    this.ended = true;
    queueMicrotask(() => this.emit('close'));
  }
}

test('Ssh2CommandRunner: uses password/privateKey only in the ssh2 connect config and verifies the host key fingerprint', async () => {
  const clients = [];
  const runner = new Ssh2CommandRunner({
    clientFactory: () => {
      const client = new FakeCommandClient();
      clients.push(client);
      return client;
    },
  });
  const seen = [];
  const hostVerifier = (fingerprint) => {
    seen.push(fingerprint);
    return true;
  };

  const passwordRun = await runner.run(
    { host: '10.0.0.50', user: 'root', port: 22, password: 'one-time', hostVerifier },
    'true',
  );
  assert.equal(passwordRun.code, 0);
  assert.equal(passwordRun.stdout, 'ok');
  assert.equal(clients[0].config.password, 'one-time');
  assert.equal(Object.hasOwn(clients[0].config, 'privateKey'), false);
  assert.equal(typeof clients[0].config.hostVerifier, 'function');

  const keyRun = await runner.run(
    { host: '10.0.0.50', user: 'root', port: 22, privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\nx\n-----END OPENSSH PRIVATE KEY-----\n', hostVerifier },
    'true',
  );
  assert.equal(keyRun.code, 0);
  assert.equal(Buffer.isBuffer(clients[1].config.privateKey), true);
  assert.equal(Object.hasOwn(clients[1].config, 'password'), false);
  assert.equal(JSON.stringify({ code: keyRun.code, stdout: keyRun.stdout, stderr: keyRun.stderr }).includes('PRIVATE KEY'), false);

  const blob = Buffer.from('runner-host-key', 'utf8');
  let verified = null;
  const syncResult = clients[0].config.hostVerifier(blob, (permitted) => {
    verified = permitted;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(syncResult, true, 'a synchronous verifier result is returned to ssh2');
  assert.equal(verified, null);
  assert.equal(seen.length, 1);
  assert.match(seen[0], /^SHA256:/u);
});


/**
 * Real loopback sshd that only offers keyboard-interactive password auth.
 * Some embedded OpenSSH configurations do exactly this; the one-time-password
 * bootstrap must answer the prompt instead of waiting for a handshake timeout.
 */
test('Ssh2CommandRunner: answers keyboard-interactive password prompts', async () => {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const server = new ssh2.Server({ hostKeys: [privateKey] }, (client) => {
    client.on('authentication', (ctx) => {
      if (ctx.method !== 'keyboard-interactive') {
        ctx.reject();
        return;
      }
      ctx.prompt([{ prompt: 'Password: ', echo: false }], (responses) => {
        if (responses[0] === 'secret') ctx.accept();
        else ctx.reject();
      });
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('exec', (acceptExec) => {
          const stream = acceptExec();
          stream.exit(0);
          stream.end();
        });
      });
    });
  });
  const port = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  try {
    const runner = new Ssh2CommandRunner({ connectTimeoutMs: 3000 });
    const result = await Promise.race([
      runner.run({ host: '127.0.0.1', user: 'test', port, password: 'secret' }, 'true'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('keyboard-interactive bootstrap hung')), 5000)),
    ]);
    assert.equal(result.code, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Ssh2CommandRunner: a late authentication error during teardown is contained', async () => {
  const { EventEmitter } = await import('node:events');
  const client = new EventEmitter();
  client.connect = () => {
    queueMicrotask(() => {
      const error = Object.assign(new Error('All configured authentication methods failed'), {
        level: 'client-authentication',
      });
      client.emit('error', error);
      queueMicrotask(() => client.emit('error', error));
    });
  };
  client.end = () => {};
  const runner = new Ssh2CommandRunner({ clientFactory: () => client });
  await assert.rejects(
    runner.run({ host: 'reject.example', user: 'dev', password: 'wrong' }, 'true'),
    (error) => error.code === 'ssh/authentication-failed',
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
});
