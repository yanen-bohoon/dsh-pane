import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SshProfileModel } from '../client-src/model/ssh-profile-model.js';

function profile(id, alias = '') {
  return { id, alias, host: `${id}.example`, user: 'dev', port: 22, authMode: 'managed' };
}

function ok(result) {
  return { ok: true, value: result };
}

test('SshProfileModel: refresh maps profiles and host-key changes into its snapshot', async () => {
  const model = new SshProfileModel({
    list: async () => ok({ profiles: [profile('b', 'zeta'), profile('a', 'alpha')], hostKeyChanges: [] }),
  });

  assert.equal(model.getSnapshot().sshProfilesStatus, 'idle');
  await model.refresh();

  const snapshot = model.getSnapshot();
  assert.equal(snapshot.sshProfilesStatus, 'ready');
  assert.deepEqual(snapshot.sshProfiles.map(entry => entry.id), ['b', 'a']);
  assert.equal(snapshot.sshHostKeyNotice, null);
  assert.deepEqual(model.profiles.map(entry => entry.id), ['b', 'a']);
});

test('SshProfileModel: a failed list turns into an error state, not a throw', async () => {
  const model = new SshProfileModel({
    list: async () => ({ ok: false, error: { code: 'ssh/profile-service-unavailable', message: 'nope' } }),
  });

  const result = await model.refresh();

  assert.equal(result.ok, false);
  const snapshot = model.getSnapshot();
  assert.equal(snapshot.sshProfilesStatus, 'error');
  assert.equal(snapshot.sshProfilesError.code, 'ssh/profile-service-unavailable');
});

test('SshProfileModel: refresh is single-flight', async () => {
  let calls = 0;
  const model = new SshProfileModel({
    list: async () => {
      calls += 1;
      return ok({ profiles: [] });
    },
  });

  await Promise.all([model.refresh(), model.refresh()]);
  assert.equal(calls, 1);
});

test('SshProfileModel: mutating calls carry the project key and merge the returned profile', async () => {
  const seen = [];
  const model = new SshProfileModel({
    projectKey: 'proj-1',
    repair: async payload => { seen.push(['repair', payload]); return ok({ profile: profile('p1', 'beta') }); },
    rotate: async payload => { seen.push(['rotate', payload]); return ok({ profile: profile('p1', 'beta') }); },
    update: async payload => { seen.push(['update', payload]); return ok({ profile: profile('p2', 'alpha') }); },
    remove: async payload => { seen.push(['remove', payload]); return { ok: true }; },
  });

  await model.repair('p1', 'pw');
  await model.rotate('p1', 'pw');
  await model.update('p2', { user: 'root' });
  await model.remove('p1');

  assert.deepEqual(seen[0], ['repair', { projectKey: 'proj-1', profileId: 'p1', password: 'pw' }]);
  assert.deepEqual(seen[2], ['update', { projectKey: 'proj-1', profileId: 'p2', patch: { user: 'root' } }]);
  assert.deepEqual(model.profiles.map(entry => entry.alias), ['alpha']);
});

test('SshProfileModel: missing service answers with a stable error code', async () => {
  const model = new SshProfileModel({});

  assert.equal(model.canList, false);
  assert.deepEqual(await model.refresh(), null);
  assert.equal((await model.repair('p1', 'pw')).error.code, 'serialLog/ssh-profiles-unavailable');
  assert.equal((await model.remove('p1')).error.code, 'serialLog/ssh-profiles-unavailable');
});

test('SshProfileModel: subscribers see snapshots and stop after dispose', async () => {
  const model = new SshProfileModel({ list: async () => ok({ profiles: [profile('p1')] }) });
  const seen = [];
  const unsubscribe = model.subscribe(snapshot => seen.push(snapshot));

  await model.refresh();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].sshProfilesStatus, 'ready');

  unsubscribe();
  await model.refresh();
  assert.equal(seen.length, 1);

  model.dispose();
  assert.equal(model.disposed, true);
  assert.equal((await model.refresh()), null);
});

test('SshProfileModel: mergeProfile replaces by id and sorts by alias', () => {
  const model = new SshProfileModel({});

  model.mergeProfile(profile('p2', 'zeta'));
  model.mergeProfile(profile('p1', 'alpha'));
  model.mergeProfile({ ...profile('p2', 'aaa'), host: 'changed.example' });

  assert.deepEqual(model.profiles.map(entry => entry.alias), ['aaa', 'alpha']);
  assert.equal(model.profiles[0].host, 'changed.example');
  assert.equal(model.profileById('p1').id, 'p1');
  assert.equal(model.profileById(''), null);
});
