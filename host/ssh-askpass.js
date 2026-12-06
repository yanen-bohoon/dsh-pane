import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ASKPASS_NODE_SCRIPT = `process.stdout.write(process.env.DSH_SSH_PASSWORD ?? '');\n`;
const ASKPASS_SHELL_SCRIPT = `#!/bin/sh
printf '%s' "$DSH_SSH_PASSWORD"
`;

/**
 * Create the one-shot askpass helper used by OpenSSH when a human supplies a
 * password for an SSH session. The password itself is only passed through the
 * child process environment; the helper files on disk contain no secret.
 *
 * `ssh.exe` does not read a password from stdin, so a regular spawned SSH
 * client cannot prompt through its pipes. `SSH_ASKPASS_REQUIRE=force` makes
 * OpenSSH call this helper instead of opening a console prompt.
 *
 * @param {{password: string, execPath?: string, platform?: NodeJS.Platform, baseDir?: string}} options
 * @returns {{env: Record<string, string>, dispose: () => void}}
 */
export function createSshAskpass({
  password,
  execPath = process.execPath,
  platform = process.platform,
  baseDir = tmpdir(),
} = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('createSshAskpass requires a non-empty password');
  }
  if (typeof execPath !== 'string' || execPath.length === 0) {
    throw new TypeError('createSshAskpass requires an executable path');
  }

  const dir = mkdtempSync(join(baseDir, 'dsh-ssh-askpass-'));
  const env = {
    SSH_ASKPASS_REQUIRE: 'force',
    DISPLAY: process.env.DISPLAY ?? ':0',
    DSH_SSH_PASSWORD: password,
  };

  try {
    if (platform === 'win32') {
      const helperPath = join(dir, 'askpass.js');
      const commandPath = join(dir, 'askpass.cmd');
      writeFileSync(helperPath, ASKPASS_NODE_SCRIPT, { encoding: 'utf8', mode: 0o700 });
      writeFileSync(
        commandPath,
        '@echo off\r\n"%DSH_ASKPASS_NODE%" "%DSH_ASKPASS_SCRIPT%"\r\n',
        { encoding: 'utf8', mode: 0o700 },
      );
      env.SSH_ASKPASS = commandPath;
      env.DSH_ASKPASS_NODE = execPath;
      env.DSH_ASKPASS_SCRIPT = helperPath;
      env.ELECTRON_RUN_AS_NODE = '1';
    } else {
      const scriptPath = join(dir, 'askpass.sh');
      writeFileSync(scriptPath, ASKPASS_SHELL_SCRIPT, { encoding: 'utf8', mode: 0o700 });
      chmodSync(scriptPath, 0o700);
      env.SSH_ASKPASS = scriptPath;
      env.DSH_SSH_PASSWORD = password;
    }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  return {
    env,
    dispose() {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // A stale askpass directory is harmless and can be cleaned by the OS.
      }
    },
  };
}
