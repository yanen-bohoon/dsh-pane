import { randomUUID } from 'node:crypto';
import { SerialPort } from 'serialport';
import { WebSocketServer } from 'ws';
import { listPorts } from './host/port-catalog.js';
import { ChildProcessSerialTransport } from './host/serial-transport.js';
import { SerialSession } from './host/serial-session.js';
import { SerialLogService } from './host/serial-service.js';
import { registerSerialLogStream } from './host/stream.js';
import { registerSshTerminalStream } from './host/ssh-terminal-stream.js';
import { registerXtermAssets } from './host/xterm-assets.js';
import { registerSerialLogTool } from './host/agent-tool.js';
import { registerSerialSessionTool } from './host/session-tool.js';
import { registerSerialFlashTool } from './host/flash-tool.js';
import { registerSshTerminalTool } from './host/ssh-tool.js';
import { SerialWatchService } from './host/serial-watch-service.js';
import { registerSerialWatchTool } from './host/serial-watch-tool.js';
import { SshKeyStore } from './host/ssh-key-store.js';
import { SshProfileStore } from './host/ssh-profile-store.js';
import { HostKeyVerifier } from './host/host-key-verifier.js';
import { Ssh2CommandRunner } from './host/ssh-bootstrap-service.js';
import { SshProfileService, SshAuditLog } from './host/ssh-profile-service.js';
import { resolveSshDataDirectory } from './host/ssh-storage.js';
import { SshTerminalArchiveStore } from './host/ssh-terminal-archive.js';
import {
  createSerialLogFetchHandler,
  createSerialLogRpcHandler,
  SERIAL_LOG_ROUTES,
} from './host/rpc.js';

/** Host half of the IO Workbench bundle; the Client module owns the sidebar entry and panel UI. */
export const inject = ['connection', 'webServer', 'credentials', 'agents'];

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

  const sshDataDir = resolveSshDataDirectory();
  service.setSshArchiveStore(new SshTerminalArchiveStore({ dataDir: sshDataDir }));
  let keyStore;
  const credentials = ctx.credentials;
  if (credentials !== null && typeof credentials === 'object') {
    try {
      keyStore = new SshKeyStore({ credentials });
    } catch {
      keyStore = null;
    }
  }
  if (keyStore === undefined || keyStore === null) {
    keyStore = new SshKeyStore({ dataDir: sshDataDir });
  }
  const profileStore = new SshProfileStore({ dataDir: sshDataDir, keyStore });
  const hostKeyVerifier = new HostKeyVerifier({ dataDir: sshDataDir });
  const sshAudit = new SshAuditLog({ dataDir: sshDataDir });
  const sshProfileService = new SshProfileService({
    profileStore,
    keyStore,
    hostKeyVerifier,
    sessionService: service,
    commandRunner: new Ssh2CommandRunner(),
    audit: sshAudit,
    projectKey: null,
  });
  service.setSshProfileService(sshProfileService);

  const watchService = new SerialWatchService({
    serial: service,
    notify: ({ watch, kind }) => {
      const dshSessionId = watch.dshSessionId;
      if (typeof dshSessionId !== 'string' || dshSessionId === '') return false;
      const agent = ctx.agents?.get?.(dshSessionId);
      if (agent === null || agent === undefined || typeof agent.followup !== 'function') return false;
      const prefix = `[IO Workbench ${watch.sessionId}]`;
      const text = kind === 'timeout'
        ? `${prefix} watch timeout after ${watch.timeoutMs}ms; last: ${watch.lastMatch ?? '(none)'}`
        : `${prefix} ${watch.lastMatch ?? watch.pattern}`;
      agent.followup({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      });
      return true;
    },
  });

  const handler = createSerialLogRpcHandler({ catalog, service, sshProfileService });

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

  ctx.effect(() => registerSshTerminalStream({
    webServer: ctx.webServer,
    connection: ctx.connection,
    service,
    WebSocketServer,
  }), 'serial-log: ssh terminal stream');

  ctx.effect(() => registerXtermAssets({ webServer: ctx.webServer }), 'serial-log: xterm assets');

  ctx.effect(() => () => {
    watchService.dispose();
    service.dispose();
  }, 'serial-log: service');

  registerSerialLogTool(ctx, { catalog, service });
  registerSerialSessionTool(ctx, { service });
  registerSerialFlashTool(ctx, { service });
  registerSshTerminalTool(ctx, { service, sshProfileService });
  registerSerialWatchTool(ctx, { watchService });
}
