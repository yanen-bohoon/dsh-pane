import { boundTerminalLines, sanitizeTerminalText, sanitizeTerminalTitle } from './terminal-text.js';
import { execCommand, isValidRegexSource, waitForTerminal } from './terminal-wait.js';

const ACTIONS = ['open', 'list', 'snapshot', 'type', 'keys', 'write', 'read', 'wait', 'exec', 'interrupt', 'archive', 'close'];
const READ_MODES = ['screen', 'transcript'];
const LINE_ENDINGS = ['none', 'lf', 'crlf', 'cr'];
const LINE_ENDING_TEXT = Object.freeze({ none: '', lf: '\n', crlf: '\r\n', cr: '\r' });
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const DEFAULT_MAX_CHARS = 12000;
const MAX_MAX_CHARS = 50000;
const DEFAULT_TIMEOUT_MS = 10000;
const MIN_TIMEOUT_MS = 10;
const MAX_TIMEOUT_MS = 600000;
const MIN_IDLE_MS = 1;
const MAX_IDLE_MS = 600000;
const MAX_REGEX_CHARS = 512;
const MAX_COMMAND_CHARS = 8000;

/**
 * Stable, terminal-independent key names understood by `ssh_terminal keys`.
 * The bytes are the standard xterm key encodings that a local terminal sends
 * to the remote shell; there is no shell-specific completion logic here.
 */
const KEY_DEFINITIONS = Object.freeze([
  ['Tab', '\t'],
  ['Enter', '\r'],
  ['Escape', '\x1b'],
  ['Up', '\x1b[A'],
  ['Down', '\x1b[B'],
  ['Left', '\x1b[D'],
  ['Right', '\x1b[C'],
  ['Home', '\x1b[H'],
  ['End', '\x1b[F'],
  ['PageUp', '\x1b[5~'],
  ['PageDown', '\x1b[6~'],
  ['Delete', '\x1b[3~'],
  ['Backspace', '\x7f'],
  ['Ctrl+C', '\x03'],
  ['Ctrl+D', '\x04'],
  ['Ctrl+Z', '\x1a'],
  ['Ctrl+L', '\x0c'],
]);
const KEY_BY_LOWER = new Map(KEY_DEFINITIONS.map(([name, bytes]) => [name.toLowerCase(), { name, bytes }]));
const KEY_NAMES = KEY_DEFINITIONS.map(([name]) => name);

function normalizeKeyName(value) {
  if (typeof value !== 'string') return null;
  const entry = KEY_BY_LOWER.get(value.trim().toLowerCase());
  return entry === undefined ? null : entry;
}

const TOOL_DESCRIPTION = 'Open or use an SSH remote-login terminal shared by the human panel and AI. `open` always creates a real interactive terminal; the legacy line-log path has been removed. Scope is SSH remote login only: the tool never starts a local shell, local PTY, ConPTY, or local command. `open` accepts either host/user/identityFile or a `profileId` for a managed SSH profile; with `profileId` the Host resolves and decrypts the managed key internally, so no private key, password, or encrypted key blob ever appears in tool arguments, results, or transcripts. Authentication is key/agent only because Host spawns ssh.exe or ssh2 with BatchMode=yes; password prompts never appear. `snapshot` and `read` with mode="screen" (the default) return a bounded headless-screen view with rows, cursor, terminal dimensions, altScreen, title, and visible text with ANSI/OSC control sequences removed. `read` with mode="transcript" returns the bounded line transcript tee. `type` sends UTF-8 text to the same PTY with an optional Enter (`submit`); `keys` sends stable key names such as Tab, Enter, arrows, PageUp/PageDown, Delete and Ctrl combinations. Neither adds a local [input] marker: remote echo appears on the human terminal and every agent command/key event is recorded in the transcript as source="agent". `wait` supports screenRegex (visible screen text), prompt (shell-integration prompt or promptRegex), idleMs (output quiet) and timeoutMs, and returns the bounded screen snapshot at match time. `exec` sends one command to the same remote shell and waits for shell-integration prompt markers when available, otherwise for a POSIX sentinel carrying the exit code or an explicit promptRegex; it returns exitCode, screen and elapsedMs. Timeouts, Ctrl+C and SSH disconnects end the tool call with explicit error codes instead of hanging. This means full-screen TUI applications are visible through the same headless screen used by the human terminal. AI and the human share one SSH session: no second connection and no hidden terminal. Human and AI input is arbitrated: human keystrokes take priority, agent type/keys/exec operations execute one at a time, and an agent write attempted while the human is actively typing returns terminal/busy instead of inserting bytes into the human command line. AI and the human have the same rights: no DSH approval is required.';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ACTIONS,
      description: 'open starts an SSH session; list returns SSH sessions; snapshot returns the bounded current terminal screen; type sends text without a local marker; keys sends stable key names; write sends bytes; read returns the current screen (or transcript with mode="transcript"); wait waits for a screen regex, prompt, output idle, or a legacy transcript line; exec runs one command in the remote shell and waits for completion; interrupt sends Ctrl+C; archive stores the current colored session record; close disconnects.',
    },
    mode: {
      type: 'string',
      enum: READ_MODES,
      description: 'For read: screen (default) returns the bounded headless terminal screen; transcript returns legacy bounded line-log lines.',
    },
    maxRows: {
      type: 'integer',
      description: 'Maximum screen rows for snapshot/read/wait/exec results, from 1 to 500. Defaults to limit.',
    },
    host: {
      type: 'string',
      description: 'SSH hostname or IP address. Required for open.',
    },
    user: {
      type: 'string',
      description: 'SSH login user. Required for open.',
    },
    port: {
      type: 'integer',
      description: 'SSH TCP port from 1 to 65535. Defaults to 22.',
    },
    identityFile: {
      type: 'string',
      description: 'Optional local private-key path for the legacy open path. Managed profiles never need a key path.',
    },
    profileId: {
      type: 'string',
      description: 'Open an existing managed SSH profile by id. The Host resolves the key and host-key policy; AI never sees private key material or passwords.',
    },
    name: {
      type: 'string',
      description: 'Optional human-readable session name shown in the tab and History; defaults to user@host.',
    },
    connectTimeoutMs: {
      type: 'integer',
      description: 'SSH connect timeout in milliseconds. Defaults to 10000.',
    },
    cols: {
      type: 'integer',
      description: 'Terminal column count exported as COLUMNS. Defaults to 120.',
    },
    rows: {
      type: 'integer',
      description: 'Terminal row count exported as LINES. Defaults to 30.',
    },
    sessionId: {
      type: 'string',
      description: 'SSH session id from open/list. Defaults to the most recently opened SSH session.',
    },
    text: {
      type: 'string',
      description: 'Text to send for write or type. `data` is accepted as an alias.',
    },
    data: {
      type: 'string',
      description: 'Alias for text on write or type.',
    },
    submit: {
      type: 'boolean',
      default: false,
      description: 'For type: append Enter (\\r) after the text. Defaults to false.',
    },
    keys: {
      type: 'array',
      items: { type: 'string' },
      description: `For keys: stable key names to send. Supported: ${KEY_NAMES.join(', ')}.`,
    },
    lineEnding: {
      type: 'string',
      enum: LINE_ENDINGS,
      description: 'Line ending appended to write text: none, lf, crlf, or cr. Defaults to none.',
    },
    query: {
      type: 'string',
      description: 'Legacy wait mode: matched against transcript lines as a case-insensitive substring and, when valid, as a regular expression. Cannot be combined with screenRegex, prompt, or idleMs.',
    },
    screenRegex: {
      type: 'string',
      description: 'For wait: regular expression matched against the visible screen text (lines joined with newlines). Supports /pattern/flags literals.',
    },
    prompt: {
      type: 'boolean',
      description: 'For wait: true waits for a shell prompt (shell-integration marker or promptRegex/default prompt heuristic).',
    },
    promptRegex: {
      type: 'string',
      description: 'Explicit prompt regular expression used by wait(prompt) or exec fallback. Defaults to a common [$#%>] suffix heuristic.',
    },
    idleMs: {
      type: 'integer',
      description: 'For wait: resolve after this many milliseconds of no new output, from 1 to 600000.',
    },
    command: {
      type: 'string',
      description: 'For exec: one non-empty single-line command sent to the existing remote SSH shell. It never starts a local shell.',
    },
    sentinel: {
      type: 'boolean',
      description: 'For exec: use a POSIX sentinel to capture the exit code when shell integration is unavailable. Defaults to true; false forces promptRegex completion.',
    },
    sentinelText: {
      type: 'string',
      description: 'For exec: custom sentinel token, 1-60 letters/digits/underscore/dot/dash. Defaults to a unique generated token.',
    },
    limit: {
      type: 'integer',
      default: DEFAULT_LIMIT,
      description: 'Maximum transcript lines, screen rows, or wait matches to return, from 1 to 500. Defaults to 100.',
    },
    maxChars: {
      type: 'integer',
      default: DEFAULT_MAX_CHARS,
      description: 'Maximum characters in a screen snapshot, from 1 to 50000. Defaults to 12000.',
    },
    timeoutMs: {
      type: 'integer',
      default: DEFAULT_TIMEOUT_MS,
      description: 'Wait/exec timeout in milliseconds, from 10 to 600000. Defaults to 10000.',
    },
  },
};

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {},
};

