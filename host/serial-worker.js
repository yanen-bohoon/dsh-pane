import { SerialPort } from 'serialport';
import { closeNativeSerialHandle } from './serial-native-close.js';

let port = null;
let opened = false;
let closing = false;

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

function sendAndExit(message, code = 1) {
  // Exit is authoritative; do not wait for the IPC send callback, which can
  // never fire when the parent is concurrently tearing down the channel.
  send(message);
  process.exit(code);
}

function fatal(error) {
  sendAndExit({ type: 'error', error: errorPayload(error) }, 1);
}

process.on('uncaughtException', fatal);
process.on('unhandledRejection', fatal);
process.on('disconnect', () => process.exit(0));

async function closePort() {
  if (closing) return;
  closing = true;
  let finished = false;
  let timer = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (timer !== null) clearTimeout(timer);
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

function openPort({ path, baudRate = 115200 }) {
  if (port !== null) {
    send({ type: 'open' });
    return;
  }
  try {
    port = new SerialPort({ path, baudRate, autoOpen: false });
  } catch (error) {
    sendAndExit({ type: 'open-error', error: errorPayload(error) }, 1);
    return;
  }

  port.on('data', (chunk) => send({ type: 'data', chunk }));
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

process.on('message', (message) => {
  if (message === null || typeof message !== 'object') return;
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
  if (message.type === 'close') {
    closePort();
  }
});
