import { SerialPort } from 'serialport';
import { listPorts } from './host/port-catalog.js';
import {
  createSerialLogFetchHandler,
  createSerialLogRpcHandler,
  SERIAL_LOG_ROUTE_PATH,
} from './host/rpc.js';

/** Host half of the Serial Log bundle; the Client module owns the sidebar entry and panel UI. */
export const inject = ['connection'];

export function apply(ctx) {
  const catalog = {
    list({ signal } = {}) {
      return listPorts({ list: () => SerialPort.list(), signal });
    },
  };

  const handler = createSerialLogRpcHandler({ catalog });
  const fetchHandler = createSerialLogFetchHandler({ handler });

  ctx.effect(() => ctx.connection.fetch.register({
    path: SERIAL_LOG_ROUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: fetchHandler,
  }), 'serial-log: rpc');
}
