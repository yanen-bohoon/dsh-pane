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
      // 日志保留天数：与 Host 的 `logRetentionDays` 同名同义，0 = 不按天删。
      // 这里只是「界面上填的值」，真正生效的天数以 Host 的 logs/settings 为准。
      logRetentionDays: 3,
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
      'logRetentionDays',
    ]);

export const EMPTY_LINES = Object.freeze([]);
