import { test } from 'node:test';
import assert from 'node:assert/strict';
import ssh2 from 'ssh2';
import { SshKeyStore } from '../host/ssh-key-store.js';
import { SshProfileStore } from '../host/ssh-profile-store.js';
import { HostKeyVerifier } from '../host/host-key-verifier.js';
import { SshBootstrapService } from '../host/ssh-bootstrap-service.js';
import { SshAuditLog, SshProfileService } from '../host/ssh-profile-service.js';
import { SerialLogService } from '../host/serial-service.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createSerialLogRpcHandler } from '../host/rpc.js';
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

class FakeSshTarget {
  constructor({ password = 'secret', authorizedKeys = '', hostKeyFingerprint = FP1 } = {}) {
    this.password = password;
    this.lines = authorizedKeys === '' ? [] : authorizedKeys.split('\n').filter((line) => line.length > 0);
    this.hostKeyFingerprint = hostKeyFingerprint;
  }

  get authorizedKeys() {
    return this.lines.join('\n');
  }

  set authorizedKeys(value) {
    this.lines = value === '' ? [] : value.split('\n').filter((line) => line.length > 0);
  }

  async run(auth, command) {
    if (typeof auth.hostVerifier === 'function') {
      const permitted = await auth.hostVerifier(this.hostKeyFingerprint);
      if (permitted === false) throw Object.assign(new Error('host denied'), { code: 'ssh/host-key-verification-failed' });
    }
    if (typeof auth.password === 'string') {
      if (auth.password !== this.password) throw Object.assign(new Error('password rejected'), { code: 'ssh/authentication-failed' });
    } else if (auth.privateKey !== undefined) {
      const expected = publicKeyLineFromPrivateKey(auth.privateKey);
      if (!this.lines.some((line) => line.split(/\s+/u).slice(0, 2).join(' ') === expected)) {
        throw Object.assign(new Error('key rejected'), { code: 'ssh/authentication-failed' });
      }
    } else {
      throw Object.assign(new Error('no credentials'), { code: 'ssh/authentication-failed' });
    }
    if (command.includes('grep -vxF') && command.includes('authorized_keys')) {
      const match = /'(ssh-[a-z0-9-]+ [A-Za-z0-9+/=]+[^']*)'/.exec(command);
      if (match) this.lines = this.lines.filter((line) => line !== match[1]);
      return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
    }
    if (command.includes('authorized_keys') && command.includes('>>')) {
      const match = /'(ssh-[a-z0-9-]+ [A-Za-z0-9+/=]+[^']*)'/.exec(command);
      if (match && !this.lines.includes(match[1])) this.lines.push(match[1]);
      return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
    }
    return { code: 0, stdout: '', stderr: '', hostKeyFingerprint: this.hostKeyFingerprint };
  }
}

class FakeSessionService {
  constructor() {
    this.calls = [];
    this.fingerprint = FP1;
    this.openError = null;
  }

  async openSshTerminal(options) {
    // The profile service must mark the already-resolved request, otherwise the
    // real SerialLogService routes it straight back into SshProfileService and
    // the login never settles.
    if (typeof options.profileId === 'string' && options.profileId !== '' && options.profileResolved !== true) {
      throw new Error('profile request re-entered the session service without profileResolved');
    }
    this.calls.push({ ...options, privateKey: options.privateKey === undefined ? undefined : '[redacted]' });
    if (typeof options.hostVerifier === 'function') {
      const permitted = await options.hostVerifier(this.fingerprint);
      if (permitted === false) throw Object.assign(new Error('host denied'), { code: 'ssh/host-key-verification-failed' });
    }
    if (this.openError !== null) throw this.openError;
    const id = `ssh-test-${this.calls.length}`;
    return {
      id,
      transport: 'ssh',
      terminal: true,
      host: options.host,
      user: options.user,
      port: options.port,
      getInfo() {
        return {
          id,
          transport: 'ssh',
          terminal: true,
          host: options.host,
          user: options.user,
          port: options.port,
          state: 'connected',
          profileId: options.profileId,
        };
      },
      getState() {
        return 'connected';
      },
    };
  }
}

