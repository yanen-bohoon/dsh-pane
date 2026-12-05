import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';

const DEFAULT_BAUD_RATE = 115200;
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_OUTPUT_BYTES = 8 * 1024;
const ACTION_VALUES = ['probe', 'plan', 'flash', 'erase'];

const TOOL_DESCRIPTION = 'Prepare and execute controlled ESP32 firmware flashing without approval gates: AI and humans have the same flashing privileges. The tool still validates the explicit firmware, port, chip, and offset before touching the device, never guesses flash offsets, and keeps the Host Serial Log session human-observable by running esptool only while that session is suspended.';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ACTION_VALUES,
      description: 'probe detects an attached chip; plan builds a verified flashing plan without writing; flash writes approved firmware; erase erases approved flash.',
    },
    portPath: {
      type: 'string',
      description: 'Serial port path, such as COM7. Defaults to the active Serial Log session path.',
    },
    firmwarePath: {
      type: 'string',
      description: 'Explicit path to a user-provided or build-artifact firmware file. Required for plan and flash.',
    },
    offset: {
      type: 'string',
      description: 'Explicit flash offset supplied by the user or build configuration. Never inferred. Required for plan and flash.',
    },
    expectedChip: {
      type: 'string',
      description: 'Expected esptool chip name, for example esp32s3. Required for a mismatch check when provided.',
    },
    baudRate: {
      type: 'integer',
      default: DEFAULT_BAUD_RATE,
      description: 'Serial baud rate used by esptool. Defaults to 115200.',
    },
    verify: {
      type: 'boolean',
      default: true,
      description: 'Run esptool write verification when supported. Defaults to true.',
    },
    timeoutMs: {
      type: 'integer',
      default: DEFAULT_TIMEOUT_MS,
      description: 'Maximum process runtime in milliseconds. Defaults to 60000.',
    },
    waitForDeviceMs: {
      type: 'integer',
      minimum: 0,
      default: 0,
      description: 'Wait up to this many milliseconds for an offline intermittent device to come online before flashing. 0 fails immediately with device/offline.',
    },
  },
};

const DEVICE_LOST_PATTERNS = [
  /device\s+(?:has\s+)?(?:been\s+)?(?:disconnected|removed|lost|unplugged)/i,
  /failed to connect/i,
  /no serial data received/i,
  /could not open (?:the )?(?:serial )?port/i,
  /device lost/i,
  /timed out waiting for packet header/i,
  /invalid head of packet/i,
  /chip stopped responding/i,
  /serial exception/i,
  /device is not responding/i,
];

function isDeviceLostOutput(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  return DEVICE_LOST_PATTERNS.some((pattern) => pattern.test(text));
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {},
};

function failure(code, message, extra = {}) {
  return {
    ok: false,
    error: { code, message },
    ...extra,
  };
}

function invalidArguments(message) {
  return failure('flash/invalid-plan', message);
}

function normalizePortPath(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function normalizeOffset(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '' || !/^(?:0x)?[0-9a-f]+$/i.test(text)) return null;
  return text;
}

function normalizeChip(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function parseArgs(args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, result: invalidArguments('arguments must be an object') };
  }
  if (!ACTION_VALUES.includes(args.action)) {
    return { ok: false, result: invalidArguments(`action must be one of ${ACTION_VALUES.join(', ')}`) };
  }
  if (args.portPath !== undefined && typeof args.portPath !== 'string') {
    return { ok: false, result: invalidArguments('portPath must be a string') };
  }
  if (args.firmwarePath !== undefined && typeof args.firmwarePath !== 'string') {
    return { ok: false, result: invalidArguments('firmwarePath must be a string') };
  }
  if (args.offset !== undefined && typeof args.offset !== 'string') {
    return { ok: false, result: invalidArguments('offset must be a string') };
  }
  if (args.expectedChip !== undefined && typeof args.expectedChip !== 'string') {
    return { ok: false, result: invalidArguments('expectedChip must be a string') };
  }
  if (args.baudRate !== undefined && (!Number.isInteger(args.baudRate) || args.baudRate <= 0)) {
    return { ok: false, result: invalidArguments('baudRate must be a positive integer') };
  }
  if (args.verify !== undefined && typeof args.verify !== 'boolean') {
    return { ok: false, result: invalidArguments('verify must be a boolean') };
  }
  if (args.timeoutMs !== undefined && (!Number.isInteger(args.timeoutMs) || args.timeoutMs <= 0)) {
    return { ok: false, result: invalidArguments('timeoutMs must be a positive integer') };
  }
  if (args.waitForDeviceMs !== undefined && (!Number.isInteger(args.waitForDeviceMs) || args.waitForDeviceMs < 0)) {
    return { ok: false, result: invalidArguments('waitForDeviceMs must be a non-negative integer') };
  }

  return {
    ok: true,
    value: {
      action: args.action,
      portPath: normalizePortPath(args.portPath),
      firmwarePath: normalizePortPath(args.firmwarePath),
      offset: normalizeOffset(args.offset),
      expectedChip: normalizeChip(args.expectedChip),
      baudRate: args.baudRate ?? DEFAULT_BAUD_RATE,
      verify: args.verify !== false,
      timeoutMs: args.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      waitForDeviceMs: args.waitForDeviceMs ?? 0,
    },
  };
}

