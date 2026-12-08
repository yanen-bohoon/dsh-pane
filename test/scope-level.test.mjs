import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCOPE_LEVEL, SCOPE_LEVELS, entryVisible, normalizeScopeLevel, resolveScope,
} from '../host/project-scope.js';

const entry = (overrides = {}) => ({ projectKey: 'C:/work/a', dshSessionId: 'sess-1', ...overrides });

test('scope level: an unknown or absent level is the default, never the widest', () => {
  assert.equal(DEFAULT_SCOPE_LEVEL, 'project');
  assert.deepEqual([...SCOPE_LEVELS], ['global', 'project', 'session']);
  assert.equal(normalizeScopeLevel('everything'), 'project');
  assert.equal(normalizeScopeLevel(undefined), 'project');
  assert.equal(normalizeScopeLevel('global'), 'global');
  assert.equal(normalizeScopeLevel('session'), 'session');
});

test('scope level: global sees every project and every session', () => {
  const scope = resolveScope({ level: 'global' });

  assert.equal(entryVisible(entry(), scope), true);
  assert.equal(entryVisible(entry({ projectKey: 'C:/work/b', dshSessionId: 'sess-9' }), scope), true);
  assert.equal(entryVisible(entry({ projectKey: '', dshSessionId: '' }), scope), true);
});

test('scope level: project compares the workspace and nothing else', () => {
  const scope = resolveScope({ level: 'project', projectKey: 'C:/work/a' });

  assert.equal(entryVisible(entry(), scope), true);
  assert.equal(entryVisible(entry({ dshSessionId: 'other' }), scope), true, 'the session is not the project');
  assert.equal(entryVisible(entry({ projectKey: 'C:/work/b' }), scope), false);
  assert.equal(entryVisible(entry({ projectKey: '' }), scope), false, 'an unscoped record is not this project');
});

test('scope level: session shows only what the caller session created', () => {
  const scope = resolveScope({ level: 'session', dshSessionId: 'sess-1' });

  assert.equal(entryVisible(entry(), scope), true);
  assert.equal(entryVisible(entry({ dshSessionId: 'sess-2' }), scope), false);
  assert.equal(entryVisible(entry({ dshSessionId: '' }), scope), false);
  assert.equal(entryVisible(entry({ projectKey: 'C:/work/b' }), scope), true, 'same session, other project path');
});

test('scope level: a session scope with no caller id matches nothing', () => {
  const scope = resolveScope({ level: 'session', dshSessionId: '   ' });

  assert.equal(scope.dshSessionId, null);
  assert.equal(entryVisible(entry(), scope), false, 'an unidentified caller must not see everything');
});

test('scope level: no scope at all keeps the old unfiltered behaviour', () => {
  assert.equal(entryVisible(entry(), null), true);
  assert.equal(entryVisible(entry(), undefined), true);
});
