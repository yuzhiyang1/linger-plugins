import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {VERSION,PACKAGE,installCli,installRoot,findCli,cliCandidates} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-cli.mjs';
import {inspect,setup} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-setup.mjs';
import {browserCommand,localSetupUrl} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-browser.mjs';
const read=['im:chat:read','im:message:readonly','search:message'];
const url='https://accounts.feishu.cn/oauth/v1/device/verify?user_code=sample';
import {bindExisting,serveExisting,existingWorker,startExisting} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-existing.mjs';
const ok=stdout=>({status:0,stdout:JSON.stringify(stdout)});
function tmp(t){const p=mkdtempSync(join(tmpdir(),'feishu-setup-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;}
function probes({config=ok({brand:'feishu',appId:'cli_test'}),auth=ok({brand:'feishu',appId:'cli_test',identity:'user',verified:true,
 identities:{user:{available:true,status:'ready',scope:read.join(' ')}}})}={}){
 return {discover:()=> 'mock-native',execute:(exe,args)=>args[0]==='--version'?{status:0}:args[0]==='config'?config:auth};
}
test('missing CLI, unconfigured app, valid account, wrong profile and failures are distinguished',()=>{
 assert.equal(inspect({discover:()=>null}).state,'cli_missing');
 assert.equal(inspect(probes({config:{status:1,stderr:JSON.stringify({error:{type:'config',subtype:'not_configured'}})}})).state,'app_required');
 assert.equal(inspect(probes()).state,'ready');
 assert.equal(inspect(probes({config:ok({brand:'lark',appId:'cli_test'})})).state,'profile_unsupported');
 assert.equal(inspect(probes({config:{status:1,stderr:'network error'}})).state,'check_failed');
 assert.equal(inspect(probes({auth:ok({brand:'feishu',appId:'cli_test',identity:'bot',verified:true,identities:{user:{available:false,status:'missing'}}})})).state,'auth_required');
 assert.equal(inspect(probes({auth:ok({brand:'feishu',appId:'cli_test',identity:'user',verified:false,identities:{user:{available:true,status:'verify_failed'}}})})).state,'verification_failed');
});
test('existing valid login and CLI never install or launch OAuth',async()=>{
 const never=()=>{throw Error('must not invoke');};
 for(const action of ['check','install','connect-read','configure-existing']){
   const deps={check:()=>({state:'ready'}),install:never,auth:never,open:never,dir:tmpdir()};
   assert.equal((await setup(action,deps)).state,'ready');
 }
});
test('auto-install delegates only pinned official package and installer; reused binary skips npm',t=>{
 const home=tmp(t),calls=[];
 const env={PATH:''};
 const native=process.platform==='win32'?'lark-cli.exe':'lark-cli';
 let stage;
 const spawn=(cmd,args,opts)=>{
   calls.push([cmd,args]);
   assert.equal(opts.shell,false);
   if(args.includes('install')){
     stage=args[args.indexOf('--prefix')+1];
     assert.ok(args.includes(PACKAGE));assert.ok(args.includes('--ignore-scripts'));
     const pkg=join(stage,'node_modules','@larksuite','cli');
     mkdirSync(join(pkg,'scripts'),{recursive:true});
     writeFileSync(join(pkg,'package.json'),JSON.stringify({name:'@larksuite/cli',version:VERSION,scripts:{postinstall:'node scripts/install.js'}}));
   }else if(args[0]?.endsWith('install.js')){
     const bin=join(stage,'node_modules','@larksuite','cli','bin');
     mkdirSync(bin,{recursive:true});writeFileSync(join(bin,native),'fake');
   }
   return {status:0,stdout:'version'};
 };
 const deps={home,env,spawn,npm:()=>['npm-native',[]],node:join(home,'node')};
 assert.deepEqual(installCli(deps),{installed:true,reused:false});
 assert.ok(existsSync(join(installRoot(home),'node_modules','@larksuite','cli','bin',native)));
 assert.equal(calls.length,3);
 assert.deepEqual(installCli(deps),{installed:true,reused:true});
 assert.equal(calls.length,4);
 assert.equal(findCli({home,env,node:join(home,'node')}),join(installRoot(home),'node_modules','@larksuite','cli','bin',native));
});
test('first read opens official URL; resumes without reopening; verify on completion',async()=>{
 let opened=0;
 const deps={check:()=>({state:'auth_required'}),auth:args=>args[0]==='complete'?{requested_granted:true,connected:true}:{authorization_url:url},
 open:async value=>{assert.equal(value,url);opened++;return true;}};
 const started=await setup('connect-read',deps);
 assert.equal(started.state,'auth_waiting');assert.equal(started.browser_opened,true);
 assert.equal(opened,1);
 const resumed=await setup('connect-read',{...deps,auth:()=>({authorization_url:url,resumed:true})});
 assert.equal(resumed.browser_opened,false);assert.equal(opened,1);
 assert.equal((await setup('complete',deps)).state,'ready');
});
test('Windows uses native browser launcher and exact approved origins',()=>{
 const [cmd,args]=browserCommand(url,'win32',{SystemRoot:'C:\\Windows'});
 assert.match(cmd,/rundll32\.exe$/i);
 assert.deepEqual(args,['url.dll,FileProtocolHandler',url]);
 assert.throws(()=>browserCommand('https://evil.example/','win32'));
 assert.throws(()=>localSetupUrl('http://evil.example:443/setup/'+'a'.repeat(64)));
 assert.throws(()=>localSetupUrl('http://127.0.0.1:8000/setup/short'));
 assert.equal(localSetupUrl('http://127.0.0.1:8000/setup/'+'a'.repeat(64)),'http://127.0.0.1:8000/setup/'+'a'.repeat(64));
});
test('existing-app config uses official stdin only, never creates app or forces init',()=>{
 const secret='secret-example',profile='linger-feishu-12345678';
 let calls=0;
 const execute=(exe,args,opts)=>{
   calls++;assert.equal(opts.shell,false);
   assert.ok(!args.includes(secret));assert.ok(!args.includes('--new'));assert.ok(!args.includes('--force-init'));
   if(args[1]==='init'){
     assert.equal(opts.input,secret+'\n');assert.deepEqual(opts.stdio,['pipe','ignore','ignore']);
     assert.deepEqual(args,['config','init','--app-id','cli_example','--app-secret-stdin','--brand','feishu','--name',profile,'--lang','zh']);
     return {status:0};
   }
   return {status:0,stdout:JSON.stringify({appId:'cli_example',brand:'feishu',profile})};
 };
 assert.equal(bindExisting('cli_example',secret,profile,{discover:()=> 'mock-cli',execute}),true);
 assert.equal(calls,2);
 assert.equal(bindExisting('cli_example','bad\nsecret',profile,{discover:()=> 'mock-cli',execute}),false);
 assert.equal(calls,2);
 assert.equal(bindExisting('cli_example',secret,profile,{discover:()=> 'mock-cli',execute:()=>({status:1})}),false);
});
test('local form checks exact host/path/origin and never echoes credentials, then redirects to official OAuth',async t=>{
 let submitted=0;
 const handle=await serveExisting({onReady:()=>{},onExpire:()=>{},open:async()=>true,
  onSubmit:async(id,secret)=>{submitted++;assert.equal(id,'cli_example');assert.equal(secret,'secret-example');return {authorization_url:url};}});
 t.after(()=>handle.close());
 const origin=new URL(handle.url).origin;
 const form=await fetch(handle.url);
 assert.equal(form.status,200);assert.equal(form.headers.get('cache-control'),'no-store');
 assert.match(await form.text(),/type="password"/);
 assert.equal((await fetch(origin+'/setup/invalid')).status,404);
 const request={method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Origin:'https://evil.example'},
    body:new URLSearchParams({app_id:'cli_example',app_secret:'secret-example'}),redirect:'manual'};
 assert.equal((await fetch(handle.url,request)).status,403);assert.equal(submitted,0);
 request.headers.Origin=origin;
 const response=await fetch(handle.url,request);
 assert.equal(response.status,303);assert.equal(response.headers.get('location'),url);
 assert.ok(!(await response.text()).includes('secret-example'));
 assert.equal(submitted,1);
 handle.close();await handle.closed;
});
test('existing application worker accepts local credentials and transitions directly to User OAuth',async t=>{
 const dir=tmp(t),id='12345678-1234-1234-1234-123456789012',file=join(dir,'existing-app.json'),profile='linger-feishu-12345678';
 writeFileSync(file,JSON.stringify({id,profile,status:'app_starting',expiresAt:Date.now()+60000}));
 let configured=false,local;
 const worker=existingWorker(id,dir,{check:()=>configured?{state:'auth_required',profile}:{state:'app_required'},
   bind:(app,secret,p)=>{assert.equal(app,'cli_example');assert.equal(secret,'example-secret');assert.equal(p,profile);configured=true;return true;},
   auth:args=>{assert.deepEqual(args,['start-read']);return {authorization_url:url,expires_in:600};},
   open:async value=>{local=value;return true;}});
 for(let i=0;i<50&&!local;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(local);
 const response=await fetch(local,{method:'POST',headers:{Origin:new URL(local).origin,'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({app_id:'cli_example',app_secret:'example-secret'}),redirect:'manual'});
 assert.equal(response.status,303);
 assert.equal(response.headers.get('location'),url);
 await worker;
 const s=readFileSync(file,'utf8');
 assert.equal(JSON.parse(s).status,'auth_waiting');
 assert.ok(!s.includes('example-secret'));
 assert.equal((await setup('check',{dir,check:()=>({state:'auth_required',profile})})).state,'auth_waiting');
});
test('old new-app setup command is removed',async()=>{
 await assert.rejects(setup('configure'),/Invalid setup action/);
 await assert.rejects(setup('--app-worker'),/Invalid setup action/);
});
test('upgrade cancels an outstanding new-app registration without creating anything',async t=>{
 const dir=tmp(t),file=join(dir,'app-registration.json');
 writeFileSync(file,JSON.stringify({id:'old',status:'app_waiting',url:'https://open.feishu.cn/page/launcher?code=x'}));
 assert.equal((await setup('check',{dir,check:()=>({state:'app_required'})})).state,'app_required');
 assert.equal(JSON.parse(readFileSync(file,'utf8')).status,'app_canceled');
 assert.equal(JSON.parse(readFileSync(file,'utf8')).url,null);
});
