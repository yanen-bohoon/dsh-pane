// Port and RPC error normalisation shared by the Client state modules.

import { textValue } from './values.js';

export function normalizePort(port) {
      if (port === null || typeof port !== 'object') return null;
      const path = textValue(port.path);
      if (path === '') return null;
      const serialNumber = textValue(port.serialNumber);
      const pnpId = textValue(port.pnpId);
      const stableId = textValue(port.stableId) || serialNumber || pnpId || path;
      return Object.freeze({
        path,
        name: textValue(port.name) || path,
        manufacturer: textValue(port.manufacturer),
        serialNumber,
        pnpId,
        vendorId: textValue(port.vendorId),
        productId: textValue(port.productId),
        kind: port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown',
        chip: textValue(port.chip),
        stableId,
        inUse: port.inUse === true,
      });
    }

export function normalizePorts(value) {
      if (value === null || typeof value !== 'object' || !Array.isArray(value.ports)) return null;
      const ports = [];
      for (const port of value.ports) {
        const normalized = normalizePort(port);
        if (normalized) ports.push(normalized);
      }
      return Object.freeze(ports);
    }

export function normalizeError(value, fallbackCode) {
      const source = value !== null && typeof value === 'object' ? value : {};
      return Object.freeze({
        code: typeof source.code === 'string' && source.code !== '' ? source.code : fallbackCode,
        message: typeof source.message === 'string' ? source.message : '',
        details: source.details !== null && typeof source.details === 'object' ? source.details : {},
      });
    }

export function errorFromResult(result, fallbackCode = 'port/list-failed') {
      if (result !== null && typeof result === 'object' && result.ok === false) {
        return normalizeError(result.error, fallbackCode);
      }
      return normalizeError({}, fallbackCode);
    }

export function errorFromThrow(error) {
      const message = error !== null && typeof error === 'object' && typeof error.message === 'string'
        ? error.message
        : String(error);
      return normalizeError({ code: 'connection/rpc-failed', message }, 'connection/rpc-failed');
    }