function sessionState(session) {
  return typeof session?.getState === 'function' ? session.getState() : null;
}

/**
 * Fail fast when a serial session is offline or ambiguous. An intermittent
 * session may be awaited for `waitForDeviceMs`; after a successful wait the
 * returned port reflects the new COM path.
 *
 * @returns {Promise<{ok: boolean, result?: object}>}
 */
async function ensureDeviceOnline({ session, info, waitForDeviceMs, signal }) {
  if (session === null || session === undefined) return { ok: true };
  const state = sessionState(session) ?? (typeof info?.state === 'string' ? info.state : null);
  if (state === null || state === 'connected') return { ok: true };
  if (state === 'ambiguous') {
    return {
      ok: false,
      result: failure('device/ambiguous', '多个串口匹配该设备，请人工选择端口后再烧录', { state }),
    };
  }
  if (state !== 'waiting-device' && state !== 'connecting' && state !== 'reconnecting' && state !== 'error') {
    return { ok: true };
  }

  const offline = failure(
    'device/offline',
    '设备离线，等待唤醒后才能烧录',
    { state },
  );
  if (!Number.isInteger(waitForDeviceMs) || waitForDeviceMs <= 0) return { ok: false, result: offline };
  if (typeof session.waitForOnline !== 'function') {
    return { ok: false, result: failure('device/timeout', '当前会话不支持等待设备上线', { state }) };
  }

  let waited;
  try {
    waited = await session.waitForOnline({ timeoutMs: waitForDeviceMs, signal });
  } catch (error) {
    const code = typeof error?.code === 'string' && error.code.startsWith('device/') ? error.code : 'device/offline';
    return { ok: false, result: failure(code, error instanceof Error ? error.message : String(error), { state: sessionState(session) }) };
  }
  if (waited?.online !== true) {
    return {
      ok: false,
      result: failure('device/timeout', `设备在 ${waitForDeviceMs}ms 内未上线`, {
        state: waited?.state ?? sessionState(session),
      }),
    };
  }
  return { ok: true };
}

function activePortPath(service) {
  const active = typeof service?.getActiveSession === 'function' ? service.getActiveSession() : null;
  const info = typeof active?.getInfo === 'function' ? active.getInfo() : null;
  return normalizePortPath(info?.path);
}

function outputTail(value) {
  const text = typeof value === 'string' ? value : String(value ?? '');
  return {
    text: text.length > MAX_OUTPUT_BYTES ? text.slice(-MAX_OUTPUT_BYTES) : text,
    truncated: text.length > MAX_OUTPUT_BYTES,
  };
}

function commandPreview(chip, port, baudRate, verify, offset, firmwarePath) {
  return [
    'python',
    '-m',
    'esptool',
    '--chip',
    chip,
    '--port',
    port,
    '--baud',
    String(baudRate),
    'write_flash',
    offset,
    firmwarePath,
  ].join(' ');
}

function esptoolArgs(esptool, extra) {
  return [...esptool.args, ...extra];
}

function normalizeEsptool(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() !== '') {
    return { command: value.trim(), args: [] };
  }
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
    return { command: value[0], args: value.slice(1) };
  }
  if (typeof value === 'object' && typeof value.command === 'string' && value.command !== '') {
    return {
      command: value.command,
      args: Array.isArray(value.args) ? value.args.map(String) : [],
    };
  }
  return null;
}

