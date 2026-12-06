/**
 * Canonical key encodings shared by the SSH terminal tool (Host) and the
 * xterm.js key handler (Client).
 *
 * `KEY_DEFINITIONS` is the single source of truth for named keys: the bytes are
 * the standard xterm encodings a local terminal sends to a remote shell. The
 * Host exposes the names through `ssh_terminal keys`; the Client maps
 * KeyboardEvents onto the same table so human and agent input cannot drift.
 *
 * This module is browser-safe: it must not import Node built-ins. `keysToBytes`
 * (which needs Buffer) lives in `ssh-tool.js`.
 */
export const KEY_DEFINITIONS = Object.freeze([
  ['Tab', '\t'],
  ['Enter', '\r'],
  ['Escape', '\x1b'],
  ['Up', '\x1b[A'],
  ['Down', '\x1b[B'],
  ['Left', '\x1b[D'],
  ['Right', '\x1b[C'],
  ['Home', '\x1b[H'],
  ['End', '\x1b[F'],
  ['PageUp', '\x1b[5~'],
  ['PageDown', '\x1b[6~'],
  ['Delete', '\x1b[3~'],
  ['Backspace', '\x7f'],
  ['Ctrl+C', '\x03'],
  ['Ctrl+D', '\x04'],
  ['Ctrl+Z', '\x1a'],
  ['Ctrl+L', '\x0c'],
]);

const KEY_BY_LOWER = new Map(KEY_DEFINITIONS.map(([name, bytes]) => [name.toLowerCase(), { name, bytes }]));

export const KEY_NAMES = KEY_DEFINITIONS.map(([name]) => name);

/** KeyboardEvent.key values that differ from the canonical key names. */
const EVENT_KEY_ALIASES = Object.freeze({
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  tab: 'Tab',
  enter: 'Enter',
  escape: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
});

/**
 * Resolve a user-supplied key name to its canonical name and bytes.
 *
 * @param {unknown} value
 * @returns {{ name: string, bytes: string } | null}
 */
export function normalizeKeyName(value) {
  if (typeof value !== 'string') return null;
  const entry = KEY_BY_LOWER.get(value.trim().toLowerCase());
  return entry === undefined ? null : entry;
}

/**
 * Translate a KeyboardEvent-like object into the bytes xterm would send.
 * Returns null when the event is not a terminal-local key that should be
 * translated (modified keys other than Ctrl+letter, non-string keys, etc.).
 *
 * @param {{ key?: unknown, ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean, shiftKey?: boolean } | null} event
 * @returns {string | null}
 */
export function keyEventToBytes(event) {
  if (event === null || typeof event !== 'object' || typeof event.key !== 'string') return null;
  const key = event.key;
  const ctrl = event.ctrlKey === true;
  const alt = event.altKey === true;
  const meta = event.metaKey === true;
  const shift = event.shiftKey === true;
  if (ctrl && !alt && !meta && !shift && /^[a-zA-Z]$/.test(key)) {
    return String.fromCharCode(key.toUpperCase().charCodeAt(0) - 64);
  }
  const canonical = EVENT_KEY_ALIASES[key.toLowerCase()];
  if (canonical !== undefined) return normalizeKeyName(canonical)?.bytes ?? null;
  if (!ctrl && !alt && !meta && key.length === 1) return key;
  return null;
}
