const DEFAULT_MAX_LINE_CHARS = 64 * 1024;

/**
 * Assemble a serial byte stream into logical lines.
 *
 * The decoder is streaming so a UTF-8 code point split across serial reads is
 * never corrupted. `\n`, `\r\n`, and a lone `\r` all terminate a line; a CR at
 * the end of one read suppresses a leading LF in the next read. ANSI escape
 * sequences are ordinary text and are preserved verbatim.
 *
 * A serial device may also emit a binary stream that never contains a line
 * terminator. Without a bound such a stream turns `#buffer` into an ever-growing
 * string and every 64-byte read would rescan it from index 0, which is O(n^2)
 * and blocks the whole DSH Host event loop. `maxLineChars` emits the pending
 * bytes as bounded "truncated" line fragments and keeps only the tail, so both
 * CPU and memory stay bounded. The scanner also resumes at the previous scan
 * position instead of rescanning text that has already been checked.
 */
export class LineAssembler {
  #decoder = new TextDecoder('utf-8');
  #buffer = '';
  #scanIndex = 0;
  #skipLeadingLf = false;
  #pendingCr = false;
  #crMode;
  #maxLineChars;

  /**
   * @param {{ maxLineChars?: number, crMode?: 'newline' | 'overwrite' }} [options]
   */
  constructor({ maxLineChars = DEFAULT_MAX_LINE_CHARS, crMode = 'newline' } = {}) {
    if (!Number.isInteger(maxLineChars) || maxLineChars <= 0) {
      throw new TypeError('LineAssembler maxLineChars must be a positive integer');
    }
    if (crMode !== 'newline' && crMode !== 'overwrite') {
      throw new TypeError("LineAssembler crMode must be 'newline' or 'overwrite'");
    }
    this.#maxLineChars = maxLineChars;
    this.#crMode = crMode;
  }

  get maxLineChars() {
    return this.#maxLineChars;
  }

  /** Number of characters currently held for an incomplete line. */
  get pendingChars() {
    return this.#buffer.length;
  }

  /**
   * Accept one read chunk and return every line completed by it.
   *
   * @param {string | Uint8Array | ArrayBuffer} chunk
   * @param {number} [hostTime]
   * @returns {Array<{text: string, hostTime: number, truncated?: true}>}
   */
  push(chunk, hostTime = Date.now()) {
    let decoded;
    if (typeof chunk === 'string') {
      decoded = chunk;
    } else if (chunk === undefined || chunk === null) {
      decoded = '';
    } else if (chunk instanceof Uint8Array) {
      decoded = this.#decoder.decode(chunk, { stream: true });
    } else {
      decoded = this.#decoder.decode(new Uint8Array(chunk), { stream: true });
    }

    if (decoded.length === 0) return [];

    const lines = [];
    if (this.#pendingCr) {
      this.#pendingCr = false;
      if (decoded.startsWith('\n')) {
        this.#appendSegments(lines, this.#buffer, hostTime);
        this.#buffer = '';
        decoded = decoded.slice(1);
      } else {
        this.#buffer = '';
      }
      this.#scanIndex = 0;
    }

    if (decoded.length === 0) return lines;
    this.#buffer += decoded;
    lines.push(...this.#drain(hostTime));
    return lines;
  }

  /**
   * Flush decoder state and return the final partial line, if any.
   *
   * @param {number} [hostTime]
   * @returns {Array<{text: string, hostTime: number, truncated?: true}>}
   */
  flush(hostTime = Date.now()) {
    const tail = this.#decoder.decode();
    if (tail.length > 0) this.#buffer += tail;

    const lines = [];
    if (this.#buffer.length > 0) {
      this.#appendSegments(lines, this.#buffer, hostTime);
      this.#buffer = '';
    }
    this.#scanIndex = 0;
    this.#skipLeadingLf = false;
    this.#pendingCr = false;
    return lines;
  }

  #drain(hostTime) {
    const text = this.#buffer;
    const lines = [];
    let start = 0;
    let index = this.#scanIndex;

    if (this.#skipLeadingLf) {
      if (text.startsWith('\n')) {
        start = 1;
        index = 1;
      }
      this.#skipLeadingLf = false;
    }

    while (index < text.length) {
      const char = text[index];
      if (char === '\n') {
        this.#appendSegments(lines, text.slice(start, index), hostTime);
        index += 1;
        start = index;
        continue;
      }
      if (char === '\r') {
        if (this.#crMode === 'overwrite') {
          if (index + 1 >= text.length) {
            // Keep the current line until the next chunk tells us whether
            // this is a CRLF terminator or a bare CR overwrite.
            this.#pendingCr = true;
            this.#buffer = text.slice(start, index);
            this.#scanIndex = this.#buffer.length;
            return lines;
          }
          if (text[index + 1] === '\n') {
            this.#appendSegments(lines, text.slice(start, index), hostTime);
            index += 2;
          } else {
            // A bare CR returns to column zero: discard the overwritten text.
            index += 1;
          }
          start = index;
          continue;
        }
        this.#appendSegments(lines, text.slice(start, index), hostTime);
        if (index + 1 >= text.length) {
          this.#skipLeadingLf = true;
          index = text.length;
          start = index;
          continue;
        }
        index += text[index + 1] === '\n' ? 2 : 1;
        start = index;
        continue;
      }
      index += 1;
    }

    // Keep only the incomplete tail; already scanned text is never revisited.
    this.#buffer = text.slice(start);

    // A binary stream can go megabytes without a newline. Emit bounded
    // fragments now instead of letting the pending string grow forever.
    if (this.#buffer.length > this.#maxLineChars) {
      const pending = this.#buffer;
      let offset = 0;
      while (pending.length - offset > this.#maxLineChars) {
        lines.push({
          text: pending.slice(offset, offset + this.#maxLineChars),
          hostTime,
          truncated: true,
        });
        offset += this.#maxLineChars;
      }
      this.#buffer = pending.slice(offset);
    }

    this.#scanIndex = this.#buffer.length;
    return lines;
  }

  #appendSegments(lines, text, hostTime) {
    if (text.length <= this.#maxLineChars) {
      lines.push({ text, hostTime });
      return;
    }
    let offset = 0;
    while (offset < text.length) {
      lines.push({
        text: text.slice(offset, offset + this.#maxLineChars),
        hostTime,
        truncated: true,
      });
      offset += this.#maxLineChars;
    }
  }
}