function createEnvironment({ target = new FakeSshTarget(), fingerprint = FP1 } = {}) {
  const clock = createClock(1000);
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
  const hostKeyVerifier = new HostKeyVerifier({ documentStore: createFakeDocumentStore(), now: clock.now });
  const auditDocuments = createFakeDocumentStore();
  const audit = new SshAuditLog({ documentStore: auditDocuments, now: clock.now });
  const sessionService = new FakeSessionService();
  sessionService.fingerprint = fingerprint;
  const bootstrapService = new SshBootstrapService({
    keyStore,
    profileStore,
    hostKeyVerifier,
    commandRunner: target,
    audit,
    now: clock.now,
  });
  const service = new SshProfileService({
    profileStore,
    keyStore,
    hostKeyVerifier,
    sessionService,
    bootstrapService,
    audit,
    projectKey: 'project-a',
    now: clock.now,
  });
  return {
    service,
    target,
    keyStore,
    secretStore,
    profileStore,
    profileDocuments,
    hostKeyVerifier,
    auditDocuments,
    sessionService,
    bootstrapService,
    clock,
  };
}

test('SshProfileService: bootstrapAndOpen opens the human PTY with a managed key and never exposes key material', async () => {
  const env = createEnvironment();
  const result = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.20',
    user: 'root',
    port: 2222,
    password: 'secret',
  });
  assert.equal(result.session.getInfo().terminal, true);
  assert.equal(result.profile.keyStatus, 'managed');
  assert.equal(result.profile.keyState, 'ready');
  assert.equal(result.profile.hostKeyFingerprint, FP1);
  assert.equal(env.sessionService.calls.length, 1);
  assert.equal(env.sessionService.calls[0].privateKey, '[redacted]');
  assert.equal(env.sessionService.calls[0].host, '10.0.0.20');
  assert.equal(env.sessionService.calls[0].user, 'root');
  assert.equal(env.sessionService.calls[0].port, 2222);
  assert.equal(Object.hasOwn(env.sessionService.calls[0], 'password'), false);

  const listed = await env.service.list({ projectKey: 'project-a' });
  assert.equal(listed.profiles.length, 1);
  assert.equal(listed.profiles[0].keyStatus, 'managed');
  assert.equal(listed.profiles[0].keyFingerprint, result.key.fingerprint);
  const serialized = JSON.stringify(listed);
  assert.equal(serialized.includes('BEGIN OPENSSH PRIVATE KEY'), false);
  assert.equal(serialized.includes('encryptedPrivateKey'), false);
  assert.equal(serialized.includes('secret'), false);
  assert.equal(serialized.includes('privateKey'), false);

  const storedProfile = await env.profileStore.get('project-a', result.profile.id);
  assert.equal(storedProfile.lastConnectedAt, 1000);
  assert.equal(JSON.stringify(env.profileDocuments.current).includes('secret'), false);
});

test('SshProfileService: dev-auto host-key change updates the fingerprint, records old/new audit, and reconnects', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.21',
    user: 'root',
    password: 'secret',
  });
  env.target.hostKeyFingerprint = FP2;
  env.sessionService.fingerprint = FP2;

  const session = await env.service.openTerminal({ projectKey: 'project-a', profileId: bootstrapped.profile.id });
  assert.equal(session.getInfo().terminal, true);
  const profile = await env.service.getProfile({ projectKey: 'project-a', profileId: bootstrapped.profile.id });
  assert.equal(profile.hostKeyFingerprint, FP2);

  const changes = await env.service.listHostKeyChanges({ projectKey: 'project-a', profileId: bootstrapped.profile.id });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].type, 'ssh/host-key-auto-updated');
  assert.equal(changes[0].result, 'auto-accepted');
  assert.equal(changes[0].oldFingerprint, FP1);
  assert.equal(changes[0].newFingerprint, FP2);
  assert.equal(changes[0].profileId, bootstrapped.profile.id);
  assert.equal(changes[0].projectKey, 'project-a');

  const serialized = JSON.stringify(changes);
  assert.equal(serialized.includes('PRIVATE KEY'), false);
});

