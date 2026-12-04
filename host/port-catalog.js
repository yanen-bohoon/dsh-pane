const KNOWN_USB_DEVICES = new Map([
  ['303A:1001', { kind: 'native', chip: 'ESP32 USB Serial/JTAG' }],
  ['303A:0002', { kind: 'native', chip: 'ESP32 USB OTG CDC' }],
  ['10C4:EA60', { kind: 'bridge', chip: 'CP210x' }],
  ['1A86:7523', { kind: 'bridge', chip: 'CH340' }],
  ['0403:6001', { kind: 'bridge', chip: 'FTDI' }],
  ['0403:6010', { kind: 'bridge', chip: 'FTDI' }],
]);

const COM_PATH_PATTERN = /^COM(\d+)$/i;
const UNKNOWN_DEVICE = { kind: 'unknown', chip: 'Unknown serial' };

function nonEmptyString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeUsbId(value) {
  let text;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    text = value.toString(16).padStart(4, '0');
  } else {
    text = nonEmptyString(value);
  }
  if (text === null) return null;
  if (/^0x/i.test(text)) text = text.slice(2).trim();
  return text.length > 0 ? text.toUpperCase() : null;
}

function classifyUsbDevice(vendorId, productId) {
  const normalizedVendorId = normalizeUsbId(vendorId);
  const normalizedProductId = normalizeUsbId(productId);
  if (normalizedVendorId === null || normalizedProductId === null) return { ...UNKNOWN_DEVICE };
  const known = KNOWN_USB_DEVICES.get(`${normalizedVendorId}:${normalizedProductId}`);
  return known === undefined ? { ...UNKNOWN_DEVICE } : { ...known };
}

function comNumber(path) {
  const match = COM_PATH_PATTERN.exec(path);
  return match === null ? null : Number.parseInt(match[1], 10);
}

function comparePortPaths(left, right) {
  const leftNumber = comNumber(left);
  const rightNumber = comNumber(right);
  if (leftNumber !== null && rightNumber !== null && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }
  if (leftNumber !== null && rightNumber === null) return -1;
  if (leftNumber === null && rightNumber !== null) return 1;
  return left.localeCompare(right, 'en', { numeric: true, sensitivity: 'base' });
}

function toPortInfo(raw) {
  if (raw === null || typeof raw !== 'object') return null;

  const path = nonEmptyString(raw.path);
  if (path === null || !COM_PATH_PATTERN.test(path)) return null;

  const pnpId = nonEmptyString(raw.pnpId);
  const serialNumber = nonEmptyString(raw.serialNumber);
  const vendorId = normalizeUsbId(raw.vendorId);
  const productId = normalizeUsbId(raw.productId);
  const classification = classifyUsbDevice(vendorId, productId);

  return {
    path,
    name: nonEmptyString(raw.friendlyName) ?? path,
    manufacturer: nonEmptyString(raw.manufacturer),
    serialNumber,
    pnpId,
    vendorId,
    productId,
    kind: classification.kind,
    chip: classification.chip,
    stableId: pnpId ?? serialNumber ?? path,
  };
}

function dedupePorts(ports) {
  const seenPaths = new Set();
  const seenPnpIds = new Set();
  const result = [];

  for (const port of ports) {
    const pathKey = port.path.toUpperCase();
    if (seenPaths.has(pathKey)) continue;
    if (port.pnpId !== null) {
      const pnpKey = port.pnpId.toUpperCase();
      if (seenPnpIds.has(pnpKey)) continue;
      seenPnpIds.add(pnpKey);
    }
    seenPaths.add(pathKey);
    result.push(port);
  }

  return result;
}

function throwIfAborted(signal) {
  if (signal?.aborted === true) {
    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    throw error;
  }
}

/**
 * Enumerate serial ports and normalize them into the Serial Log PortInfo shape.
 * The caller injects `list` so the catalog can be tested without hardware.
 *
 * @param {{ list: () => Promise<Array<object>>, signal?: AbortSignal }} options
 * @returns {Promise<Array<{path: string, name: string, manufacturer: string | null, serialNumber: string | null, pnpId: string | null, vendorId: string | null, productId: string | null, kind: 'native' | 'bridge' | 'unknown', chip: string, stableId: string}>>}
 */
export async function listPorts({ list, signal } = {}) {
  if (typeof list !== 'function') {
    throw new TypeError('listPorts requires a list function');
  }

  throwIfAborted(signal);
  const rawPorts = await list();
  throwIfAborted(signal);

  if (!Array.isArray(rawPorts)) return [];

  const ports = [];
  for (const rawPort of rawPorts) {
    const port = toPortInfo(rawPort);
    if (port !== null) ports.push(port);
  }

  ports.sort((left, right) => comparePortPaths(left.path, right.path));
  return dedupePorts(ports);
}
