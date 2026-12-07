import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';
import {
  actionButton,
  boot,
  byClass,
  createMemoryStorage,
  findAll,
  fakeReact,
  loadEntry,
  makeRouter,
  prepare,
  renderPanel,
  sessionById,
  singleton,
} from './client-harness.mjs';

const SETTINGS_KEY = 'dsh.serial-log.settings.v1';

function loadPlugin() {
  const loaded = loadEntry();
  const plugin = loaded.entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  return { ...loaded, plugin };
}

function settingsStore(storage = createMemoryStorage()) {
  const { plugin } = loadPlugin();
  return new plugin.SerialLogSettingsStore(storage);
}

function settingsStorage(patch) {
  const storage = createMemoryStorage();
  storage.setItem(SETTINGS_KEY, JSON.stringify(patch));
  return storage;
}

function sshSession(id, overrides = {}) {
  return {
    id,
    transport: 'ssh',
    host: 'buildbox.example',
    user: 'dev',
    port: 22,
    label: 'dev@buildbox.example',
    state: 'connected',
    ...overrides,
  };
}

test('sshTerminalMode setting: defaults to terminal, persists legacy, and falls back on invalid input', () => {
  const storage = createMemoryStorage();
  const store = settingsStore(storage);

  let settings = store.load();
  assert.equal(settings.sshTerminalMode, 'terminal');
  assert.equal(store.getErrors().length, 0);

  const saved = store.save({ sshTerminalMode: 'legacy' });
  assert.equal(saved.ok, true);
  assert.equal(JSON.parse(storage.getItem(SETTINGS_KEY)).sshTerminalMode, 'legacy');

  const reloaded = settingsStore(storage);
  settings = reloaded.load();
  assert.equal(settings.sshTerminalMode, 'legacy');

  storage.setItem(SETTINGS_KEY, JSON.stringify({
    maxLines: 5000,
    sshTerminalMode: 'sideways',
  }));
  const invalid = settingsStore(storage);
  settings = invalid.load();
  assert.equal(settings.sshTerminalMode, 'terminal', 'an invalid stored mode falls back to the default');
  assert.equal(settings.maxLines, 5000, 'other valid fields still load');
  assert.ok(invalid.getErrors().some(error => error.field === 'sshTerminalMode'));

  const rejected = invalid.save({ sshTerminalMode: 'sideways' });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.fields[0].field, 'sshTerminalMode');
  assert.match(rejected.error.fields[0].message, /terminal' or 'legacy/);
});

