import { DEFAULT_BAUD_RATE, SETTINGS_DEFAULTS, SETTINGS_KEYS, SSH_TERMINAL_MODES, DEFAULT_SSH_TERMINAL_MODE } from './settings-constants.js';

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
        case 'autoScroll':
        case 'showTimestamps':
        case 'showDirection':
        case 'showLevel':
          return typeof value === 'boolean' ? null : 'must be a boolean';
        case 'sessionScope':
          return value === 'all' || value === 'project'
            ? null
            : "must be 'all' or 'project'";
        case 'sendMode':
          return value === 'composer' || value === 'cli'
            ? null
            : 'must be composer or cli';
        case 'sshTerminalMode': {
          const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
          return SSH_TERMINAL_MODES.includes(mode)
            ? null
            : "must be 'terminal' or 'legacy'";
        }
        case 'lastPortStableId':
          return value === null || (typeof value === 'string' && value.trim() !== '')
            ? null
            : 'must be a non-empty string or null';
        case 'lastBaudRate':
          return value === null || (Number.isInteger(value) && value > 0)
            ? null
            : 'must be a positive integer or null';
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
      if (key === 'sshTerminalMode') {
        return typeof value === 'string' ? value.trim().toLowerCase() : value;
      }
      return value;
    }
