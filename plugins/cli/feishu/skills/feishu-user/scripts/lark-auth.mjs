// Device OAuth using the official CLI. Never emit device codes, tokens or raw CLI errors.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cliCommand } from './lark-user.mjs';

export const READ = ['im:chat:read', 'im:message:readonly', 'search:message'];
export const WRITE = ['im:message.send_as_user', 'im:message'];
const ORIGINS = new Set(['https://accounts.feishu.cn', 'https://open.feishu.cn']);
const ACTIONS = ['status', 'start-read', 'start-send', 'complete', 'cancel'];
const scopesFor = mode => mode === 'read' ? READ : [...READ, ...WRITE];
const fail = message => { throw new Error(message); };

export function verificationUrl(raw) {
  if (typeof raw !== 'string' || /[\s<>"'\\]/.test(raw)) fail('Invalid Feishu verification URL.');
  let url;
  try { url = new URL(raw); } catch { fail('Invalid Feishu verification URL.'); }
  if (!ORIGINS.has(url.origin) || url.username || url.password || url.hash ||
      ![...ORIGINS].some(origin => raw.startsWith(origin + '/'))) {
    fail('Unexpected verification origin. Use the official CLI in your local terminal.');
  }
  return raw;
}

function safeStatus(data) {
  if (!data || data.brand !== 'feishu' || typeof data.appId !== 'string' || !data.appId) fail('The CLI is not configured for Feishu CN. Select the approved Feishu profile in your terminal.');
  const user = data.identities?.user;
  const connected = data.identity === 'user' && data.verified === true && user?.available === true;
  const raw = user?.scope;
  const granted = typeof raw === 'string' ? raw.split(/[\s,]+/) :
    Array.isArray(raw) ? raw : [];
  const scopeKnown = typeof raw === 'string' || Array.isArray(raw);
  return { connected, identity: connected ? 'user' : 'none', verified: connected,
    read_granted: connected && scopeKnown ? READ.every(s => granted.includes(s)) : null,
    send_granted: connected && scopeKnown ? WRITE.every(s => granted.includes(s)) : null };
}

export function runAuth(argv, {
  spawn = spawnSync, command = cliCommand, now = Date.now,
  stateDir = join(homedir(), '.linger', 'feishu-auth')
} = {}) {
  const [action, ...args] = argv;
  if (!ACTIONS.includes(action) || args.length) fail('Actions: ' + ACTIONS.join(', '));
  const pendingPath = join(stateDir, 'pending.json');
  function remove() {
    try { unlinkSync(pendingPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  function pending() {
    let saved;
    try { saved = JSON.parse(readFileSync(pendingPath, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      fail('Cannot read pending authorization. Cancel and restart.');
    }
    if (!saved || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= now()) {
      remove(); return null;
    }
    if (!['read', 'send'].includes(saved.mode) || typeof saved.deviceCode !== 'string' ||
      !saved.deviceCode || saved.deviceCode.length > 4096 || /[\s\x00]/.test(saved.deviceCode)) {
      fail('Invalid pending authorization. Cancel and restart.');
    }
    return saved;
  }
  function invoke(args, timeout = 30000) {
    const child = spawn(command(), args, {
      shell: false, windowsHide: true, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'], timeout, maxBuffer: 1024 * 1024
    });
    if (child.error || child.signal || child.status !== 0) {
      fail('Official Feishu CLI command failed. Check CLI installation, app configuration, permissions or network in your local terminal.');
    }
    try { return JSON.parse(child.stdout); }
    catch { fail('Unexpected CLI output. Update the official CLI or use its local terminal flow.'); }
  }
  const rawStatus = () => invoke(['auth', 'status', '--json', '--verify']);
  const status = () => safeStatus(rawStatus());
  if (action === 'status') return status();
  if (action === 'cancel') { remove(); return { canceled: true }; }

  if (action === 'complete') {
    const saved = pending();
    if (!saved) fail('No pending authorization, or it expired. Start again.');
    // Check profile before polling. The CLI owns token persistence.
    const current = rawStatus();
    safeStatus(current);
    if (current.appId !== saved.appId) fail('Feishu app changed. Cancel and restart authorization.');
    invoke(['auth', 'login', '--device-code=' + saved.deviceCode, '--json'], 65000);
    remove();
    const result = status();
    return { ...result, requested: saved.mode,
      requested_granted: result.connected && (saved.mode === 'read' ?
        result.read_granted === true : result.read_granted === true && result.send_granted === true) };
  }

  const mode = action === 'start-read' ? 'read' : 'send';
  const previous = pending();
  if (previous) {
    if (previous.mode === mode && previous.url) {
      const current = rawStatus();
      safeStatus(current);
      if (current.appId !== previous.appId) fail('Feishu app changed. Cancel and restart authorization.');
      return {authorization_url:verificationUrl(previous.url), expires_in:Math.ceil((previous.expiresAt-now())/1000),
        scopes:scopesFor(mode), identity:'user', resumed:true};
    }
    fail('Authorization is already pending. Complete or cancel it first.');
  }
  const current = rawStatus();
  safeStatus(current); // ensures the CLI is configured for Feishu CN
  const scopes = scopesFor(mode);
  const data = invoke(['auth', 'login', '--scope', scopes.join(' '), '--no-wait', '--json']);
  const url = verificationUrl(data.verification_url);
  if (typeof data.device_code !== 'string' || !data.device_code || data.device_code.length > 4096 ||
      /[\s\x00]/.test(data.device_code) || !Number.isFinite(data.expires_in) || data.expires_in <= 0 ||
      data.expires_in > 86400) fail('Invalid device authorization response.');
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  writeFileSync(pendingPath, JSON.stringify({
    mode, url, appId: current.appId, deviceCode: data.device_code, expiresAt: now() + data.expires_in * 1000
  }), { flag: 'wx', mode: 0o600 });
  return { authorization_url: url, expires_in: data.expires_in, scopes, identity: 'user' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(runAuth(process.argv.slice(2)))); }
  catch (error) {
    // Unexpected filesystem/system errors may include local paths; don't print them.
    console.error(error instanceof Error && !error.code ? error.message : 'Local authorization state could not be updated.');
    process.exitCode = 2;
  }
}
