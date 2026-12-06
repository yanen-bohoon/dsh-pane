import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createHarness({ cols = 80, rows = 24 } = {}) {
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
  });
  const session = await service.openSshTerminal({ host: 'buildbox.example', user: 'dev', cols, rows });
  const tool = createSshTerminalTool({ service });
  return { fake, service, session, tool, transport: fake.transports[0] };
}

async function waitUntil(predicate, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await delay(5);
  }
  return false;
}

test('ssh_terminal wait screenRegex: matches visible screen text and returns the bounded screen snapshot', async () => {
  const { session, tool, transport } = await createHarness();

  const pending = tool.execute({ action: 'wait', screenRegex: 'READY\\s+\\d+', timeoutMs: 1000, sessionId: session.id });
  await delay(10);
  transport.emitData('booting kernel\r\nREADY 42\r\n');
  const result = await pending;

  assert.equal(result.ok, true);
  assert.equal(result.action, 'wait');
  assert.equal(result.matched, true);
  assert.equal(result.reason, 'screen-regex');
  assert.ok(result.screen.lines.some((line) => line.includes('READY 42')), JSON.stringify(result.screen.lines));
  assert.equal(result.screen.lines.some((line) => line.includes('\u001b')), false);
  assert.equal(Number.isInteger(result.elapsedMs), true);
  assert.ok(result.elapsedMs >= 0);

  // A regex that already matches the visible screen resolves immediately.
  const immediate = await tool.execute({ action: 'wait', screenRegex: 'READY 42', timeoutMs: 1000, sessionId: session.id });
  assert.equal(immediate.ok, true);
  assert.equal(immediate.reason, 'screen-regex');
  assert.ok(immediate.screen.lines.includes('READY 42'));

  const direct = await session.waitForScreen({ screenRegex: 'READY 42', timeoutMs: 1000 });
  assert.equal(direct.reason, 'screen-regex');
  assert.ok(direct.screen.lines.includes('READY 42'));

  await session.dispose();
});

test('ssh_terminal wait prompt: waits for a default prompt and for shell-integration prompt markers', async () => {
  const { session, tool, transport } = await createHarness();

  const pending = tool.execute({ action: 'wait', prompt: true, timeoutMs: 1000, sessionId: session.id });
  await delay(10);
  assert.equal(await Promise.race([pending.then(() => 'settled'), delay(10).then(() => 'pending')]), 'pending');
  transport.emitData('running checks\r\nall good\r\ndev@buildbox:~$ ');
  const result = await pending;

  assert.equal(result.ok, true);
  assert.equal(result.reason, 'prompt');
  assert.ok(result.screen.lines.some((line) => line.includes('all good')), JSON.stringify(result.screen.lines));
  assert.ok(result.screen.lines.at(-1).trim().endsWith('$'), JSON.stringify(result.screen.lines));

  const regexOnly = await tool.execute({
    action: 'wait',
    promptRegex: '[$#]\\s*$',
    timeoutMs: 1000,
    sessionId: session.id,
  });
  assert.equal(regexOnly.ok, true);
  assert.equal(regexOnly.reason, 'prompt');

  // A remote shell with shell integration may use a prompt that does not end
  // with a common prompt glyph; the OSC 133 A marker still identifies it.
  transport.emitData('\r\n\x1b]133;A\x07my-custom-prompt ');
  const shellPrompt = await tool.execute({ action: 'wait', prompt: true, timeoutMs: 1000, sessionId: session.id });
  assert.equal(shellPrompt.ok, true);
  assert.equal(shellPrompt.reason, 'prompt');
  assert.ok(shellPrompt.screen.lines.some((line) => line.includes('my-custom-prompt')), JSON.stringify(shellPrompt.screen.lines));

  await session.dispose();
});

