/**
 * Parse shell-integration prompt/command markers from the raw SSH PTY stream.
 *
 * The terminal screen intentionally consumes OSC sequences, so the raw byte
 * tap is the only place where shell integration is observable. This module is
 * transport-independent: it receives arbitrary chunks (markers may be split
 * across chunks) and exposes the latest prompt/command phase plus exit codes.
 *
 * Supported markers:
 *  - OSC 133 (iTerm2 / shell integration): A = prompt start, B = command start,
 *    C = output start, D[;exitCode] = command finished.
 *  - OSC 633 (VS Code shell integration): the same A/B/C/D letters.
 *
 * The parser never keeps more than a few hundred bytes between chunks, so a
 * shell that never emits markers cannot grow Host memory.
 */

const MAX_PENDING_CHARS = 512;
const MARKER_SEQUENCE = /\x1b\](133|633);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;

const PHASE_BY_MARKER = Object.freeze({
  A: 'prompt',
  B: 'command',
  C: 'output',
  D: 'finished',
});

const EVENT_BY_MARKER = Object.freeze({
  A: 'prompt-start',
  B: 'command-start',
  C: 'output-start',
  D: 'command-finished',
});

/** One shell-integration marker event. */
export class ShellIntegrationTracker {
  #pending = '';
  #supported = false;
  #phase = 'unknown';
  #lastEvent = null;
  #promptStarts = 0;
  #commandStarts = 0;
  #commandFinished = 0;
  #lastExitCode = null;
  #listeners = new Set();

  /**
   * Feed raw PTY bytes and return every complete marker parsed from this chunk.
   *
   * @param {string | Buffer | Uint8Array} chunk
   * @returns {Array<{type: 'shell-integration', marker: string, exitCode?: number}>}
   */
  feed(chunk) {
    const text = typeof chunk === 'string'
      ? chunk
      : Buffer.isBuffer(chunk)
        ? chunk.toString('utf8')
        : Buffer.from(chunk ?? '').toString('utf8');
    if (text.length === 0) return [];
    this.#pending += text;

    const events = [];
    let consumed = 0;
    MARKER_SEQUENCE.lastIndex = 0;
    let match;
    while ((match = MARKER_SEQUENCE.exec(this.#pending)) !== null) {
      consumed = MARKER_SEQUENCE.lastIndex;
      const body = match[2];
      const event = this.#handleMarker(body);
      if (event !== null) {
        events.push(event);
        this.#emit(event);
      }
    }

    if (consumed > 0) this.#pending = this.#pending.slice(consumed);
    if (this.#pending.length > MAX_PENDING_CHARS) {
      // Only keep a possible partial OSC marker from the tail. Everything
      // before the last ESC can no longer become a marker.
      const lastEscape = this.#pending.lastIndexOf('\x1b');
      this.#pending = lastEscape >= 0 && this.#pending.length - lastEscape <= MAX_PENDING_CHARS
        ? this.#pending.slice(lastEscape)
        : '';
    }
    return events;
  }

  #handleMarker(body) {
    const marker = typeof body === 'string' && body.length > 0 ? body[0] : '';
    if (!(marker in EVENT_BY_MARKER)) return null;
    let exitCode;
    if (marker === 'D') {
      const segments = body.split(';');
      if (segments.length > 1 && /^-?\d+$/.test(segments[1])) {
        exitCode = Number.parseInt(segments[1], 10);
      }
      this.#commandFinished += 1;
      this.#lastExitCode = exitCode ?? null;
    } else if (marker === 'A') {
      this.#promptStarts += 1;
    } else if (marker === 'B') {
      this.#commandStarts += 1;
    }

    this.#supported = true;
    this.#phase = PHASE_BY_MARKER[marker];
    const event = {
      type: 'shell-integration',
      marker: EVENT_BY_MARKER[marker],
    };
    if (exitCode !== undefined) event.exitCode = exitCode;
    this.#lastEvent = { ...event };
    return event;
  }

  /** Subscribe to parsed marker events. Returns an unsubscribe function. */
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('ShellIntegrationTracker.subscribe requires a function');
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #emit(event) {
    for (const listener of [...this.#listeners]) {
      try {
        listener(event);
      } catch {
        // One bad observer must not stop PTY output processing.
      }
    }
  }

  /** Current public state. */
  getState() {
    return {
      supported: this.#supported,
      phase: this.#phase,
      promptStarts: this.#promptStarts,
      commandStarts: this.#commandStarts,
      commandFinished: this.#commandFinished,
      lastExitCode: this.#lastExitCode,
      lastEvent: this.#lastEvent === null ? null : { ...this.#lastEvent },
    };
  }

  reset() {
    this.#pending = '';
    this.#supported = false;
    this.#phase = 'unknown';
    this.#lastEvent = null;
    this.#promptStarts = 0;
    this.#commandStarts = 0;
    this.#commandFinished = 0;
    this.#lastExitCode = null;
  }
}