async function resolveEsptoolSafe(resolveEsptool) {
  try {
    return normalizeEsptool(await resolveEsptool());
  } catch {
    return null;
  }
}

function processResult(result) {
  if (typeof result === 'string') {
    return { exitCode: 0, stdout: result, stderr: '', timedOut: false, aborted: false };
  }
  return {
    exitCode: result?.exitCode ?? result?.code ?? null,
    stdout: typeof result?.stdout === 'string' ? result.stdout : String(result?.stdout ?? ''),
    stderr: typeof result?.stderr === 'string' ? result.stderr : String(result?.stderr ?? ''),
    timedOut: result?.timedOut === true,
    aborted: result?.aborted === true,
  };
}

function isEsptoolMissing(result) {
  const text = `${result?.stdout ?? ''}\n${result?.stderr ?? ''}`.toLowerCase();
  return text.includes('no module named esptool')
    || text.includes('esptool: not found')
    || text.includes('is not recognized as an internal or external command')
    || result?.errorCode === 'ENOENT';
}

function esptoolFailureCode(result, fallback) {
  if (isEsptoolMissing(result)) return 'flash/esptool-missing';
  const text = `${result?.stdout ?? ''}\n${result?.stderr ?? ''}`;
  if (/access (?:is )?denied|\bbusy\b|被占用/i.test(text)) return 'flash/port-busy';
  if (/driver|驱动/i.test(text)) return 'flash/driver-missing';
  if (isDeviceLostOutput(text)) return 'flash/device-lost';
  if (/not found|cannot find|\benoent\b/i.test(text)) return 'flash/port-not-found';
  return fallback;
}

function resultIsDeviceLost(result) {
  if (result === null || result === undefined) return false;
  if (result?.error?.code === 'flash/device-lost') return true;
  return isDeviceLostOutput(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
}

async function runEsptool({ processRunner, esptool, extraArgs, signal, timeoutMs, onStdout, onStderr }) {
  let stdoutStreamed = false;
  let stderrStreamed = false;
  let streamedStdout = '';
  let streamedStderr = '';
  const options = {
    signal,
    timeoutMs,
    shell: false,
    onStdout: (text) => {
      stdoutStreamed = true;
      streamedStdout += String(text ?? '');
      onStdout?.(text);
    },
    onStderr: (text) => {
      stderrStreamed = true;
      streamedStderr += String(text ?? '');
      onStderr?.(text);
    },
  };
  try {
    const raw = processRunner.length >= 2
      ? await processRunner(esptool.command, [...esptool.args, ...extraArgs], options)
      : await processRunner({ command: esptool.command, args: [...esptool.args, ...extraArgs], ...options });
    const result = processResult(raw);
    if (result.stdout === '' && streamedStdout !== '') result.stdout = streamedStdout;
    if (result.stderr === '' && streamedStderr !== '') result.stderr = streamedStderr;
    return { ...result, stdoutStreamed, stderrStreamed };
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.name === 'AbortError' || error?.code === 'ETIMEDOUT' || error?.name === 'TimeoutError') {
      return {
        exitCode: null,
        stdout: '',
        stderr: error.message ?? String(error),
        timedOut: error?.code === 'ETIMEDOUT' || error?.name === 'TimeoutError',
        aborted: error?.name === 'AbortError',
        errorCode: error?.code,
        stdoutStreamed,
        stderrStreamed,
      };
    }
    throw error;
  }
}

async function readFirmware(fileSystem, firmwarePath) {
  let fileStat;
  try {
    fileStat = await fileSystem.stat(firmwarePath);
  } catch {
    return { ok: false, result: failure('flash/firmware-missing', `Firmware not found: ${firmwarePath}`) };
  }

  if (typeof fileStat?.isFile === 'function' && !fileStat.isFile()) {
    return { ok: false, result: failure('flash/firmware-missing', `Not a file: ${firmwarePath}`) };
  }
  if (typeof fileStat?.size === 'number' && fileStat.size <= 0) {
    return { ok: false, result: failure('flash/firmware-missing', `Firmware is empty: ${firmwarePath}`) };
  }

  let content;
  try {
    content = await fileSystem.readFile(firmwarePath);
  } catch {
    return { ok: false, result: failure('flash/firmware-missing', `Cannot read firmware: ${firmwarePath}`) };
  }
  let buffer;
  try {
    buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  } catch {
    return { ok: false, result: failure('flash/firmware-missing', `Cannot read firmware: ${firmwarePath}`) };
  }
  if (buffer.byteLength === 0) {
    return { ok: false, result: failure('flash/firmware-missing', `Firmware is empty: ${firmwarePath}`) };
  }

  return {
    ok: true,
    value: {
      path: firmwarePath,
      size: buffer.byteLength,
      sha256: createHash('sha256').update(buffer).digest('hex'),
    },
  };
}

