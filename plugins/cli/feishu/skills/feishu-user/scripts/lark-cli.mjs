// Discover the official native CLI, or install a pinned official npm package locally.
// No global installation, shell command construction, PATH edits, or extra Skills.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync, mkdirSync, mkdtempSync, renameSync, rmSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, delimiter, isAbsolute, resolve } from 'node:path';

export const VERSION = '1.0.101';
export const PACKAGE = '@larksuite/cli@' + VERSION;
export const installRoot = (home = homedir()) => join(home, '.linger', 'feishu-cli-' + VERSION);
const binary = platform => platform === 'win32' ? 'lark-cli.exe' : 'lark-cli';
const packageDir = root => join(root, 'node_modules', '@larksuite', 'cli');
const regular = p => { try { return statSync(p).isFile(); } catch { return false; } };
const paths = (platform, env) => (env.Path || env.PATH || '').split(platform === 'win32' ? ';' : delimiter)
  .filter(p => p && isAbsolute(p));
export function cliCandidates({platform = process.platform, env = process.env, home = homedir(), node = process.execPath} = {}) {
  const name = binary(platform);
  const prefixes = [...paths(platform, env), dirname(node)];
  if (platform === 'win32' && env.APPDATA && isAbsolute(env.APPDATA)) prefixes.push(join(env.APPDATA, 'npm'));
  if (env.npm_config_prefix && isAbsolute(env.npm_config_prefix)) prefixes.push(env.npm_config_prefix);
  return [...new Set([...prefixes.flatMap(p => [join(p, name), join(packageDir(p), 'bin', name),
    join(p, 'lib', 'node_modules', '@larksuite', 'cli', 'bin', name)]),
    join(packageDir(installRoot(home)), 'bin', name)])];
}
export function findCli(opts = {}) {
  return cliCandidates(opts).find(regular) || null;
}
export function cliCommand() {
  const found = findCli();
  if (!found) throw new Error('Official lark-cli not found. Run the Feishu first-use setup.');
  return found;
}
function checked(spawn, command, args, timeout, env) {
  const result = spawn(command, args, {shell:false, windowsHide:true, stdio:['ignore','pipe','pipe'],
    encoding:'utf8', timeout, maxBuffer:1024*1024, env});
  if (result.error || result.signal || result.status !== 0) throw new Error('Official CLI installation or verification failed.');
  return result;
}
export function findNpm({platform = process.platform, env = process.env, node = process.execPath} = {}) {
  const dirs = [...new Set([dirname(node), ...paths(platform, env)])];
  for (const dir of dirs) {
    for (const file of [join(dir,'node_modules','npm','bin','npm-cli.js'),
      join(dir,'..','lib','node_modules','npm','bin','npm-cli.js'),
      join(dir,'..','share','nodejs','npm','bin','npm-cli.js')]) {
      if (regular(file)) return [node, [resolve(file)]];
    }
    if (platform !== 'win32' && regular(join(dir,'npm'))) return [join(dir,'npm'), []];
  }
  throw new Error('Node npm was not found. Install the official Node.js distribution first.');
}
export function installCli({platform = process.platform, env = process.env, home = homedir(),
  node = process.execPath, spawn = spawnSync, discover = findCli, npm = findNpm} = {}) {
  const options = {platform,env,home,node};
  const existing = discover(options);
  if (existing) {
    checked(spawn, existing, ['--version'], 15000, env);
    return {installed:true, reused:true};
  }
  const root = installRoot(home);
  mkdirSync(dirname(root), {recursive:true, mode:0o700});
  const lock = root + '.installing';
  try { mkdirSync(lock, {mode:0o700}); }
  catch {
    // All installer subprocesses have finite deadlines. Reclaim only a long-stale lock.
    let stale = false;
    try { stale = Date.now() - statSync(lock).mtimeMs > 20*60000; } catch {}
    if (!stale) throw new Error('CLI installation already in progress. Try again later.');
    rmSync(lock,{recursive:true,force:true});
    mkdirSync(lock,{mode:0o700});
  }
  let stage;
  try {
    const again = discover(options);
    if (again) {
      checked(spawn, again, ['--version'], 15000, env);
      return {installed:true, reused:true};
    }
    if (existsSync(root)) throw new Error('An incomplete local CLI installation exists; it must be repaired without overwriting existing files.');
    stage = mkdtempSync(root + '.stage-');
    const [cmd, prefix] = npm(options);
    // Do not execute arbitrary dependency lifecycle hooks. Execute only the pinned
    // official CLI's installer, which checks the published archive checksum.
    checked(spawn, cmd, [...prefix, 'install','--prefix',stage,'--ignore-scripts','--no-audit','--no-fund',
      '--no-update-notifier','--save-exact',PACKAGE], 180000, env);
    const pkg = packageDir(stage);
    const metadata = JSON.parse(readFileSync(join(pkg,'package.json'),'utf8'));
    if (metadata.name !== '@larksuite/cli' || metadata.version !== VERSION ||
        metadata.scripts?.postinstall !== 'node scripts/install.js') throw new Error('Unexpected official package metadata.');
    checked(spawn, node, [join(pkg,'scripts','install.js')], 180000,
      {...env, LARK_CLI_RUN:'1'});
    const exe = join(pkg,'bin',binary(platform));
    if (!regular(exe)) throw new Error('Official installer did not produce the native CLI.');
    checked(spawn,exe,['--version'],15000,env);
    renameSync(stage,root);
    stage = null;
    return {installed:true,reused:false};
  } finally {
    if(stage) rmSync(stage,{recursive:true,force:true});
    rmSync(lock,{recursive:true,force:true});
  }
}
