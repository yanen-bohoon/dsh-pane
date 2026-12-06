import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createSshAskpass } from '../host/ssh-askpass.js';

test('createSshAskpass: files contain no secret and dispose removes the directory', () => {
  const askpass = createSshAskpass({
    password: 'p&a ss%word',
    execPath: process.execPath,
    platform: process.platform,
  });

  assert.equal(askpass.env.DSH_SSH_PASSWORD, 'p&a ss%word');
  assert.equal(askpass.env.SSH_ASKPASS_REQUIRE, 'force');
  assert.ok(existsSync(askpass.env.SSH_ASKPASS));

  const dir = askpass.env.SSH_ASKPASS.replace(/[\\/][^\\/]+$/, '');
  for (const name of readdirSync(dir)) {
    const content = readFileSync(join(dir, name), 'utf8');
    assert.equal(content.includes('p&a ss%word'), false, `${name} must not contain the password`);
  }

  askpass.dispose();
  assert.equal(existsSync(dir), false);
});

test('createSshAskpass: rejects an empty password or executable', () => {
  assert.throws(() => createSshAskpass({ password: '' }), TypeError);
  assert.throws(() => createSshAskpass({ password: 'x', execPath: '' }), TypeError);
});
