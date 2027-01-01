// Local, one-time credential form. Secrets go only from the user's browser
// to the CLI's stdin. No Agent arguments, logs, files, shell, or web service.
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {findCli} from './lark-cli.mjs';
import {runAuth,verificationUrl} from './lark-auth.mjs';
import {localSetupUrl,openLocalSetupBrowser} from './lark-browser.mjs';

export const setupDir=()=>join(homedir(),'.linger','feishu-auth');
const file=dir=>join(dir,'existing-app.json');
const readJSON=path=>{try{return JSON.parse(readFileSync(path,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}};
export const existingState=dir=>readJSON(file(dir));
const active=s=>s && ['app_starting','app_waiting','app_configuring'].includes(s.status) && s.expiresAt>Date.now();
function save(dir,s) {
  const temp=join(dir,'existing-'+randomUUID()+'.tmp');
  writeFileSync(temp,JSON.stringify(s),{flag:'wx',mode:0o600});
  try{renameSync(temp,file(dir));}finally{try{unlinkSync(temp);}catch{}}
}
export function publicExisting(s) {
  const result={state:s.status};
  if(s.status==='app_waiting' && s.local_url) result.local_setup_url=localSetupUrl(s.local_url);
  if(s.status==='auth_waiting' && s.authorization_url) result.authorization_url=verificationUrl(s.authorization_url);
  if(typeof s.browser_opened==='boolean')result.browser_opened=s.browser_opened;
  return result;
}
export function cancelOldRegistration(dir) {
  const path=join(dir,'app-registration.json');
  const old=readJSON(path);
  if(old && ['app_starting','app_waiting'].includes(old.status)) {
    // v1.2 worker checks this flag before continuing. Never start a new-app flow.
    writeFileSync(path,JSON.stringify({...old,status:'app_canceled',url:null}),{mode:0o600});
  }
}
export function cancelExisting(dir) {
  const s=existingState(dir);
  if(active(s) && s.status!=='app_configuring'){save(dir,{...s,status:'app_canceled',local_url:null});return {state:'app_canceled'};}
  return {state:s?.status==='app_configuring'?'app_configuring':'no_pending_configuration'};
}
export function finishExisting(dir) {
  const s=existingState(dir);
  if(s?.status==='auth_waiting')save(dir,{...s,status:'app_completed',authorization_url:null,local_url:null});
}
function isRetry(state,current) {
  return state?.status==='app_config_failed' && state.profile && current.profile===state.profile && current.state!=='ready';
}
export function checkExistingState(dir,current) {
  const s=existingState(dir);
  if(current.state==='ready')return current;
  if(active(s))return publicExisting(s);
  if(s?.status==='auth_waiting' && s.expiresAt>Date.now() &&
    ['auth_required','read_scope_required'].includes(current.state) && current.profile===s.profile) return publicExisting(s);
  if(isRetry(s,current))return {state:'app_config_failed'};
  return current;
}
export async function startExisting({dir=setupDir(),check,workerScript,launch=spawn,wait=ms=>new Promise(r=>setTimeout(r,ms))}) {
  const before=check();
  if(before.state==='ready')return before;
  mkdirSync(dir,{recursive:true,mode:0o700});
  cancelOldRegistration(dir);
  const old=existingState(dir);
  if(active(old))return publicExisting(old);
  if(before.state!=='app_required' && !isRetry(old,before))return before;
  const id=randomUUID(), profile=isRetry(old,before)?old.profile:'linger-feishu-'+id.slice(0,8);
  const s={id,profile,status:'app_starting',expiresAt:Date.now()+5*60000};
  if(old){try{unlinkSync(file(dir));}catch(e){if(e.code!=='ENOENT')throw e;}}
  try{writeFileSync(file(dir),JSON.stringify(s),{flag:'wx',mode:0o600});}
  catch{return {state:'app_starting'};}
  try{
    const child=launch(process.execPath,[workerScript,'--existing-worker',id],{shell:false,detached:true,windowsHide:true,stdio:'ignore'});
    child.once('error',()=>{const current=existingState(dir);if(current?.id===id && active(current))save(dir,{...current,status:'app_config_failed'});});
    child.unref();
  }catch{save(dir,{...s,status:'app_config_failed'});}
  for(let i=0;i<40;i++){
    await wait(250);
    const current=existingState(dir);
    if(current?.id!==id)return {state:'app_config_failed'};
    if(current.status!=='app_starting')return publicExisting(current);
  }
  return {state:'app_starting'};
}
export function bindExisting(appId,secret,profile,{discover=findCli,execute=spawnSync}={}) {
  if(typeof appId!=='string'||!/^cli_[A-Za-z0-9_-]{1,128}$/.test(appId)||
    typeof secret!=='string'||!secret||secret.length>1024||/[\x00-\x1f\x7f]/.test(secret)||
    !/^linger-feishu-[a-f0-9]{8}$/.test(profile))return false;
  const exe=discover();
  if(!exe)return false;
  const result=execute(exe,['config','init','--app-id',appId,'--app-secret-stdin','--brand','feishu','--name',profile,'--lang','zh'],
    {shell:false,windowsHide:true,input:secret+'\n',stdio:['pipe','ignore','ignore'],timeout:45000});
  if(result.status!==0||result.error||result.signal)return false;
  // Verify that the CLI actually selected the requested app, not another profile.
  const cfg=execute(exe,['config','show'],{shell:false,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:15000,maxBuffer:65536});
  try{const data=JSON.parse(cfg.stdout);return cfg.status===0&&data.brand==='feishu'&&data.appId===appId&&data.profile===profile;}
  catch{return false;}
}
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Pragma':'no-cache','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.feishu.cn https://open.feishu.cn; frame-ancestors 'none'; base-uri 'none'",
 'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'};
function page(res,status,message,form=false){
  res.writeHead(status,headers);
  res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>飞书应用连接 · Linger</title>'+
  '<style>body{font:16px system-ui,sans-serif;background:#f6f7fa;color:#17233a;margin:0;padding:24px}main{max-width:480px;margin:9vh auto;background:white;padding:32px;border:1px solid #e0e4ea;border-radius:16px}h1{font-size:24px}p{line-height:1.55;color:#526174}label{display:block;font-weight:600;margin:18px 0 6px}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #b9c3d3;border-radius:8px;font:inherit}button{margin-top:24px;width:100%;background:#2863da;color:#fff;padding:13px;border:0;border-radius:8px;font:inherit;font-weight:600}small{display:block;margin-top:18px;color:#526174}</style><main><h1>连接已有飞书应用</h1><p>'+message+'</p>'+
  (form?'<form method="post" autocomplete="off"><label for="app">App ID</label><input id="app" name="app_id" required maxlength="132" pattern="cli_[A-Za-z0-9_\\-]+"><label for="secret">App Secret</label><input id="secret" name="app_secret" type="password" required maxlength="1024" autocomplete="off"><p>使用您已有的企业应用，仅申请读取聊天、历史消息及消息搜索的 User 权限。不会新建应用或使用机器人身份。</p><button type="submit">配置应用并授权</button></form><small>此页面只在本机运行，密钥仅通过 stdin 提交给官方 CLI，不进入 Agent 聊天。</small>':'')+'</main></html>');
}
async function body(req){
  let bytes=0,parts=[];
  for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw Error('Oversized form');parts.push(chunk);}
  return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
}
export async function serveExisting({onReady,onSubmit,onExpire,open=openLocalSetupBrowser,ttl=240000}){
  const token=randomBytes(32).toString('hex'),path='/setup/'+token;
  let origin,used=false;
  const server=createServer(async(req,res)=>{
    try{
      if(req.headers.host!==new URL(origin).host||req.url!==path){page(res,404,'此连接页面不存在。');return;}
      if(req.method==='GET'&&!used){page(res,200,'请从飞书开放平台中复制现有企业应用的凭证。',true);return;}
      if(req.method!=='POST'||used||req.headers.origin!==origin||
        !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')){
        page(res,403,'请求无效，请返回 Linger 重新开始。');return;
      }
      const form=await body(req);
      if(used||form.getAll('app_id').length!==1||form.getAll('app_secret').length!==1){page(res,400,'数据无效。');return;}
      used=true;
      const result=await onSubmit(form.get('app_id'),form.get('app_secret'));
      if(result.authorization_url){
        const url=verificationUrl(result.authorization_url);
        res.writeHead(303,{...headers,Location:url});res.end();
      }else page(res,200,result.state==='ready'?'已连接，请返回 Linger。':result.state==='app_configured'?'应用配置完成，请返回 Linger 继续授权。':'未能验证应用配置。请返回 Linger 重新连接。');
      server.close();
    }catch{if(!res.headersSent)page(res,400,'配置没有完成，请返回 Linger 重新连接。');else res.end();if(used)server.close();}
  });
  server.requestTimeout=30000;server.headersTimeout=10000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  origin='http://127.0.0.1:'+server.address().port;
  const url=localSetupUrl(origin+path);
  onReady(url,false);
  const timer=setTimeout(()=>{if(!used)onExpire();server.close();server.closeAllConnections();},ttl);
  const closed=new Promise(resolve=>server.once('close',()=>{clearTimeout(timer);resolve();}));
  const opened=await open(url).catch(()=>false);if(!used)onReady(url,opened);
  return {url,closed,close:()=>{server.close();server.closeAllConnections();}};
}
export async function existingWorker(id,dir=setupDir(),{check,bind=bindExisting,auth=runAuth,open=openLocalSetupBrowser}){
  const initial=existingState(dir);
  if(initial?.id!==id||!active(initial))return;
  const set=patch=>{const s=existingState(dir);if(s?.id!==id||!active(s))return false;save(dir,{...s,...patch});return true;};
  let handle;
  try{
    handle=await serveExisting({open,
      onReady:(url,browser_opened)=>set({status:'app_waiting',local_url:url,browser_opened}),
      onExpire:()=>set({status:'app_expired',local_url:null}),
      onSubmit:async(appId,secret)=>{
        try {
        const cur=existingState(dir);
        if(cur?.id!==id||!active(cur))return {state:'app_canceled'};
        const before=check();
        if(before.state!=='app_required' && (before.profile!==initial.profile || before.state==='ready')){set({status:'app_config_failed',local_url:null});return {state:'app_config_failed'};}
        if(!set({status:'app_configuring',local_url:null}))return {state:'app_canceled'};
        if(!bind(appId,secret,initial.profile)){set({status:'app_config_failed'});return {state:'app_config_failed'};}
        const after=check();
        if(after.state==='ready'){set({status:'app_completed'});return {state:'ready'};}
        if(!['auth_required','read_scope_required'].includes(after.state)){
          set({status:'app_completed'});return {state:'app_configured'};
        }
        try{
          const start=auth(['start-read']);
          const url=verificationUrl(start.authorization_url);
          set({status:'auth_waiting',authorization_url:url,expiresAt:Date.now()+start.expires_in*1000});
          return {state:'auth_waiting',authorization_url:url};
        }catch{set({status:'app_completed'});return {state:'app_configured'};}
        } catch {set({status:'app_config_failed',local_url:null});return {state:'app_config_failed'};}
      }});
    const interval=setInterval(()=>{const cur=existingState(dir);if(cur?.id!==id||cur.status==='app_canceled')handle.close();},500);
    try{await handle.closed;}finally{clearInterval(interval);}
  }catch{set({status:'app_config_failed',local_url:null});}
}
