// Session, SSH and card constants consumed by the Client state models.

/** Plugin identity; every Client registration and RPC scope is keyed by it. */
export const KIND = 'serial-log';

export const SSH_DEFAULT_PORT = 22;

export const SSH_PORT_MIN = 1;

export const SSH_PORT_MAX = 65535;

export const SSH_AUTH_MODES = Object.freeze(['legacy', 'external', 'managed']);

export const SSH_LOGIN_DRAFT = Object.freeze({
      host: '',
      name: '',
      user: '',
      port: String(SSH_DEFAULT_PORT),
      identityFile: '',
      password: '',
      // `legacy` keeps the pre-profile temporary-password/key-file flow as the
      // default so existing scripts and tests never change behavior implicitly.
      // The new card offers managed and external-key modes explicitly.
      authMode: 'legacy',
      profileId: '',
      alias: '',
    });

export const SSH_DRAFT_STORAGE_KEY = 'dsh.serial-log.ssh-draft.v1';

export const SSH_TERMINAL_STREAM_PATH = '/serialLog/ssh/terminal/stream';

export const SSH_TERMINAL_DEFAULT_COLS = 120;

export const SSH_TERMINAL_DEFAULT_ROWS = 30;

export const SEND_MODES = Object.freeze(['composer', 'cli']);

export const DEFAULT_PRESENCE_POLICY = 'strict';

export const DEFAULT_RECONNECT_DELAYS_MS = Object.freeze([250, 500, 1000, 2000, 5000, 10000]);

export const DRAFT_CARD_PREFIX = 'port:';

export const SSH_DRAFT_CARD_ID = 'ssh-draft';

export const NEW_SESSION_CARD_ID = 'new-session';

export const LINE_ENDINGS = Object.freeze({ CRLF: '\r\n', LF: '\n', CR: '\r', none: '' });

export const COPY_TTL_MS = 2500;

export const RESTORED_BANNER_TTL_MS = 8000;

export const MAX_LOG_LINES = 2000;

// A flooded port must not repaint the pane on every frame: one publish per
// interval keeps the click handler that disconnects the session reachable.
export const DATA_NOTIFY_INTERVAL_MS = 100;

export const SSH_TERMINAL_RECONNECT_DELAY_MS = 800;
export const SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS = 3;

/** Pane arrangements the workbench can show. */
export const LAYOUTS = Object.freeze(['single', 'split-v', 'split-h']);

/**
 * Every state a session can report. The Host owns this vocabulary; the Client
 * only mirrors it (PRD「Stream Contract」).
 *
 * Every state except `idle`, `disconnected` and `error` is offline-but-alive:
 * the Host keeps the session, so the tab, pane, logs, filters and selection
 * must survive them.
 */
export const SESSION_STATES = Object.freeze([
  'idle',
  'connecting',
  'connected',
  'reconnecting',
  'waiting-device',
  'ambiguous',
  'flashing',
  'resuming',
  'disconnecting',
  'disconnected',
  'error',
]);

export const SESSION_STATE_SET = new Set(SESSION_STATES);

// Baud rates offered by the connect card.

export const BAUD_RATES = Object.freeze([9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]);

