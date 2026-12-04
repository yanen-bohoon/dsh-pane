/**
 * Assemble a serial byte stream into logical lines.
 *
 * The decoder is streaming so a UTF-8 code point split across serial reads is
 * never corrupted. `\n`, `\r\n`, and a lone `\r` all terminate a line; a CR at
 * the end of one read suppresses a leading LF in the next read. ANSI escape
 * sequences are ordinary text and are preserved verbatim.
 */
export class LineAssembler {
  #decoder = new TextDecoder('utf-8');
  #buffer = '';
  #skipLeadingLf = false;

  /**
   * Accept one read chunk and return every line completed by it.
   *
   * @param {string | Uint8Array | ArrayBuffer} chunk
   * @param {number} [hostTime]
   * @returns {Array<{text: string, hostTime: number}>}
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
    this.#buffer += decoded;
    return this.#drain(hostTime);
  }

  /**
   * Flush decoder state and return the final partial line, if any.
   *
   * @param {number} [hostTime]
   * @returns {Array<{text: string, hostTime: number}>}
   */
  flush(hostTime = Date.now()) {
    const tail = this.#decoder.decode();
    if (tail.length > 0) this.#buffer += tail;

    const lines = [];
    if (this.#buffer.length > 0) {
      lines.push({ text: this.#buffer, hostTime });
      this.#buffer = '';
    }
    this.#skipLeadingLf = false;
    return lines;
  }

  #drain(hostTime) {
    const text = this.#buffer;
    const lines = [];
    let start = 0;
    let index = 0;

    if (this.#skipLeadingLf && text.startsWith('\n')) {
      start = 1;
      index = 1;
    }
    this.#skipLeadingLf = false;

    while (index < text.length) {
      const char = text[index];
      if (char === '\n') {
        lines.push({ text: text.slice(start, index), hostTime });
        index += 1;
        start = index;
        continue;
      }
      if (char === '\r') {
        lines.push({ text: text.slice(start, index), hostTime });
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

    this.#buffer = text.slice(start);
    return lines;
  }
}
