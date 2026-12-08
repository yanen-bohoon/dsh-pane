/**
 * Which project a request is acting for.
 *
 * The caller is a DSH Session id. DSH identifies a Workspace by the Session's
 * `cwd`, so the Host derives the key from its own session store instead of
 * trusting a client to supply one: a client that forgets, guesses, or sends a
 * stale value must not widen or narrow what the caller can see.
 *
 * The resolver is dependency-free — the session store arrives as an argument —
 * so it stays testable without a running harness.
 */

/** @param {unknown} session */
function cwdOf(session) {
  if (session === null || typeof session !== 'object') return null;
  const header = session.header;
  const fromHeader = header !== null && typeof header === 'object' ? header.cwd : undefined;
  const value = typeof fromHeader === 'string' ? fromHeader : session.cwd;
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * @param {{ sessions?: { get?: (id: string) => unknown } | null, fallback?: string | null }} [options]
 * @returns {(dshSessionId: unknown) => string | null}
 */
export function createCallerScopeResolver({ sessions = null, fallback = null } = {}) {
  const get = sessions !== null && typeof sessions === 'object' && typeof sessions.get === 'function'
    ? sessions.get.bind(sessions)
    : null;
  const list = sessions !== null && typeof sessions === 'object' && typeof sessions.list === 'function'
    ? sessions.list.bind(sessions)
    : null;

  /**
   * The id a panel hands over is a UI key, and a UI key is not always the store
   * id: DSH's sidebar passes `session-<uuid>` while the store may hold the bare
   * uuid. Match exactly first, then by the id without that prefix, and never
   * accept a partial match that could resolve to a different session.
   */
  const lookup = (id) => {
    const candidates = [id];
    if (id.startsWith('session-')) candidates.push(id.slice('session-'.length));
    for (const candidate of candidates) {
      const session = get(candidate);
      if (session !== null && session !== undefined) return session;
    }
    if (list === null) return null;
    for (const candidate of candidates) {
      const found = list().find((session) => session !== null
        && typeof session === 'object'
        && typeof session.id === 'string'
        && session.id === candidate);
      if (found !== undefined) return found;
    }
    return null;
  };

  return (dshSessionId) => {
    if (get === null) return fallback;
    if (typeof dshSessionId !== 'string' || dshSessionId.trim() === '') return fallback;
    let session = null;
    try {
      session = lookup(dshSessionId.trim());
    } catch {
      // A store that rejects an unknown id is not an error here: the caller
      // simply has no project of its own.
      return fallback;
    }
    return cwdOf(session) ?? fallback;
  };
}