async function buildPlan({ args, fileSystem, service }) {
  const firmwarePath = args.firmwarePath;
  const offset = args.offset;
  const port = args.portPath ?? activePortPath(service);
  if (firmwarePath === null || offset === null || port === null) {
    return {
      ok: false,
      result: failure(
        'flash/invalid-plan',
        'plan and flash require firmwarePath, an explicit offset, and a portPath or active session',
      ),
    };
  }

  const firmware = await readFirmware(fileSystem, firmwarePath);
  if (!firmware.ok) return firmware;
  const chip = args.expectedChip ?? 'esp32';

  const plan = {
    firmwarePath: firmware.value.path,
    firmware: firmware.value,
    size: firmware.value.size,
    sha256: firmware.value.sha256,
    hash: firmware.value.sha256,
    firmwareSize: firmware.value.size,
    firmwareHash: firmware.value.sha256,
    port,
    chip,
    baudRate: args.baudRate,
    offset,
    verify: args.verify,
    command: {
      command: 'python',
      args: [
        '-m',
        'esptool',
        '--chip',
        chip,
        '--port',
        port,
        '--baud',
        String(args.baudRate),
        'write_flash',
        offset,
        firmwarePath,
      ],
    },
    commandPreview: commandPreview(chip, port, args.baudRate, args.verify, offset, firmwarePath),
  };

  return { ok: true, value: plan };
}

