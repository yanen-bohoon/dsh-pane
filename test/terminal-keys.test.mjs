import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEY_DEFINITIONS,
  KEY_NAMES,
  normalizeKeyName,
  keyEventToBytes,
} from '../host/terminal-keys.js';

test('terminal-keys: the canonical table keeps the xterm byte encodings stable', () => {
  assert.deepEqual(KEY_NAMES, [
    'Tab', 'Enter', 'Escape', 'Up', 'Down', 'Left', 'Right', 'Home', 'End',
    'PageUp', 'PageDown', 'Delete', 'Backspace', 'Ctrl+C', 'Ctrl+D', 'Ctrl+Z', 'Ctrl+L',
  ]);

  const bytes = Object.fromEntries(KEY_DEFINITIONS);
  assert.equal(bytes.Tab, '\t');
  assert.equal(bytes.Enter, '\r');
  assert.equal(bytes.Up, '\x1b[A');
  assert.equal(bytes.PageUp, '\x1b[5~');
  assert.equal(bytes.Delete, '\x1b[3~');
  assert.equal(bytes.Backspace, '\x7f');
  assert.equal(bytes['Ctrl+C'], '\x03');
});

test('terminal-keys: names are matched case-insensitively and trimmed', () => {
  assert.equal(normalizeKeyName('enter')?.name, 'Enter');
  assert.equal(normalizeKeyName('  pageup  ')?.name, 'PageUp');
  assert.equal(normalizeKeyName('ctrl+l')?.bytes, '\x0c');
  assert.equal(normalizeKeyName('nope'), null);
  assert.equal(normalizeKeyName(42), null);
});

test('terminal-keys: KeyboardEvents map onto the same byte table', () => {
  assert.equal(keyEventToBytes({ key: 'ArrowUp' }), '\x1b[A');
  assert.equal(keyEventToBytes({ key: 'PageDown' }), '\x1b[6~');
  assert.equal(keyEventToBytes({ key: 'Tab' }), '\t');
  assert.equal(keyEventToBytes({ key: 'Enter' }), '\r');
  assert.equal(keyEventToBytes({ key: 'Backspace' }), '\x7f');
  assert.equal(keyEventToBytes({ key: 'Escape' }), '\x1b');
  assert.equal(keyEventToBytes({ key: 'a' }), 'a');
  assert.equal(keyEventToBytes({ key: 'A', shiftKey: true }), 'A');
});

test('terminal-keys: Ctrl+letter becomes the control byte and other modifiers are left alone', () => {
  assert.equal(keyEventToBytes({ key: 'c', ctrlKey: true }), '\x03');
  assert.equal(keyEventToBytes({ key: 'Z', ctrlKey: true }), '\x1a');
  assert.equal(keyEventToBytes({ key: 'a', ctrlKey: true, shiftKey: true }), null);
  assert.equal(keyEventToBytes({ key: 'x', altKey: true }), null);
  assert.equal(keyEventToBytes({ key: 'x', metaKey: true }), null);
  assert.equal(keyEventToBytes(null), null);
  assert.equal(keyEventToBytes({}), null);
});
