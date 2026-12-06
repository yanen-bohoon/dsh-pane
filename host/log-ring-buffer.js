const DEFAULT_MAX_LINES = 100000;
const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Bounded FIFO log storage. Both line count and UTF-8 byte size are enforced;
 * the oldest lines are discarded until the new lines fit. `droppedLines` is
 * cumulative until `clear()`.
 */
export class LogRingBuffer {
  #lines = [];
  #head = 0;
  #bytes = 0;
  #droppedLines = 0;

  constructor({ maxLines = DEFAULT_MAX_LINES, maxBytes = DEFAULT_MAX_BYTES } = {}) {
    if (!Number.isInteger(maxLines) || maxLines <= 0) {
      throw new TypeError('LogRingBuffer maxLines must be a positive integer');
    }
    if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
      throw new TypeError('LogRingBuffer maxBytes must be a positive integer');
    }
    this.maxLines = maxLines;
    this.maxBytes = maxBytes;
  }

  /**
   * Append logical lines. Returns the number of lines dropped from the buffer
   * as a result of this append.
   *
   * @param {Array<{text: string, hostTime: number}>} lines
   * @returns {number}
   */
  append(lines) {
    if (!Array.isArray(lines)) throw new TypeError('LogRingBuffer.append requires an array');

    for (const line of lines) {
      const text = typeof line?.text === 'string' ? line.text : String(line?.text ?? '');
      const entry = { text, hostTime: line?.hostTime };
      if (line !== null && typeof line === 'object' && line.source !== undefined) entry.source = line.source;
      if (line !== null && typeof line === 'object' && line.kind !== undefined) entry.kind = line.kind;
      if (line !== null && typeof line === 'object' && line.direction !== undefined) entry.direction = line.direction;
      if (line !== null && typeof line === 'object' && line.truncated === true) entry.truncated = true;
      // Optional audit metadata used by AI input events (`source: 'agent'`).
      // Stored explicitly so transcript readers can identify the session,
      // actor, time and key names without parsing the display text.
      if (line !== null && typeof line === 'object' && typeof line.sessionId === 'string' && line.sessionId !== '') {
        entry.sessionId = line.sessionId;
      }
      if (line !== null && typeof line === 'object' && typeof line.actor === 'string' && line.actor !== '') {
        entry.actor = line.actor;
      }
      if (line !== null && typeof line === 'object' && Number.isFinite(line.at)) entry.at = line.at;
      if (line !== null && typeof line === 'object' && Array.isArray(line.keys)) {
        entry.keys = line.keys.filter((key) => typeof key === 'string');
      }
      this.#lines.push(entry);
      this.#bytes += Buffer.byteLength(text, 'utf8');
    }

    let dropped = 0;
    while (this.#lineCount() > this.maxLines || this.#bytes > this.maxBytes) {
      const removed = this.#lines[this.#head++];
      this.#bytes -= Buffer.byteLength(removed.text, 'utf8');
      dropped += 1;
    }

    if (dropped > 0) {
      this.#droppedLines += dropped;
      this.#compact();
    }

    return dropped;
  }

  snapshot() {
    return {
      lines: this.#lines.slice(this.#head).map((line) => ({
        text: line.text,
        hostTime: line.hostTime,
        ...line.source === undefined ? {} : { source: line.source },
        ...line.kind === undefined ? {} : { kind: line.kind },
        ...line.direction === undefined ? {} : { direction: line.direction },
        ...line.truncated === true ? { truncated: true } : {},
        ...line.sessionId === undefined ? {} : { sessionId: line.sessionId },
        ...line.actor === undefined ? {} : { actor: line.actor },
        ...line.at === undefined ? {} : { at: line.at },
        ...line.keys === undefined ? {} : { keys: [...line.keys] },
      })),
      droppedLines: this.#droppedLines,
    };
  }

  clear() {
    this.#lines = [];
    this.#head = 0;
    this.#bytes = 0;
    this.#droppedLines = 0;
  }

  getStats() {
    return {
      lines: this.#lineCount(),
      bytes: this.#bytes,
      droppedLines: this.#droppedLines,
    };
  }

  #lineCount() {
    return this.#lines.length - this.#head;
  }

  #compact() {
    if (this.#head === 0) return;
    if (this.#head < 1024 && this.#head * 2 < this.#lines.length) return;
    this.#lines = this.#lines.slice(this.#head);
    this.#head = 0;
  }
}