function parseProbeOutput(stdout) {
  const chip = /Chip is\s+([^\s(]+)/i.exec(stdout)?.[1]
    ?? /Chip type:\s+([^\s(]+)/i.exec(stdout)?.[1]
    ?? null;
  const mac = /MAC:\s*([0-9a-f:]{17})/i.exec(stdout)?.[1] ?? null;
  const flashSize = /Flash size:\s*([^\r\n]+)/i.exec(stdout)?.[1]?.trim() ?? null;
  return { chip, mac, flashSize };
}

function chipsMatch(actual, expected) {
  const normalize = (value) => String(value ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  return normalize(actual) === normalize(expected);
}

async function runProbe({ args, processRunner, resolveEsptool, signal, service, appendOutput = false }) {
  const port = args.portPath ?? args.activePort;
  if (port === null) return failure('flash/invalid-plan', 'probe requires portPath or an active session');
  const esptool = await resolveEsptoolSafe(resolveEsptool);
  if (esptool === null) return failure('flash/esptool-missing', 'esptool is not available');

  let result;
  try {
    result = await runEsptool({
      processRunner,
      esptool,
      extraArgs: ['--port', port, 'chip_id'],
      signal,
      timeoutMs: args.timeoutMs,
      onStdout: appendOutput ? (text) => appendFlashChunk(service, text) : undefined,
      onStderr: appendOutput ? (text) => appendFlashChunk(service, text) : undefined,
    });
  } catch (error) {
    return failure('flash/esptool-missing', error.message ?? String(error));
  }

  if (appendOutput && result.stdoutStreamed === false && result.stdout !== '') appendFlashChunk(service, result.stdout);
  if (appendOutput && result.stderrStreamed === false && result.stderr !== '') appendFlashChunk(service, result.stderr);

  const probeText = `${result.stdout}\n${result.stderr}`;
  const parsed = parseProbeOutput(probeText);
  if (result.timedOut) {
    if (parsed.chip !== null) {
      return {
        ok: true,
        action: 'probe',
        port,
        chip: parsed.chip,
        mac: parsed.mac,
        flashSize: parsed.flashSize,
        exitCode: result.exitCode,
        partial: true,
        timedOut: true,
        ...boundedProcess(result),
      };
    }
    return { ...failure('flash/timeout', 'esptool probe timed out without chip information'), ...boundedProcess(result) };
  }
  if (result.aborted) return { ...failure('flash/aborted', 'esptool probe was aborted'), ...boundedProcess(result) };
  if (result.exitCode !== 0) {
    const code = esptoolFailureCode(result, 'flash/probe-failed');
    return { ...failure(code, `esptool probe failed with exit code ${String(result.exitCode)}`), ...boundedProcess(result) };
  }

  return {
    ok: true,
    action: 'probe',
    port,
    chip: parsed.chip,
    mac: parsed.mac,
    flashSize: parsed.flashSize,
    exitCode: result.exitCode,
    ...boundedProcess(result),
  };
}

function boundedProcess(result) {
  const stdout = outputTail(result.stdout);
  const stderr = outputTail(result.stderr);
  return {
    stdout: stdout.text,
    stderr: stderr.text,
    outputTruncated: stdout.truncated || stderr.truncated,
  };
}

function workflowEvent(service, text, kind) {
  try {
    if (typeof service?.appendWorkflowEvent === 'function') {
      service.appendWorkflowEvent(text, kind);
    }
  } catch {
    // Workflow annotations must never break the operation.
  }
}

function appendFlashChunk(service, text) {
  try {
    if (typeof service?.appendFlashOutput === 'function') {
      service.appendFlashOutput(text);
    }
  } catch {
    // Flash output annotation must never break the operation.
  }
}

/**
 * Preserve an intermittent session after the device disappeared mid-flash.
 * Falls back to a bounded resume when the service does not implement the
 * device-loss hook, so the session is never left suspended.
 */
async function noteDeviceLostSafely(service) {
  try {
    if (typeof service?.noteDeviceLost === 'function') {
      await service.noteDeviceLost('烧录期间设备离线，等待重新出现');
      workflowEvent(service, '烧录期间设备离线，等待重新出现。', 'offline');
      return;
    }
    if (typeof service?.resumeAfterFlash === 'function') {
      await service.resumeAfterFlash();
      workflowEvent(service, 'Serial session resumed after device loss.', 'resume');
    }
  } catch (error) {
    workflowEvent(service, `Serial session device-loss handling failed: ${error instanceof Error ? error.message : String(error)}`, 'failure');
  }
}

async function runStandaloneProbe({ args, service, processRunner, resolveEsptool, signal }) {
  const active = typeof service?.getActiveSession === 'function' ? service.getActiveSession() : null;
  if (active === null || active === undefined) {
    return failure('session/not-found', '请先在 Serial Log 面板连接设备');
  }

  const online = await ensureDeviceOnline({ session: active, info: null, waitForDeviceMs: args.waitForDeviceMs, signal });
  if (!online.ok) return online.result;

  const info = typeof active.getInfo === 'function' ? active.getInfo() : null;
  const port = normalizePortPath(info?.path) ?? args.portPath;
  if (port === null) {
    return failure('flash/invalid-plan', 'probe requires an active serial session with a path');
  }

  let result = null;
  let suspended = false;
  let resumeError = null;
  let deviceLost = false;
  try {
    workflowEvent(service, `Probe plan ready: ${port}.`, 'plan');
    const suspendedSession = await service.suspendForFlash();
    if (suspendedSession === null) {
      result = failure('flash/port-busy', 'Could not suspend the active serial session');
      workflowEvent(service, 'Probe failed: serial session could not be suspended.', 'failure');
    } else {
      suspended = true;
      workflowEvent(service, 'Probe started; serial session suspended for esptool.', 'start');
      result = await runProbe({
        args: { ...args, portPath: port, activePort: port },
        processRunner,
        resolveEsptool,
        signal,
        service,
        appendOutput: true,
      });
      deviceLost = resultIsDeviceLost(result);
      workflowEvent(
        service,
        result.ok ? `Probe succeeded: ${result.chip ?? 'unknown chip'}.` : `Probe failed: ${result.error.code}.`,
        result.ok ? 'success' : 'failure',
      );
    }
  } catch (error) {
    result = failure('flash/probe-failed', error instanceof Error ? error.message : String(error));
    workflowEvent(service, `Probe failed: ${result.error.message}`, 'failure');
  } finally {
    if (suspended) {
      if (deviceLost) {
        await noteDeviceLostSafely(service);
      } else {
        try {
          await service.resumeAfterFlash();
          workflowEvent(service, 'Serial session resumed after probe.', 'resume');
        } catch (error) {
          resumeError = error instanceof Error ? error.message : String(error);
          workflowEvent(service, `Serial session resume failed: ${resumeError}`, 'failure');
        }
      }
    }
  }

  if (resumeError !== null && result?.ok === true) {
    return failure('flash/resume-failed', resumeError);
  }
  return result ?? failure('flash/probe-failed', 'Probe did not complete');
}

async function runFlashOperation({ action, args, service, processRunner, fileSystem, resolveEsptool, exec, startTime, now }) {
  const active = typeof service?.getActiveSession === 'function' ? service.getActiveSession() : null;
  if (active === null || active === undefined) {
    return failure('session/not-found', '请先在 Serial Log 面板连接设备');
  }

  const online = await ensureDeviceOnline({
    session: active,
    info: null,
    waitForDeviceMs: args.waitForDeviceMs,
    signal: exec?.signal,
  });
  if (!online.ok) {
    workflowEvent(service, `${action} blocked: ${online.result.error.message}`, 'failure');
    return online.result;
  }

  const info = typeof active.getInfo === 'function' ? active.getInfo() : null;
  const port = normalizePortPath(info?.path) ?? args.portPath;
  if (port === null) {
    return failure('flash/invalid-plan', `${action} requires an active serial session with a path`);
  }
  const operationArgs = { ...args, portPath: port };

  let plan = null;
  if (action === 'flash') {
    const built = await buildPlan({ args: operationArgs, fileSystem, service });
    if (!built.ok) {
      workflowEvent(service, `Flash plan failed: ${built.result.error.message}`, 'failure');
      return built.result;
    }
    plan = built.value;
    workflowEvent(
      service,
      `Flash plan ready: ${plan.firmwarePath} (${plan.size} bytes, SHA-256 ${plan.sha256}) to ${plan.port} at ${plan.offset} with ${plan.chip}.`,
      'plan',
    );
  } else {
    plan = {
      port,
      chip: args.expectedChip ?? 'esp32',
      baudRate: args.baudRate,
      offset: null,
      verify: args.verify,
    };
    workflowEvent(service, `Erase plan ready: ${port} with ${plan.chip} at ${plan.baudRate} baud.`, 'plan');
  }

  const esptool = await resolveEsptoolSafe(resolveEsptool);
  if (esptool === null) {
    workflowEvent(service, `${action} failed: esptool is not available.`, 'failure');
    return failure('flash/esptool-missing', 'esptool is not available');
  }

  if (args.expectedChip !== null) {
    // The probe runs inside the same suspended window as the write so esptool
    // never competes with the Host Session for the COM port.
    workflowEvent(service, `${action} will verify expected chip ${args.expectedChip} while suspended.`, 'start');
  }

  let operationResult = null;
  let suspended = false;
  let resumeError = null;
  let deviceLost = false;
  try {
    const suspendedSession = await service.suspendForFlash();
    if (suspendedSession === null) {
      operationResult = failure('flash/port-busy', 'Could not suspend the active serial session');
      workflowEvent(service, `${action} failed: serial session could not be suspended.`, 'failure');
    } else {
      suspended = true;
      workflowEvent(service, `${action} started; serial session suspended for esptool.`, 'start');

      let canWrite = true;
      if (args.expectedChip !== null) {
        const probe = await runProbe({
          args: { ...operationArgs, activePort: port },
          processRunner,
          resolveEsptool,
          signal: exec?.signal,
          service,
          appendOutput: true,
        });
        if (!probe.ok) {
          operationResult = probe;
          if (resultIsDeviceLost(probe)) deviceLost = true;
          workflowEvent(service, `${action} failed: ${probe.error.message}`, 'failure');
          canWrite = false;
        } else if (!chipsMatch(probe.chip, args.expectedChip)) {
          operationResult = failure(
            'flash/chip-mismatch',
            `Expected chip ${args.expectedChip}, detected ${probe.chip ?? 'unknown'}`,
            { probe },
          );
          workflowEvent(
            service,
            `${action} blocked: expected chip ${args.expectedChip}, detected ${probe.chip ?? 'unknown'}.`,
            'failure',
          );
          canWrite = false;
        } else {
          workflowEvent(service, `Chip probe matched ${probe.chip}.`, 'probe');
        }
      }

      if (canWrite) {
        const commandArgs = action === 'flash'
          ? [...esptool.args, '--chip', plan.chip, '--port', plan.port, '--baud', String(plan.baudRate), 'write_flash',
              plan.offset, plan.firmwarePath]
          : [...esptool.args, '--chip', plan.chip, '--port', plan.port, '--baud', String(plan.baudRate), 'erase_flash'];

        let result;
        try {
          result = await runEsptool({
            processRunner,
            esptool,
            extraArgs: commandArgs.slice(esptool.args.length),
            signal: exec?.signal,
            timeoutMs: args.timeoutMs,
            onStdout: (text) => appendFlashChunk(service, text),
            onStderr: (text) => appendFlashChunk(service, text),
          });
        } catch (error) {
          operationResult = failure(
            error?.code === 'ENOENT' ? 'flash/esptool-missing' : 'flash/write-failed',
            error instanceof Error ? error.message : String(error),
          );
          workflowEvent(service, `${action} failed: ${operationResult.error.message}`, 'failure');
        }

        if (result !== undefined) {
          if (result.stdoutStreamed === false && result.stdout !== '') appendFlashChunk(service, result.stdout);
          if (result.stderrStreamed === false && result.stderr !== '') appendFlashChunk(service, result.stderr);

          const bounded = boundedProcess(result);
          if (result.timedOut) {
            operationResult = { ...failure('flash/timeout', 'esptool operation timed out'), ...bounded, durationMs: now() - startTime };
          } else if (result.aborted) {
            operationResult = { ...failure('flash/aborted', 'esptool operation was aborted'), ...bounded, durationMs: now() - startTime };
          } else if (result.exitCode !== 0) {
            const code = esptoolFailureCode(result, 'flash/write-failed');
            operationResult = { ...failure(code, `esptool exited with code ${String(result.exitCode)}`), ...bounded, durationMs: now() - startTime };
          } else {
            operationResult = {
              ok: true,
              action,
              plan,
              port: plan.port,
              exitCode: result.exitCode,
              durationMs: now() - startTime,
              verification: action === 'flash' ? (plan.verify ? 'passed' : 'skipped') : null,
              ...bounded,
            };
          }

          if (
            resultIsDeviceLost(operationResult)
            || isDeviceLostOutput(`${result.stdout}\n${result.stderr}`)
          ) {
            deviceLost = true;
            if (operationResult !== null && !operationResult.ok && operationResult.error.code !== 'flash/device-lost') {
              operationResult = {
                ...operationResult,
                error: { ...operationResult.error, code: 'flash/device-lost' },
              };
            }
          }
          workflowEvent(
            service,
            operationResult.ok
              ? `${action} succeeded (exit code ${String(result.exitCode)}).`
              : `${action} failed: ${operationResult.error.code}.`,
            operationResult.ok ? 'success' : 'failure',
          );
        }
      }
    }
  } catch (error) {
    const code = error?.code === 'ENOENT'
      ? 'flash/esptool-missing'
      : typeof error?.code === 'string' && error.code.startsWith('port/')
        ? 'flash/port-busy'
        : 'flash/write-failed';
    operationResult = failure(code, error instanceof Error ? error.message : String(error));
    workflowEvent(service, `${action} failed: ${operationResult.error.message}`, 'failure');
  } finally {
    if (suspended) {
      if (deviceLost) {
        // The device vanished mid-flash. Keep an intermittent session in
        // waiting-device; never hang trying to reopen a COM that is gone.
        await noteDeviceLostSafely(service);
      } else {
        try {
          await service.resumeAfterFlash();
          workflowEvent(service, 'Serial session resumed after flash.', 'resume');
        } catch (error) {
          resumeError = error instanceof Error ? error.message : String(error);
          workflowEvent(service, `Serial session resume failed: ${resumeError}`, 'failure');
        }
      }
    }
  }

  if (resumeError !== null && operationResult?.ok === true) {
    return failure('flash/resume-failed', resumeError);
  }
  if (operationResult === null) {
    return failure('flash/write-failed', 'Flash operation did not complete');
  }
  return operationResult;
}

function buildTool({ service, processRunner, fileSystem, resolveEsptool, now }) {
  return {
    name: 'serial_flash',
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }];
      },
    },
    async execute(args, exec = {}) {
      const parsed = parseArgs(args);
      if (!parsed.ok) return parsed.result;
      const values = parsed.value;
      const startTime = now();

      if (values.action === 'plan') {
        const active = typeof service?.getActiveSession === 'function' ? service.getActiveSession() : null;
        if (active !== null && active !== undefined) {
          const online = await ensureDeviceOnline({
            session: active,
            info: null,
            waitForDeviceMs: values.waitForDeviceMs,
            signal: exec?.signal,
          });
          if (!online.ok) return online.result;
        }
        const built = await buildPlan({ args: values, fileSystem, service });
        if (!built.ok) return built.result;
        return { ok: true, action: 'plan', ...built.value };
      }

      if (values.action === 'probe') {
        return runStandaloneProbe({
          args: values,
          service,
          processRunner,
          resolveEsptool,
          signal: exec?.signal,
        });
      }

      return runFlashOperation({
        action: values.action,
        args: values,
        service,
        processRunner,
        fileSystem,
        resolveEsptool,
        exec,
        startTime,
        now,
      });
    },
  };
}

