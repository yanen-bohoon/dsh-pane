// Persistent device list, separate from session history.
//
// A device is something you connect to (a COM port identity or an SSH
// endpoint). A history record is one session's log. They used to share a single
// store — 设备管理 was derived from history — so deleting a history row also
// forgot the device. They are different lifetimes: forgetting a past session
// must not make the device disappear from 设备管理.
import { DEFAULT_BAUD_RATE, DEVICE_STORAGE_KEY, DEVICE_STORE_LIMIT } from '../lib/settings-constants.js';
import { defaultSettingsStorage } from '../lib/settings-helpers.js';
import { textValue } from '../lib/values.js';

/**
 * A device record: the fields needed to show the row and reconnect to it.
 *
 * Deliberately no `lines`, `archivedAt` or `lastSessionId` — those belong to a
 * session, not to the device.
 */
export function normalizeDeviceEntry(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const key = textValue(value.key);
  if (key === '') return null;
  const transport = value.transport === 'ssh' ? 'ssh' : 'serial';
  const entry = {
    key,
    transport,
    label: textValue(value.label),
    name: textValue(value.name),
    deviceLabel: textValue(value.deviceLabel),
    projectKey: textValue(value.projectKey),
    dshSessionId: textValue(value.dshSessionId),
    createdAt: Number.isFinite(value.createdAt) ? value.createdAt : null,
    lastUsedAt: Number.isFinite(value.lastUsedAt) ? value.lastUsedAt : null,
  };
  if (transport === 'ssh') {
    entry.host = textValue(value.host);
    entry.user = textValue(value.user);
    entry.port = Number.isInteger(value.port) ? value.port : 22;
    entry.identityFile = textValue(value.identityFile);
    entry.profileId = textValue(value.profileId);
    entry.authMode = value.authMode === 'external'
      ? 'external'
      : (value.authMode === 'managed' || entry.profileId !== '' ? 'managed' : 'legacy');
    entry.terminal = value.terminal === true;
  } else {
    entry.path = textValue(value.path);
    entry.stableId = textValue(value.stableId);
    entry.baudRate = Number.isInteger(value.baudRate) && value.baudRate > 0 ? value.baudRate : DEFAULT_BAUD_RATE;
    entry.kind = value.kind === 'native' || value.kind === 'bridge' ? value.kind : 'unknown';
    entry.presencePolicy = value.presencePolicy === 'intermittent' ? 'intermittent' : 'strict';
    entry.dataBits = [5, 6, 7, 8].includes(value.dataBits) ? value.dataBits : 8;
    entry.parity = value.parity === 'even' || value.parity === 'odd' ? value.parity : 'none';
    entry.stopBits = value.stopBits === 2 ? 2 : 1;
    entry.flow = value.flow === 'rtscts' ? 'rtscts' : 'none';
    entry.rts = value.rts === true;
    entry.dtr = value.dtr === true;
    entry.autoReconnect = value.autoReconnect === true;
  }
  return Object.freeze(entry);
}

export class SerialLogDeviceStore {
  #storage;
  #entries = [];
  #initialized = false;

  constructor(storage = defaultSettingsStorage()) {
    this.#storage = storage ?? null;
    this.load();
  }

  load = () => {
    const storage = this.#storage;
    if (storage === null || typeof storage.getItem !== 'function') {
      this.#entries = [];
      this.#initialized = false;
      return this.#entries;
    }
    let raw;
    try {
      raw = storage.getItem(DEVICE_STORAGE_KEY);
    } catch {
      this.#entries = [];
      this.#initialized = false;
      return this.#entries;
    }
    // "Never written" and "written empty" are different: the first is a fresh
    // install that may seed from history, the second is a user who deleted
    // every device and must stay empty.
    this.#initialized = raw !== null && raw !== undefined;
    if (raw === null || raw === undefined || raw === '') {
      this.#entries = [];
      return this.#entries;
    }
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [];
      this.#entries = list.map(normalizeDeviceEntry).filter(Boolean).slice(0, DEVICE_STORE_LIMIT);
    } catch {
      this.#entries = [];
    }
    return this.#entries;
  };

  list = () => this.#entries.slice();

  isInitialized = () => this.#initialized;

  remember = (value) => {
    const entry = normalizeDeviceEntry(value);
    if (entry === null) return null;
    const next = [entry, ...this.#entries.filter(item => item.key !== entry.key)]
      .slice(0, DEVICE_STORE_LIMIT);
    this.#entries = next;
    this.#persist();
    return entry;
  };

  remove = (key) => {
    if (typeof key !== 'string' || key === '') return false;
    const next = this.#entries.filter((entry) => entry.key !== key);
    if (next.length === this.#entries.length) return false;
    this.#entries = next;
    this.#persist();
    return true;
  };

  clear = () => {
    this.#entries = [];
    this.#persist();
  };

  #persist() {
    this.#initialized = true;
    const storage = this.#storage;
    if (storage === null || typeof storage.setItem !== 'function') return;
    try {
      storage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(this.#entries));
    } catch {
      // The device list is best-effort; a full localStorage must not break the panel.
    }
  }
}