test('ssh_terminal wait idleMs: resolves only after output has been quiet for the requested time', async () => {
  const { session, tool, transport } = await createHarness();

  const pending = tool.execute({ action: 'wait', idleMs: 60, timeoutMs: 1000, sessionId: session.id });
  await delay(10);
  assert.equal(await Promise.race([pending.then(() => 'settled'), delay(10).then(() => 'pending')]), 'pending');
  transport.emitData('partial output');
  await delay(10);
  assert.equal(await Promise.race([pending.then(() => 'settled'), delay(10).then(() => 'pending')]), 'pending');
  transport.emitData(' + more');
  const result = await pending;

  assert.equal(result.ok, true);
  assert.equal(result.reason, 'idle');
  assert.ok(result.screen.lines.some((line) => line.includes('partial output + more')));
  assert.ok(result.elapsedMs >= 50, `idle wait returned too early: ${result.elapsedMs}ms`);

  await session.dispose();
});

test('ssh_terminal wait: timeout is a hard ssh/wait-timeout error, not a hang or a soft result', async () => {
  const { session, tool } = await createHarness();

  const started = Date.now();
  const result = await tool.execute({ action: 'wait', screenRegex: 'NEVER-APPEARS', timeoutMs: 80, sessionId: session.id });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ssh/wait-timeout');
  assert.match(result.error.message, /timed out/i);
  assert.equal(Number.isInteger(result.elapsedMs), true);
  assert.ok(Date.now() - started < 1000);

  await session.dispose();
});

test('ssh_terminal wait: SSH disconnect ends the wait with ssh/disconnected', async () => {
  const { session, tool, transport } = await createHarness();

  const pending = tool.execute({ action: 'wait', screenRegex: 'never', timeoutMs: 2000, sessionId: session.id });
  await delay(10);
  transport.emitExit({ code: 255, signal: null });

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ssh/disconnected');
  await session.dispose();
});

test('ssh_terminal exec: uses shell-integration D markers, sends exact command bytes, and returns exitCode/screen/elapsedMs', async () => {
  const { session, tool, transport } = await createHarness();
  // Enable shell integration on the fake remote shell.
  transport.emitData('\x1b]133;A\x07dev@buildbox:~$ ');
  assert.equal(session.getShellIntegrationState().supported, true);

  transport.afterWrite = (buffer, fakeTransport) => {
    const text = buffer.toString('utf8');
    if (text === 'echo hi\r') {
      fakeTransport.emitData('echo hi\r\nhi\r\n');
      fakeTransport.emitData('\x1b]133;D;');
      fakeTransport.emitData('0\x07\x1b]133;A\x07dev@buildbox:~$ ');
    } else if (text === 'false\r') {
      fakeTransport.emitData('false\r\n\x1b]133;D;3\x07\x1b]133;A\x07dev@buildbox:~$ ');
    }
  };

  const result = await tool.execute({ action: 'exec', command: 'echo hi', timeoutMs: 1000, sessionId: session.id });
  assert.equal(result.ok, true);
  assert.equal(result.action, 'exec');
  assert.equal(result.source, 'agent');
  assert.equal(result.completion, 'shell-integration');
  assert.equal(result.exitCode, 0);
  assert.equal(result.exitCodeKnown, true);
  assert.equal(Number.isInteger(result.elapsedMs), true);
  assert.ok(result.screen.lines.some((line) => line.includes('hi')), JSON.stringify(result.screen.lines));
  assert.equal(transport.writes[0].toString('utf8'), 'echo hi\r', 'exec must send exactly the command plus Enter');

  const failed = await tool.execute({ action: 'exec', command: 'false', timeoutMs: 1000, sessionId: session.id });
  assert.equal(failed.ok, true);
  assert.equal(failed.exitCode, 3);
  assert.equal(failed.completion, 'shell-integration');

  const transcript = session.getSnapshot().lines.filter((line) => line.source === 'agent');
  assert.ok(transcript.some((line) => line.kind === 'input' && line.text.includes('exec') && line.text.includes('echo hi')));
  assert.ok(transcript.some((line) => line.kind === 'result' && line.text.includes('exit 0')), JSON.stringify(transcript));

  await session.dispose();
});