test('SshProfileService: key-not-authorized marks key-missing and repair restores it with a one-time password', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.22',
    user: 'root',
    password: 'secret',
  });
  // Reflash/reset: authorized_keys is gone, so the key login fails.
  env.target.authorizedKeys = '';
  env.sessionService.openError = Object.assign(new Error('Permission denied (publickey)'), {
    code: 'ssh/key-not-authorized',
  });
  await assert.rejects(
    env.service.openTerminal({ projectKey: 'project-a', profileId: bootstrapped.profile.id }),
    (error) => error.code === 'ssh/key-not-authorized',
  );
  const missing = await env.service.getProfile({ projectKey: 'project-a', profileId: bootstrapped.profile.id });
  assert.equal(missing.keyState, 'key-missing');
  assert.equal(missing.keyStatus, 'needs-reauthorization');

  env.sessionService.openError = null;
  const repaired = await env.service.repair({
    projectKey: 'project-a',
    profileId: bootstrapped.profile.id,
    password: 'secret',
  });
  assert.equal(repaired.keyState, 'ready');
  assert.equal(repaired.keyStatus, 'managed');
  assert.equal(env.target.lines.includes(bootstrapped.key.publicKey), true);
});

test('SshProfileService: rotate switches keyId, retires the old key, and keeps the profile usable', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.23',
    user: 'root',
    password: 'secret',
  });
  const rotated = await env.service.rotate({
    projectKey: 'project-a',
    profileId: bootstrapped.profile.id,
    password: 'secret',
  });
  assert.equal(rotated.keyId !== bootstrapped.key.id, true);
  assert.equal(rotated.keyStatus, 'managed');
  assert.equal((await env.keyStore.getPublicKey(bootstrapped.key.id)).state, 'retired');
  const session = await env.service.openTerminal({ projectKey: 'project-a', profileId: bootstrapped.profile.id });
  assert.equal(session.getInfo().terminal, true);
});

test('SshProfileService: profiles are isolated per project and opening another project profile fails', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.24',
    user: 'root',
    password: 'secret',
  });
  assert.deepEqual((await env.service.list({ projectKey: 'project-b' })).profiles, []);
  await assert.rejects(
    env.service.openTerminal({ projectKey: 'project-b', profileId: bootstrapped.profile.id }),
    (error) => error.code === 'ssh/profile-not-found',
  );
  assert.equal((await env.service.list({ projectKey: 'project-a' })).profiles.length, 1);
  assert.deepEqual(await env.service.listHostKeyChanges({ projectKey: 'project-b' }), []);
});

test('SshProfileService: bootstrap open failure rolls back the new profile and key', async () => {
  const env = createEnvironment();
  env.sessionService.openError = Object.assign(new Error('terminal failed'), { code: 'ssh/terminal-open-failed' });
  await assert.rejects(
    env.service.bootstrapAndOpen({ projectKey: 'project-a', host: '10.0.0.25', user: 'root', password: 'secret' }),
    (error) => {
      assert.equal(error.code, 'ssh/terminal-open-failed');
      assert.equal(error.details.bootstrapRolledBack, true);
      return true;
    },
  );
  assert.deepEqual(await env.profileStore.list('project-a'), []);
  assert.deepEqual(await env.keyStore.listKeys(), []);
  assert.equal(env.target.lines.length, 0);
});

test('SshProfileService: AI ssh_terminal open by profileId returns no secret and never needs host/user/key params', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.26',
    user: 'root',
    password: 'secret',
  });
  const tool = createSshTerminalTool({ service: null, sshProfileService: env.service });
  const result = await tool.execute({ action: 'open', profileId: bootstrapped.profile.id }, { projectKey: 'project-a' });
  assert.equal(result.ok, true);
  assert.equal(result.action, 'open');
  assert.equal(result.profileId, bootstrapped.profile.id);
  assert.equal(result.session.terminal, true);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('PRIVATE KEY'), false);
  assert.equal(serialized.includes('encryptedPrivateKey'), false);
  assert.equal(serialized.includes('password'), false);
  assert.equal(serialized.includes('secret'), false);

  const missing = await tool.execute({ action: 'open', profileId: 'profile-does-not-exist' }, { projectKey: 'project-a' });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'ssh/profile-not-found');
});

