import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAuth, verificationUrl, READ, WRITE } from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-auth.mjs';

const url = 'https://accounts.feishu.cn/oauth/v1/device/verify?user_code=sample';
const secret = 'device_secret';
function fixture(t) {
  const stateDir = mkdtempSync(join(tmpdir(), 'feishu-auth-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  let clock = 1000, connected = false, brand = 'feishu', appId = 'cli_test', fail = false, scope = [...READ, ...WRITE];
  const calls = [];
  const deps = { stateDir, command: () => 'mock-cli', now: () => clock, spawn(cmd, args, opts) {
    calls.push(args);
    assert.equal(cmd, 'mock-cli');
    assert.equal(opts.shell, false);
    assert.equal(opts.windowsHide, true);
    let response;
    if (args[1] === 'status') response = { brand, appId, identity: connected ? 'user' : 'bot',
      verified: true, identities: { user: { available: connected, scope: scope.join(' ') } } };
    else if (args.includes('--no-wait')) response = { verification_url: url, device_code: secret, expires_in: 60 };
    else if (args.includes('--device-code=' + secret)) {
      if (fail) return { status: 1, stderr: secret };
      connected = true; response = { access_token: 'must-not-emit' };
    } else throw new Error('unexpected command');
    return { status: 0, stdout: JSON.stringify(response) };
  }};
  return { run: (...args) => runAuth(args, deps), calls, stateDir,
    advance: n => clock += n, brand: v => brand = v, app: v => appId = v, fail: v => fail = v,
    scope: v => scope = v };
}
test('device flow returns only approved URL and read scopes; verifies user after completion', t => {
  const f = fixture(t);
  assert.equal(f.run('status').connected, false); // a verified bot is not a user
  const start = f.run('start-read');
  assert.equal(start.authorization_url, url);
  assert.deepEqual(start.scopes, READ);
  assert.ok(!JSON.stringify(start).includes(secret));
  assert.deepEqual(f.calls.at(-1), ['auth','login','--scope',READ.join(' '),'--no-wait','--json']);
  assert.throws(() => f.run('start-send'), /already pending/);
  const completed = f.run('complete');
  assert.equal(completed.connected, true);
  assert.equal(completed.requested_granted, true);
  assert.ok(!JSON.stringify(completed).includes('must-not-emit'));
  assert.ok(!existsSync(join(f.stateDir, 'pending.json')));
  assert.throws(() => f.run('complete'), /No pending/);
});
test('send requests exact combined scopes; scope denial is not reported granted', t => {
  const f = fixture(t);
  assert.deepEqual(f.run('start-send').scopes, [...READ, ...WRITE]);
  f.scope(READ);
  const result = f.run('complete');
  assert.equal(result.send_granted, false);
  assert.equal(result.requested_granted, false);
});
test('expired, canceled and wrong brand / app flows cannot poll', t => {
  const f = fixture(t);
  f.brand('lark');
  assert.throws(() => f.run('start-read'), /Feishu CN/);
  f.brand('feishu');
  f.run('start-read');
  f.app('other');
  assert.throws(() => f.run('complete'), /app changed/);
  f.app('cli_test');
  f.advance(61000);
  assert.throws(() => f.run('complete'), /expired/);
  f.run('start-read');
  f.run('cancel');
  assert.throws(() => f.run('complete'), /No pending/);
  assert.throws(() => f.run('start-read', '--scope=all'));
  assert.equal(f.calls.some(args => args.some(a => a.startsWith('--device-code'))), false);
});
test('CLI failure is sanitized; no retry or leaked device code', t => {
  const f = fixture(t);
  f.run('start-read');
  f.fail(true);
  assert.throws(() => f.run('complete'), error => !error.message.includes(secret) && /CLI command failed/.test(error.message));
  assert.equal(f.calls.filter(args => args.some(a => a.startsWith('--device-code'))).length, 1);
});
test('only exact official HTTPS origins and safe Markdown link syntax', () => {
  assert.equal(verificationUrl(url), url);
  assert.equal(verificationUrl('https://open.feishu.cn/page/launcher?user_code=abc'), 'https://open.feishu.cn/page/launcher?user_code=abc');
  for (const bad of ['http://accounts.feishu.cn/x', 'https://accounts.feishu.cn.evil.test/x',
    'https://accounts.feishu.cn@evil.test/x', 'https://user@accounts.feishu.cn/x',
    'https://accounts.feishu.cn:443/x', 'https://accounts.feishu.cn:444/x',
    'https://accounts.feishu.cn/x> "bad"', 'https://accounts.feishu.cn/x#fragment']) {
    assert.throws(() => verificationUrl(bad));
  }
});
