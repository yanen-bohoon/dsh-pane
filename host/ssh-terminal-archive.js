import { join } from 'node:path';
import { JsonFileDocumentStore } from './ssh-storage.js';

const VERSION = 1;
const MAX_ARCHIVES = 20;
const MAX_ANSI_CHARS = 512 * 1024;
const MAX_LINES = 4000;
const MAX_LINE_CHARS = 4000;

function textValue(value, max = 4096) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function integerValue(value, fallback = 0) {
  return Number.isInteger(value) ? value : fallback;
}

function normalizeLines(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(line => typeof line === 'string')
    .slice(-MAX_LINES)
    .map(line => line.slice(0, MAX_LINE_CHARS));
}

function normalizeInputEvents(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(event => event !== null && typeof event === 'object')
    .slice(-2000)
    .map(event => ({
      actor: event.actor === 'agent' ? 'agent' : 'human',
      text: textValue(event.text, 4000),
      at: integerValue(event.at, 0),
    }))
    .filter(event => event.text !== '');
}

function normalizeArchive(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const sessionId = textValue(value.sessionId, 200);
  if (sessionId === '') return null;
  return Object.freeze({
    sessionId,
    transport: 'ssh',
    host: textValue(value.host, 512),
    user: textValue(value.user, 256),
    port: integerValue(value.port, 22),
    name: textValue(value.name, 512),
    label: textValue(value.label, 1024),
    profileId: textValue(value.profileId, 200),
    identityFile: textValue(value.identityFile, 2048),
    origin: value.origin === 'ai' ? 'ai' : 'human',
    dshSessionId: textValue(value.dshSessionId, 200),
    projectKey: textValue(value.projectKey, 200),
    createdAt: integerValue(value.createdAt, null),
    closedAt: integerValue(value.closedAt, Date.now()),
    cols: integerValue(value.cols, 80),
    rows: integerValue(value.rows, 24),
    title: textValue(value.title, 1024),
    ansi: textValue(value.ansi, MAX_ANSI_CHARS),
    lines: normalizeLines(value.lines),
    inputEvents: normalizeInputEvents(value.inputEvents),
  });
}

/**
 * Persistent, bounded archive of closed SSH terminal sessions.
 *
 * The live session is the source of truth while connected; this store keeps
 * the final serialized screen and visible transcript so a human can open the
 * record from History after an agent closes the connection.
 */
export class SshTerminalArchiveStore {
  #documents;

  constructor({ documentStore, dataDir } = {}) {
    if (documentStore !== undefined) {
      if (documentStore === null || typeof documentStore !== 'object'
        || typeof documentStore.read !== 'function' || typeof documentStore.write !== 'function') {
        throw new TypeError('SshTerminalArchiveStore documentStore must provide read() and write()');
      }
      this.#documents = documentStore;
      return;
    }
    if (typeof dataDir !== 'string' || dataDir.length === 0) {
      throw new TypeError('SshTerminalArchiveStore requires a documentStore or dataDir');
    }
    this.#documents = new JsonFileDocumentStore({ path: join(dataDir, 'terminal-archives.json') });
  }

  async #read() {
    const document = await this.#documents.read();
    if (document === undefined) return { version: VERSION, archives: {} };
    if (document === null || typeof document !== 'object' || Array.isArray(document)) {
      return { version: VERSION, archives: {} };
    }
    const archives = document.archives !== null && typeof document.archives === 'object'
      && !Array.isArray(document.archives)
      ? document.archives
      : {};
    return { version: VERSION, archives };
  }

  async record(value) {
    const archive = normalizeArchive(value);
    if (archive === null) throw new TypeError('archive requires a non-empty sessionId');
    const document = await this.#read();
    document.archives[archive.sessionId] = archive;
    const entries = Object.values(document.archives)
      .filter(item => item !== null && typeof item === 'object')
      .sort((left, right) => (right.closedAt ?? 0) - (left.closedAt ?? 0))
      .slice(0, MAX_ARCHIVES);
    document.archives = Object.fromEntries(entries.map(item => [item.sessionId, item]));
    await this.#documents.write({ version: VERSION, archives: document.archives });
    return archive;
  }

  async get(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
    const document = await this.#read();
    return normalizeArchive(document.archives[sessionId]);
  }

  async list() {
    const document = await this.#read();
    return Object.values(document.archives)
      .map(normalizeArchive)
      .filter(Boolean)
      .sort((left, right) => (right.closedAt ?? 0) - (left.closedAt ?? 0));
  }
}

export { MAX_ARCHIVES, MAX_ANSI_CHARS, MAX_LINES };