test('ssh_terminal exec: falls back to the POSIX sentinel protocol and parses the remote exit code', async () => {
  const { session, tool, transport } = await createHarness();
  assert.equal(session.getShellIntegrationState().supported, false);

  transport.afterWrite = (buffer, fakeTransport) => {
    const text = buffer.toString('utf8');
    if (!text.includes('printf')) return;
    fakeTransport.emitData(`${text.trim()}\r\n`);
    fakeTransport.emitData('__DSH_EXEC_ok_7__\r\ndev@buildbox:~$ ');
  };

  const result = await tool.execute({
    action: 'exec',
    command: 'false',
    sentinelText: 'ok',
    timeoutMs: 1000,
    sessionId: session.id,
  });

  assert.equal(result.ok, true);
  assert.equal(result.completion, 'sentinel');
  assert.equal(result.exitCode, 7);
  assert.equal(result.exitCodeKnown, true);
  assert.ok(result.screen.lines.some((line) => line.includes('__DSH_EXEC_ok_7__')), JSON.stringify(result.screen.lines));

  const written = transport.writes[0].toString('utf8');
  assert.match(written, /^false; printf/);
  assert.equal(written.includes('__DSH_EXEC_ok_'), false, 'the echoed command must not contain the contiguous sentinel plaintext');
  assert.ok(written.includes('"__DSH""_EXEC_ok_"'), written);

  await session.dispose();
});

test('ssh_terminal exec: explicit promptRegex fallback completes without a sentinel and reports an unknown exit code', async () => {
  const { session, tool, transport } = await createHarness();

  transport.afterWrite = (buffer, fakeTransport) => {
    const text = buffer.toString('utf8');
    if (text !== 'echo done\r') return;
    fakeTransport.emitData('echo done\r\ndone\r\nroot@buildbox:~# ');
  };

  const result = await tool.execute({
    action: 'exec',
    command: 'echo done',
    sentinel: false,
    promptRegex: '[$#]\\s*$',
    timeoutMs: 1000,
    sessionId: session.id,
  });

  assert.equal(result.ok, true);
  assert.equal(result.completion, 'prompt');
  assert.equal(result.exitCode, null);
  assert.equal(result.exitCodeKnown, false);
  assert.ok(result.screen.lines.some((line) => line.includes('done')), JSON.stringify(result.screen.lines));
  assert.equal(transport.writes[0].toString('utf8'), 'echo done\r');

  await session.dispose();
});

test('ssh_terminal exec: Ctrl+C cancels an in-flight command with ssh/exec-cancelled', async () => {
  const { session, tool, transport } = await createHarness();

  const pending = tool.execute({ action: 'exec', command: 'sleep 100', timeoutMs: 2000, sessionId: session.id });
  assert.equal(await waitUntil(() => transport.writes.length >= 1), true);
  assert.equal(transport.writes[0].toString('utf8').startsWith('sleep 100;'), true);

  const interrupted = await tool.execute({ action: 'interrupt', sessionId: session.id });
  assert.equal(interrupted.ok, true);

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.action, 'exec');
  assert.equal(result.cancelled, true);
  assert.equal(result.error.code, 'ssh/exec-cancelled');
  assert.equal(Number.isInteger(result.elapsedMs), true);
  assert.deepEqual(transport.writes.at(-1), Buffer.from([0x03]));

  await session.dispose();
});

test('ssh_terminal exec: timeout ends the command with ssh/exec-timeout instead of hanging', async () => {
  const { session, tool } = await createHarness();

  const started = Date.now();
  const result = await tool.execute({ action: 'exec', command: 'sleep 100', timeoutMs: 80, sessionId: session.id });
  assert.equal(result.ok, false);
  assert.equal(result.action, 'exec');
  assert.equal(result.error.code, 'ssh/exec-timeout');
  assert.equal(result.timeout, true);
  assert.equal(Number.isInteger(result.elapsedMs), true);
  assert.ok(Date.now() - started < 1000);

  await session.dispose();
});

test('ssh_terminal exec: SSH disconnect ends the command with ssh/disconnected', async () => {
  const { session, tool, transport } = await createHarness();

  const pending = tool.execute({ action: 'exec', command: 'sleep 100', timeoutMs: 2000, sessionId: session.id });
  assert.equal(await waitUntil(() => transport.writes.length >= 1), true);
  transport.emitExit({ code: 255, signal: null });

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.action, 'exec');
  assert.equal(result.error.code, 'ssh/disconnected');
  await session.dispose();
});

