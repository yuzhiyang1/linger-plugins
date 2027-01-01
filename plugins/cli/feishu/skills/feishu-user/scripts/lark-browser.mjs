import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { verificationUrl } from './lark-auth.mjs';

// No shell, no interpolation. The validated provider URL is a single argument.
export function browserCommand(url, platform = process.platform, env = process.env) {
  verificationUrl(url);
  return launchCommand(url,platform,env);
}
function launchCommand(url,platform,env) {
  if (platform === 'win32') return [join(env.SystemRoot || 'C:\\Windows','System32','rundll32.exe'),
    ['url.dll,FileProtocolHandler',url]];
  if (platform === 'darwin') return ['/usr/bin/open',[url]];
  return ['xdg-open',[url]];
}
export async function openBrowser(url,{launch = spawn, platform = process.platform, env = process.env} = {}) {
  return invokeBrowser(browserCommand(url,platform,env),launch);
}
// Deliberately separate from provider authorization origins: only a local,
// one-time setup address may enter this route.
export function localSetupUrl(url) {
  const match=/^http:\/\/127\.0\.0\.1:(\d{1,5})\/setup\/[a-f0-9]{64}$/.exec(url);
  if(!match || Number(match[1])<1 || Number(match[1])>65535) throw new Error('Invalid local setup address.');
  return url;
}
export async function openLocalSetupBrowser(url,{launch=spawn,platform=process.platform,env=process.env}={}) {
  return invokeBrowser(launchCommand(localSetupUrl(url),platform,env),launch);
}
function invokeBrowser([cmd,args],launch) {
  return new Promise(resolve => {
    try {
      const proc = launch(cmd,args,{shell:false,stdio:'ignore',windowsHide:true,detached:true});
      proc.once('error',()=>resolve(false));
      proc.once('spawn',()=>{proc.unref();resolve(true);});
    } catch {resolve(false);}
  });
}