function failure(code, message, details = undefined) {
  return {
    ok: false,
    error: {
      code,
      message,
      ...details !== null && typeof details === 'object' ? { details } : {},
    },
  };
}

function invalidArguments(message) {
  return failure('tool/invalid-arguments', message);
}

function sessionInfo(session) {
  return typeof session?.getInfo === 'function' ? session.getInfo() : null;
}

function sessionState(session) {
  return typeof session?.getState === 'function' ? session.getState() : null;
}

function sessionStats(session) {
  return typeof session?.getStats === 'function' ? session.getStats() : null;
}

function snapshotOf(session) {
  return typeof session?.getSnapshot === 'function' ? session.getSnapshot() : null;
}

function noSession() {
  return failure('ssh/not-found', 'No SSH session is open');
}

function serviceErrorCode(error, fallback) {
  const code = error?.code;
  return typeof code === 'string'
    && (code.startsWith('ssh/') || code.startsWith('session/') || code.startsWith('port/')
      || code.startsWith('terminal/') || code.startsWith('tool/'))
    ? code
    : fallback;
}

function normalizeLines(lines) {
  if (!Array.isArray(lines)) return [];
  return lines.map((line) => {
    const normalized = {
      // The transcript buffer intentionally keeps raw ANSI for round-tripping;
      // the AI-facing tool never exposes control sequences to the model.
      text: sanitizeTerminalText(typeof line?.text === 'string' ? line.text : String(line?.text ?? '')),
      hostTime: line?.hostTime,
    };
    if (typeof line?.source === 'string' && line.source !== '') normalized.source = line.source;
    if (typeof line?.kind === 'string' && line.kind !== '') normalized.kind = line.kind;
    if (typeof line?.direction === 'string' && line.direction !== '') normalized.direction = line.direction;
    if (typeof line?.sessionId === 'string' && line.sessionId !== '') normalized.sessionId = line.sessionId;
    if (typeof line?.actor === 'string' && line.actor !== '') normalized.actor = line.actor;
    if (Number.isFinite(line?.at)) normalized.at = line.at;
    if (Array.isArray(line?.keys)) {
      normalized.keys = line.keys.filter((key) => typeof key === 'string');
    }
    return normalized;
  });
}

function lineMatches(line, matcher) {
  return typeof line?.text === 'string' && matcher(line.text);
}

function buildMatcher(query) {
  const needle = query.toLowerCase();
  let regex = null;
  try {
    regex = new RegExp(query, 'i');
  } catch {
    regex = null;
  }
  return (text) => {
    if (text.toLowerCase().includes(needle)) return true;
    return regex !== null && regex.test(text);
  };
}