test('Host RPC: profile routes list/create/update/delete/repair/rotate/host-key changes and profileId open', async () => {
  const env = createEnvironment();
  const bootstrapped = await env.service.bootstrapAndOpen({
    projectKey: 'project-a',
    host: '10.0.0.27',
    user: 'root',
    password: 'secret',
  });
  const handler = createSerialLogRpcHandler({
    service: { sshProfileService: env.service, async openSshTerminal() { throw new Error('wrong layer'); } },
    catalog: { list: async () => [] },
  });

  const listed = await handler('ssh/profiles/list', { projectKey: 'project-a' }, undefined, {});
  assert.equal(listed.ok, true);
  assert.equal(listed.value.profiles.length, 1);
  assert.equal(listed.value.profiles[0].keyStatus, 'managed');

  const listedWithoutProject = await handler('ssh/profiles/list', { projectKey: null }, undefined, {});
  assert.equal(listedWithoutProject.ok, true, 'a client without a project key still lists the default scope');

  const created = await handler('ssh/profiles/create', {
    projectKey: 'project-a',
    profile: { alias: 'external board', host: '10.0.0.28', user: 'root', authMode: 'external', identityFile: 'C:\\keys\\id_ed25519' },
  }, undefined, {});
  assert.equal(created.ok, true);
  assert.equal(created.value.profile.keyStatus, 'external');

  const updated = await handler('ssh/profiles/update', {
    projectKey: 'project-a',
    profileId: created.value.profile.id,
    patch: { alias: 'renamed board' },
  }, undefined, {});
  assert.equal(updated.value.profile.alias, 'renamed board');

  const changes = await handler('ssh/host-key/changes', { projectKey: 'project-a' }, undefined, {});
  assert.equal(changes.ok, true);
  assert.deepEqual(changes.value.changes, []);

  const rotated = await handler('ssh/profiles/rotate', {
    projectKey: 'project-a',
    profileId: bootstrapped.profile.id,
    password: 'secret',
  }, undefined, {});
  assert.equal(rotated.ok, true);
  assert.notEqual(rotated.value.profile.keyId, bootstrapped.key.id);

  const deleted = await handler('ssh/profiles/delete', {
    projectKey: 'project-a',
    profileId: created.value.profile.id,
  }, undefined, {});
  assert.equal(deleted.ok, true);
  assert.equal(deleted.value.deleted, true);

  const repaired = await handler('ssh/profiles/repair', {
    projectKey: 'project-a',
    profileId: bootstrapped.profile.id,
    password: '',
  }, undefined, {});
  assert.equal(repaired.ok, false);
  assert.equal(repaired.error.code, 'ssh/bootstrap-blocked');

  const openHandler = createSerialLogRpcHandler({
    service: {
      sshProfileService: env.service,
      async openSshTerminal(options) {
        return env.sessionService.openSshTerminal({ ...options, profileResolved: true });
      },
    },
  });
  const opened = await openHandler('ssh/terminal/open', { profileId: bootstrapped.profile.id, projectKey: 'project-a' }, undefined, {});
  assert.equal(opened.ok, true);
  assert.equal(opened.value.session.terminal, true);
  assert.equal(opened.value.session.profileId, bootstrapped.profile.id);
  assert.equal(JSON.stringify(opened).includes('PRIVATE KEY'), false);

  let legacyOpenPayload = null;
  const legacyOpenHandler = createSerialLogRpcHandler({
    service: {
      async openSsh(options) {
        legacyOpenPayload = options;
        return { getInfo: () => ({ id: 'ssh-legacy-profile', transport: 'ssh', terminal: true, host: 'h', user: 'root', port: 22, state: 'connected' }) };
      },
    },
  });
  const legacyOpened = await legacyOpenHandler('ssh/open', { profileId: bootstrapped.profile.id, projectKey: 'project-a' }, undefined, {});
  assert.equal(legacyOpened.ok, true);
  assert.equal(legacyOpenPayload.profileId, bootstrapped.profile.id);
  assert.equal(legacyOpenPayload.projectKey, 'project-a');
  assert.equal(Object.hasOwn(legacyOpenPayload, 'host'), false);
});

