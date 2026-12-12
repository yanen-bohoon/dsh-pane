import { DEFAULT_BAUD_RATE, SETTINGS_DEFAULTS, SETTINGS_KEYS } from './settings-constants.js';

export function errorMessage(error) {
      if (error && typeof error === 'object' && typeof error.message === 'string') return error.message;
      return String(error ?? 'unknown error');
    }

export function defaultSettingsStorage() {
      try {
        return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
      } catch {
        return null;
      }
    }

export function defaultSshDraftStorage() {
      try {
        if (typeof window === 'undefined') return null;
        return window.sessionStorage ?? window.localStorage ?? null;
      } catch {
        return null;
      }
    }

export function settingsFieldError(field, message, value) {
      const error = { field, message };
      if (arguments.length >= 3) error.value = value;
      return Object.freeze(error);
    }

export function settingsFailure(code, message, fields) {
      const error = { code, message };
      if (Array.isArray(fields) && fields.length > 0) error.fields = Object.freeze(fields);
      return { ok: false, error };
    }

export function settingsFieldErrorReason(key, value) {
      switch (key) {
        case 'defaultBaudRate':
          return Number.isInteger(value) && value > 0 ? null : 'must be a positive integer';
        case 'maxLines':
          return Number.isInteger(value) && value >= 1000 && value <= 1000000
            ? null
            : 'must be an integer between 1000 and 1000000';
        case 'maxBytes':
          return Number.isInteger(value) && value >= 1048576 && value <= 268435456
            ? null
            : 'must be an integer between 1048576 and 268435456 bytes';
        case 'autoReconnect':
        case 'defaultRawMode':
        case 'showTimestamps':
        case 'showLevel':
          return typeof value === 'boolean' ? null : 'must be a boolean';
        case 'scopeLevel':
          return value === 'global' || value === 'project' || value === 'session'
            ? null
            : "must be 'global', 'project' or 'session'";
        case 'sendMode':
          return value === 'composer' || value === 'cli'
            ? null
            : 'must be composer or cli';
        case 'lastPortStableId':
          return value === null || (typeof value === 'string' && value.trim() !== '')
            ? null
            : 'must be a non-empty string or null';
        case 'lastBaudRate':
          return value === null || (Number.isInteger(value) && value > 0)
            ? null
            : 'must be a positive integer or null';
        case 'logRetentionDays':
          // 0 是合法的「不按天删」，负数在 Host 侧同样表示不删，所以这里允许负数；
          // 上限十年只是挡笔误，与 logs/prune 的校验一致。
          return Number.isInteger(value) && Math.abs(value) <= 36500
            ? null
            : 'must be an integer within ±36500 (0 disables pruning)';
        default:
          return null;
      }
    }

export function normalizeSettingsValue(key, value) {
      if (key === 'lastPortStableId') {
        if (typeof value !== 'string') return value;
        const trimmed = value.trim();
        return trimmed === '' ? null : trimmed;
      }
      return value;
    }