function matchedLine(line, index) {
  return {
    index,
    text: line.text,
    hostTime: line.hostTime,
    ...line.source === undefined ? {} : { source: line.source },
    ...line.kind === undefined ? {} : { kind: line.kind },
    ...line.direction === undefined ? {} : { direction: line.direction },
    ...line.sessionId === undefined ? {} : { sessionId: line.sessionId },
    ...line.actor === undefined ? {} : { actor: line.actor },
    ...line.at === undefined ? {} : { at: line.at },
    ...line.keys === undefined ? {} : { keys: [...line.keys] },
  };
}

function resultBase(session) {
  const info = sessionInfo(session);
  const snapshot = snapshotOf(session);
  return {
    session: info,
    sessionId: info?.id ?? null,
    state: sessionState(session) ?? info?.state ?? null,
    droppedLines: typeof snapshot?.droppedLines === 'number' ? snapshot.droppedLines : 0,
    stats: sessionStats(session),
  };
}

function screenCapable(session) {
  return typeof session?.getScreenSnapshot === 'function';
}

function terminalCapable(session) {
  return screenCapable(session) || sessionInfo(session)?.terminal === true;
}

function normalizeCursor(snapshot) {
  const cursor = snapshot?.cursor;
  if (cursor !== null && typeof cursor === 'object'
    && Number.isInteger(cursor.x) && Number.isInteger(cursor.y)) {
    return { x: cursor.x, y: cursor.y };
  }
  if (Number.isInteger(snapshot?.cursorX) && Number.isInteger(snapshot?.cursorY)) {
    return { x: snapshot.cursorX, y: snapshot.cursorY };
  }
  return { x: 0, y: 0 };
}

/**
 * Bound and sanitize one headless screen snapshot for a model.
 *
 * Bounds are applied again here even when the session already bounded them,
 * because a session (or test double) may return a larger raw screen. This
 * payload is reused by snapshot/read and by wait/exec results.
 */
function screenPayload(session, snapshot, values) {
  const info = sessionInfo(session);
  const maxRows = values.maxRows ?? values.limit;
  const screenLines = Array.isArray(snapshot?.lines)
    ? snapshot.lines.map((line) => sanitizeTerminalText(typeof line === 'string' ? line : String(line ?? '')))
    : [];
  const bounded = boundTerminalLines(screenLines, {
    maxRows,
    maxChars: values.maxChars,
  });
  const rawTotalLines = Number.isInteger(snapshot?.totalLines) ? snapshot.totalLines : bounded.totalLines;
  return {
    cols: Number.isInteger(snapshot?.cols) ? snapshot.cols : info?.cols ?? null,
    rows: Number.isInteger(snapshot?.rows) ? snapshot.rows : info?.rows ?? null,
    cursor: normalizeCursor(snapshot),
    altScreen: snapshot?.altScreen === true,
    title: sanitizeTerminalTitle(typeof snapshot?.title === 'string' ? snapshot.title : ''),
    lines: bounded.lines,
    lineCount: bounded.lines.length,
    totalLines: rawTotalLines,
    truncated: snapshot?.truncated === true || bounded.truncated,
    truncatedRows: Math.max(
      Number.isInteger(snapshot?.truncatedRows) ? snapshot.truncatedRows : 0,
      bounded.truncatedRows,
    ),
    truncatedChars: snapshot?.truncatedChars === true || bounded.truncatedChars,
    maxRows,
    maxChars: values.maxChars,
  };
}

function screenResult(session, action, snapshot, values) {
  return {
    ok: true,
    action,
    ...resultBase(session),
    mode: 'screen',
    ...screenPayload(session, snapshot, values),
    limit: values.limit,
  };
}

async function readScreen(session, values) {
  if (!screenCapable(session)) return null;
  const snapshot = await session.getScreenSnapshot({
    maxRows: values.maxRows ?? values.limit,
    maxChars: values.maxChars,
  });
  return screenResult(session, 'read', snapshot, values);
}

