// User-only adapter for the official lark-cli. No raw CLI passthrough.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const usage = 'Actions: chats [cursor], find-chat QUERY [cursor], find-user QUERY, history CHAT_OR_USER_ID [cursor], search QUERY [cursor], get MESSAGE_IDS, preview-send CHAT_OR_USER_ID KEY TEXT, send CHAT_OR_USER_ID KEY TEXT, preview-reply MESSAGE_ID KEY TEXT, reply MESSAGE_ID KEY TEXT';
function fail(message) { throw new Error(message); }
function value(v, label, max = 4096) {
  if (typeof v !== 'string' || !v.trim() || v.includes('\0') || [...v].length > max) fail('Invalid ' + label);
  return v;
}
function id(v, pattern, label) {
  if (typeof v !== 'string' || !pattern.test(v)) fail('Invalid ' + label);
  return v;
}
function target(v) {
  id(v, /^(oc|ou)_[A-Za-z0-9_-]+$/, 'chat or user ID');
  return v.startsWith('oc_') ? '--chat-id=' + v : '--user-id=' + v;
}
function cursor(v) { return v === undefined ? [] : ['--page-token=' + value(v, 'cursor')]; }
function exact(args, min, max = min) {
  if (args.length < min || args.length > max) fail(usage);
}
export function buildArgs(action, args) {
  let cmd;
  switch (action) {
    case 'chats':
      exact(args, 0, 1);
      cmd = ['im', '+chat-list', '--types=p2p,group', '--sort=active_time', '--page-size=20', ...cursor(args[0])]; break;
    case 'find-chat':
      exact(args, 1, 2);
      cmd = ['im', '+chat-search', '--query=' + value(args[0], 'query', 64), '--page-size=20', ...cursor(args[1])]; break;
    case 'find-user':
      exact(args, 1);
      cmd = ['contact', '+search-user', '--query=' + value(args[0], 'query', 50), '--has-chatted', '--exclude-external-users', '--page-size=20']; break;
    case 'history':
      exact(args, 1, 2);
      cmd = ['im', '+chat-messages-list', target(args[0]), '--order=desc', '--page-size=20', '--no-reactions', ...cursor(args[1])]; break;
    case 'search':
      exact(args, 1, 2);
      cmd = ['im', '+messages-search', '--query=' + value(args[0], 'query', 256), '--page-size=20', ...cursor(args[1])]; break;
    case 'get': {
      exact(args, 1);
      const ids = value(args[0], 'message IDs').split(',');
      if (ids.length > 50) fail('At most 50 message IDs');
      ids.forEach(v => id(v, /^om_[A-Za-z0-9_-]+$/, 'message ID'));
      cmd = ['im', '+messages-mget', '--message-ids=' + ids.join(','), '--no-reactions']; break;
    }
    case 'preview-send': case 'send': case 'preview-reply': case 'reply': {
      exact(args, 3);
      const reply = action.endsWith('reply');
      const destination = reply ? '--message-id=' + id(args[0], /^om_[A-Za-z0-9_-]+$/, 'message ID') : target(args[0]);
      const key = id(args[1], /^[A-Za-z0-9_-]{1,50}$/, 'idempotency key');
      const body = value(args[2], 'message text', 4000);
      // Exact text JSON avoids interpreting leading @ as a file or Markdown image as a download.
      cmd = ['im', reply ? '+messages-reply' : '+messages-send', destination,
        '--idempotency-key=' + key, '--msg-type=text', '--content=' + JSON.stringify({text: body})];
      if (action.startsWith('preview-')) cmd.push('--dry-run');
      break;
    }
    default: fail(usage);
  }
  return [...cmd, '--as=user'];
}
export function cliCommand(platform = process.platform, env = process.env) {
  // Native executable or official globally-installed npm binary on Windows.
  // Never run cmd.exe or a .cmd shim with user input.
  if (platform !== 'win32') return 'lark-cli';
  for (const dir of (env.Path || env.PATH || '').split(';').filter(Boolean)) {
    for (const candidate of [join(dir, 'lark-cli.exe'), join(dir, 'node_modules', '@larksuite', 'cli', 'bin', 'lark-cli.exe')]) {
      if (existsSync(candidate)) return candidate;
    }
  }
  fail('Official lark-cli.exe not found. Install the official CLI and add its native executable directory to PATH.');
}
export function run(argv, { spawn = spawnSync, command = cliCommand } = {}) {
  const [action, ...args] = argv;
  if (!action || action === '--help') { console.log(usage); return 0; }
  const child = spawn(command(), buildArgs(action, args), { shell: false, stdio: 'inherit', timeout: 60000, windowsHide: true });
  if (child.error) fail('lark-cli execution failed: ' + child.error.message);
  if (child.signal) fail('lark-cli interrupted: ' + child.signal);
  return child.status ?? 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
