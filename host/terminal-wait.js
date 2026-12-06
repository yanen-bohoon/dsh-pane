import { DEFAULT_MAX_CHARS, DEFAULT_MAX_ROWS } from './terminal-text.js';

/**
 * Screen-aware waiting and command execution for one SSH terminal session.
 *
 * This module is deliberately independent from the tool layer and from the
 * concrete PTY transport. It consumes only the stable `SshTerminalSession`
 * surface:
 *  - `getScreenSnapshot()` — bounded visible screen (same bytes as the human);
 *  - `subscribeOutput()` — raw output / shell-integration / state frames;
 *  - `write()` — bytes to the same PTY as the human terminal;
 *  - `appendTranscriptEvent()` — auditable result events.
 *
 * Completion never relies on a fixed sleep as the only signal:
 *  - shell integration OSC 133/633 `D;exitcode` when the remote shell emits it;
 *  - otherwise a POSIX sentinel protocol appends one printf line carrying `$?`;
 *  - callers can opt out of the sentinel and wait for an explicit prompt regex.
 */

const DEFAULT_TIMEOUT_MS = 10000;
const MAX_REGEX_CHARS = 512;
const MAX_SENTINEL_TOKEN_CHARS = 60;

/** Default prompt heuristic: last visible line ends with a common prompt glyph. */
export const DEFAULT_PROMPT_REGEX_SOURCE = '(?:[$#%>]|❯|→|λ)\\s*$';

export const DEFAULT_EXEC_TIMEOUT_MS = DEFAULT_TIMEOUT_MS;

/** Error with a stable wait/exec error code and bounded details. */
export class TerminalWaitError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'TerminalWaitError';
    this.code = code;
    this.details = details;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

function reconnectStateCode(state) {
  return state === 'disconnected' || state === 'error' ? 'ssh/disconnected' : 'session/not-connected';
}