test('SerialLogService: profileId/managedKey requests delegate to the profile service, including the legacy ssh/open entry', async () => {
  const opened = [];
  const profileService = {
    async openTerminal(options) {
      opened.push({ ...options });
      return {
        id: `ssh-profile-${opened.length}`,
        transport: 'ssh',
        terminal: true,
        getInfo() {
          return { id: `ssh-profile-${opened.length}`, transport: 'ssh', terminal: true, host: options.host ?? 'p', user: 'root', port: 22, state: 'connected' };
        },
      };
    },
    async bootstrapAndOpen(options) {
      opened.push({ bootstrap: true, ...options });
      const session = await this.openTerminal({ profileId: 'profile-boot', projectKey: options.projectKey });
      return { session, profile: { id: 'profile-boot', keyStatus: 'managed' }, key: { id: 'key-1' } };
    },
    async repair() {
      return { id: 'profile-boot', keyStatus: 'managed' };
    },
  };
  const service = new SerialLogService({
    createSshTerminalSession: () => {
      throw new Error('profile requests must not reach the raw terminal factory');
    },
  });
  service.setSshProfileService(profileService);

  const byProfile = await service.openSshTerminal({ profileId: 'profile-boot', projectKey: 'project-a', origin: 'ai' });
  assert.equal(byProfile.getInfo().profileId, undefined);
  assert.equal(opened[0].profileId, 'profile-boot');
  assert.equal(opened[0].origin, 'ai');

  const byLegacyOpen = await service.openSsh({ profileId: 'profile-boot', projectKey: 'project-a' });
  assert.equal(byLegacyOpen.terminal, true);
  assert.equal(opened[1].profileId, 'profile-boot');

  const bootstrapped = await service.openSshTerminal({
    managedKey: true,
    host: '10.0.0.30',
    user: 'root',
    port: 22,
    password: 'secret',
    projectKey: 'project-a',
  });
  assert.equal(bootstrapped.terminal, true);
  assert.equal(bootstrapped.profile.keyStatus, 'managed');
  assert.equal(opened[2].bootstrap, true);
  assert.equal(opened[2].password, 'secret');

  await assert.rejects(
    service.openSshTerminal({ managedKey: true, host: '10.0.0.30', user: 'root', port: 22, projectKey: 'project-a' }),
    (error) => error.code === 'ssh/bootstrap-blocked',
  );
});


test('SerialLogService + SshProfileService: managed bootstrap creates the PTY without re-entering the profile service', async () => {
  const env = createEnvironment();
  let nextId = 0;
  const created = [];
  const serialService = new SerialLogService({
    createSshTerminalSession: (options) => {
      const id = `serial-fake-${++nextId}`;
      created.push({ id, options });
      return {
        id,
        transport: 'ssh',
        terminal: true,
        host: options.host,
        user: options.user,
        port: options.port,
        async open() {},
        async close() {},
        getInfo() {
          return {
            id,
            transport: 'ssh',
            terminal: true,
            host: options.host,
            user: options.user,
            port: options.port,
            profileId: options.profileId,
            state: 'connected',
          };
        },
      };
    },
  });
  const profileService = new SshProfileService({
    profileStore: env.profileStore,
    keyStore: env.keyStore,
    hostKeyVerifier: env.hostKeyVerifier,
    sessionService: serialService,
    bootstrapService: env.bootstrapService,
    audit: null,
    projectKey: 'project-a',
    now: env.clock.now,
  });
  serialService.setSshProfileService(profileService);

  const result = await Promise.race([
    profileService.bootstrapAndOpen({
      projectKey: 'project-a',
      host: '10.0.0.20',
      user: 'root',
      port: 2222,
      password: 'secret',
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('profile bootstrap re-entered itself')), 2000)),
  ]);

  assert.equal(result.session.terminal, true);
  assert.equal(result.session.getInfo().profileId, result.profile.id);
  assert.equal(created.length, 1);
  assert.equal(JSON.stringify(created).includes('PRIVATE KEY'), false);
});
