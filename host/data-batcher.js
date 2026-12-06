const DEFAULT_FLUSH_INTERVAL_MS = 16;
const DEFAULT_MAX_BATCH_BYTES = 64 * 1024;

function normalizeChunk(chunk) {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  if (chunk === undefined || chunk === null) return Buffer.alloc(0);
  return Buffer.from(chunk);
}

/**
 * Coalesce serial reads before they cross the child-process IPC boundary.
 *
 * A USB CDC device can report one `data` event per 64-byte USB packet. Sending
 * one IPC message per packet makes a 400 Hz sensor stream look like 400
 * messages/s to the Host and turns a real burst into a message storm. Batching
 * by time and bytes keeps the message rate proportional to the flush interval,
 * not to the device packet rate.
 */
export class DataBatcher {
  #send;
  #flushIntervalMs;
  #maxBatchBytes;
  #pending = [];
  #pendingBytes = 0;
  #timer = null;
  #closed = false;

  /**
   * @param {{send: (chunk: Buffer) => void, flushIntervalMs?: number, maxBatchBytes?: number}} options
   */
  constructor({ send, flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS, maxBatchBytes = DEFAULT_MAX_BATCH_BYTES } = {}) {
    if (typeof send !== 'function') throw new TypeError('DataBatcher requires a send function');
    if (!Number.isFinite(flushIntervalMs) || flushIntervalMs <= 0) {
      throw new TypeError('DataBatcher flushIntervalMs must be positive');
    }
    if (!Number.isInteger(maxBatchBytes) || maxBatchBytes <= 0) {
      throw new TypeError('DataBatcher maxBatchBytes must be a positive integer');
    }
    this.#send = send;
    this.#flushIntervalMs = flushIntervalMs;
    this.#maxBatchBytes = maxBatchBytes;
  }

  get pendingBytes() {
    return this.#pendingBytes;
  }

  /** Add one serial read; flushes immediately when the byte cap is reached. */
  push(chunk) {
    if (this.#closed) return;
    const buffer = normalizeChunk(chunk);
    if (buffer.length === 0) return;

    this.#pending.push(buffer);
    this.#pendingBytes += buffer.length;

    if (this.#pendingBytes >= this.#maxBatchBytes) {
      this.flush();
      return;
    }
    if (this.#timer === null) {
      this.#timer = setTimeout(() => {
        this.#timer = null;
        this.flush();
      }, this.#flushIntervalMs);
      this.#timer.unref?.();
    }
  }

  /** Send everything currently pending as one Buffer. */
  flush() {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (this.#pendingBytes === 0) return;

    const data = this.#pending.length === 1
      ? this.#pending[0]
      : Buffer.concat(this.#pending, this.#pendingBytes);
    this.#pending = [];
    this.#pendingBytes = 0;
    this.#send(data);
  }

  /** Flush the last bytes and reject later pushes. */
  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.flush();
  }
}
