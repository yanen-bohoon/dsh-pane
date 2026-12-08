import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boot,
  byClass,
  findAll,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  singleton,
} from './client-harness.mjs';

const MANAGED_PROFILE = {
  id: 'profile-managed',
  alias: 'dev board',
  host: '10.0.0.40',
  user: 'root',
  port: 2222,
  authMode: 'managed',
  keyId: 'key-1',
  keyState: 'ready',
  keyStatus: 'managed',
  keyFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  hostKeyFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  hostKeyPolicy: 'dev-auto',
  lastConnectedAt: 1000,
};

const EXTERNAL_PROFILE = {
  ...MANAGED_PROFILE,
  id: 'profile-external',
  alias: 'lab key',
  authMode: 'external',
  keyId: null,
  keyStatus: 'external',
  identityFile: 'C:\\keys\\id_ed25519',
};

const MISSING_PROFILE = {
  ...MANAGED_PROFILE,
  id: 'profile-missing',
  alias: 'reflashed board',
  keyState: 'key-missing',
  keyStatus: 'needs-reauthorization',
};

const HOST_KEY_CHANGE = {
  id: 'host-key-event-1',
  type: 'ssh/host-key-auto-updated',
  result: 'auto-accepted',
  host: '10.0.0.40',
  port: 2222,
  oldFingerprint: 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  newFingerprint: 'SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
  at: 2000,
  profileId: 'profile-managed',
  projectKey: 'project-a',
  sessionId: 'dsh-session-1',
};

function sshSession(overrides = {}) {
  return {
    id: 'ssh-1',
    transport: 'ssh',
    terminal: true,
    host: '10.0.0.40',
    user: 'root',
    port: 2222,
    label: 'root@10.0.0.40',
    state: 'connected',
    cols: 120,
    rows: 30,
    ...overrides,
  };
}

function profileRouter(overrides = {}) {
  return makeRouter({
    'serialLog/ssh/profiles/list': {
      ok: true,
      value: {
        profiles: [MANAGED_PROFILE, EXTERNAL_PROFILE, MISSING_PROFILE],
        hostKeyChanges: [HOST_KEY_CHANGE],
        hostKeyPolicy: 'dev-auto',
      },
    },
    ...overrides,
  });
}

test('SSH profile list loads managed/external/needs-reauthorization states and a non-blocking host-key notice', async () => {
  const booted = boot({ router: profileRouter() });
  await prepare(booted);
  await booted.logModel.refreshSshProfiles();
  const snapshot = booted.logModel.getSnapshot();
  assert.deepEqual(
    [...snapshot.sshProfiles].map(profile => profile.keyStatus),
    ['managed', 'external', 'needs-reauthorization'],
  );
  assert.equal(snapshot.sshHostKeyNotice.profileId, 'profile-managed');
  assert.equal(snapshot.sshHostKeyNotice.oldFingerprint, HOST_KEY_CHANGE.oldFingerprint);
  assert.equal(snapshot.sshHostKeyNotice.newFingerprint, HOST_KEY_CHANGE.newFingerprint);

  booted.logModel.attachSession(sshSession({ id: 'ssh-profile-1', profileId: 'profile-managed' }));
  const tree = renderPanel(booted).tree;
  const notice = singleton(byClass(tree, 'dsl-ssh-hostkey-notice'), () => true, 'host-key notice');
  assert.match(flattenText(notice), /主机指纹已变化/);
  assert.match(flattenText(notice), /AAAAAAAA/);
  assert.match(flattenText(notice), /BBBB/);
  const statusBadges = findAll(tree, node => node.props?.['data-dsl-key-status']);
  assert.equal(statusBadges.some(node => node.props['data-dsl-key-status'] === 'managed'), true);
  assert.match(flattenText(statusBadges.find(node => node.props['data-dsl-key-status'] === 'managed')), /托管密钥/);
});

test('the SSH draft card offers managed/external/legacy modes and selecting a profile fills the connection fields', async () => {
  const booted = boot({ router: profileRouter() });
  await prepare(booted);
  await booted.logModel.refreshSshProfiles();
  booted.logModel.openSshLogin();
  const tree = renderPanel(booted).tree;
  const form = singleton(byClass(tree, 'dsl-ssh-draft-body'), () => true, 'SSH draft body');
  const selects = findAll(form, node => node.type === 'select' && node.props?.['data-dsl-ssh-field']);
  assert.deepEqual(
    selects.map(node => node.props['data-dsl-ssh-field']),
    ['authMode', 'profileId'],
  );
  const authModeOptions = findAll(selects[0], node => node.type === 'option').map(node => node.props.value);
  assert.deepEqual(authModeOptions, ['managed', 'external', 'legacy']);

  booted.logModel.selectSshProfile('profile-external');
  const selected = booted.logModel.getSnapshot();
  assert.equal(selected.sshForm.profileId, 'profile-external');
  assert.equal(selected.sshForm.host, '10.0.0.40');
  assert.equal(selected.sshForm.user, 'root');
  assert.equal(selected.sshForm.port, '2222');
  assert.equal(selected.sshForm.authMode, 'external');
  assert.equal(selected.sshForm.identityFile, 'C:\\keys\\id_ed25519');
  assert.equal(selected.sshForm.password, '');
});

