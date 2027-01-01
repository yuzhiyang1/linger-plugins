import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { verificationUrl } from './lark-auth.mjs';

// No shell, no interpolation. The validated provider URL is a single argument.
export function browserCommand(url, platform = process.platform, env = process.env) {
  verificationUrl(url);
  if (platform === 'win32') return [join(env.SystemRoot || 'C:\\Windows','System32','rundll32.exe'),
    ['url.dll,FileProtocolHandler',url]];
  if (platform === 'darwin') return ['/usr/bin/open',[url]];
  return ['xdg-open',[url]];
}
export async function openBrowser(url,{launch = spawn, platform = process.platform, env = process.env} = {}) {
  const [cmd,args] = browserCommand(url,platform,env);
  return new Promise(resolve => {
    try {
      const proc = launch(cmd,args,{shell:false,stdio:'ignore',windowsHide:true,detached:true});
      proc.once('error',()=>resolve(false));
      proc.once('spawn',()=>{proc.unref();resolve(true);});
    } catch {resolve(false);}
  });
}
