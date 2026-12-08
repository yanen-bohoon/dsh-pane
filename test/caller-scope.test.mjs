import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCallerScopeResolver } from '../host/caller-scope.js';

const store = (map) => ({ get: (id) => map[id] ?? null });

test('caller scope: the project is the Session cwd from the header', () => {
  const resolve = createCallerScopeResolver({
    sessions: store({ s1: { header: { cwd: 'C:\\work\\a' } } }),
  });

  assert.equal(resolve('s1'), 'C:\\work\\a');
});

test('caller scope: a session exposing cwd directly still resolves', () => {
  const resolve = createCallerScopeResolver({ sessions: store({ s1: { cwd: '/work/b' } }) });

  assert.equal(resolve('s1'), '/work/b');
});

test('caller scope: an unknown or absent session falls back, never widens', () => {
  const resolve = createCallerScopeResolver({ sessions: store({}), fallback: null });

  assert.equal(resolve('missing'), null);
  assert.equal(resolve(''), null);
  assert.equal(resolve(undefined), null);
  assert.equal(resolve(42), null);
});

test('caller scope: a throwing store is a missing project, not a crash', () => {
  const resolve = createCallerScopeResolver({
    sessions: { get: () => { throw new Error('no such session'); } },
  });

  assert.equal(resolve('s1'), null);
});

test('caller scope: a UI key with the session- prefix still finds its session', () => {
  const resolve = createCallerScopeResolver({
    sessions: store({ 'b263f2d8': { header: { cwd: 'C:\\work\\a' } } }),
  });

  assert.equal(resolve('session-b263f2d8'), 'C:\\work\\a');
});

test('caller scope: a store that only lists still resolves by exact id', () => {
  const resolve = createCallerScopeResolver({
    sessions: {
      get: () => null,
      list: () => [{ id: 'session-b263f2d8', header: { cwd: '/work/c' } }],
    },
  });

  assert.equal(resolve('session-b263f2d8'), '/work/c');
});

test('caller scope: no session service keeps the fallback', () => {
  assert.equal(createCallerScopeResolver({ sessions: null })( 's1'), null);
  assert.equal(createCallerScopeResolver({ sessions: {}, fallback: 'C:\\work\\z' })('s1'), 'C:\\work\\z');
});

test('caller scope: a session without a usable cwd does not become a project', () => {
  const resolve = createCallerScopeResolver({
    sessions: store({
      empty: { header: { cwd: '' } },
      wrong: { header: { cwd: 7 } },
      none: { header: {} },
    }),
  });

  assert.equal(resolve('empty'), null);
  assert.equal(resolve('wrong'), null);
  assert.equal(resolve('none'), null);
});
