import { SerialPort } from 'serialport';
import { closeNativeSerialHandle } from './serial-native-close.js';
import { createSerialOpenOptions } from './serial-open-options.js';
import { DataBatcher } from './data-batcher.js';

let port = null;
let opened = false;
let closing = false;
let dataBatcher = null;

function errorPayload(error) {
  const value = error instanceof Error ? error : new Error(String(error));
  return {
    name: value.name,
    message: value.message,
    code: value.code,
  };
}

function send(message) {
  try {
    process.send?.(message);
  } catch {
    // The parent may already have gone away.
  }
}

function decodeWriteData(message) {
  if (typeof message.data === 'string') {
    const encoding = message.encoding === 'base64' ? 'base64' : 'utf8';
    return Buffer.from(message.data, encoding);
  }
  if (Array.isArray(message.data)) {
    return Buffer.from(message.data);
  }
  if (message.data !== null && typeof message.data === 'object' && message.data.type === 'Buffer' && Array.isArray(message.data.data)) {
    return Buffer.from(message.data.data);
  }
  throw new TypeError('serial worker write requires data');
}

function sendAndExit(message, code = 1) {
  // Exit is authoritative; do not wait for the IPC send callback, which can
  // never fire when the parent is concurrently tearing down the channel.
  send(message);
  process.exit(code);
}

function fatal(error) {
  sendAndExit({ type: 'error', error: errorPayload(error) }, 1);
}

/**
 * 只有真的被 fork 成 worker（有 IPC 通道）时才挂进程级钩子。
 *
 * 这样这个文件可以被测试直接 import 来驱动 `applyReadControl()`，不会把
 * `uncaughtException` 之类的钩子挂到测试进程上。
 */
const isWorkerEntry = typeof process.send === 'function';
if (isWorkerEntry) {
  process.on('uncaughtException', fatal);
  process.on('unhandledRejection', fatal);
  process.on('disconnect', () => process.exit(0));
}

/**
 * 源头回压的读取控制。抽成导出函数是为了让「先 flush 已读字节、再 pause」这个
 * 顺序有真用例守着（父进程只把 `pauseRead` 投过来，顺序全靠这里）。
 *
 * 必须先 flush 再 pause：`DataBatcher` 里攒着的字节是**已经**从驱动读出来的，
 * 不先交出去，它们就会跟着一次 pause 停在 worker 里、和「暂停之后的字节」混在
 * 一起，边界就不干净了。
 *
 * @param {{type?: string}} message
 * @param {{port?: object | null, dataBatcher?: object | null}} target
 * @returns {boolean} 这条消息是否属于读取控制
 */
export function applyReadControl(message, { port: targetPort = null, dataBatcher: batcher = null } = {}) {
  if (message === null || typeof message !== 'object') return false;
  if (message.type === 'pauseRead') {
    batcher?.flush();
    targetPort?.pause?.();
    return true;
  }
  if (message.type === 'resumeRead') {
    targetPort?.resume?.();
    return true;
  }
  return false;
}

async function closePort() {
  if (closing) return;
  closing = true;
  let finished = false;
  let timer = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (timer !== null) clearTimeout(timer);
    dataBatcher?.close();
    sendAndExit({ type: 'closed' }, 0);
  };

  const nativeClosed = await closeNativeSerialHandle({ port });
  if (nativeClosed) {
    finish();
    return;
  }

  timer = setTimeout(finish, 350);
  try {
    if (port !== null && typeof port.close === 'function') {
      port.close(() => finish());
    } else {
      finish();
    }
  } catch {
    finish();
  }
}

function openPort({ path, baudRate = 115200, dataBits, parity, stopBits, rtscts }) {
  if (port !== null) {
    send({ type: 'open' });
    return;
  }
  const options = createSerialOpenOptions({ path, baudRate, dataBits, parity, stopBits, rtscts });
  try {
    port = new SerialPort(options);
  } catch (error) {
    sendAndExit({ type: 'open-error', error: errorPayload(error) }, 1);
    return;
  }

  dataBatcher = new DataBatcher({
    send: (data) => send({ type: 'data', chunk: data.toString('base64'), encoding: 'base64' }),
  });
  port.on('data', (chunk) => dataBatcher.push(chunk));
  port.on('error', (error) => {
    send({ type: 'error', error: errorPayload(error) });
  });
  port.on('close', () => {
    send({ type: 'close' });
  });

  port.open((error) => {
    if (error) {
      sendAndExit({ type: 'open-error', error: errorPayload(error) }, 1);
      return;
    }
    port.set({ dtr: false, rts: false }, (signalError) => {
      if (signalError) {
        sendAndExit({ type: 'open-error', error: errorPayload(signalError) }, 1);
        return;
      }
      opened = true;
      send({ type: 'open' });
    });
  });
}

function handleWorkerMessage(message) {
  if (message === null || typeof message !== 'object') return;
  if (applyReadControl(message, { port, dataBatcher })) return;
  if (message.type === 'open') {
    openPort(message);
    return;
  }
  if (message.type === 'setSignals') {
    const id = message.id;
    if (!opened || port === null) {
      send({ type: 'signal-result', id, error: { message: 'Serial port is not open', code: 'port/not-open' } });
      return;
    }
    try {
      port.set({ dtr: message.dtr === true, rts: message.rts === true }, (error) => {
        send({
          type: 'signal-result',
          id,
          ...error ? { error: errorPayload(error) } : {},
        });
      });
    } catch (error) {
      send({ type: 'signal-result', id, error: errorPayload(error) });
    }
    return;
  }
  if (message.type === 'write') {
    const id = message.id;
    if (!opened || port === null) {
      send({ type: 'write-result', id, error: { message: 'Serial port is not open', code: 'port/not-open' } });
      return;
    }
    let buffer;
    try {
      buffer = decodeWriteData(message);
    } catch (error) {
      send({ type: 'write-result', id, error: errorPayload(error) });
      return;
    }
    try {
      // Acknowledge as soon as the OS accepts the bytes. Waiting for the
      // drain callback hangs forever on some USB CDC devices (notably the
      // ESP32 USB Serial/JTAG), even though the write is queued correctly.
      port.write(buffer, (error) => {
        if (error) send({ type: 'write-error', id, error: errorPayload(error) });
      });
      send({ type: 'write-result', id, bytesWritten: buffer.length });
    } catch (error) {
      send({ type: 'write-result', id, error: errorPayload(error) });
    }
    return;
  }
  if (message.type === 'close') {
    closePort();
  }
}

// 只有真被 fork 成 worker 才接消息；被测试 import 时不挂任何进程钩子。
if (isWorkerEntry) process.on('message', handleWorkerMessage);
