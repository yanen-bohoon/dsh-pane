import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tailTimeout } from '../scripts/serial-cli.mjs';

test('serial-cli tail: missing --timeout defaults to six hours', () => {
  assert.equal(tailTimeout(undefined), 6 * 60 * 60 * 1000);
});

test('serial-cli tail: --timeout must be a positive value within seven days', () => {
  assert.equal(tailTimeout('15000'), 15000);
  assert.throws(() => tailTimeout('0'), /positive integer/);
  assert.throws(() => tailTimeout('-1'), /positive integer/);
  assert.throws(() => tailTimeout('abc'), /positive integer/);
  assert.throws(() => tailTimeout(String(8 * 24 * 60 * 60 * 1000)), /must not exceed/);
});
