import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
const path=fileURLToPath(new URL('../plugins/mcp/email/bin/email-mcp'+(process.platform==='win32'?'.cmd':''),import.meta.url));
test('packaged launcher speaks MCP using the test platform',()=>{
 const frames=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'smoke',version:'1'}}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list',params:{}},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'list_accounts',arguments:{}}}];
 const opts={input:frames.map(JSON.stringify).join('\n')+'\n',encoding:'utf8',timeout:15000,env:{...process.env,EMAIL_QQ_ADDRESS:'fake@qq.com',EMAIL_QQ_PASSWORD:'never-show-test-password',EMAIL_ACCOUNTS_JSON:'',EMAIL_NETEASE163_ADDRESS:'',EMAIL_NETEASE163_PASSWORD:'',EMAIL_NETEASE126_ADDRESS:'',EMAIL_NETEASE126_PASSWORD:'',EMAIL_EXMAIL_ADDRESS:'',EMAIL_EXMAIL_PASSWORD:''}};
 // Only a fixed trusted path is passed to the shell on Windows, never any mail or credential.
 const p=process.platform==='win32'?spawnSync('"'+path+'"',[],{...opts,shell:true}):spawnSync(path,[],opts);
 assert.equal(p.status,0,p.stderr);assert.doesNotMatch(p.stdout,/never-show-test-password/);
 const messages=p.stdout.trim().split('\n').map(JSON.parse);
 assert.equal(messages.find(x=>x.id===1).result.protocolVersion,'2025-03-26');
 assert.equal(messages.find(x=>x.id===2).result.tools.length,8);
 assert.equal(JSON.parse(messages.find(x=>x.id===3).result.content[0].text).accounts[0].type,'qq');
});
test('Obsidian declares Windows and retains the original requirement',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../plugins/cli/obsidian/manifest.json',import.meta.url),'utf8'));
 assert.ok(manifest.platforms.includes('windows'));assert.ok(manifest.platforms.includes('macos'));
 assert.ok(manifest.requirements.includes('obsidian'));
 const skill=readFileSync(new URL('../plugins/cli/obsidian/skills/obsidian-cli/SKILL.md',import.meta.url),'utf8');
 assert.match(skill,/Obsidian\.com/);assert.match(skill,/PowerShell/);
});