async function defaultProcessRunner(command, args, { signal, timeoutMs, onStdout, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(error);
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let timer = null;
    let killTimer = null;

    const append = (current, chunk) => {
      const text = `${current}${String(chunk)}`;
      return text.length > 64 * 1024 ? text.slice(-64 * 1024) : text;
    };
    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      if (killTimer !== null) clearTimeout(killTimer);
      signal?.removeEventListener?.('abort', onAbort);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const kill = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // The child may already have exited.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // The child may already have exited.
        }
      }, 1000);
      killTimer.unref?.();
    };
    const onAbort = () => {
      aborted = true;
      kill();
    };

    child.stdout?.on('data', (chunk) => {
      const text = String(chunk);
      stdout = append(stdout, text);
      try {
        onStdout?.(text);
      } catch {
        // A consumer failure must not kill the process.
      }
    });
    child.stderr?.on('data', (chunk) => {
      const text = String(chunk);
      stderr = append(stderr, text);
      try {
        onStderr?.(text);
      } catch {
        // A consumer failure must not kill the process.
      }
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    });
    child.on('close', (exitCode) => {
      finish({ exitCode, stdout, stderr, timedOut, aborted });
    });

    if (signal?.aborted === true) {
      aborted = true;
      kill();
    } else {
      signal?.addEventListener?.('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, timeoutMs);
      timer.unref?.();
    }
  });
}

