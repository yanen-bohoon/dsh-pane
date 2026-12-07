/**
 * One SSH connection-failure vocabulary.
 *
 * Three transports reach an SSH server — the `ssh.exe` child (`SshSession`),
 * the `ssh2` command runner used by bootstrap, and the `ssh2` PTY transport
 * used by terminal sessions. Each grew its own mapping from "what the library
 * said" to "which code the Client shows", and the three disagreed.
 *
 * The `ssh2` side emitted `ssh/authentication-failed` and `ssh/connect-failed`.
 * Neither appears in the Client's error table (`client.js`), so a rejected
 * password on the bootstrap or PTY path rendered as the generic "connection
 * failed" banner — exactly what PRD「Error Taxonomy」forbids. The `ssh.exe` side
 * emitted `ssh/auth-failed` and `ssh/connection-failed`, which the table does
 * know.
 *
 * This module owns both classifiers and returns codes from the one vocabulary
 * the Client already speaks.
 */

/** Canonical codes. Each one has a distinct, actionable message in the Client. */
export const SSH_FAILURE_CODES = Object.freeze({
  AUTH_FAILED: 'ssh/auth-failed',
  KEY_NOT_AUTHORIZED: 'ssh/key-not-authorized',
  HOST_KEY_VERIFICATION_FAILED: 'ssh/host-key-verification-failed',
  HOST_NOT_FOUND: 'ssh/host-not-found',
  CONNECTION_FAILED: 'ssh/connection-failed',
});

const AUTH_TEXT = /permission denied|authentication failed|no supported authentication methods/i;
const HOST_KEY_TEXT = /host key verification failed|remote host identification has changed|host denied|verification failed/i;
const RESOLVE_TEXT = /could not resolve hostname|name or service not known|nodename nor servname/i;
const NETWORK_TEXT = /connection timed out|connection refused|network is unreachable|no route to host|connection reset/i;

/** A name that did not resolve is "host not found"; a reachable name with a dead port is not. */
const RESOLVE_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN']);
const NETWORK_ERROR_CODES = new Set(['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE']);

/**
 * Map OpenSSH's stderr to a canonical code.
 *
 * `ssh.exe` reports failures as prose, so this is the only text-based mapping.
 *
 * @param {unknown} detail stderr text (or the session's error message).
 * @returns {string}
 */
export function classifySshStderr(detail) {
  const text = typeof detail === 'string' ? detail : String(detail ?? '');
  if (AUTH_TEXT.test(text)) return SSH_FAILURE_CODES.AUTH_FAILED;
  if (HOST_KEY_TEXT.test(text)) return SSH_FAILURE_CODES.HOST_KEY_VERIFICATION_FAILED;
  if (RESOLVE_TEXT.test(text)) return SSH_FAILURE_CODES.HOST_NOT_FOUND;
  if (NETWORK_TEXT.test(text)) return SSH_FAILURE_CODES.CONNECTION_FAILED;
  return SSH_FAILURE_CODES.CONNECTION_FAILED;
}

/**
 * Map an `ssh2` error to a canonical code.
 *
 * @param {unknown} error the value `ssh2` emitted.
 * @param {{ privateKey?: boolean }} [options] `privateKey` distinguishes "your
 *   key was refused" (repairable in the panel) from "your password was wrong".
 * @returns {string}
 */
export function classifySsh2Error(error, { privateKey = false } = {}) {
  const level = typeof error?.level === 'string' ? error.level : '';
  const code = typeof error?.code === 'string' ? error.code : '';
  const message = error instanceof Error ? error.message : String(error ?? '');

  if (level === 'client-authentication') {
    return privateKey ? SSH_FAILURE_CODES.KEY_NOT_AUTHORIZED : SSH_FAILURE_CODES.AUTH_FAILED;
  }
  if (HOST_KEY_TEXT.test(message)) return SSH_FAILURE_CODES.HOST_KEY_VERIFICATION_FAILED;
  if (RESOLVE_ERROR_CODES.has(code)) return SSH_FAILURE_CODES.HOST_NOT_FOUND;
  if (NETWORK_ERROR_CODES.has(code)) return SSH_FAILURE_CODES.CONNECTION_FAILED;
  return SSH_FAILURE_CODES.CONNECTION_FAILED;
}
