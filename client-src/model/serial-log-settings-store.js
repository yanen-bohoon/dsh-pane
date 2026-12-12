import { SETTINGS_DEFAULTS, SETTINGS_KEYS, SETTINGS_STORAGE_KEY, EMPTY_LINES } from '../lib/settings-constants.js';
import { defaultSettingsStorage, normalizeSettingsValue, settingsFailure, settingsFieldError, settingsFieldErrorReason } from '../lib/settings-helpers.js';
import { errorMessage } from '../lib/settings-helpers.js';

/**
 * 设置的来源，和「值」一样重要。
 *
 * `missing`（键不存在）与「键存在且值恰好等于默认值」是两件事：前者是用户没表态，
 * 后者是用户明确选了那个值。保留天数就是靠这一条区分「跟随 Host」与「用户设 3 天」。
 */
export const SETTING_SOURCES = Object.freeze(['user', 'missing', 'invalid', 'unavailable']);

export class SerialLogSettingsStore {
      #storage;
      #settings = SETTINGS_DEFAULTS;
      #errors = EMPTY_LINES;
      /** `{ [key]: 'user' | 'missing' | 'invalid' | 'unavailable' }`。 */
      #sources = Object.freeze({});
      /** 用户显式写过（且合法）的键：只有这些才落盘，缺失键才能一直保持「缺失」。 */
      #explicit = new Set();

      constructor(storage = defaultSettingsStorage()) {
        this.#storage = storage ?? null;
      }

      get = () => this.#settings;

      getSettings = () => this.#settings;

      getErrors = () => this.#errors;

      /** 每个键的来源；保留天数用它区分「用户设了 3」与「用户没设」。 */
      getSources = () => this.#sources;

      hasExplicit = key => this.#explicit.has(key);

      get errors() {
        return this.#errors;
      }

      loadSettings = () => this.load();

      #commit(settings, errors, sources = null, explicit = null) {
        const value = { ...settings };
        Object.defineProperty(value, 'errors', {
          value: Object.freeze([...errors]),
          enumerable: false,
          configurable: false,
        });
        this.#settings = Object.freeze(value);
        this.#errors = Object.freeze([...errors]);
        if (sources !== null) this.#sources = Object.freeze({ ...sources });
        if (explicit !== null) this.#explicit = new Set(explicit);
        return this.#settings;
      }

      /** 所有键先按 `missing` 起步；读不到 store 时整批 `unavailable`。 */
      static #sourcesFor(state) {
        const sources = {};
        for (const key of SETTINGS_KEYS) sources[key] = state;
        return sources;
      }

      load = () => {
        const defaults = { ...SETTINGS_DEFAULTS };
        const errors = [];
        const storage = this.#storage;
        if (storage === null || typeof storage.getItem !== 'function') {
          // 没有 storage：不是「用户设了默认值」，而是根本没有用户设置。
          return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
        }

        let raw;
        try {
          raw = storage.getItem(SETTINGS_STORAGE_KEY);
        } catch (error) {
          errors.push(settingsFieldError('storage', errorMessage(error)));
          return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
        }
        if (raw === null || raw === undefined || raw === '') {
          // 键不存在 / storage 被清空：明确是 missing，不是默认值。
          return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('missing'), []);
        }

        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (error) {
          errors.push(settingsFieldError('root', `stored JSON could not be parsed: ${errorMessage(error)}`));
          return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          errors.push(settingsFieldError('root', 'stored settings must be a JSON object'));
          return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
        }

        const next = { ...SETTINGS_DEFAULTS };
        const sources = SerialLogSettingsStore.#sourcesFor('missing');
        const explicit = [];
        for (const key of SETTINGS_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(parsed, key)) continue;
          const value = parsed[key];
          // 保留天数写 `null` 是界面「清空 = 未设置」的落盘形态，不是非法值。
          if (key === 'logRetentionDays' && (value === null || value === '')) continue;
          const reason = settingsFieldErrorReason(key, value);
          if (reason !== null) {
            sources[key] = 'invalid';
            errors.push(settingsFieldError(key, reason, value));
            continue;
          }
          next[key] = normalizeSettingsValue(key, value);
          sources[key] = 'user';
          explicit.push(key);
        }
        return this.#commit(next, errors, sources, explicit);
      };

      save = (patch) => {
        if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
          return settingsFailure('serialLog/settings-invalid', 'settings patch must be an object');
        }
        const next = { ...this.#settings };
        const errors = [];
        const sources = { ...this.#sources };
        const explicit = new Set(this.#explicit);
        for (const key of SETTINGS_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
          const value = patch[key];
          if (key === 'logRetentionDays' && (value === null || value === '')) {
            // 清空保留天数 = 回到「未设置，跟随 Host」：从落盘对象里删掉这个键。
            // 0 是「不按天删」这条真实语义，绝不能被空输入误触发（与旧行为一致）。
            next[key] = SETTINGS_DEFAULTS[key];
            sources[key] = 'missing';
            explicit.delete(key);
            continue;
          }
          const reason = settingsFieldErrorReason(key, value);
          if (reason !== null) {
            errors.push(settingsFieldError(key, reason, value));
            continue;
          }
          next[key] = normalizeSettingsValue(key, value);
          sources[key] = 'user';
          explicit.add(key);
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
        // 只落「用户显式设过」的键：否则一次无关的保存会把默认值写成用户设置，
        // 「未设置 → 跟随 Host」就永远回不去了。
        const payload = {};
        for (const key of SETTINGS_KEYS) {
          if (explicit.has(key)) payload[key] = next[key];
        }
        try {
          storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
        } catch (error) {
          return settingsFailure('serialLog/settings-write-failed', errorMessage(error));
        }
        this.#commit(next, [], sources, [...explicit]);
        return { ok: true, value: this.#settings };
      };

      saveSettings = (patch) => this.save(patch);
    }
