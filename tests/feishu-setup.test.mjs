import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {VERSION,PACKAGE,installCli,installRoot,findCli,cliCandidates} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-cli.mjs';
import {inspect,setup,extractRegistrationUrl,appWorker} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-setup.mjs';
import {browserCommand} from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-browser.mjs';
const read=['im:chat:read','im:message:readonly','search:message'];
const url='https://accounts.feishu.cn/oauth/v1/device/verify?user_code=sample';
const reg='https://open.feishu.cn/page/launcher?user_code=sample';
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
 for(const action of ['check','install','connect-read','configure']){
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
 assert.equal(extractRegistrationUrl('  '+reg+'  '),reg);
 assert.equal(extractRegistrationUrl('https://evil.example/page/launcher?user_code=hi'),null);
 assert.equal(extractRegistrationUrl(url),null);
});
test('first app registration worker captures only verified registration URL and uses named non-force setup',async t=>{
 const dir=tmp(t),id='12345678-1234-1234-1234-123456789012',file=join(dir,'app-registration.json');
 writeFileSync(file,JSON.stringify({id,status:'app_starting',expiresAt:Date.now()+60000}));
 let browser;
 const child=new EventEmitter();child.stderr=new PassThrough();child.kill=()=>child.emit('close',1);
 const promise=appWorker(id,dir,{check:()=>({state:'app_required'}),discover:()=> 'mock-cli',
 launch:(exe,args,opts)=>{
   assert.equal(opts.shell,false);assert.equal(args.includes('--force-init'),false);
   assert.deepEqual(args.slice(0,7),['config','init','--new','--brand','feishu','--name','linger-feishu-12345678']);
   queueMicrotask(()=>{child.stderr.write('SECRET should not be persisted\n  '+reg+'\n');});return child;
 },open:async v=>{browser=v;return true;}});
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(browser,reg);
 let pending=JSON.parse(readFileSync(file,'utf8'));
 assert.equal(pending.status,'app_waiting');assert.equal(pending.url,reg);
 assert.ok(!JSON.stringify(pending).includes('SECRET'));
 child.emit('close',0);await promise;
 assert.equal(JSON.parse(readFileSync(file,'utf8')).status,'app_completed');
 assert.equal(JSON.parse(readFileSync(file,'utf8')).url,null);
});