test('legacy mode logs in through ssh/open and keeps the old line-log view', async () => {
  const legacyCalls = [];
  const terminalCalls = [];
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: [] } },
    'serialLog/ssh/open': (payload) => {
      legacyCalls.push({ ...payload });
      return {
        ok: true,
        value: {
          session: sshSession('ssh-legacy-login', {
            host: payload.host,
            user: payload.user,
            port: payload.port,
          }),
        },
      };
    },
    'serialLog/ssh/terminal/open': (payload) => {
      terminalCalls.push({ ...payload });
      return {
        ok: true,
        value: { session: sshSession('ssh-terminal-login', { ...payload, terminal: true }) },
      };
    },
  });
  const booted = await prepare(boot({
    storage: settingsStorage({ sshTerminalMode: 'legacy' }),
    router,
  }));

  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({ host: 'legacy.example', user: 'dev', port: '22' });
  const result = await booted.logModel.submitSshLogin();
  assert.equal(result.ok, true);
  assert.equal(terminalCalls.length, 0, 'legacy mode must not touch the terminal route');
  assert.equal(legacyCalls.length, 1);
  assert.deepEqual(legacyCalls[0], {
    host: 'legacy.example',
    user: 'dev',
    port: 22,
    origin: 'human',
  });

  let snapshot = booted.logModel.getSnapshot();
  const legacy = sessionById(snapshot, 'ssh-legacy-login');
  assert.equal(legacy.terminal, false);
  assert.deepEqual([...snapshot.tabs], ['ssh-legacy-login']);
  let tree = renderPanel(booted).tree;
  assert.equal(findAll(tree, node => node.type === booted.plugin.SshTerminalView).length, 0);
  assert.equal(byClass(tree, 'dsl-term-input-line').length, 1, 'legacy SSH keeps the inline CLI log view');

  // Switch the rollout mode at runtime; this must not require a new model or
  // a DSH restart, and the old legacy session must remain usable.
  const changed = booted.logModel.updateSettingsDraft({ sshTerminalMode: 'terminal' });
  assert.equal(changed, undefined);
  assert.equal(booted.logModel.saveSettings().ok, true);
  assert.equal(booted.logModel.getSnapshot().settings.sshTerminalMode, 'terminal');
  assert.equal(booted.logModel.getSnapshot().sshTerminalMode, 'terminal');
  assert.equal(booted.logModel.getSshTerminalMode(), 'terminal');

  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({ host: 'terminal.example', user: 'dev', port: '2222' });
  const terminalResult = await booted.logModel.submitSshLogin();
  assert.equal(terminalResult.ok, true);
  assert.equal(legacyCalls.length, 1, 'the new login uses the new mode, not a second legacy call');
  assert.equal(terminalCalls.length, 1);

  snapshot = booted.logModel.getSnapshot();
  assert.deepEqual([...snapshot.sessions].map(item => item.id), ['ssh-legacy-login', 'ssh-terminal-login']);
  assert.deepEqual([...snapshot.tabs], ['ssh-legacy-login', 'ssh-terminal-login']);
  assert.equal(sessionById(snapshot, 'ssh-terminal-login').terminal, true);
  tree = renderPanel(booted).tree;
  const terminalViews = findAll(tree, node => node.type === booted.plugin.SshTerminalView);
  assert.equal(terminalViews.length, 1);
  assert.equal(terminalViews[0].props.session.id, 'ssh-terminal-login');

  // Both kinds share the same rail/tabs and can be shown side by side.
  booted.logModel.setLayout('split-v');
  booted.logModel.setSplitSession('ssh-legacy-login');
  snapshot = booted.logModel.getSnapshot();
  assert.deepEqual([...snapshot.panes], ['ssh-legacy-login', 'ssh-terminal-login'], 'panes keep tab order regardless of focus');
  tree = renderPanel(booted).tree;
  assert.equal(byClass(tree, 'dsl-pane').length, 2);
  assert.equal(findAll(tree, node => node.type === booted.plugin.SshTerminalView).length, 1);
  assert.equal(byClass(tree, 'dsl-term-input-line').length, 1, 'the legacy pane keeps its inline CLI view in a split');

  // Selecting the old legacy tab still renders the old view.
  booted.logModel.activateSession('ssh-legacy-login');
  tree = renderPanel(booted).tree;
  assert.equal(findAll(tree, node => node.type === booted.plugin.SshTerminalView).length, 1, 'the terminal pane still exists in the split');
  const activeLegacyPane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-pane'] === 'ssh-legacy-login' && node.props['data-dsl-active'] === 'true', 'active legacy pane');
  assert.equal(byClass(activeLegacyPane, 'dsl-term-input-line').length, 1);

  // Old sessions stay closable after the switch.
  const closed = await booted.logModel.closeSession('ssh-legacy-login');
  assert.equal(closed.ok, true);
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 'ssh-legacy-login'), undefined);
  assert.ok(sessionById(snapshot, 'ssh-terminal-login'));
});

test('terminal mode is the default login route and renders the xterm view', async () => {
  const legacyCalls = [];
  const terminalCalls = [];
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: [] } },
    'serialLog/ssh/open': (payload) => {
      legacyCalls.push(payload);
      return { ok: false, error: { code: 'ssh/open-failed', message: 'must not be used' } };
    },
    'serialLog/ssh/terminal/open': (payload) => {
      terminalCalls.push(payload);
      return {
        ok: true,
        value: {
          session: sshSession('ssh-terminal-default', {
            ...payload,
            terminal: true,
            cols: 120,
            rows: 30,
          }),
        },
      };
    },
  });
  const booted = await prepare(boot({ router }));

  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({ host: 'term.example', user: 'dev', port: '22' });
  const result = await booted.logModel.submitSshLogin();
  assert.equal(result.ok, true);
  assert.equal(booted.logModel.getSnapshot().settings.sshTerminalMode, 'terminal');
  assert.equal(booted.logModel.getSnapshot().sshTerminalMode, 'terminal');
  assert.equal(terminalCalls.length, 1);
  assert.equal(legacyCalls.length, 0);
  const session = sessionById(booted.logModel.getSnapshot(), 'ssh-terminal-default');
  assert.equal(session.terminal, true);
  assert.equal(findAll(renderPanel(booted).tree, node => node.type === booted.plugin.SshTerminalView).length, 1);
});

test('the settings sheet exposes the SSH terminal mode and persists it', async () => {
  const booted = await prepare(boot({
    router: makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: [] } } }),
  }));
  booted.logModel.setSettingsOpen(true);
  let tree = renderPanel(booted).tree;
  const select = findAll(tree, node => node.props?.id === 'dsl-settings-ssh-terminal-mode')[0];
  assert.ok(select, 'the settings sheet must expose the SSH terminal mode');
  assert.deepEqual(select.props.children.map(option => option.props.value), ['terminal', 'legacy']);
  assert.equal(select.props.value, 'terminal');

  select.props.onChange({ target: { value: 'legacy' } });
  tree = renderPanel(booted).tree;
  actionButton(tree, 'settings-save').props.onClick();
  assert.equal(booted.logModel.getSnapshot().settings.sshTerminalMode, 'legacy');
  assert.equal(JSON.parse(booted.storage.getItem(SETTINGS_KEY)).sshTerminalMode, 'legacy');
});

