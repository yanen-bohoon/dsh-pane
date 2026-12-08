/**
 * Shared SSH option validation.
 *
 * Every SSH entry point — the legacy line-log session, the PTY terminal
 * session, the profile store, the bootstrap probe, and the RPC surface —
 * validates its arguments through `normalizeSshOptions`, so a value accepted
 * at one entry point is accepted at all of them and a rejected value is
 * rejected with the same code and message everywhere.
 *
 * This module owns no transport and starts no process. It is the single
 * definition of what a legal SSH target looks like: the host and user
 * character sets, the port range, the timeout bounds, and the terminal
 * dimensions.
 */

export const DEFAULT_PORT = 22;
export const DEFAULT_CONNECT_TIMEOUT_MS = 10000;
export const DEFAULT_COLS = 120;
export const DEFAULT_ROWS = 30;

const PORT_MIN = 1;
const PORT_MAX = 65535;
const CONNECT_TIMEOUT_MIN_MS = 1;
const CONNECT_TIMEOUT_MAX_MS = 600000;
const DIMENSION_MIN = 1;
const DIMENSION_MAX = 1000;

const HOST_PATTERN = /^[A-Za-z0-9._:\[\]-]+$/;
const USER_PATTERN = /^[A-Za-z0-9._-]+$/;

/** Error with a stable SSH error code. */
export class SshSessionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshSessionError';
    this.code = code;
    this.details = details;
  }
}

function invalid(message) {
  return new SshSessionError('ssh/validation-failed', message);
}

function normalizeHost(value) {
  if (typeof value !== 'string') throw invalid('host must be a non-empty string');
  const host = value.trim();
  if (host.length === 0) throw invalid('host must be a non-empty string');
  if (host.length > 255) throw invalid('host must be at most 255 characters');
  if (host.startsWith('-') || host.includes('@') || !HOST_PATTERN.test(host)) {
    throw invalid(`invalid host ${JSON.stringify(value)}`);
  }
  return host;
}

function normalizeUser(value) {
  if (typeof value !== 'string') throw invalid('user must be a non-empty string');
  const user = value.trim();
  if (user.length === 0) throw invalid('user must be a non-empty string');
  if (user.length > 128) throw invalid('user must be at most 128 characters');
  if (user.startsWith('-') || !USER_PATTERN.test(user)) {
    throw invalid(`invalid user ${JSON.stringify(value)}`);
  }
  return user;
}

function normalizePort(value) {
  if (value === undefined || value === null) return DEFAULT_PORT;
  if (!Number.isInteger(value) || value < PORT_MIN || value > PORT_MAX) {
    throw invalid(`port must be an integer between ${PORT_MIN} and ${PORT_MAX}`);
  }
  return value;
}

function normalizeIdentityFile(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid('identityFile must be a non-empty string path');
  const identityFile = value;
  if (identityFile.trim().length === 0) throw invalid('identityFile must be a non-empty string path');
  if (identityFile.length > 4096) throw invalid('identityFile path is too long');
  if (/[\u0000\r\n]/.test(identityFile) || /[\u0001-\u001f\u007f]/.test(identityFile)) {
    throw invalid('identityFile must not contain control characters');
  }
  return identityFile;
}

function normalizePassword(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid('password must be a string');
  if (value.length === 0) return null;
  if (value.length > 1024) throw invalid('password is too long');
  if (value.includes('\u0000')) throw invalid('password must not contain NUL');
  return value;
}

function normalizeBoundedInteger(value, fallback, min, max, name) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

/**
 * Validate and normalize the public SSH session options. The function is
 * shared by the session, the service, and the RPC endpoint so every entry
 * point rejects the same values.
 *
 * @param {{
 *   host?: string,
 *   user?: string,
 *   port?: number,
 *   identityFile?: string,
 *   password?: string,
 *   connectTimeoutMs?: number,
 *   cols?: number,
 *   rows?: number,
 * }} options
 * @returns {{
 *   host: string,
 *   user: string,
 *   port: number,
 *   connectTimeoutMs: number,
 *   cols: number,
 *   rows: number,
 *   identityFile?: string,
 *   password?: string,
 * }}
 */
export function normalizeSshOptions(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw invalid('SSH options must be an object');
  }
  const {
    host,
    user,
    port,
    identityFile,
    password,
    connectTimeoutMs,
    cols,
    rows,
  } = options;
  const normalized = {
    host: normalizeHost(host),
    user: normalizeUser(user),
    port: normalizePort(port),
    connectTimeoutMs: normalizeBoundedInteger(
      connectTimeoutMs,
      DEFAULT_CONNECT_TIMEOUT_MS,
      CONNECT_TIMEOUT_MIN_MS,
      CONNECT_TIMEOUT_MAX_MS,
      'connectTimeoutMs',
    ),
    cols: normalizeBoundedInteger(cols, DEFAULT_COLS, DIMENSION_MIN, DIMENSION_MAX, 'cols'),
    rows: normalizeBoundedInteger(rows, DEFAULT_ROWS, DIMENSION_MIN, DIMENSION_MAX, 'rows'),
  };
  const normalizedIdentity = normalizeIdentityFile(identityFile);
  if (normalizedIdentity !== null) normalized.identityFile = normalizedIdentity;
  const normalizedPassword = normalizePassword(password);
  if (normalizedPassword !== null) normalized.password = normalizedPassword;
  return normalized;
}

/**
 * Render submitted bytes as one printable marker line. Control characters use
 * caret notation so a compact marker can still show exactly what was sent.
 */
export function maskControlCharacters(text) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  let masked = '';
  for (const character of source) {
    const code = character.codePointAt(0);
    if (code === 0x09) {
      masked += '^I';
    } else if (code === 0x0a) {
      masked += '^J';
    } else if (code === 0x0d) {
      masked += '^M';
    } else if (code === 0x7f) {
      masked += '^?';
    } else if (code < 0x20) {
      masked += `^${String.fromCharCode(64 + code)}`;
    } else {
      masked += character;
    }
  }
  return masked;
}