function stateFailure(session, state) {
  const id = typeof session?.id === 'string' ? session.id : '';
  return new TerminalWaitError(
    reconnectStateCode(state),
    `SSH terminal session ${id.length > 0 ? id : '(unknown)'} is ${state === 'error' ? 'disconnected with an error' : state}`,
    { state },
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile a user-supplied regex, accepting both a raw pattern and a
 * `/pattern/flags` literal. Invalid patterns throw `ssh/validation-failed`.
 *
 * @param {string} source
 * @param {string} name
 * @returns {RegExp}
 */
export function compileUserRegex(source, name = 'regex') {
  if (typeof source !== 'string' || source.trim() === '') {
    throw new TerminalWaitError('ssh/validation-failed', `${name} must be a non-empty string`);
  }
  if (source.length > MAX_REGEX_CHARS) {
    throw new TerminalWaitError('ssh/validation-failed', `${name} must be at most ${MAX_REGEX_CHARS} characters`);
  }
  let pattern = source;
  let flags = '';
  if (source.length >= 2 && source.startsWith('/')) {
    const lastSlash = source.lastIndexOf('/');
    if (lastSlash > 0 && lastSlash < source.length - 1) {
      pattern = source.slice(1, lastSlash);
      flags = source.slice(lastSlash + 1);
      if (!/^[dgimsuvy]*$/.test(flags)) {
        throw new TerminalWaitError('ssh/validation-failed', `${name} has invalid regular-expression flags`);
      }
    }
  }
  try {
    return new RegExp(pattern, flags);
  } catch (error) {
    throw new TerminalWaitError(
      'ssh/validation-failed',
      `${name} is not a valid regular expression: ${errorMessage(error)}`,
    );
  }
}

/** Exposed for tool argument validation without constructing the waiter. */
export function isValidRegexSource(source) {
  try {
    compileUserRegex(source);
    return true;
  } catch {
    return false;
  }
}

function lastNonEmptyLine(lines) {
  if (!Array.isArray(lines)) return '';
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = typeof lines[index] === 'string' ? lines[index] : String(lines[index] ?? '');
    if (line.trim() !== '') return line;
  }
  return '';
}

function promptMatches(matcher, snapshot) {
  if (matcher === null) return false;
  const line = lastNonEmptyLine(snapshot?.lines);
  if (line === '') return false;
  // xterm trims trailing whitespace from a screen line; common prompt regexes
  // include the space before the cursor, so test both forms.
  matcher.lastIndex = 0;
  if (matcher.test(line)) return true;
  matcher.lastIndex = 0;
  return matcher.test(`${line} `);
}

function shellIntegrationState(session) {
  try {
    const state = typeof session?.getShellIntegrationState === 'function'
      ? session.getShellIntegrationState()
      : null;
    return state !== null && typeof state === 'object' ? state : null;
  } catch {
    return null;
  }
}

function screenOptions(values) {
  return {
    maxRows: values.maxRows ?? undefined,
    maxChars: values.maxChars ?? undefined,
  };
}

async function readScreen(session, values) {
  if (typeof session?.getScreenSnapshot !== 'function') {
    throw new TerminalWaitError(
      'ssh/screen-unavailable',
      'This SSH session has no terminal screen; use a real terminal session',
    );
  }
  try {
    return await session.getScreenSnapshot({
      maxRows: screenOptions(values).maxRows ?? DEFAULT_MAX_ROWS,
      maxChars: screenOptions(values).maxChars ?? DEFAULT_MAX_CHARS,
    });
  } catch (error) {
    if (error instanceof TerminalWaitError) throw error;
    throw new TerminalWaitError('ssh/screen-unavailable', `Cannot read SSH terminal screen: ${errorMessage(error)}`);
  }
}

function waitDescription({ screenRegex, prompt, idleMs, query }) {
  const parts = [];
  if (screenRegex !== null && screenRegex !== undefined) parts.push(`screenRegex ${JSON.stringify(screenRegex)}`);
  if (prompt) parts.push('prompt');
  if (idleMs !== null && idleMs !== undefined) parts.push(`idle ${idleMs}ms`);
  if (query !== null && query !== undefined) parts.push(`query ${JSON.stringify(query)}`);
  return parts.length > 0 ? parts.join(' or ') : 'a terminal condition';
}

/**
 * Wait for one of: a screen regex match, a prompt, or output idle.
 *
 * The returned screen is the bounded visible screen at the moment the
 * condition matched. A timeout is a hard `ssh/wait-timeout` error (never a
 * hanging tool call). Disconnects surface as `ssh/disconnected`.
 *
 * @param {{
 *   session: object,
 *   screenRegex?: string | null,
 *   prompt?: boolean,
 *   promptRegex?: string | null,
 *   idleMs?: number | null,
 *   timeoutMs?: number,
 *   signal?: AbortSignal | null,
 *   maxRows?: number,
 *   maxChars?: number,
 *   now?: () => number,
 * }} options
 * @returns {Promise<{reason: 'screen-regex' | 'prompt' | 'idle', screen: object, elapsedMs: number}>}
 */
export function waitForTerminal({
  session,
  screenRegex = null,
  prompt = false,
  promptRegex = null,
  idleMs = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal = null,
  maxRows = undefined,
  maxChars = undefined,
  now = Date.now,
} = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = now();
    let settled = false;
    let unsubscribe = null;
    let timeoutTimer = null;
    let idleTimer = null;
    let evaluating = false;
    let evaluateAgain = false;

    const values = { maxRows, maxChars };
    const promptRequested = prompt === true || (typeof promptRegex === 'string' && promptRegex.trim() !== '');
    let screenMatcher = null;
    let promptMatcher = null;
    try {
      if (typeof screenRegex === 'string' && screenRegex.trim() !== '') {
        screenMatcher = compileUserRegex(screenRegex, 'screenRegex');
      }
      if (promptRequested) {
        promptMatcher = typeof promptRegex === 'string' && promptRegex.trim() !== ''
          ? compileUserRegex(promptRegex, 'promptRegex')
          : null;
      }
    } catch (error) {
      reject(error);
      return;
    }

    const elapsed = () => Math.max(0, now() - startedAt);
    const described = waitDescription({ screenRegex, prompt: promptRequested, idleMs });

    const cleanup = () => {
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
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

    const finish = (reason, screen) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ reason, screen, elapsedMs: elapsed() });
    };

    const fail = (code, message, details = {}) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new TerminalWaitError(code, message, { ...details, elapsedMs: elapsed() }));
    };

    const promptVisible = (snapshot) => {
      if (promptMatcher !== null) return promptMatches(promptMatcher, snapshot);
      const shell = shellIntegrationState(session);
      if (shell?.supported === true) return shell.phase === 'prompt';
      try {
        return promptMatches(compileUserRegex(DEFAULT_PROMPT_REGEX_SOURCE, 'promptRegex'), snapshot);
      } catch {
        return false;
      }
    };

    const evaluate = () => {
      if (settled || (screenMatcher === null && !promptRequested)) return;
      if (evaluating) {
        evaluateAgain = true;
        return;
      }
      evaluating = true;
      void (async () => {
        try {
          do {
            evaluateAgain = false;
            const snapshot = await readScreen(session, values);
            if (settled) return;
            if (screenMatcher !== null) {
              screenMatcher.lastIndex = 0;
              if (screenMatcher.test((snapshot?.lines ?? []).join('\n'))) {
                finish('screen-regex', snapshot);
                return;
              }
            }
            if (promptRequested && promptVisible(snapshot)) {
              finish('prompt', snapshot);
              return;
            }
          } while (evaluateAgain && !settled);
        } catch (error) {
          fail(
            error?.code === 'ssh/screen-unavailable' ? 'ssh/screen-unavailable' : 'ssh/wait-failed',
            errorMessage(error),
          );
        } finally {
          evaluating = false;
        }
      })();
    };

    const armIdle = () => {
      if (idleMs === null || idleMs === undefined || settled) return;
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (settled) return;
        void (async () => {
          try {
            const snapshot = await readScreen(session, values);
            finish('idle', snapshot);
          } catch (error) {
            fail('ssh/screen-unavailable', errorMessage(error));
          }
        })();
      }, idleMs);
      idleTimer.unref?.();
    };

    const onAbort = () => fail('tool/aborted', 'ssh_terminal wait was aborted');

    const onFrame = (frame) => {
      if (settled || frame === null || typeof frame !== 'object') return;
      if (frame.type === 'state' && (frame.state === 'disconnected' || frame.state === 'error')) {
        fail('ssh/disconnected', typeof frame.message === 'string' && frame.message.length > 0
          ? frame.message
          : `SSH session ${String(session?.id ?? '')} is ${frame.state}`);
        return;
      }
      if (frame.type === 'output') {
        if (frame.replay === true) return;
        armIdle();
        evaluate();
        return;
      }
      if (frame.type === 'shell-integration' && promptRequested) {
        // A prompt-start marker precedes the prompt text; inspect the screen so
        // the returned snapshot includes the prompt itself.
        evaluate();
      }
    };

    const state = typeof session?.getState === 'function' ? session.getState() : null;
    if (state === 'disconnected' || state === 'error') {
      reject(stateFailure(session, state));
      return;
    }
    if (typeof session?.getScreenSnapshot !== 'function') {
      reject(new TerminalWaitError(
        'ssh/screen-unavailable',
        `SSH session ${String(session?.id ?? '')} is a line-log session without a terminal screen`,
      ));
      return;
    }

    if (signal !== null && signal !== undefined) {
      if (signal.aborted === true) {
        reject(new TerminalWaitError('tool/aborted', 'ssh_terminal wait was aborted'));
        return;
      }
      if (typeof signal.addEventListener === 'function') signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      unsubscribe = session.subscribeOutput(onFrame);
    } catch (error) {
      fail('ssh/not-found', errorMessage(error));
      return;
    }

    timeoutTimer = setTimeout(() => {
      fail('ssh/wait-timeout', `ssh_terminal wait timed out after ${timeoutMs}ms waiting for ${described}`);
    }, timeoutMs);
    timeoutTimer.unref?.();

    if (idleMs !== null && idleMs !== undefined) armIdle();
    evaluate();
  });
}

