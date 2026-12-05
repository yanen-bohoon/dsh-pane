import { SerialPort } from 'serialport';
import { WebSocketServer } from 'ws';
import { listPorts } from './host/port-catalog.js';
import { ChildProcessSerialTransport } from './host/serial-transport.js';
import { SerialSession } from './host/serial-session.js';
import { SerialLogService } from './host/serial-service.js';
import { registerSerialLogStream } from './host/stream.js';
import { registerSerialLogTool } from './host/agent-tool.js';
import { registerSerialSessionTool } from './host/session-tool.js';
import { registerSerialFlashTool } from './host/flash-tool.js';
import { registerSshTerminalTool } from './host/ssh-tool.js';
import {
  createSerialLogFetchHandler,
  createSerialLogRpcHandler,
  SERIAL_LOG_ROUTES,
} from './host/rpc.js';

/** Host half of the IO Workbench bundle; the Client module owns the sidebar entry and panel UI. */
export const inject = ['connection', 'webServer'];

export function apply(ctx) {
  const catalog = {
    list({ signal } = {}) {
      return listPorts({ list: () => SerialPort.list(), signal });
    },
  };

  const service = new SerialLogService({
    catalog,
    transportFactory: (options) => new ChildProcessSerialTransport(options),
  });

  const handler = createSerialLogRpcHandler({ catalog, service });

  for (const route of SERIAL_LOG_ROUTES) {
    const fetchHandler = createSerialLogFetchHandler({
      handler,
      method: route.method,
      endpoint: route.endpoint,
    });
    ctx.effect(() => ctx.connection.fetch.register({
      path: route.path,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: fetchHandler,
    }), `serial-log: rpc ${route.endpoint}`);
  }

  ctx.effect(() => registerSerialLogStream({
    webServer: ctx.webServer,
    connection: ctx.connection,
    service,
    WebSocketServer,
  }), 'serial-log: stream');

  ctx.effect(() => () => service.dispose(), 'serial-log: service');

  registerSerialLogTool(ctx, { catalog, service });
  registerSerialSessionTool(ctx, { service });
  registerSerialFlashTool(ctx, { service });
  registerSshTerminalTool(ctx, { service });
}
