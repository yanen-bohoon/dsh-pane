import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originForChannel, resolveSessionOrigin } from '../host/session-origin.js';

test('session origin: the channel decides, a caller-supplied origin cannot override it', () => {
  assert.equal(resolveSessionOrigin({ channel: 'panel', origin: 'ai' }), 'human');
  assert.equal(resolveSessionOrigin({ channel: 'cli', origin: 'human' }), 'ai');
  assert.equal(resolveSessionOrigin({ channel: 'tool' }), 'ai');
  assert.equal(originForChannel('panel'), 'human');
  assert.equal(originForChannel('cli'), 'ai');
  assert.equal(originForChannel('tool'), 'ai');
});

test('session origin: direct calls keep the legacy explicit origin', () => {
  assert.equal(resolveSessionOrigin({ origin: 'ai' }), 'ai');
  assert.equal(resolveSessionOrigin({ origin: 'human' }), 'human');
  assert.equal(resolveSessionOrigin({}), 'human');
  assert.equal(resolveSessionOrigin(), 'human');
});