function parseArgs(args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, result: invalidArguments('arguments must be an object') };
  }
  if (!ACTIONS.includes(args.action)) {
    return { ok: false, result: invalidArguments(`action must be one of ${ACTIONS.join(', ')}`) };
  }

  if (args.host !== undefined && typeof args.host !== 'string') {
    return { ok: false, result: invalidArguments('host must be a string') };
  }
  if (args.user !== undefined && typeof args.user !== 'string') {
    return { ok: false, result: invalidArguments('user must be a string') };
  }
  if (args.identityFile !== undefined && typeof args.identityFile !== 'string') {
    return { ok: false, result: invalidArguments('identityFile must be a string') };
  }
  if (args.profileId !== undefined && (typeof args.profileId !== 'string' || args.profileId.trim() === '')) {
    return { ok: false, result: invalidArguments('profileId must be a non-empty string') };
  }
  if (args.name !== undefined && typeof args.name !== 'string') {
    return { ok: false, result: invalidArguments('name must be a string') };
  }
  if (args.sessionId !== undefined && typeof args.sessionId !== 'string') {
    return { ok: false, result: invalidArguments('sessionId must be a string') };
  }
  if (args.text !== undefined && typeof args.text !== 'string') {
    return { ok: false, result: invalidArguments('text must be a string') };
  }
  if (args.data !== undefined && typeof args.data !== 'string') {
    return { ok: false, result: invalidArguments('data must be a string') };
  }
  if (args.query !== undefined && typeof args.query !== 'string') {
    return { ok: false, result: invalidArguments('query must be a string') };
  }
  if (args.screenRegex !== undefined && typeof args.screenRegex !== 'string') {
    return { ok: false, result: invalidArguments('screenRegex must be a string') };
  }
  if (args.promptRegex !== undefined && typeof args.promptRegex !== 'string') {
    return { ok: false, result: invalidArguments('promptRegex must be a string') };
  }
  if (args.prompt !== undefined && typeof args.prompt !== 'boolean' && typeof args.prompt !== 'string') {
    return { ok: false, result: invalidArguments('prompt must be a boolean or a prompt regular expression string') };
  }
  if (args.command !== undefined && typeof args.command !== 'string') {
    return { ok: false, result: invalidArguments('command must be a string') };
  }
  if (args.sentinel !== undefined && typeof args.sentinel !== 'boolean' && typeof args.sentinel !== 'string') {
    return { ok: false, result: invalidArguments('sentinel must be a boolean or a sentinel token string') };
  }
  if (args.sentinelText !== undefined && typeof args.sentinelText !== 'string') {
    return { ok: false, result: invalidArguments('sentinelText must be a string') };
  }
  if (args.submit !== undefined && typeof args.submit !== 'boolean') {
    return { ok: false, result: invalidArguments('submit must be a boolean') };
  }
  if (args.keys !== undefined && !Array.isArray(args.keys)) {
    return { ok: false, result: invalidArguments(`keys must be an array of key names: ${KEY_NAMES.join(', ')}`) };
  }

  const host = typeof args.host === 'string' ? args.host.trim() : '';
  const user = typeof args.user === 'string' ? args.user.trim() : '';
  const profileId = typeof args.profileId === 'string' && args.profileId.trim() !== ''
    ? args.profileId.trim()
    : null;
  if (args.action === 'open') {
    if (profileId === null) {
      if (host.length === 0) return { ok: false, result: invalidArguments('open requires a non-empty host') };
      if (user.length === 0) return { ok: false, result: invalidArguments('open requires a non-empty user') };
    }
  }

  if (args.port !== undefined && (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535)) {
    return { ok: false, result: invalidArguments('port must be an integer between 1 and 65535') };
  }
  if (args.connectTimeoutMs !== undefined
    && (!Number.isInteger(args.connectTimeoutMs) || args.connectTimeoutMs < 1 || args.connectTimeoutMs > 600000)) {
    return { ok: false, result: invalidArguments('connectTimeoutMs must be an integer between 1 and 600000') };
  }
  if (args.cols !== undefined && (!Number.isInteger(args.cols) || args.cols < 1 || args.cols > 1000)) {
    return { ok: false, result: invalidArguments('cols must be an integer between 1 and 1000') };
  }
  if (args.rows !== undefined && (!Number.isInteger(args.rows) || args.rows < 1 || args.rows > 1000)) {
    return { ok: false, result: invalidArguments('rows must be an integer between 1 and 1000') };
  }

  const sessionId = typeof args.sessionId === 'string' && args.sessionId.trim() !== ''
    ? args.sessionId.trim()
    : null;
  if (args.sessionId !== undefined && sessionId === null) {
    return { ok: false, result: invalidArguments('sessionId must be a non-empty string') };
  }

  const lineEndingValue = args.lineEnding === undefined ? 'none' : args.lineEnding;
  const lineEnding = typeof lineEndingValue === 'string' ? lineEndingValue.toLowerCase() : lineEndingValue;
  if (!LINE_ENDINGS.includes(lineEnding)) {
    return { ok: false, result: invalidArguments(`lineEnding must be one of ${LINE_ENDINGS.join(', ')}`) };
  }

  const modeValue = args.mode === undefined ? 'screen' : args.mode;
  const mode = typeof modeValue === 'string' ? modeValue.toLowerCase() : modeValue;
  if (!READ_MODES.includes(mode)) {
    return { ok: false, result: invalidArguments(`mode must be one of ${READ_MODES.join(', ')}`) };
  }

  const limit = args.limit === undefined ? DEFAULT_LIMIT : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return { ok: false, result: invalidArguments(`limit must be an integer between 1 and ${MAX_LIMIT}`) };
  }

  const maxChars = args.maxChars === undefined ? DEFAULT_MAX_CHARS : args.maxChars;
  if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > MAX_MAX_CHARS) {
    return {
      ok: false,
      result: invalidArguments(`maxChars must be an integer between 1 and ${MAX_MAX_CHARS}`),
    };
  }

  if (args.maxRows !== undefined && (!Number.isInteger(args.maxRows) || args.maxRows < 1 || args.maxRows > MAX_LIMIT)) {
    return { ok: false, result: invalidArguments(`maxRows must be an integer between 1 and ${MAX_LIMIT}`) };
  }

  const timeoutMs = args.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : args.timeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    return {
      ok: false,
      result: invalidArguments(`timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}`),
    };
  }

  const idleMs = args.idleMs === undefined ? null : args.idleMs;
  if (idleMs !== null && (!Number.isInteger(idleMs) || idleMs < MIN_IDLE_MS || idleMs > MAX_IDLE_MS)) {
    return {
      ok: false,
      result: invalidArguments(`idleMs must be an integer between ${MIN_IDLE_MS} and ${MAX_IDLE_MS}`),
    };
  }

  const query = typeof args.query === 'string' && args.query.trim() !== '' ? args.query.trim() : null;
  const screenRegex = typeof args.screenRegex === 'string' && args.screenRegex.trim() !== ''
    ? args.screenRegex
    : null;
  if (args.screenRegex !== undefined && screenRegex === null) {
    return { ok: false, result: invalidArguments('screenRegex must be a non-empty string') };
  }
  if (screenRegex !== null && (screenRegex.length > MAX_REGEX_CHARS || !isValidRegexSource(screenRegex))) {
    return { ok: false, result: invalidArguments(`screenRegex must be a valid regular expression of at most ${MAX_REGEX_CHARS} characters`) };
  }

  let prompt = false;
  let promptRegex = null;
  if (args.prompt === true) {
    prompt = true;
  } else if (typeof args.prompt === 'string' && args.prompt.trim() !== '') {
    if (args.prompt.length > MAX_REGEX_CHARS || !isValidRegexSource(args.prompt)) {
      return { ok: false, result: invalidArguments(`prompt must be a valid regular expression of at most ${MAX_REGEX_CHARS} characters`) };
    }
    prompt = true;
    promptRegex = args.prompt;
  } else if (args.prompt !== undefined && args.prompt !== false) {
    return { ok: false, result: invalidArguments('prompt must be true, false, or a non-empty prompt regular expression') };
  }
  if (args.promptRegex !== undefined) {
    if (typeof args.promptRegex !== 'string' || args.promptRegex.trim() === '') {
      return { ok: false, result: invalidArguments('promptRegex must be a non-empty string') };
    }
    if (args.promptRegex.length > MAX_REGEX_CHARS || !isValidRegexSource(args.promptRegex)) {
      return { ok: false, result: invalidArguments(`promptRegex must be a valid regular expression of at most ${MAX_REGEX_CHARS} characters`) };
    }
    promptRegex = args.promptRegex;
  }
  // A prompt regex alone is a prompt wait for convenience.
  if (args.action === 'wait' && promptRegex !== null) prompt = true;

  const hasScreenWait = screenRegex !== null || prompt === true || idleMs !== null;
  if (args.action === 'wait') {
    if (query !== null && hasScreenWait) {
      return {
        ok: false,
        result: invalidArguments('wait accepts either query (legacy transcript) or screenRegex/prompt/idleMs, not both'),
      };
    }
    if (query === null && !hasScreenWait) {
      return {
        ok: false,
        result: invalidArguments('wait requires query, screenRegex, prompt, or idleMs'),
      };
    }
  }

  let command = null;
  let sentinel = true;
  let sentinelText = null;
  if (args.action === 'exec') {
    if (typeof args.command !== 'string' || args.command.trim() === '') {
      return { ok: false, result: invalidArguments('exec requires a non-empty command') };
    }
    if (args.command.length > MAX_COMMAND_CHARS) {
      return { ok: false, result: invalidArguments(`exec command must be at most ${MAX_COMMAND_CHARS} characters`) };
    }
    if (/[\r\n]/.test(args.command)) {
      return { ok: false, result: invalidArguments('exec command must be a single line; use type/keys for interactive input') };
    }
    command = args.command;
    if (args.sentinel === false) sentinel = false;
    else if (typeof args.sentinel === 'string' && args.sentinel.trim() !== '') sentinelText = args.sentinel.trim();
    if (args.sentinelText !== undefined) {
      if (!/^[A-Za-z0-9_.-]{1,60}$/.test(args.sentinelText)) {
        return { ok: false, result: invalidArguments('sentinelText must be 1-60 letters, digits, underscore, dot, or dash') };
      }
      sentinelText = args.sentinelText;
    }
  }

  let text = null;
  if (typeof args.text === 'string' && args.text.length > 0) text = args.text;
  else if (typeof args.data === 'string' && args.data.length > 0) text = args.data;
  if (args.action === 'write' && (text === null || text.length === 0)) {
    return { ok: false, result: invalidArguments('write requires non-empty text or data') };
  }

  const submit = args.submit === true;
  if (args.action === 'type' && (text === null || text.length === 0) && submit !== true) {
    return { ok: false, result: invalidArguments('type requires non-empty text or data unless submit is true') };
  }

  let keys = null;
  if (args.action === 'keys') {
    if (!Array.isArray(args.keys) || args.keys.length === 0) {
      return {
        ok: false,
        result: invalidArguments(`keys requires a non-empty array of key names: ${KEY_NAMES.join(', ')}`),
      };
    }
    keys = [];
    for (const value of args.keys) {
      const entry = normalizeKeyName(value);
      if (entry === null) {
        return {
          ok: false,
          result: invalidArguments(
            `unknown key ${JSON.stringify(value)}; supported keys: ${KEY_NAMES.join(', ')}`,
          ),
        };
      }
      keys.push(entry.name);
    }
  }

  return {
    ok: true,
    value: {
      action: args.action,
      host,
      user,
      port: args.port,
      identityFile: typeof args.identityFile === 'string' && args.identityFile.trim() !== ''
        ? args.identityFile
        : undefined,
      profileId,
      name: typeof args.name === 'string' ? args.name.trim() : undefined,
      connectTimeoutMs: args.connectTimeoutMs,
      cols: args.cols,
      rows: args.rows,
      sessionId,
      text,
      submit,
      keys,
      lineEnding,
      mode,
      query,
      screenRegex,
      prompt,
      promptRegex,
      idleMs,
      command,
      sentinel,
      sentinelText,
      limit,
      maxRows: args.maxRows,
      maxChars,
      timeoutMs,
    },
  };
}

