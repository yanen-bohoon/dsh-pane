/**
 * The one place that knows which sessions are open.
 *
 * A session is registered with its `kind`; the registry never asks a session
 * what it is. That is the whole point: before this existed, `SerialLogService`
 * answered "is this an SSH session?" by inspecting the session object at
 * seventeen call sites, so a third session kind meant editing every one.
 *
 * Adding a kind now means adding it to `SESSION_KINDS` and giving the service a
 * projection for it. Nothing else has to learn the new shape.
 */

/** The session kinds the Host can own. */
export const SESSION_KINDS = Object.freeze({
  SERIAL: 'serial',
  SSH_TERMINAL: 'ssh-terminal',
});

/**
 * An insertion-ordered set of open sessions, keyed by id.
 *
 * Entries are frozen: a session's kind never changes, and its metadata is
 * written once at open. Everything mutable lives on the session itself.
 */
export class SessionRegistry {
  #entries = new Map();
  #fallbackId = 0;

  get size() {
    return this.#entries.size;
  }

  /**
   * @param {{ id: string, kind: string, session: object, meta?: object }} entry
   * @returns {Readonly<{ id: string, kind: string, session: object, meta: object }>}
   */
  add({ id, kind, session, meta = {} }) {
    if (typeof id !== 'string' || id.length === 0) throw new TypeError('SessionRegistry.add needs a non-empty id');
    if (typeof kind !== 'string' || kind.length === 0) throw new TypeError('SessionRegistry.add needs a non-empty kind');
    if (session === null || typeof session !== 'object') throw new TypeError('SessionRegistry.add needs a session object');
    if (this.#entries.has(id)) throw new Error(`session ${id} is already registered`);
    const entry = Object.freeze({ id, kind, session, meta });
    this.#entries.set(id, entry);
    return entry;
  }

  /** @returns {Readonly<object> | null} */
  get(id) {
    return this.#entries.get(id) ?? null;
  }

  /** The entry when it exists *and* is of `kind`, otherwise null. */
  ofKind(id, kind) {
    const entry = this.get(id);
    return entry !== null && entry.kind === kind ? entry : null;
  }

  /** @returns {object | null} the session itself, or null when the id is unknown */
  session(id) {
    return this.get(id)?.session ?? null;
  }

  /** @returns {object | null} the session when it is of `kind`, otherwise null */
  sessionOfKind(id, kind) {
    return this.ofKind(id, kind)?.session ?? null;
  }

  /** Every entry in open order. */
  entries() {
    return [...this.#entries.values()];
  }

  /** Every entry of one kind, in open order. */
  byKind(kind) {
    return this.entries().filter((entry) => entry.kind === kind);
  }

  /**
   * The most recently opened entry of one kind, or null.
   *
   * This replaces the "iterate everything and remember the last non-SSH one"
   * loops: the question was always "the active session *of this kind*".
   */
  active(kind) {
    const list = this.byKind(kind);
    return list.length === 0 ? null : list[list.length - 1];
  }

  remove(id) {
    return this.#entries.delete(id);
  }

  clear() {
    this.#entries.clear();
  }

  /**
   * A unique id from a caller-supplied factory. A collision gets a numeric
   * suffix rather than an error: an injected factory may legitimately return a
   * predictable id that is already taken by a closed-then-reopened session.
   */
  uniqueId(factory) {
    let id = String(factory());
    while (this.#entries.has(id)) id = `${id}-${++this.#fallbackId}`;
    return id;
  }
}
