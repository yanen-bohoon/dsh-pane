import { SerialSession, SerialSessionError } from './serial-session.js';
import { SerialPortTransport } from './serial-transport.js';

/**
 * Owns the single active serial session for the Host plugin.
 */
export class SerialLogService {
  #session = null;
  #nextId = 0;

  constructor({ createSession, sessionFactory, idFactory, transportFactory, catalog } = {}) {
    if (createSession !== undefined && typeof createSession !== 'function') {
      throw new TypeError('createSession must be a function');
    }
    if (sessionFactory !== undefined && typeof sessionFactory !== 'function') {
      throw new TypeError('sessionFactory must be a function');
    }
    if (idFactory !== undefined && typeof idFactory !== 'function') {
      throw new TypeError('idFactory must be a function');
    }
    if (catalog !== undefined && (catalog === null || typeof catalog.list !== 'function')) {
      throw new TypeError('catalog must provide a list function');
    }

    this.catalog = catalog ?? null;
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
   * @param {{ path: string, baudRate: number, kind?: string, stableId?: string, autoReconnect?: boolean, maxLines?: number, maxBytes?: number }} options
   * @returns {Promise<SerialSession>}
   */
  async open({ path, baudRate, kind, stableId, autoReconnect, maxLines, maxBytes } = {}) {
    const previous = this.#session;
    if (previous !== null) {
      this.#session = null;
      await previous.close();
    }

    const sessionOptions = {
      id: String(this.idFactory()),
      path,
      baudRate,
      kind,
    };

    if (typeof stableId === 'string' && stableId.length > 0) {
      sessionOptions.stableId = stableId;
      sessionOptions.resolvePort = async () => {
        if (this.catalog === null) return null;
        const ports = await this.catalog.list();
        if (!Array.isArray(ports)) return null;
        const match = ports.find((port) => port !== null && typeof port === 'object' && port.stableId === stableId);
        return match !== undefined && typeof match.path === 'string' && match.path.length > 0
          ? { path: match.path }
          : null;
      };
    }
    if (autoReconnect !== undefined) sessionOptions.autoReconnect = autoReconnect === true;
    if (maxLines !== undefined) sessionOptions.maxLines = maxLines;
    if (maxBytes !== undefined) sessionOptions.maxBytes = maxBytes;

    const session = this.createSession(sessionOptions);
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

  /** Suspend the active serial session for a controlled flash operation. */
  async suspendForFlash() {
    if (this.#session === null) return null;
    return this.#session.suspendForFlash();
  }

  /** Append bounded esptool output to the active session's shared buffer. */
  appendFlashOutput(text) {
    if (this.#session === null) return;
    this.#session.appendFlashOutput(text);
  }

  /** Append an AI workflow event to the active session's shared buffer. */
  appendWorkflowEvent(text, kind) {
    if (this.#session === null) return;
    this.#session.appendWorkflowEvent(text, kind);
  }

  /** Resume the active serial session after a flash operation. */
  async resumeAfterFlash() {
    if (this.#session === null) return null;
    return this.#session.resumeAfterFlash();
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