function sshSessionInfos(service) {
  if (service === null || typeof service !== 'object' || typeof service.listSessions !== 'function') return [];
  try {
    const sessions = service.listSessions();
    if (!Array.isArray(sessions)) return [];
    // Both legacy line-log sessions and real terminal sessions share one SSH
    // session id space, so `list` must expose terminal sessions to AI too.
    return sessions.filter((info) => info !== null
      && typeof info === 'object'
      && info.transport === 'ssh');
  } catch {
    return [];
  }
}

function resolveSession(service, sessionId) {
  if (service === null || typeof service !== 'object') return null;

  if (sessionId !== null) {
    // Prefer the real terminal session when both kinds share an id space.
    if (typeof service.getSshTerminalSession === 'function') {
      const terminal = service.getSshTerminalSession(sessionId);
      if (terminal !== null && terminal !== undefined) return terminal;
    }
    if (typeof service.getSshSession === 'function') {
      const session = service.getSshSession(sessionId);
      if (session !== null && session !== undefined) return session;
    }
    const session = typeof service.getSession === 'function' ? service.getSession(sessionId) : null;
    if (session === null || session === undefined) return null;
    const info = sessionInfo(session);
    return info?.transport === 'ssh' ? session : null;
  }

  // No id: resolve the most recently opened SSH session of either kind so the
  // AI automatically attaches to a human-opened terminal session.
  const infos = sshSessionInfos(service);
  if (infos.length > 0) {
    const id = infos[infos.length - 1].id;
    if (typeof service.getSshTerminalSession === 'function') {
      const terminal = service.getSshTerminalSession(id);
      if (terminal !== null && terminal !== undefined) return terminal;
    }
    if (typeof service.getSshSession === 'function') {
      const session = service.getSshSession(id);
      if (session !== null && session !== undefined) return session;
    }
    if (typeof service.getSession === 'function') {
      const session = service.getSession(id);
      if (session !== null && session !== undefined) return session;
    }
  }

  if (typeof service.getActiveSshTerminalSession === 'function') {
    const activeTerminal = service.getActiveSshTerminalSession();
    if (activeTerminal !== null && activeTerminal !== undefined) return activeTerminal;
  }
  if (typeof service.getActiveSshSession === 'function') {
    const active = service.getActiveSshSession();
    if (active !== null && active !== undefined) return active;
  }
  return null;
}

