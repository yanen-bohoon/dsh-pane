/**
 * Close the native Windows serial handle directly from the worker process.
 * serialport's normal close path can hang on ESP32 native USB and a process
 * exit alone has been observed to leave the handle alive; CancelIoEx plus
 * CloseHandle releases it before the worker exits.
 *
 * The koffi module is loaded lazily so non-Windows/test environments do not
 * need the native addon to load.
 */
export async function closeNativeSerialHandle({ port, koffiModule, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  const fd = port?.port?.fd;
  if (fd === undefined || fd === null || fd === 0) return false;

  try {
    const imported = koffiModule ?? await import('koffi');
    const koffi = imported?.default ?? imported;
    if (koffi === null || typeof koffi?.load !== 'function') return false;
    const kernel32 = koffi.load('kernel32.dll');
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

