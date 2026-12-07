import { DEFAULT_BAUD_RATE, SESSION_HISTORY_LIMIT, SESSION_HISTORY_STORAGE_KEY } from '../lib/settings-constants.js';
import { defaultSettingsStorage } from '../lib/settings-helpers.js';
import { textValue } from '../lib/values.js';

export function normalizeHistoryEntry(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
      const key = textValue(value.key);
      if (key === '') return null;
      const transport = value.transport === 'ssh' ? 'ssh' : 'serial';
      const origin = value.origin === 'ai' ? 'ai' : (value.origin === 'human' ? 'human' : 'unknown');
      const entry = {
        key,
        transport,
        origin,
        label: textValue(value.label),
        name: textValue(value.name),
        deviceLabel: textValue(value.deviceLabel),
        dshSessionId: textValue(value.dshSessionId),
        projectKey: textValue(value.projectKey),
        lastSessionId: textValue(value.lastSessionId),
        createdAt: Number.isFinite(value.createdAt) ? value.createdAt : null,
        lastUsedAt: Number.isFinite(value.lastUsedAt) ? value.lastUsedAt : null,
        archivedAt: Number.isFinite(value.archivedAt) ? value.archivedAt : null,
        lines: Array.isArray(value.lines)
          ? value.lines
            .filter(line => line !== null && typeof line === 'object' && typeof line.text === 'string')
            .slice(-100)
            .map(line => Object.freeze({
              text: line.text.slice(0, 512),
              hostTime: Number.isFinite(line.hostTime) ? line.hostTime : null,
              source: typeof line.source === 'string' ? line.source : null,
              kind: typeof line.kind === 'string' ? line.kind : null,
            }))
          : [],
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

export class SerialLogHistoryStore {
      #storage;
      #entries = [];

      constructor(storage = defaultSettingsStorage()) {
        this.#storage = storage ?? null;
        this.load();
      }

      load = () => {
        const storage = this.#storage;
        if (storage === null || typeof storage.getItem !== 'function') {
          this.#entries = [];
          return this.#entries;
        }
        let raw;
        try {
          raw = storage.getItem(SESSION_HISTORY_STORAGE_KEY);
        } catch {
          this.#entries = [];
          return this.#entries;
        }
        if (raw === null || raw === undefined || raw === '') {
          this.#entries = [];
          return this.#entries;
        }
        try {
          const parsed = JSON.parse(raw);
          const list = Array.isArray(parsed) ? parsed : [];
          this.#entries = list.map(normalizeHistoryEntry).filter(Boolean).slice(0, SESSION_HISTORY_LIMIT);
        } catch {
          this.#entries = [];
        }
        return this.#entries;
      };

      list = () => this.#entries.slice();

      remember = (value) => {
        const entry = normalizeHistoryEntry(value);
        if (entry === null) return null;
        const next = [entry, ...this.#entries.filter(item => item.key !== entry.key)]
          .slice(0, SESSION_HISTORY_LIMIT);
        this.#entries = next;
        this.#persist();
        return entry;
      };

      clear = () => {
        this.#entries = [];
        this.#persist();
      };

      remove = (key) => {
        if (typeof key !== 'string' || key === '') return false;
        const next = this.#entries.filter((entry) => entry.key !== key);
        if (next.length === this.#entries.length) return false;
        this.#entries = next;
        this.#persist();
        return true;
      };

      markArchived = (key, at = Date.now()) => {
        if (typeof key !== 'string' || key === '') return null;
        let changed = false;
        this.#entries = this.#entries.map((entry) => {
          if (entry.key !== key) return entry;
          changed = true;
          return Object.freeze({ ...entry, archivedAt: Number.isFinite(at) ? at : Date.now() });
        });
        if (changed) this.#persist();
        return this.#entries.find(entry => entry.key === key) ?? null;
      };

      #persist() {
        const storage = this.#storage;
        if (storage === null || typeof storage.setItem !== 'function') return;
        try {
          storage.setItem(SESSION_HISTORY_STORAGE_KEY, JSON.stringify(this.#entries));
        } catch {
          // History is best-effort; a full localStorage must not break the panel.
        }
      }
    }
