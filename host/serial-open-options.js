/**
 * Build serialport open options from the framing values shared by the Host
 * session, the worker, and the direct transport. Omitted values are left out
 * so serialport can apply its own defaults.
 *
 * @param {{
 *   path: string,
 *   baudRate?: number,
 *   dataBits?: number | null,
 *   parity?: string | null,
 *   stopBits?: number | null,
 *   rtscts?: boolean | null,
 * }} options
 * @returns {object}
 */
export function createSerialOpenOptions({
  path,
  baudRate = 115200,
  dataBits,
  parity,
  stopBits,
  rtscts,
} = {}) {
  const options = { path, baudRate, autoOpen: false };
  if (Number.isInteger(dataBits)) options.dataBits = dataBits;
  if (typeof parity === 'string') options.parity = parity;
  if (Number.isInteger(stopBits)) options.stopBits = stopBits;
  if (typeof rtscts === 'boolean') options.rtscts = rtscts;
  return options;
}