import { SerialSession, SerialSessionError } from './serial-session.js';
import { SerialPortTransport } from './serial-transport.js';

/**
 * Owns the single active serial session for the Host plugin.
 */
export class SerialLogService {
  #session = null;
  #nextId = 0;

  constructor({ createSession, sessionFactory, idFactory, transportFactory } = {}) {
    if (createSession !== undefined && typeof createSession !== 'function') {
      throw new TypeError('createSession must be a function');
    }
    if (sessionFactory !== undefined && typeof sessionFactory !== 'function') {
      throw new TypeError('sessionFactory must be a function');
    }
    if (idFactory !== undefined && typeof idFactory !== 'function') {
      throw new TypeError('idFactory must be a function');
    }

    this.createSession = createSession ?? sessionFactory ?? ((options) => new SerialSession({
      ...options,
      transportFactory: transportFactory ?? ((transportOptions) => new SerialPortTransport(transportOptions)),
    }));
    this.idFactory = idFactory ?? (() => `serial-log-${++this.#nextId}`);
  }

  getActiveSession() {
    return this.#session;
  }

  /**
   * Open the single active session. Any existing session is closed first.
   *
   * @param {{ path: string, baudRate: number, kind?: string }} options
   * @returns {Promise<SerialSession>}
   */
  async open({ path, baudRate, kind } = {}) {
    const previous = this.#session;
    if (previous !== null) {
      this.#session = null;
      await previous.close();
    }

    const session = this.createSession({
      id: String(this.idFactory()),
      path,
      baudRate,
      kind,
    });
    this.#session = session;

    try {
      await session.open();
      return session;
    } catch (error) {
      if (this.#session === session) this.#session = null;
      throw error;
    }
  }

  /**
   * Close the session with `sessionId`. Returns false when it is not active.
   *
   * @param {string} sessionId
   * @returns {Promise<boolean>}
   */
  async close(sessionId) {
    const session = this.#session;
    if (session === null || session.getInfo().id !== sessionId) return false;

    this.#session = null;
    await session.close();
    return true;
  }

  /**
   * Subscribe to the active session. The session emits its snapshot before
   * any subsequent data/state frames.
   *
   * @param {string} sessionId
   * @param {(frame: object) => void} listener
   * @returns {() => void}
   */
  subscribe(sessionId, listener) {
    const session = this.#session;
    if (session === null || session.getInfo().id !== sessionId) {
      throw new SerialSessionError('session/not-found', `No active session ${sessionId}`);
    }
    return session.subscribe(listener);
  }

  /** Close any active session during plugin unload. */
  async dispose() {
    const session = this.#session;
    this.#session = null;
    if (session !== null) {
      try {
        await session.close();
      } catch {
        // Disposal should not reject plugin teardown.
      }
    }
  }
}