let sentinelCounter = 0;

function normalizeSentinelToken(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const token = value.trim();
  if (!/^[A-Za-z0-9_.-]{1,60}$/.test(token) || token.length > MAX_SENTINEL_TOKEN_CHARS) {
    throw new TerminalWaitError(
      'ssh/validation-failed',
      'sentinelText must be 1-60 characters of letters, digits, underscore, dot, or dash',
    );
  }
  return token;
}

/**
 * Build the one-line POSIX sentinel wrapper appended to an exec command.
 *
 * The marker is deliberately split by shell quoting in the echoed command
 * (`"__DSH""_EXEC_..."`), so the raw input echo can never satisfy the same
 * regex as the real remote output. `$?` is expanded by the remote shell, and
 * printf prints `__DSH_EXEC_<token>_<exitCode>__` on its own line.
 *
 * @param {string} command
 * @param {string | null} [sentinelText]
 * @returns {{command: string, token: string, pattern: RegExp}}
 */
export function buildSentinelCommand(command, sentinelText = null) {
  const base = typeof command === 'string' ? command.trim().replace(/;+$/, '') : '';
  if (base === '') {
    throw new TerminalWaitError('ssh/validation-failed', 'exec requires a non-empty command');
  }
  const custom = normalizeSentinelToken(sentinelText);
  const token = custom ?? `dsh${Date.now().toString(36)}${(++sentinelCounter).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const markerPrefix = `__DSH_EXEC_${token}_`;
  // Shell-escaped echo form: "__DSH""_EXEC_token_" (contiguous only after the
  // shell concatenates the two quoted strings).
  const echoSafeLiteral = `"${markerPrefix.slice(0, 5)}""${markerPrefix.slice(5)}"`;
  const commandLine = `${base}; printf '\\n%s%d__\\n' ${echoSafeLiteral} "$?"`;
  return {
    command: commandLine,
    token,
    pattern: new RegExp(`(?:^|\\n)${escapeRegExp(markerPrefix)}(-?\\d+)__`),
  };
}

/**
 * Run one command in the shared remote shell and wait for completion.
 *
 * @param {{
 *   session: object,
 *   command: string,
 *   timeoutMs?: number,
 *   promptRegex?: string | null,
 *   sentinel?: boolean,
 *   sentinelText?: string | null,
 *   maxRows?: number,
 *   maxChars?: number,
 *   signal?: AbortSignal | null,
 *   now?: () => number,
 * }} options
 * @returns {Promise<{
 *   exitCode: number | null,
 *   exitCodeKnown: boolean,
 *   completion: 'shell-integration' | 'sentinel' | 'prompt',
 *   screen: object,
 *   elapsedMs: number,
 * }>}
 */
export async function execCommand({
  session,
  command,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  promptRegex = null,
  sentinel = true,
  sentinelText = null,
  maxRows = undefined,
  maxChars = undefined,
  signal = null,
  now = Date.now,
} = {}) {
  if (typeof session?.write !== 'function' || typeof session?.getScreenSnapshot !== 'function') {
    throw new TerminalWaitError(
      'ssh/screen-unavailable',
      `SSH session ${String(session?.id ?? '')} is a line-log session without a terminal screen; exec works only on a real terminal session`,
    );
  }
  const initialState = typeof session.getState === 'function' ? session.getState() : null;
  if (initialState === 'disconnected' || initialState === 'error') throw stateFailure(session, initialState);

  const values = { maxRows, maxChars };
  const shell = shellIntegrationState(session);
  let mode;
  let wireText;
  let sentinelMatcher = null;
  if (shell?.supported === true) {
    mode = 'shell-integration';
    wireText = `${command}\r`;
  } else if (sentinel !== false) {
    const built = buildSentinelCommand(command, sentinelText);
    mode = 'sentinel';
    wireText = `${built.command}\r`;
    sentinelMatcher = built.pattern;
  } else {
    mode = 'prompt';
    wireText = `${command}\r`;
  }

  let promptMatcher = null;
  if (mode === 'prompt' || (typeof promptRegex === 'string' && promptRegex.trim() !== '')) {
    promptMatcher = compileUserRegex(promptRegex ?? DEFAULT_PROMPT_REGEX_SOURCE, 'promptRegex');
  }

  // `exec` is one long agent operation: the lease spans writing the command
  // and waiting for completion, so a concurrent type/keys call cannot inject
  // bytes into the running command. Human input preempts it through the lease
  // revocation callback below.
  let lease = null;
  if (typeof session.beginAgentOperation === 'function') {
    try {
      lease = await session.beginAgentOperation({ operation: 'exec', kind: 'exec', label: command });
    } catch (error) {
      if (error?.code === 'terminal/busy') {
        throw new TerminalWaitError('terminal/busy', errorMessage(error), { ...error.details });
      }
      throw error;
    }
  }
  const releaseLease = () => {
    if (lease === null) return;
    const held = lease;
    lease = null;
    try {
      session.endAgentOperation?.(held, 'completed');
    } catch {
      // Releasing a lease during error cleanup must not mask the error.
    }
  };

  const startedAt = now();
  const elapsed = () => Math.max(0, now() - startedAt);
  const transcriptText = `[AI] exec ${JSON.stringify(command)}`;

  const recordResult = (text) => {
    try {
      session.appendTranscriptEvent?.(text, { kind: 'result', direction: 'rx' });
    } catch {
      // Audit bookkeeping must never change the command result.
    }
  };

  let outcome;
  try {
    outcome = await new Promise((resolve, reject) => {
      let settled = false;
      let unsubscribe = null;
      let unsubscribeLease = null;
      let timeoutTimer = null;
      let evaluating = false;
      let evaluateAgain = false;
      let sawActivity = false;
      let sawCommandStart = false;

      const cleanup = () => {
        if (timeoutTimer !== null) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        try {
          unsubscribe?.();
        } catch {
          // Subscription cleanup must not mask the command result.
        }
        unsubscribe = null;
        try {
          unsubscribeLease?.();
        } catch {
          // Lease revocation cleanup is best effort.
        }
        unsubscribeLease = null;
        if (signal !== null && signal !== undefined && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      };

      const finish = (exitCode, completion, screen) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({
          exitCode: Number.isInteger(exitCode) ? exitCode : null,
          exitCodeKnown: Number.isInteger(exitCode),
          completion,
          screen,
        });
      };

      const fail = (code, message, details = {}) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new TerminalWaitError(code, message, { ...details, elapsedMs: elapsed() }));
      };

      const failWithScreen = (code, message, details = {}) => {
        if (settled) return;
        settled = true;
        cleanup();
        void (async () => {
          let screen;
          try {
            screen = await readScreen(session, values);
          } catch {
            screen = undefined;
          }
          reject(new TerminalWaitError(code, message, {
            ...details,
            ...screen === undefined ? {} : { screen },
            elapsedMs: elapsed(),
          }));
        })();
      };

      const evaluate = () => {
        if (settled || (mode !== 'sentinel' && mode !== 'prompt')) return;
        if (evaluating) {
          evaluateAgain = true;
          return;
        }
        evaluating = true;
        void (async () => {
          try {
            do {
              evaluateAgain = false;
              const snapshot = await readScreen(session, values);
              if (settled) return;
              if (mode === 'sentinel' && sentinelMatcher !== null) {
                const match = sentinelMatcher.exec((snapshot?.lines ?? []).join('\n'));
                if (match !== null) {
                  finish(Number.parseInt(match[1], 10), 'sentinel', snapshot);
                  return;
                }
                // An explicit prompt regex is also a valid completion signal
                // when the sentinel cannot be used (for example fish/PowerShell).
                if (promptMatcher !== null && sawActivity && promptMatches(promptMatcher, snapshot)) {
                  finish(null, 'prompt', snapshot);
                  return;
                }
              }
              if (mode === 'prompt' && promptMatcher !== null && sawActivity
                && promptMatches(promptMatcher, snapshot)) {
                finish(null, 'prompt', snapshot);
                return;
              }
            } while (evaluateAgain && !settled);
          } catch (error) {
            fail('ssh/screen-unavailable', errorMessage(error));
          } finally {
            evaluating = false;
          }
        })();
      };

      const onAbort = () => fail('tool/aborted', 'ssh_terminal exec was aborted');
      const onLeaseRevoked = (reason) => {
        if (reason === 'closed' || reason === 'error') {
          fail('ssh/disconnected', `SSH terminal session ${String(session?.id ?? '')} was closed`);
          return;
        }
        fail(
          'terminal/busy',
          'ssh_terminal exec lost terminal input ownership: the human operator reclaimed the terminal',
          { reason },
        );
      };

      const onFrame = (frame) => {
        if (settled || frame === null || typeof frame !== 'object') return;
        if (frame.type === 'state' && (frame.state === 'disconnected' || frame.state === 'error')) {
          fail('ssh/disconnected', typeof frame.message === 'string' && frame.message.length > 0
            ? frame.message
            : `SSH session ${String(session?.id ?? '')} is ${frame.state}`);
          return;
        }
        if (frame.type === 'interrupt') {
          failWithScreen('ssh/exec-cancelled', 'ssh_terminal exec was cancelled by Ctrl+C', { cancelled: true });
          return;
        }
        if (frame.type === 'output') {
          if (frame.replay === true) return;
          sawActivity = true;
          evaluate();
          return;
        }
        if (frame.type === 'shell-integration') {
          if (frame.marker === 'command-start') sawCommandStart = true;
          if (mode === 'shell-integration') {
            if (frame.marker === 'command-finished') {
              finish(Number.isInteger(frame.exitCode) ? frame.exitCode : null, 'shell-integration', null);
              // The screen is fetched below by the caller after completion.
              return;
            }
            // Some integrations omit the D marker but still emit a new prompt
            // after the command. B (command start) proves the shell accepted
            // the Enter we sent, so a later A is a valid completion signal.
            if (frame.marker === 'prompt-start' && sawCommandStart) {
              finish(null, 'shell-integration', null);
            }
          }
        }
      };

      if (signal !== null && signal !== undefined) {
        if (signal.aborted === true) {
          reject(new TerminalWaitError('tool/aborted', 'ssh_terminal exec was aborted'));
          return;
        }
        if (typeof signal.addEventListener === 'function') signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        unsubscribe = session.subscribeOutput(onFrame);
        if (typeof lease?.onRevoked === 'function') {
          unsubscribeLease = lease.onRevoked(onLeaseRevoked);
        }
      } catch (error) {
        fail('ssh/not-found', errorMessage(error));
        return;
      }

      timeoutTimer = setTimeout(() => {
        fail('ssh/exec-timeout', `ssh_terminal exec timed out after ${timeoutMs}ms`);
      }, timeoutMs);
      timeoutTimer.unref?.();

      Promise.resolve()
        .then(() => session.write(wireText, {
          source: 'agent',
          actor: 'agent',
          kind: 'input',
          transcriptText,
          ...lease === null ? {} : { lease },
        }))
        .catch((error) => {
          if (error?.code === 'terminal/busy') fail('terminal/busy', errorMessage(error), { reason: error.details?.reason });
          else fail('ssh/write-failed', errorMessage(error));
        });
    });
  } catch (error) {
    releaseLease();
    const elapsedMs = Number.isInteger(error?.details?.elapsedMs) ? error.details.elapsedMs : elapsed();
    recordResult(`[AI] exec ${error?.code === 'ssh/exec-cancelled' ? 'cancelled' : 'failed'}: ${errorMessage(error)} (${elapsedMs}ms)`);
    throw error;
  }

  try {
    // Fetch the final bounded screen after the completion signal. This
    // guarantees the returned screen reflects the last bytes that arrived with
    // the marker, and the lease stays held until this snapshot is captured.
    const screen = await readScreen(session, values);
    const elapsedMs = elapsed();
    recordResult(`[AI] exec exit ${outcome.exitCodeKnown ? String(outcome.exitCode) : 'unknown'} (${elapsedMs}ms)`);
    return {
      exitCode: outcome.exitCode,
      exitCodeKnown: outcome.exitCodeKnown,
      completion: outcome.completion,
      screen,
      elapsedMs,
    };
  } finally {
    releaseLease();
  }
}
