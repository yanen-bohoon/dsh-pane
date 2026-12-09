import { SerialPort } from 'serialport';
import { WebSocketServer } from 'ws';
import { listPorts } from './host/port-catalog.js';
import { ChildProcessSerialTransport, SerialPortTransport } from './host/serial-transport.js';
import { SerialSession } from './host/serial-session.js';
import { SerialLogService } from './host/serial-service.js';
import { registerSerialLogStream } from './host/stream.js';
import { registerSshTerminalStream } from './host/ssh-terminal-stream.js';
import { registerXtermAssets } from './host/xterm-assets.js';
import { registerSerialLogTool } from './host/agent-tool.js';
import { registerSerialSessionTool } from './host/session-tool.js';
import { registerSerialFlashTool, createSerialFlashTool } from './host/flash-tool.js';
import { registerSshTerminalTool } from './host/ssh-tool.js';
import { createSerialCliBridge } from './host/serial-cli-bridge.js';
import { SshKeyStore } from './host/ssh-key-store.js';
import { SshProfileStore } from './host/ssh-profile-store.js';
import { HostKeyVerifier } from './host/host-key-verifier.js';
import { Ssh2CommandRunner } from './host/ssh-bootstrap-service.js';
import { SshProfileService, SshAuditLog } from './host/ssh-profile-service.js';
import { resolveSshDataDirectory } from './host/ssh-storage.js';
import { SshCommandGuard } from './host/ssh-command-guard.js';
import { SshTerminalArchiveStore } from './host/ssh-terminal-archive.js';
import {
  createSerialLogFetchHandler,
  createSerialLogRpcHandler,
  SERIAL_LOG_ROUTES,
} from './host/rpc.js';
import { createCallerScopeResolver } from './host/caller-scope.js';

/** Host half of the IO Workbench bundle; the Client module owns the sidebar entry and panel UI. */
export const inject = ['connection', 'webServer', 'credentials', 'sessions'];

export function apply(ctx) {
  const catalog = {
    list({ signal } = {}) {
      return listPorts({ list: () => SerialPort.list(), signal });
    },
  };

  const service = new SerialLogService({
    catalog,
    // In-process transport opens the port directly. Spawning a worker per
    // reconnect costs 2-4s on Windows, which swallows the device boot log.
    transportFactory: (options) => new SerialPortTransport(options),
  });

  const sshDataDir = resolveSshDataDirectory();
  const commandGuard = new SshCommandGuard({ dataDir: sshDataDir });
  service.setCommandGuard(commandGuard);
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

  const flashTool = createSerialFlashTool({ service });
  // Declared before every consumer: the CLI bridge, the RPC handler and both
  // upgrade streams all resolve the caller's project through this one function.
  const resolveCallerScope = createCallerScopeResolver({ sessions: ctx.sessions });
  service.setCallerScopeResolver(resolveCallerScope);
  const cliBridge = createSerialCliBridge({ service, flashTool, resolveCallerScope });

  const handler = createSerialLogRpcHandler({ catalog, service, sshProfileService, resolveCallerScope, commandGuard });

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
    resolveCallerScope,
  }), 'serial-log: stream');

  ctx.effect(() => registerSshTerminalStream({
    webServer: ctx.webServer,
    connection: ctx.connection,
    service,
    WebSocketServer,
    resolveCallerScope,
  }), 'serial-log: ssh terminal stream');

  ctx.effect(() => registerXtermAssets({ webServer: ctx.webServer }), 'serial-log: xterm assets');

  ctx.effect(() => () => {
    void cliBridge.dispose();
    service.dispose();
  }, 'serial-log: service');

  registerSerialLogTool(ctx, { catalog, service });
  registerSerialSessionTool(ctx, { service });
  registerSerialFlashTool(ctx, { service });
  registerSshTerminalTool(ctx, { service, sshProfileService });
}

