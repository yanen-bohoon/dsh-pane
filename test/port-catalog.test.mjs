import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPorts } from '../host/port-catalog.js';

function rawPort(overrides = {}) {
  return {
    path: 'COM1',
    manufacturer: 'Acme Devices',
    serialNumber: 'SN-1',
    pnpId: 'USB\\VID_1234&PID_5678\\SN-1',
    vendorId: '1234',
    productId: '5678',
    friendlyName: 'Acme Serial (COM1)',
    ...overrides,
  };
}

const CLASSIFICATION_CASES = [
  { label: 'ESP32 USB Serial/JTAG', vendorId: '303A', productId: '1001', kind: 'native', chip: 'ESP32 USB Serial/JTAG' },
  { label: 'ESP32 USB OTG CDC', vendorId: '303A', productId: '0002', kind: 'native', chip: 'ESP32 USB OTG CDC' },
  { label: 'CP210x', vendorId: '10C4', productId: 'EA60', kind: 'bridge', chip: 'CP210x' },
  { label: 'CH340', vendorId: '1A86', productId: '7523', kind: 'bridge', chip: 'CH340' },
  { label: 'FTDI 6001', vendorId: '0403', productId: '6001', kind: 'bridge', chip: 'FTDI' },
  { label: 'FTDI 6010', vendorId: '0403', productId: '6010', kind: 'bridge', chip: 'FTDI' },
  { label: 'unknown VID/PID', vendorId: '1234', productId: '5678', kind: 'unknown', chip: 'Unknown serial' },
  { label: 'missing VID/PID', vendorId: undefined, productId: undefined, kind: 'unknown', chip: 'Unknown serial' },
];

test('classifies known, unknown, and missing USB identities from a table', async () => {
  for (const testCase of CLASSIFICATION_CASES) {
    const [port] = await listPorts({
      list: async () => [rawPort({ path: 'COM9', vendorId: testCase.vendorId, productId: testCase.productId })],
    });

    assert.equal(port.kind, testCase.kind, `${testCase.label}: kind`);
    assert.equal(port.chip, testCase.chip, `${testCase.label}: chip`);
  }
});

test('normalizes VID/PID case and strips the 0x prefix', async () => {
  const [port] = await listPorts({
    list: async () => [rawPort({ path: 'COM6', vendorId: '0x303a', productId: '0X1001' })],
  });

  assert.equal(port.vendorId, '303A');
  assert.equal(port.productId, '1001');
  assert.equal(port.kind, 'native');
  assert.equal(port.chip, 'ESP32 USB Serial/JTAG');
});

test('maps serialport metadata into the full PortInfo shape and falls back to path for a missing name', async () => {
  const [port] = await listPorts({
    list: async () => [
      rawPort({
        path: 'COM3',
        friendlyName: 'CP2102 USB to UART Bridge (COM3)',
        manufacturer: 'Silicon Labs',
        serialNumber: '0001',
        pnpId: 'USB\\VID_10C4&PID_EA60\\0001',
        vendorId: '10c4',
        productId: 'ea60',
      }),
    ],
  });

  assert.deepEqual(port, {
    path: 'COM3',
    name: 'CP2102 USB to UART Bridge (COM3)',
    manufacturer: 'Silicon Labs',
    serialNumber: '0001',
    pnpId: 'USB\\VID_10C4&PID_EA60\\0001',
    vendorId: '10C4',
    productId: 'EA60',
    kind: 'bridge',
    chip: 'CP210x',
    stableId: 'USB\\VID_10C4&PID_EA60\\0001',
  });

  const [unnamed] = await listPorts({
    list: async () => [rawPort({ path: 'COM4', friendlyName: undefined })],
  });
  assert.equal(unnamed.name, 'COM4');
});