function openOptions(values) {
  const options = { host: values.host, user: values.user, terminal: true };
  if (values.port !== undefined) options.port = values.port;
  if (values.port !== undefined) options.port = values.port;
  if (values.identityFile !== undefined) options.identityFile = values.identityFile;
  if (values.name !== undefined && values.name !== '') options.name = values.name;
  if (values.connectTimeoutMs !== undefined) options.connectTimeoutMs = values.connectTimeoutMs;
  if (values.cols !== undefined) options.cols = values.cols;
  if (values.rows !== undefined) options.rows = values.rows;
  return options;
}

function typeTranscriptText(text, submit) {
  const value = typeof text === 'string' ? text : '';
  return `[AI] type ${JSON.stringify(value)}${submit === true ? ' + Enter' : ''}`;
}

function keyNamesTranscriptText(keys) {
  return `[AI] keys ${keys.join(', ')}`;
}

function keysToBytes(keys) {
  return Buffer.concat(keys.map((name) => {
    const entry = normalizeKeyName(name);
    return Buffer.from(entry?.bytes ?? '', 'utf8');
  }));
}

function executionSessionMeta(exec = {}) {
  const source = exec !== null && typeof exec === 'object' ? exec : {};
  const nested = source.session !== null && typeof source.session === 'object' ? source.session : {};
  const dshSessionId = [
    source.sessionId,
    source.agentSessionId,
    nested.id,
  ].find(value => typeof value === 'string' && value.trim() !== '');
  const projectKey = [
    source.projectKey,
    source.workspace,
    source.cwd,
    nested.projectKey,
    nested.workspace,
  ].find(value => typeof value === 'string' && value.trim() !== '');
  return {
    origin: 'ai',
    ...dshSessionId === undefined ? {} : { dshSessionId: dshSessionId.trim() },
    ...projectKey === undefined ? {} : { projectKey: projectKey.trim() },
  };
}