test('ssh_terminal wait/exec: results stay bounded by maxRows and maxChars', async () => {
  const { session, tool, transport } = await createHarness();

  transport.afterWrite = (buffer, fakeTransport) => {
    if (buffer.toString('utf8').includes('printf')) {
      fakeTransport.emitData('__DSH_EXEC_bounded_0__\r\n');
    }
  };
  const execResult = await tool.execute({
    action: 'exec',
    command: 'seq 1 200',
    sentinelText: 'bounded',
    maxRows: 4,
    maxChars: 200,
    timeoutMs: 1000,
    sessionId: session.id,
  });
  assert.equal(execResult.ok, true);
  assert.ok(execResult.screen.lineCount <= 4, JSON.stringify(execResult.screen));
  assert.ok(execResult.screen.lines.join('\n').length <= 200);
  assert.equal(execResult.screen.maxRows, 4);
  assert.equal(execResult.screen.maxChars, 200);

  transport.emitData('line-1\r\nline-2\r\nline-3\r\nline-4\r\nline-5\r\nline-6\r\nPROMPT$ ');
  const waitResult = await tool.execute({
    action: 'wait',
    prompt: true,
    maxRows: 3,
    maxChars: 100,
    timeoutMs: 1000,
    sessionId: session.id,
  });
  assert.equal(waitResult.ok, true);
  assert.ok(waitResult.screen.lineCount <= 3);
  assert.ok(waitResult.screen.lines.join('\n').length <= 100);
  assert.equal(waitResult.screen.truncated, true);

  await session.dispose();
});

test('ssh_terminal wait/exec: validate new conditions and reject legacy line-log sessions', async () => {
  const { session, tool } = await createHarness();

  for (const args of [
    { action: 'wait' },
    { action: 'wait', query: 'x', screenRegex: 'y' },
    { action: 'wait', screenRegex: '[' },
    { action: 'wait', promptRegex: '[' , prompt: true },
    { action: 'wait', idleMs: 0 },
    { action: 'wait', timeoutMs: 0 },
    { action: 'exec' },
    { action: 'exec', command: 'echo x\necho y' },
    { action: 'exec', command: 'x', sentinelText: 'bad token!' },
  ]) {
    const result = await tool.execute({ ...args, sessionId: session.id });
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.error.code, 'tool/invalid-arguments', JSON.stringify(args));
  }

  // Legacy line-log sessions cannot wait on a screen or exec.
  const legacyWrites = [];
  const legacy = {
    id: 'ssh-legacy',
    transport: 'ssh',
    getInfo() {
      return { id: this.id, transport: 'ssh', host: 'h', user: 'u', port: 22, state: 'connected' };
    },
    getState() { return 'connected'; },
    getStats() {
      return { totalBytes: 0, totalLines: 0, currentBufferLines: 0, currentBufferBytes: 0, droppedLines: 0 };
    },
    getSnapshot() {
      return { type: 'snapshot', session: this.getInfo(), lines: [], droppedLines: 0, stats: this.getStats() };
    },
    subscribe(listener) {
      listener(this.getSnapshot());
      return () => {};
    },
    async write(data) {
      legacyWrites.push(data);
      return { bytesWritten: Buffer.byteLength(String(data), 'utf8') };
    },
  };
  const legacyService = {
    listSessions: () => [legacy.getInfo()],
    getSshSession: () => legacy,
    getSession: () => legacy,
    getActiveSshSession: () => legacy,
  };
  const legacyTool = createSshTerminalTool({ service: legacyService });
  for (const args of [
    { action: 'wait', prompt: true },
    { action: 'wait', screenRegex: 'x' },
    { action: 'exec', command: 'uname -a' },
  ]) {
    const result = await legacyTool.execute(args);
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.error.code, 'ssh/screen-unavailable', JSON.stringify(args));
  }
  assert.deepEqual(legacyWrites, []);

  await session.dispose();
});
