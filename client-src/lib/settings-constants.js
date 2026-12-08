// Defaults and enumerations shared by the Client settings stores.

export const DEFAULT_BAUD_RATE = 115200;

export const SETTINGS_STORAGE_KEY = 'dsh.serial-log.settings.v1';

export const SESSION_HISTORY_STORAGE_KEY = 'dsh.serial-log.session-history.v1';

export const DEVICE_STORAGE_KEY = 'dsh.serial-log.devices.v1';

export const DEVICE_STORE_LIMIT = 200;

export const SESSION_HISTORY_LIMIT = 50;

export const HISTORY_LINES_PER_SESSION = 100;

export const SSH_TERMINAL_SCROLLBACK = 10000;

export const SETTINGS_DEFAULTS = Object.freeze({
      defaultBaudRate: DEFAULT_BAUD_RATE,
      maxLines: 100000,
      maxBytes: 33554432,
      autoReconnect: true,
      defaultRawMode: false,
      showTimestamps: false,
      showLevel: false,
      scopeLevel: 'project',
      sendMode: 'composer',
      lastPortStableId: null,
      lastBaudRate: null,
    });

export const SETTINGS_KEYS = Object.freeze([
      'defaultBaudRate',
      'maxLines',
      'maxBytes',
      'autoReconnect',
      'defaultRawMode',
      'showTimestamps',
      'showLevel',
      'scopeLevel',
      'sendMode',
      'lastPortStableId',
      'lastBaudRate',
    ]);

export const EMPTY_LINES = Object.freeze([]);
