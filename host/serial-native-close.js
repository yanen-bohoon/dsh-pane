/**
 * Windows kernel32 access for the serial handle.
 *
 * serialport's own close path can hang on ESP32 native USB while reads are
 * pending or the driver still holds received bytes, and a process exit alone
 * has been observed to leave the handle alive. These helpers are the escape
 * hatches: they reach the same primitives the binding uses (CancelIoEx,
 * CloseHandle, PurgeComm) from JavaScript.
 *
 * The koffi module is loaded lazily so non-Windows/test environments do not
 * need the native addon to load.
 */

// winbase.h purge flags. They are defined here because this module is the only
// place that talks to kernel32 directly.
const PURGE_RXABORT = 0x0002;
const PURGE_RXCLEAR = 0x0008;

async function loadKernel32(koffiModule) {
  const imported = koffiModule ?? await import('koffi');
  const koffi = imported?.default ?? imported;
  if (koffi === null || typeof koffi?.load !== 'function') return null;
  return koffi.load('kernel32.dll');
}

/**
 * Resolve a usable native handle number. The binding clears its own `fd` as
 * soon as close starts, so callers that already captured the value pass `fd`.
 */
function nativeHandleOf({ port, fd }) {
  if (typeof fd === 'number' && fd > 0) return fd;
  const value = port?.port?.fd;
  return typeof value === 'number' && value > 0 ? value : null;
}

/**
 * Close the native Windows serial handle directly from the worker process.
 * CancelIoEx plus CloseHandle releases it before the worker exits.
 */
export async function closeNativeSerialHandle({ port, koffiModule, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  const fd = port?.port?.fd;
  if (fd === undefined || fd === null || fd === 0) return false;

  try {
    const kernel32 = await loadKernel32(koffiModule);
    if (kernel32 === null) return false;
    const cancelIoEx = kernel32.func('__stdcall', 'CancelIoEx', 'bool', ['void *', 'void *']);
    const closeHandle = kernel32.func('__stdcall', 'CloseHandle', 'bool', ['void *']);

    try {
      cancelIoEx(fd, null);
    } catch {
      // CancelIoEx can fail when no I/O is pending; CloseHandle is the
      // operation that actually releases the handle.
    }
    const closed = closeHandle(fd);
    if (closed === false) return false;
    port.port.fd = null;
    return true;
  } catch {
    return false;
  }
}

/**
 * Discard the bytes the driver has received but not handed over yet, i.e. the
 * synchronous counterpart of the binding's `flush()`.
 *
 * serialport only exposes this while it still believes the port is open, so a
 * close that has already started (or a port object without `flush`) needs the
 * kernel32 call. `abort: true` additionally gives up the pending read
 * (PurgeComm PURGE_RXABORT plus CancelIoEx), which is the last safe lever on a
 * close that timed out: CloseHandle is already in flight and must not be called
 * twice on the same handle.
 *
 * @returns {Promise<boolean>} true when the driver accepted the purge
 */
export async function purgeNativeSerialInput({ port, fd, abort = false, koffiModule, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  const handle = nativeHandleOf({ port, fd });
  if (handle === null) return false;

  try {
    const kernel32 = await loadKernel32(koffiModule);
    if (kernel32 === null) return false;
    const purgeComm = kernel32.func('__stdcall', 'PurgeComm', 'bool', ['void *', 'uint32']);

    if (abort) {
      const cancelIoEx = kernel32.func('__stdcall', 'CancelIoEx', 'bool', ['void *', 'void *']);
      try {
        cancelIoEx(handle, null);
      } catch {
        // No pending I/O is an acceptable outcome; the purge below still runs.
      }
    }

    const flags = abort ? PURGE_RXCLEAR | PURGE_RXABORT : PURGE_RXCLEAR;
    return purgeComm(handle, flags) === true;
  } catch {
    return false;
  }
}