function createDefaults(deps = {}) {
  return {
    processRunner: deps.processRunner ?? defaultProcessRunner,
    fileSystem: deps.fileSystem ?? { stat, readFile },
    resolveEsptool: deps.resolveEsptool ?? (async () => ({ command: 'python', args: ['-m', 'esptool'] })),
    now: deps.now ?? Date.now,
  };
}

/**
 * Build the controlled `serial_flash` tool definition.
 *
 * @param {{
 *   service?: object,
 *   processRunner?: Function,
 *   fileSystem?: { stat: Function, readFile: Function },
 *   resolveEsptool?: Function,
 *   now?: Function,
 * }} deps
 * @returns {object}
 */
export function createSerialFlashTool({
  service,
  processRunner,
  fileSystem,
  resolveEsptool,
  now,
} = {}) {
  const defaults = createDefaults({ processRunner, fileSystem, resolveEsptool, now });
  return buildTool({
    service: service ?? null,
    ...defaults,
  });
}

/**
 * Register the controlled flashing tool through the optional Host tools
 * service. A profile without tools remains usable and simply has no tool.
 *
 * @param {object} ctx
 * @param {object} deps
 * @returns {unknown}
 */
export function registerSerialFlashTool(ctx, deps = {}) {
  if (ctx === null || typeof ctx !== 'object') return undefined;
  const tool = createSerialFlashTool(deps);

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['tools'], (toolsCtx) => {
      if (toolsCtx === null || typeof toolsCtx !== 'object') return undefined;
      if (toolsCtx.tools !== null && typeof toolsCtx.tools?.register === 'function') {
        if (typeof toolsCtx.effect === 'function') {
          return toolsCtx.effect(
            () => toolsCtx.tools.register(tool),
            'serial-log: flash tool',
          );
        }
        return toolsCtx.tools.register(tool);
      }
      return undefined;
    });
  }

  if (ctx.tools !== null && typeof ctx.tools?.register === 'function') {
    if (typeof ctx.effect === 'function') {
      return ctx.effect(() => ctx.tools.register(tool), 'serial-log: flash tool');
    }
    return ctx.tools.register(tool);
  }

  return undefined;
}
