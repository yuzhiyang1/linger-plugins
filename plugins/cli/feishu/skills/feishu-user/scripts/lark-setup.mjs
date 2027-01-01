// First-use setup. Only owner-approved actions can install software, configure an existing app or grant scopes.
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {findCli,installCli} from './lark-cli.mjs';
import {runAuth} from './lark-auth.mjs';
import {openBrowser} from './lark-browser.mjs';
import {setupDir,checkExistingState,startExisting,cancelExisting,cancelOldRegistration,finishExisting,existingWorker} from './lark-existing.mjs';

const fail=message=>{throw new Error(message);};
function json(raw) { try{return JSON.parse(raw);}catch{return null;} }
function call(exe,args,sp=spawnSync) {
  return sp(exe,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe'],
    encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
}
export function inspect({discover=findCli,execute=call}={}) {
  const exe=discover();
  if(!exe) return {state:'cli_missing'};
  const version=execute(exe,['--version']);
  if(version.error || version.signal || version.status!==0) return {state:'cli_unusable'};
  const cfg=execute(exe,['config','show']);
  if(cfg.error || cfg.signal) return {state:'check_failed'};
  const data=json(cfg.stdout);
  if(cfg.status!==0) {
    const err=[data,json(cfg.stderr)].find(d=>d?.error?.type==='config' && d.error.subtype==='not_configured');
    return {state:err?'app_required':'check_failed'};
  }
  if(!data || data.brand!=='feishu' || !data.appId) return {state:'profile_unsupported'};
  const profile=typeof data.profile==='string'?data.profile:undefined;
  const auth=execute(exe,['auth','status','--json','--verify']);
  if(auth.status!==0 || auth.error || auth.signal) return {state:'check_failed',profile};
  const status=json(auth.stdout);
  if(!status || status.brand!=='feishu' || status.appId!==data.appId) return {state:'check_failed',profile};
  const user=status.identities?.user;
  if(status.identity==='user' && status.verified===true && user?.available===true) {
    const scope = typeof user.scope==='string'?user.scope.split(/[\s,]+/):Array.isArray(user.scope)?user.scope:null;
    const required=['im:chat:read','im:message:readonly','search:message'];
    return {state:scope===null?'connected_scope_unknown':required.every(s=>scope.includes(s))?'ready':'read_scope_required',
      connected:true, identity:'user',profile};
  }
  // An existing user whose verification is indeterminate is not silently replaced.
  if(user?.available===true || ['verify_failed','error'].includes(user?.status)) return {state:'verification_failed',profile};
  if(!user || typeof user.status!=='string') return {state:'check_failed',profile};
  return {state:'auth_required',profile};
}
export async function setup(action,{check=inspect,install=installCli,auth=runAuth,open=openBrowser,
  configure=startExisting,dir=setupDir()}={}) {
  if(action==='check') {
    // Cancel any still-pending v1.2 new-app registration. Do not select or create apps.
    cancelOldRegistration(dir);
    return checkExistingState(dir,check());
  }
  if(action==='install') {
    const before=check();
    if(before.state!=='cli_missing') return before;
    await install();
    return check();
  }
  if(action==='configure-existing') return configure({dir,check,workerScript:fileURLToPath(import.meta.url)});
  if(action==='cancel-config') return cancelExisting(dir);
  if(action==='connect-read') {
    const current=check();
    if(current.state!=='auth_required' && current.state!=='read_scope_required') return current;
    const start=auth(['start-read']);
    const browser_opened=start.resumed?false:await open(start.authorization_url);
    return {...start,state:'auth_waiting',browser_opened};
  }
  if(action==='complete') {
    const result=auth(['complete']);
    finishExisting(dir);
    return {...result,state:result.requested_granted?'ready':'scope_not_granted'};
  }
  if(action==='cancel-auth') {auth(['cancel']);finishExisting(dir);return {state:'auth_canceled'};}
  fail('Invalid setup action.');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  try {
    if(args.length===2 && args[0]==='--existing-worker' && /^[a-f0-9-]{36}$/.test(args[1])) await existingWorker(args[1],setupDir(),{check:inspect});
    else if(args.length===1) console.log(JSON.stringify(await setup(args[0])));
    else fail('Invalid setup action.');
  }catch(e) {
    // No raw CLI output, local paths, application secrets or tokens in Agent context.
    console.error('Feishu setup did not complete. Retry the failed step or check the official CLI configuration.');
    process.exitCode=2;
  }
}