test('uses pnpId, then serialNumber, then path as the stable identity', async () => {
  const ports = await listPorts({
    list: async () => [
      rawPort({ path: 'COM1', pnpId: 'USB\\PNP-1', serialNumber: 'SERIAL-1' }),
      rawPort({ path: 'COM2', pnpId: '', serialNumber: 'SERIAL-2' }),
      rawPort({ path: 'COM3', pnpId: undefined, serialNumber: '' }),
    ],
  });

  assert.equal(ports[0].stableId, 'USB\\PNP-1');
  assert.equal(ports[1].stableId, 'SERIAL-2');
  assert.equal(ports[2].stableId, 'COM3');
});

test('keeps unknown-device metadata available with null fallbacks', async () => {
  const [port] = await listPorts({
    list: async () => [
      rawPort({
        path: 'COM7',
        friendlyName: '',
        manufacturer: undefined,
        serialNumber: undefined,
        pnpId: undefined,
        vendorId: undefined,
        productId: undefined,
      }),
    ],
  });

  assert.equal(port.name, 'COM7');
  assert.equal(port.manufacturer, null);
  assert.equal(port.serialNumber, null);
  assert.equal(port.pnpId, null);
  assert.equal(port.vendorId, null);
  assert.equal(port.productId, null);
  assert.equal(port.kind, 'unknown');
  assert.equal(port.chip, 'Unknown serial');
  assert.equal(port.stableId, 'COM7');
});

test('deduplicates by path and pnpId and sorts COM ports naturally', async () => {
  const ports = await listPorts({
    list: async () => [
      rawPort({ path: 'COM10', pnpId: 'USB\\PNP-10' }),
      rawPort({ path: 'COM2', pnpId: 'USB\\PNP-2' }),
      rawPort({ path: 'COM1', pnpId: 'USB\\PNP-1' }),
      rawPort({ path: 'COM2', pnpId: 'USB\\PNP-DUPLICATE-PATH' }),
      rawPort({ path: 'COM3', pnpId: 'USB\\PNP-1' }),
    ],
  });

  assert.deepEqual(ports.map((port) => port.path), ['COM1', 'COM2', 'COM10']);
});

test('keeps only COM entries and collapses duplicate PNP entries from a composite ESP32 fixture', async () => {
  const compositePnpId = 'USB\\VID_303A&PID_1001&MI_00\\7&3225ABC3&0&0000';
  const ports = await listPorts({
    list: async () => [
      rawPort({
        path: '',
        pnpId: compositePnpId,
        vendorId: '303A',
        productId: '1001',
        friendlyName: 'USB JTAG/serial debug unit',
      }),
      rawPort({
        path: 'USB\\VID_303A&PID_1001&MI_00\\7&3225ABC3&0&0000',
        pnpId: compositePnpId,
        vendorId: '303A',
        productId: '1001',
        friendlyName: 'JTAG interface without a COM port',
      }),
      rawPort({
        path: 'COM18',
        pnpId: compositePnpId,
        vendorId: '303A',
        productId: '1001',
        friendlyName: 'USB 串行设备 (COM18)',
      }),
    ],
  });

  assert.deepEqual(ports.map((port) => port.path), ['COM18']);
  assert.equal(ports[0].kind, 'native');
  assert.equal(ports[0].chip, 'ESP32 USB Serial/JTAG');
});

test('rejects with AbortError before calling list when the signal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  let called = false;

  await assert.rejects(
    listPorts({
      list: async () => {
        called = true;
        return [];
      },
      signal: controller.signal,
    }),
    (error) => {
      assert.equal(error.name, 'AbortError');
      return true;
    },
  );

  assert.equal(called, false);
});

test('rejects with AbortError when the signal is aborted during list', async () => {
  const controller = new AbortController();

  await assert.rejects(
    listPorts({
      list: async () => {
        controller.abort();
        return [rawPort()];
      },
      signal: controller.signal,
    }),
    (error) => {
      assert.equal(error.name, 'AbortError');
      return true;
    },
  );
});
