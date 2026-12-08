import { SETTINGS_DEFAULTS, SETTINGS_KEYS, SETTINGS_STORAGE_KEY, EMPTY_LINES } from '../lib/settings-constants.js';
import { defaultSettingsStorage, normalizeSettingsValue, settingsFailure, settingsFieldError, settingsFieldErrorReason } from '../lib/settings-helpers.js';
import { errorMessage } from '../lib/settings-helpers.js';

export class SerialLogSettingsStore {
      #storage;
      #settings = SETTINGS_DEFAULTS;
      #errors = EMPTY_LINES;

      constructor(storage = defaultSettingsStorage()) {
        this.#storage = storage ?? null;
      }

      get = () => this.#settings;

      getSettings = () => this.#settings;

      getErrors = () => this.#errors;

      get errors() {
        return this.#errors;
      }

      loadSettings = () => this.load();

      #commit(settings, errors) {
        const value = { ...settings };
        Object.defineProperty(value, 'errors', {
          value: Object.freeze([...errors]),
          enumerable: false,
          configurable: false,
        });
        this.#settings = Object.freeze(value);
        this.#errors = Object.freeze([...errors]);
        return this.#settings;
      }

      load = () => {
        const defaults = { ...SETTINGS_DEFAULTS };
        const errors = [];
        const storage = this.#storage;
        if (storage === null || typeof storage.getItem !== 'function') {
          return this.#commit(defaults, errors);
        }

        let raw;
        try {
          raw = storage.getItem(SETTINGS_STORAGE_KEY);
        } catch (error) {
          errors.push(settingsFieldError('storage', errorMessage(error)));
          return this.#commit(defaults, errors);
        }
        if (raw === null || raw === undefined || raw === '') {
          return this.#commit(defaults, errors);
        }

        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (error) {
          errors.push(settingsFieldError('root', `stored JSON could not be parsed: ${errorMessage(error)}`));
          return this.#commit(defaults, errors);
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          errors.push(settingsFieldError('root', 'stored settings must be a JSON object'));
          return this.#commit(defaults, errors);
        }

        const next = { ...SETTINGS_DEFAULTS };
        for (const key of SETTINGS_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(parsed, key)) continue;
          const value = parsed[key];
          const reason = settingsFieldErrorReason(key, value);
          if (reason !== null) {
            errors.push(settingsFieldError(key, reason, value));
            continue;
          }
          next[key] = normalizeSettingsValue(key, value);
        }
        return this.#commit(next, errors);
      };

      save = (patch) => {
        if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
          return settingsFailure('serialLog/settings-invalid', 'settings patch must be an object');
        }
        const next = { ...this.#settings };
        const errors = [];
        for (const key of SETTINGS_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
          const value = patch[key];
          const reason = settingsFieldErrorReason(key, value);
          if (reason !== null) {
            errors.push(settingsFieldError(key, reason, value));
            continue;
          }
          next[key] = normalizeSettingsValue(key, value);
        }
        if (errors.length > 0) {
          return settingsFailure(
            'serialLog/settings-invalid',
            `Invalid settings: ${errors.map(error => `${error.field}: ${error.message}`).join('; ')}`,
            errors,
          );
        }
        const storage = this.#storage;
        if (storage === null || typeof storage.setItem !== 'function') {
          return settingsFailure('serialLog/settings-storage-unavailable', 'localStorage is unavailable');
        }
        try {
          storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
        } catch (error) {
          return settingsFailure('serialLog/settings-write-failed', errorMessage(error));
        }
        this.#settings = Object.freeze(next);
        this.#errors = EMPTY_LINES;
        return { ok: true, value: this.#commit(next, []) };
      };

      saveSettings = (patch) => this.save(patch);
    }