function createLegacySshFactory() {
  const sessions = [];
  const factory = (options) => {
    const writes = [];
    const session = {
      id: options.id,
      transport: 'ssh',
      terminal: false,
      writes,
      state: 'connected',
      getInfo() {
        return {
          id: options.id,
          transport: 'ssh',
          host: options.host,
          user: options.user,
          port: options.port ?? 22,
          label: `${options.user}@${options.host}`,
          state: 'connected',
        };
      },
      getState() {
        return 'connected';
      },
      getStats() {
        return { bytesIn: 0, bytesOut: 0 };
      },
      getSnapshot() {
        return {
          type: 'snapshot',
          session: this.getInfo(),
          lines: [{ text: 'legacy transcript line', hostTime: 1 }],
          droppedLines: 0,
          stats: this.getStats(),
        };
      },
      subscribe() {
        return () => {};
      },
      async write(data, { source = 'human' } = {}) {
        writes.push({ data: String(data), source });
        return { bytesWritten: Buffer.byteLength(String(data), 'utf8') };
      },
      async open() {},
      async close() {
        this.state = 'disconnected';
      },
    };
    sessions.push(session);
    return session;
  };
  return { factory, sessions };
}

test('ssh_terminal keeps every legacy action working beside a real terminal session', async () => {
  const fake = createFakeTerminalTransportFactory();
  const legacyFactory = createLegacySshFactory();
  let nextId = 0;
  const service = new SerialLogService({
    createSshSession: legacyFactory.factory,
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
    sshIdFactory: () => `ssh-${++nextId}`,
  });

  const legacy = await service.openSsh({ host: 'legacy.example', user: 'dev' });
  assert.equal(service.getSshSession(legacy.id), legacy);
  assert.equal(service.getActiveSshSession(), legacy, 'the legacy active-session lookup still works');

  const terminal = await service.openSshTerminal({ host: 'terminal.example', user: 'dev', cols: 80, rows: 24 });
  fake.transports[0].emitData('prompt$ ');
  assert.equal(service.getActiveSshSession(), legacy, 'a terminal session must not hijack the legacy active pointer');
  assert.equal(service.getActiveSshTerminalSession(), terminal);

  const tool = createSshTerminalTool({ service });
  const listed = await tool.execute({ action: 'list' });
  assert.equal(listed.ok, true);
  assert.equal(listed.total, 2);
  assert.equal(listed.activeSessionId, terminal.id);
  assert.equal(listed.sessions.find(item => item.id === legacy.id).terminal, undefined);
  assert.equal(listed.sessions.find(item => item.id === terminal.id).terminal, true);

  // Old write/read semantics stay intact on the legacy line-log session.
  const write = await tool.execute({ action: 'write', sessionId: legacy.id, text: 'ls', lineEnding: 'lf' });
  assert.equal(write.ok, true);
  assert.equal(legacyFactory.sessions[0].writes[0].data, 'ls\n');
  assert.equal(legacyFactory.sessions[0].writes[0].source, 'agent');
  const legacyRead = await tool.execute({ action: 'read', sessionId: legacy.id, mode: 'transcript' });
  assert.equal(legacyRead.ok, true);
  assert.equal(legacyRead.mode, 'transcript');
  assert.equal(legacyRead.lines[0].text, 'legacy transcript line');

  // The same actions work on the terminal session, and transcript mode still
  // exposes the shared line log instead of the screen.
  const screenRead = await tool.execute({ action: 'read', sessionId: terminal.id });
  assert.equal(screenRead.ok, true);
  assert.equal(screenRead.mode, 'screen');
  assert.equal(screenRead.lines.length, 1);
  assert.equal(screenRead.lines[0].trim(), 'prompt$');
  const transcriptRead = await tool.execute({ action: 'read', sessionId: terminal.id, mode: 'transcript' });
  assert.equal(transcriptRead.ok, true);
  assert.equal(transcriptRead.mode, 'transcript');

  // `open` always uses the real terminal path; the legacy line-log open path
  // has been removed from the AI tool.
  const opened = await tool.execute({ action: 'open', host: 'other.example', user: 'dev' });
  assert.equal(opened.ok, true);
  assert.equal(legacyFactory.sessions.length, 1);
  assert.equal(fake.transports.length, 2);
  assert.equal(opened.session.terminal, true);

  // Both kinds close through the same service id space.
  const closedLegacy = await tool.execute({ action: 'close', sessionId: legacy.id });
  assert.equal(closedLegacy.ok, true);
  assert.equal(service.getSshSession(legacy.id), null);
  const closedTerminal = await tool.execute({ action: 'close', sessionId: terminal.id });
  assert.equal(closedTerminal.ok, true);
  assert.equal(fake.transports[0].closed, true);
  assert.equal(service.listSessions().length, 1, 'the newly opened terminal session remains');
});