test('managed first connection sends managedKey + one-time password and adopts the returned profile without keeping the password', async () => {
  let openPayload = null;
  const booted = boot({
    router: profileRouter({
      'serialLog/ssh/terminal/open': payload => {
        openPayload = payload;
        return {
          ok: true,
          value: {
            session: sshSession({ id: 'ssh-managed-1', profileId: 'profile-managed' }),
            profile: MANAGED_PROFILE,
          },
        };
      },
    }),
  });
  await prepare(booted);
  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({
    authMode: 'managed',
    host: '10.0.0.40',
    user: 'root',
    port: '2222',
    password: 'one-time-secret',
  });
  const result = await booted.logModel.submitSshLogin();
  assert.equal(result.ok, true);
  assert.equal(openPayload.managedKey, true);
  assert.equal(openPayload.password, 'one-time-secret');
  assert.equal(openPayload.host, '10.0.0.40');
  assert.equal(openPayload.user, 'root');
  assert.equal(openPayload.port, 2222);
  assert.equal(Object.hasOwn(openPayload, 'profileId'), false);

  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sshFormOpen, false);
  assert.equal(snapshot.sshForm.password, '');
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['ssh-managed-1']);
  assert.equal(snapshot.sshProfiles.some(profile => profile.id === 'profile-managed'), true);
  assert.equal(JSON.stringify(snapshot).includes('one-time-secret'), false);
  assert.equal(JSON.stringify(snapshot).includes('PRIVATE KEY'), false);
});

test('managed-key first connection without a password is rejected before any RPC', async () => {
  let calls = 0;
  const booted = boot({
    router: profileRouter({
      'serialLog/ssh/terminal/open': () => {
        calls += 1;
        return { ok: false, error: { code: 'unexpected', message: 'must not be called' } };
      },
    }),
  });
  await prepare(booted);
  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({ authMode: 'managed', host: '10.0.0.40', user: 'root', port: '2222' });
  const result = await booted.logModel.submitSshLogin();
  assert.equal(result.ok, false);
  assert.equal(calls, 0);
  assert.equal(booted.logModel.getSnapshot().sshStatus, 'error');
});

test('repairSshProfile re-authorizes a key-missing profile and merges the updated status', async () => {
  const repairedProfile = { ...MISSING_PROFILE, keyState: 'ready', keyStatus: 'managed' };
  const repairCalls = [];
  const booted = boot({
    router: profileRouter({
      'serialLog/ssh/profiles/repair': payload => {
        repairCalls.push(payload);
        return { ok: true, value: { profile: repairedProfile } };
      },
    }),
  });
  await prepare(booted);
  await booted.logModel.refreshSshProfiles();
  const result = await booted.logModel.repairSshProfile('profile-missing', 'one-time-secret');
  assert.equal(result.ok, true);
  assert.deepEqual({ ...repairCalls[0] }, { projectKey: 'io-workbench-default', profileId: 'profile-missing', password: 'one-time-secret' });
  const profile = booted.logModel.getSnapshot().sshProfiles.find(entry => entry.id === 'profile-missing');
  assert.equal(profile.keyStatus, 'managed');
  assert.equal(profile.keyState, 'ready');
});

test('repairSshProfile without a password reports BLOCKED and never calls the Host', async () => {
  let calls = 0;
  const booted = boot({
    router: profileRouter({
      'serialLog/ssh/profiles/repair': () => {
        calls += 1;
        return { ok: true, value: { profile: MISSING_PROFILE } };
      },
    }),
  });
  await prepare(booted);
  const result = await booted.logModel.repairSshProfile('profile-missing', '');
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ssh/bootstrap-blocked');
  assert.equal(calls, 0);
});

test('SSH history reopens a managed profile instead of falling back to an empty legacy form', async () => {
  let sessions = [{
    id: 'ssh-history-1',
    transport: 'ssh',
    host: '10.0.0.40',
    user: 'root',
    port: 2222,
    label: 'root@10.0.0.40',
    terminal: true,
    profileId: 'profile-managed',
    state: 'connected',
  }];
  let openPayload = null;
  const router = makeRouter({
    'serialLog/session/list': () => ({ ok: true, value: { sessions } }),
    'serialLog/ssh/terminal/open': (payload) => {
      openPayload = payload;
      return {
        ok: true,
        value: {
          session: sshSession({ id: 'ssh-history-2', profileId: 'profile-managed' }),
          profile: MANAGED_PROFILE,
        },
      };
    },
  });
  const booted = await prepare(boot({ router }));
  const entry = booted.logModel.getSnapshot().reusableDevices.find(item => item.transport === 'ssh');
  assert.ok(entry);
  assert.equal(entry.authMode, 'managed');
  assert.equal(entry.profileId, 'profile-managed');
  sessions = [];
  await booted.logModel.refreshSessions();
  const result = await booted.logModel.startHistorySession(entry.key);
  assert.equal(result.ok, true);
  assert.equal(openPayload.profileId, 'profile-managed');
  assert.equal(Object.hasOwn(openPayload, 'authMode'), false);
});