function waitForMatch({ session, values, matcher, baseLines, signal }) {
  const baseCount = baseLines.length;
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = null;
    let timer = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      try {
        unsubscribe?.();
      } catch {
        // Subscription cleanup must not mask the wait result.
      }
      unsubscribe = null;
      if (signal !== null && signal !== undefined && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const success = (matches) => {
      finish({
        ok: true,
        action: 'wait',
        matched: true,
        ...resultBase(session),
        matches: matches.slice(0, values.limit).map(({ line, index }) => matchedLine(line, index)),
        totalMatches: matches.length,
        truncated: matches.length > values.limit,
      });
    };

    const onAbort = () => {
      finish(failure('tool/aborted', 'ssh_terminal wait was aborted'));
    };

    const scan = (lines, baseIndex) => {
      const matches = [];
      lines.forEach((line, offset) => {
        if (lineMatches(line, matcher)) matches.push({ line, index: baseIndex + offset });
      });
      return matches;
    };

    const onFrame = (frame) => {
      if (settled || frame === null || typeof frame !== 'object') return;
      if (frame.type === 'state' && (frame.state === 'disconnected' || frame.state === 'error')) {
        finish(failure('ssh/disconnected', typeof frame.message === 'string' && frame.message.length > 0
          ? frame.message
          : `SSH session ${sessionInfo(session)?.id ?? ''} is ${frame.state}`));
        return;
      }
      if (frame.type === 'snapshot') {
        // The initial buffered scan found no match before subscribing, so any
        // match in the subscription snapshot is newly arrived (or was missed
        // by a concurrent buffer drop) and safe to return.
        const matches = scan(normalizeLines(frame.lines), 0);
        if (matches.length > 0) success(matches);
        return;
      }
      if (frame.type === 'data') {
        const matches = scan(normalizeLines(frame.lines), baseCount);
        if (matches.length > 0) success(matches);
      }
    };

    if (signal !== null && signal !== undefined) {
      if (signal.aborted === true) {
        finish(failure('tool/aborted', 'ssh_terminal wait was aborted'));
        return;
      }
      if (typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    try {
      unsubscribe = session.subscribe(onFrame);
    } catch (error) {
      finish(failure('ssh/not-found', error instanceof Error ? error.message : 'No SSH session is open'));
      return;
    }

    timer = setTimeout(() => {
      finish({
        ok: true,
        action: 'wait',
        matched: false,
        timeout: true,
        ...resultBase(session),
      });
    }, values.timeoutMs);
    timer.unref?.();
  });
}

/**
 * Map a TerminalWaitError (or service error) to the tool failure shape while
 * preserving the bounded elapsed time / cancellation details / screen.
 */
function operationFailure(error, fallback, session, values) {
  const result = failure(
    serviceErrorCode(error, fallback),
    error instanceof Error ? error.message : String(error),
    error?.details,
  );
  if (typeof values?.action === 'string') result.action = values.action;
  if (result.error?.code === 'terminal/busy') {
    result.busy = true;
    result.retryable = true;
  }
  if (typeof result.error?.code === 'string' && result.error.code.endsWith('-timeout')) result.timeout = true;
  if (Number.isInteger(error?.details?.elapsedMs)) result.elapsedMs = error.details.elapsedMs;
  if (error?.details?.cancelled === true) result.cancelled = true;
  if (error?.details?.screen !== undefined && screenCapable(session)) {
    result.screen = screenPayload(session, error.details.screen, values);
  }
  return result;
}

function buildTool({ service, sshProfileService = null }) {
  return {
    name: 'ssh_terminal',
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }];
      },
    },
    async execute(args, exec = {}) {
      const parsed = parseArgs(args);
      if (!parsed.ok) return parsed.result;
      const values = parsed.value;

      if (values.action === 'open') {
        const profileService = sshProfileService ?? service?.sshProfileService ?? null;
        if (values.profileId !== null) {
          if (profileService === null || typeof profileService.openTerminal !== 'function') {
            return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
          }
          const meta = executionSessionMeta(exec);
          try {
            const session = await profileService.openTerminal({
              profileId: values.profileId,
              origin: 'ai',
              ...meta.projectKey === undefined ? {} : { projectKey: meta.projectKey },
              ...meta.dshSessionId === undefined ? {} : { dshSessionId: meta.dshSessionId },
              ...values.cols === undefined ? {} : { cols: values.cols },
              ...values.rows === undefined ? {} : { rows: values.rows },
              ...values.connectTimeoutMs === undefined ? {} : { connectTimeoutMs: values.connectTimeoutMs },
            });
            return { ok: true, action: 'open', profileId: values.profileId, session: sessionInfo(session) };
          } catch (error) {
            return failure(serviceErrorCode(error, 'ssh/open-failed'), error instanceof Error ? error.message : String(error));
          }
        }
        if (service === null || typeof service !== 'object' || typeof service.openSsh !== 'function') {
          return failure('ssh/unavailable', 'SSH session service is unavailable');
        }
        try {
          const session = await service.openSsh({
            ...openOptions(values),
            ...executionSessionMeta(exec),
          });
          return { ok: true, action: 'open', session: sessionInfo(session) };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/open-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      if (values.action === 'list') {
        if (service === null || typeof service !== 'object') {
          return { ok: true, action: 'list', sessions: [], total: 0, activeSessionId: null };
        }
        const sessions = sshSessionInfos(service);
        // The most recently opened SSH session (terminal or legacy) is active.
        const activeId = sessions.at(-1)?.id ?? null;
        return { ok: true, action: 'list', sessions, total: sessions.length, activeSessionId: activeId };
      }

      if (service === null || typeof service !== 'object') {
        return failure('ssh/unavailable', 'SSH session service is unavailable');
      }

      const session = resolveSession(service, values.sessionId);
      if (session === null) return noSession();
      const id = sessionInfo(session)?.id ?? values.sessionId ?? null;

      if (values.action === 'snapshot') {
        if (!screenCapable(session)) {
          return failure(
            'ssh/screen-unavailable',
            `SSH session ${String(id)} is a line-log session without a terminal screen; use read with mode="transcript"`,
          );
        }
        try {
          const snapshot = await session.getScreenSnapshot({
            maxRows: values.maxRows ?? values.limit,
            maxChars: values.maxChars,
          });
          return screenResult(session, 'snapshot', snapshot, values);
        } catch (error) {
          return failure(
            serviceErrorCode(error, 'ssh/snapshot-failed'),
            error instanceof Error ? error.message : String(error),
          );
        }
      }

      if (values.action === 'type') {
        if (!terminalCapable(session)) {
          return failure(
            'ssh/screen-unavailable',
            `SSH session ${String(id)} is a line-log session without a terminal screen; type works only on a real terminal session`,
          );
        }
        const text = values.text ?? '';
        const payload = `${text}${values.submit === true ? '\r' : ''}`;
        try {
          const result = await session.write(payload, {
            source: 'agent',
            actor: 'agent',
            kind: 'input',
            operation: 'type',
            transcriptText: typeTranscriptText(text, values.submit),
            signal: exec?.signal,
          });
          const bytesWritten = Number.isInteger(result?.bytesWritten)
            ? result.bytesWritten
            : Buffer.byteLength(payload, 'utf8');
          return {
            ok: true,
            action: 'type',
            ...resultBase(session),
            source: 'agent',
            submit: values.submit,
            text,
            bytesWritten,
          };
        } catch (error) {
          return operationFailure(error, 'ssh/write-failed', session, values);
        }
      }

      if (values.action === 'keys') {
        if (!terminalCapable(session)) {
          return failure(
            'ssh/screen-unavailable',
            `SSH session ${String(id)} is a line-log session without a terminal screen; keys works only on a real terminal session`,
          );
        }
        const bytes = keysToBytes(values.keys);
        try {
          const result = await session.write(bytes, {
            source: 'agent',
            actor: 'agent',
            kind: 'key',
            operation: 'keys',
            transcriptText: keyNamesTranscriptText(values.keys),
            keys: values.keys,
            signal: exec?.signal,
          });
          const bytesWritten = Number.isInteger(result?.bytesWritten) ? result.bytesWritten : bytes.length;
          return {
            ok: true,
            action: 'keys',
            ...resultBase(session),
            source: 'agent',
            keys: values.keys,
            bytesWritten,
          };
        } catch (error) {
          return operationFailure(error, 'ssh/write-failed', session, values);
        }
      }

      if (values.action === 'write') {
        const ending = LINE_ENDING_TEXT[values.lineEnding];
        try {
          const result = await session.write(`${values.text}${ending}`, {
            source: 'agent',
            actor: 'agent',
            kind: 'input',
            operation: 'write',
            signal: exec?.signal,
          });
          const bytesWritten = Number.isInteger(result?.bytesWritten)
            ? result.bytesWritten
            : Buffer.byteLength(`${values.text}${ending}`, 'utf8');
          return {
            ok: true,
            action: 'write',
            ...resultBase(session),
            source: 'agent',
            lineEnding: values.lineEnding,
            bytesWritten,
          };
        } catch (error) {
          return operationFailure(error, 'ssh/write-failed', session, values);
        }
      }

      if (values.action === 'read') {
        if (values.mode === 'screen' && screenCapable(session)) {
          try {
            return await readScreen(session, values);
          } catch (error) {
            return failure(
              serviceErrorCode(error, 'ssh/snapshot-failed'),
              error instanceof Error ? error.message : String(error),
            );
          }
        }
        // Legacy line-log sessions have no screen; fall back to the old
        // transcript behavior so existing AI read workflows keep working.
        const snapshot = snapshotOf(session);
        if (snapshot === null) return noSession();
        const lines = normalizeLines(snapshot.lines);
        const selected = lines.slice(-values.limit);
        return {
          ok: true,
          action: 'read',
          mode: 'transcript',
          ...resultBase(session),
          lines: selected,
          totalLines: lines.length,
          truncated: lines.length > values.limit,
          limit: values.limit,
        };
      }

      if (values.action === 'wait') {
        // New screen-aware wait modes are tried first; `query` keeps the legacy
        // transcript matching behavior (and its timeout:true result) intact.
        if (values.screenRegex !== null || values.prompt === true || values.idleMs !== null) {
          if (!screenCapable(session)) {
            return failure(
              'ssh/screen-unavailable',
              `SSH session ${String(id)} is a line-log session without a terminal screen; screenRegex/prompt/idleMs need a real terminal session`,
            );
          }
          try {
            const outcome = await waitForTerminal({
              session,
              screenRegex: values.screenRegex,
              prompt: values.prompt,
              promptRegex: values.promptRegex,
              idleMs: values.idleMs,
              timeoutMs: values.timeoutMs,
              signal: exec?.signal,
              maxRows: values.maxRows ?? values.limit,
              maxChars: values.maxChars,
            });
            return {
              ok: true,
              action: 'wait',
              matched: true,
              reason: outcome.reason,
              ...resultBase(session),
              elapsedMs: outcome.elapsedMs,
              screen: screenPayload(session, outcome.screen, values),
            };
          } catch (error) {
            return operationFailure(error, 'ssh/wait-failed', session, values);
          }
        }

        const matcher = buildMatcher(values.query);
        const snapshot = snapshotOf(session);
        if (snapshot === null) return noSession();
        const lines = normalizeLines(snapshot.lines);
        const initial = [];
        lines.forEach((line, index) => {
          if (lineMatches(line, matcher)) initial.push({ line, index });
        });
        if (initial.length > 0) {
          return {
            ok: true,
            action: 'wait',
            matched: true,
            ...resultBase(session),
            matches: initial.slice(0, values.limit).map(({ line, index }) => matchedLine(line, index)),
            totalMatches: initial.length,
            truncated: initial.length > values.limit,
          };
        }
        const state = sessionState(session);
        if (state === 'disconnected' || state === 'error') {
          return failure('ssh/disconnected', `SSH session ${String(id)} is ${state}`);
        }
        return waitForMatch({
          session,
          values,
          matcher,
          baseLines: lines,
          signal: exec?.signal,
        });
      }

      if (values.action === 'exec') {
        if (!terminalCapable(session)) {
          return failure(
            'ssh/screen-unavailable',
            `SSH session ${String(id)} is a line-log session without a terminal screen; exec works only on a real terminal session`,
          );
        }
        try {
          const outcome = await execCommand({
            session,
            command: values.command,
            timeoutMs: values.timeoutMs,
            promptRegex: values.promptRegex,
            sentinel: values.sentinel,
            sentinelText: values.sentinelText,
            maxRows: values.maxRows ?? values.limit,
            maxChars: values.maxChars,
            signal: exec?.signal,
          });
          return {
            ok: true,
            action: 'exec',
            ...resultBase(session),
            source: 'agent',
            command: values.command,
            exitCode: outcome.exitCode,
            exitCodeKnown: outcome.exitCodeKnown,
            completion: outcome.completion,
            elapsedMs: outcome.elapsedMs,
            screen: screenPayload(session, outcome.screen, values),
            limit: values.limit,
          };
        } catch (error) {
          return operationFailure(error, 'ssh/exec-failed', session, values);
        }
      }

      if (values.action === 'interrupt') {
        try {
          const result = await session.write(Buffer.from([0x03]), {
            source: 'agent',
            actor: 'agent',
            kind: 'key',
            transcriptText: '[AI] keys Ctrl+C',
            keys: ['Ctrl+C'],
            control: true,
            signal: exec?.signal,
          });
          return {
            ok: true,
            action: 'interrupt',
            ...resultBase(session),
            source: 'agent',
            bytesWritten: Number.isInteger(result?.bytesWritten) ? result.bytesWritten : 1,
            ctrlC: true,
          };
        } catch (error) {
          return operationFailure(error, 'ssh/interrupt-failed', session, values);
        }
      }

      if (values.action === 'archive') {
        if (typeof service.archiveSshTerminal !== 'function') {
          return failure('ssh/archive-unavailable', 'SSH session service cannot archive a session');
        }
        try {
          const archive = await service.archiveSshTerminal(id);
          return {
            ok: true,
            action: 'archive',
            sessionId: id,
            archived: true,
            name: typeof archive?.name === 'string' ? archive.name : '',
            lines: Array.isArray(archive?.lines) ? archive.lines.length : 0,
            bytes: typeof archive?.ansi === 'string' ? archive.ansi.length : 0,
            closedAt: archive?.closedAt ?? null,
          };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/archive-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      if (values.action === 'close') {
        if (typeof service.close !== 'function') {
          return failure('ssh/unavailable', 'SSH session service cannot close a session');
        }
        try {
          const closed = await service.close(id);
          if (closed === false) return failure('ssh/not-found', `No active session ${String(id)}`);
          return { ok: true, action: 'close', sessionId: id, closed: true };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/close-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      return invalidArguments(`unsupported action ${String(values.action)}`);
    },
  };
}

/**
 * Build the `ssh_terminal` agent tool definition.
 *
 * @param {{ service?: object, sshProfileService?: object }} deps
 * @returns {object}
 */
export function createSshTerminalTool({ service, sshProfileService = null } = {}) {
  return buildTool({ service: service ?? null, sshProfileService });
}

/**
 * Register the SSH terminal tool through the optional Host tools service.
 * The tool has the same rights as the human panel and needs no DSH approval.
 *
 * @param {object} ctx
 * @param {{ service?: object }} deps
 * @returns {unknown}
 */
export function registerSshTerminalTool(ctx, deps = {}) {
  if (ctx === null || typeof ctx !== 'object') return undefined;
  const tool = createSshTerminalTool(deps);

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['tools'], (toolsCtx) => {
      if (toolsCtx === null || typeof toolsCtx !== 'object') return undefined;
      if (toolsCtx.tools !== null && typeof toolsCtx.tools?.register === 'function') {
        if (typeof toolsCtx.effect === 'function') {
          return toolsCtx.effect(
            () => toolsCtx.tools.register(tool),
            'serial-log: ssh tool',
          );
        }
        return toolsCtx.tools.register(tool);
      }
      return undefined;
    });
  }

  if (ctx.tools !== null && typeof ctx.tools?.register === 'function') {
    if (typeof ctx.effect === 'function') {
      return ctx.effect(() => ctx.tools.register(tool), 'serial-log: ssh tool');
    }
    return ctx.tools.register(tool);
  }

  return undefined;
}