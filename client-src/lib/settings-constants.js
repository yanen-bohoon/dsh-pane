// Defaults and enumerations shared by the Client settings stores.

export const DEFAULT_BAUD_RATE = 115200;

export const SETTINGS_STORAGE_KEY = 'dsh.serial-log.settings.v1';

export const SESSION_HISTORY_STORAGE_KEY = 'dsh.serial-log.session-history.v1';

export const SESSION_HISTORY_LIMIT = 30;

export const SSH_TERMINAL_MODES = Object.freeze(['terminal', 'legacy']);

export const DEFAULT_SSH_TERMINAL_MODE = 'terminal';

export const SSH_TERMINAL_SCROLLBACK = 10000;

export const SETTINGS_DEFAULTS = Object.freeze({
      defaultBaudRate: DEFAULT_BAUD_RATE,
      maxLines: 100000,
      maxBytes: 33554432,
      autoReconnect: true,
      defaultRawMode: false,
      autoScroll: true,
      showTimestamps: false,
      showDirection: false,
      showLevel: false,
      sessionScope: 'all',
      sendMode: 'composer',
      sshTerminalMode: DEFAULT_SSH_TERMINAL_MODE,
      lastPortStableId: null,
      lastBaudRate: null,
    });

export const SETTINGS_KEYS = Object.freeze([
      'defaultBaudRate',
      'maxLines',
      'maxBytes',
      'autoReconnect',
      'defaultRawMode',
      'autoScroll',
      'showTimestamps',
      'showDirection',
      'showLevel',
      'sessionScope',
      'sendMode',
      'sshTerminalMode',
      'lastPortStableId',
      'lastBaudRate',
    ]);

export const EMPTY_LINES = Object.freeze([]);
