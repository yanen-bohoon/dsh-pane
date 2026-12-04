import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeNativeSerialHandle } from '../host/serial-native-close.js';

function createKoffi({ cancelError = null, closeResult = true } = {}) {
  const calls = [];
  const module = {
    load(name) {
      assert.equal(name, 'kernel32.dll');
      return {
        func(...spec) {
          calls.push(spec);
          if (spec[1] === 'CancelIoEx') {
            return (fd, overlap) => {
              calls.push(['CancelIoEx', fd, overlap]);
              if (cancelError) throw cancelError;
              return true;
            };
          }
          return (fd) => {
            calls.push(['CloseHandle', fd]);
            return closeResult;
          };
        },
      };
    },
  };
  return { module, calls };
}

test('closeNativeSerialHandle: CancelIoEx and CloseHandle release the worker fd', async () => {
  const port = { port: { fd: 1234 } };
  const koffi = createKoffi();

  const closed = await closeNativeSerialHandle({ port, koffiModule: koffi.module, platform: 'win32' });

  assert.equal(closed, true);
  assert.equal(port.port.fd, null);
  assert.deepEqual(koffi.calls.find((call) => call[1] === 'CancelIoEx'), ['__stdcall', 'CancelIoEx', 'bool', ['void *', 'void *']]);
  assert.deepEqual(koffi.calls.find((call) => call[1] === 'CloseHandle'), ['__stdcall', 'CloseHandle', 'bool', ['void *']]);
});

test('closeNativeSerialHandle: CloseHandle failure falls back to port.close', async () => {
  const port = { port: { fd: 1234 } };
  const koffi = createKoffi({ closeResult: false });

  const closed = await closeNativeSerialHandle({ port, koffiModule: koffi.module, platform: 'win32' });

  assert.equal(closed, false);
  assert.equal(port.port.fd, 1234);
});

test('closeNativeSerialHandle: non-Windows, missing fd, and unavailable koffi return false', async () => {
  const port = { port: { fd: 1234 } };
  assert.equal(await closeNativeSerialHandle({ port, platform: 'linux' }), false);
  assert.equal(await closeNativeSerialHandle({ port: { port: {} }, platform: 'win32' }), false);
  assert.equal(await closeNativeSerialHandle({
    port,
    platform: 'win32',
    koffiModule: {},
  }), false);
  assert.equal(await closeNativeSerialHandle({
    port,
    platform: 'win32',
    koffiModule: {
      load() {
        throw new Error('kernel32 unavailable');
      },
    },
  }), false);
});
