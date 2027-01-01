// First-use setup. Only owner-approved actions can install software, create an app or grant scopes.
import {spawn, spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {findCli, installCli} from './lark-cli.mjs';
import {runAuth, verificationUrl} from './lark-auth.mjs';
import {openBrowser} from './lark-browser.mjs';

const root = () => join(homedir(),'.linger','feishu-auth');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const fail = message=>{throw new Error(message);};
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
  const auth=execute(exe,['auth','status','--json','--verify']);
  if(auth.status!==0 || auth.error || auth.signal) return {state:'check_failed'};
  const status=json(auth.stdout);
  if(!status || status.brand!=='feishu' || status.appId!==data.appId) return {state:'check_failed'};
  const user=status.identities?.user;
  if(status.identity==='user' && status.verified===true && user?.available===true) {
    const scope = typeof user.scope==='string'?user.scope.split(/[\s,]+/):Array.isArray(user.scope)?user.scope:null;
    const required=['im:chat:read','im:message:readonly','search:message'];
    return {state:scope===null?'connected_scope_unknown':required.every(s=>scope.includes(s))?'ready':'read_scope_required',
      connected:true, identity:'user'};
  }
  // An existing user whose verification is indeterminate is not silently replaced.
  if(user?.available===true || ['verify_failed','error'].includes(user?.status)) return {state:'verification_failed'};
  if(!user || typeof user.status!=='string') return {state:'check_failed'};
  return {state:'auth_required'};
}
const stateFile = dir=>join(dir,'app-registration.json');
function load(dir) {
  try {return JSON.parse(readFileSync(stateFile(dir),'utf8'));} catch(e) {if(e.code==='ENOENT') return null;throw e;}
}
function publicState(s) {
  const result={state:s.status};
  if(s.url) result.authorization_url=verificationUrl(s.url);
  if(typeof s.browser_opened==='boolean') result.browser_opened=s.browser_opened;
  return result;
}
function save(dir,s) {
  const tmp=join(dir,'app-'+s.id+'-'+randomUUID()+'.tmp');
  writeFileSync(tmp,JSON.stringify(s),{flag:'wx',mode:0o600});
  try {renameSync(tmp,stateFile(dir));}finally{try{unlinkSync(tmp);}catch{}}
}
function active(s) {return s && ['app_starting','app_waiting'].includes(s.status) && s.expiresAt>Date.now();}
export async function register({dir=root(),check=inspect,launch=spawn,wait=sleep}={}) {
  const existing=load(dir);
  if(active(existing)) return publicState(existing);
  if(check().state!=='app_required') return check();
  mkdirSync(dir,{recursive:true,mode:0o700});
  if(existing) {try{unlinkSync(stateFile(dir));}catch(e){if(e.code!=='ENOENT') throw e;}}
  const state={id:randomUUID(),status:'app_starting',expiresAt:Date.now()+5*60000};
  try {writeFileSync(stateFile(dir),JSON.stringify(state),{flag:'wx',mode:0o600});}
  catch {return {state:'app_starting'};}
  try {
    const child=launch(process.execPath,[fileURLToPath(import.meta.url),'--app-worker',state.id],
      {shell:false,detached:true,windowsHide:true,stdio:'ignore'});
    child.once('error',()=>{const s=load(dir);if(s?.id===state.id)save(dir,{...s,status:'app_failed'});});
    child.unref();
  } catch {save(dir,{...state,status:'app_failed'});}
  // Return the URL promptly; the official CLI continues polling in its own local worker.
  for(let n=0;n<40;n++) {
    await wait(250);
    const current=load(dir);
    if(!current || current.id!==state.id) return {state:'app_failed'};
    if(current.status!=='app_starting') return publicState(current);
  }
  return {state:'app_starting'};
}
export function extractRegistrationUrl(line) {
  // Official config init emits the complete URL on its own indented stderr line.
  const raw=line.trim();
  try {
    const valid=verificationUrl(raw);
    const parsed=new URL(valid);
    return parsed.hostname==='open.feishu.cn' && parsed.pathname==='/page/launcher' ? valid:null;
  }catch{return null;}
}
export async function appWorker(id,dir=root(),{check=inspect,discover=findCli,launch=spawn,open=openBrowser}={}) {
  let s=load(dir);
  if(s?.id!==id || !active(s)) return;
  const update=patch=>{
    const current=load(dir);
    if(current?.id!==id || !active(current)) return false;
    s={...current,...patch};save(dir,s);return true;
  };
  if(check().state!=='app_required') {update({status:'app_failed'});return;}
  const exe=discover();
  if(!exe) {update({status:'app_failed'});return;}
  // Append a unique named config, never replace an existing default or use --force-init.
  const name='linger-feishu-'+id.slice(0,8);
  const child=launch(exe,['config','init','--new','--brand','feishu','--name',name,'--lang','zh'],
    {shell:false,windowsHide:true,stdio:['ignore','ignore','pipe']});
  let lineBuffer='',seen=false;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data',chunk=>{
    lineBuffer+=chunk;
    if(lineBuffer.length>32768) lineBuffer=lineBuffer.slice(-8192);
    const lines=lineBuffer.split(/\r?\n/);lineBuffer=lines.pop();
    for(const line of lines) {
      const url=extractRegistrationUrl(line);
      if(!url || seen) continue;
      seen=true;
      if(update({status:'app_waiting',url})) {
        open(url).then(browser_opened=>update({browser_opened})).catch(()=>{});
      }
    }
  });
  const timer=setInterval(()=>{
    if(!active(load(dir)) || load(dir)?.id!==id) child.kill();
  },500);
  // Stop before state expiry, avoiding parallel registrations on an expired slot.
  const deadline=setTimeout(()=>child.kill(),4*60000);
  await new Promise(resolve=>{
    child.once('error',()=>{update({status:'app_failed',url:null});resolve();});
    child.once('close',code=>{
      update({status:code===0?'app_completed':'app_failed',url:null});
      resolve();
    });
  });
  clearTimeout(deadline);clearInterval(timer);
}
export async function setup(action,{check=inspect,install=installCli,auth=runAuth,open=openBrowser,
  registration=register,dir=root()}={}) {
  if(action==='check') {
    const result=check();
    if(result.state==='app_required') {
      const s=load(dir);
      if(active(s)) return publicState(s);
      if(s?.status==='app_failed') return {state:'app_failed'};
    }
    return result;
  }
  if(action==='install') {
    const before=check();
    if(before.state!=='cli_missing') return before;
    await install();
    return check();
  }
  if(action==='configure') return registration({dir,check});
  if(action==='cancel-config') {
    const s=load(dir);
    if(active(s)) {save(dir,{...s,status:'app_canceled',url:null});return {state:'app_canceled'};}
    return {state:'no_pending_configuration'};
  }
  if(action==='connect-read') {
    const current=check();
    if(current.state!=='auth_required' && current.state!=='read_scope_required') return current;
    const start=auth(['start-read']);
    const browser_opened=start.resumed?false:await open(start.authorization_url);
    return {...start,state:'auth_waiting',browser_opened};
  }
  if(action==='complete') {
    const result=auth(['complete']);
    return {...result,state:result.requested_granted?'ready':'scope_not_granted'};
  }
  if(action==='cancel-auth') {auth(['cancel']);return {state:'auth_canceled'};}
  fail('Invalid setup action.');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  try {
    if(args.length===2 && args[0]==='--app-worker' && /^[a-f0-9-]{36}$/.test(args[1])) await appWorker(args[1]);
    else if(args.length===1) console.log(JSON.stringify(await setup(args[0])));
    else fail('Invalid setup action.');
  }catch(e) {
    // No raw CLI output, local paths, application secrets or tokens in Agent context.
    console.error('Feishu setup did not complete. Retry the failed step or check the official CLI configuration.');
    process.exitCode=2;
  }
}
