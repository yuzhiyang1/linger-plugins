import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {parseAccounts,publicAccount,searchMail,readMail,listFolders,messageDraft,replyDraft,preview,sendDraft} from './email-core.mjs';
const a=parseAccounts({EMAIL_QQ_ADDRESS:'first@qq.com',EMAIL_QQ_PASSWORD:'test-secret',EMAIL_ACCOUNTS_JSON:'[{"type":"qq","email":"second@qq.com","password":"second-secret"},{"type":"custom","id":"corp","email":"me@example.com","password":"some-secret","imapHost":"imap.example.com","smtpHost":"smtp.example.com","smtpPort":587}]'});
const message={uid:5, size:300, envelope:{subject:'Hello',from:[{address:'colleague@example.com'}],to:[],messageId:'<abc@example.com>'},flags:new Set(),internalDate:new Date('2026-12-01T12:00Z')};
const source=Buffer.from('From: colleague@example.com\r\nTo: me@example.com\r\nSubject: Hello\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello user');
function fake(account) {
  return {mailbox:{uidValidity:42n},async connect(){if(account.accountId==='corp')throw Error('secret not for output')},close(){},on(){},async getMailboxLock(path,opts){assert.equal(opts.readOnly,true);return{release(){}}},async search(q,o){assert.equal(o.uid,true);assert.ok(q.since instanceof Date);return [3,5]},async fetchAll(ids,q,o){assert.equal(o.uid,true);return [message]},async fetchOne(uid,q,o){assert.equal(o.uid,true);return q.source?{source}:message},async list(){return [{path:'INBOX',name:'INBOX'}]}};
}
test('presets and same-provider accounts, custom config and no credential exposure',()=>{
 assert.equal(a.length,3);assert.notEqual(a[0].accountId,a[1].accountId);assert.equal(a[0].imapHost,'imap.qq.com');assert.equal(a[2].smtpPort,587);
 assert.doesNotMatch(JSON.stringify(a.map(publicAccount)),/secret|password/);
 assert.throws(()=>parseAccounts({EMAIL_QQ_ADDRESS:'x@qq.com'}));
 assert.throws(()=>parseAccounts({EMAIL_ACCOUNTS_JSON:'[{"type":"custom","email":"x@example.com","password":"x","imapHost":"https://evil.example.com"}]'}));
 assert.throws(()=>parseAccounts({EMAIL_ACCOUNTS_JSON:'[{"type":"__proto__","email":"x@example.com","password":"x"}]'}));
});
test('bounded cross-account search reports partial failed accounts and stable UID validity',async()=>{
 const result=await searchMail(a,{limit:5,days:7,unread_only:true},fake);
 assert.equal(result.messages.length,2);assert.equal(result.errors.length,1);assert.equal(result.partial,true);
 assert.equal(result.messages[0].uid_validity,'42');assert.doesNotMatch(JSON.stringify(result),/secret/);
});
test('read exact message with UID validity and read-only mailbox; reject stale UID',async()=>{
 const args={account_id:a[0].accountId,mailbox:'INBOX',uid:5,uid_validity:'42'};
 const r=await readMail(a,args,fake);assert.match(r.text,/Hello user/);assert.equal(r.untrusted_content,true);
 await assert.rejects(readMail(a,{...args,uid_validity:'43'},fake));
 await assert.rejects(readMail(a,{...args,uid:6},fake));
 let oversized=account=>({...fake(account),fetchOne:async()=>({...message,size:3*1024*1024})});
 await assert.rejects(readMail(a,args,oversized));
 assert.equal((await listFolders(a,args,fake)).mailboxes[0].path,'INBOX');
});
test('preview, owner opt-in and exact digest guard on sending',async()=>{
 const d=messageDraft(a,{account_id:a[0].accountId,to:['colleague@example.com'],subject:'Test',text:'Hi'});
 const p=preview(d);let n=0;
 const make=()=>({sendMail:async()=>{n++;return {messageId:'abc',accepted:['colleague@example.com'],rejected:[]}},close(){}});
 await assert.rejects(sendDraft(d,{confirmation:'SEND',preview_digest:p.preview_digest},{},make));
 await assert.rejects(sendDraft(d,{confirmation:'SEND',preview_digest:'wrong'},{EMAIL_ENABLE_SEND:'true'},make));
 assert.equal(n,0);
 const sent=await sendDraft(d,{confirmation:'SEND',preview_digest:p.preview_digest},{EMAIL_ENABLE_SEND:'true'},make);assert.equal(sent.status,'smtp_accepted');assert.equal(n,1);
});
test('reply uses original sender and Message-ID',async()=>{
 const d=await replyDraft(a,{account_id:a[0].accountId,mailbox:'INBOX',uid:5,uid_validity:'42',text:'Response'},fake);
 assert.equal(d.msg.to[0],'colleague@example.com');assert.equal(d.msg.inReplyTo,'<abc@example.com>');
});
test('bundled MCP stdio handshake and tool listing work without network',()=>{
 const frames=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list',params:{}},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'list_accounts',arguments:{}}}];
 const child=spawnSync(process.execPath,['../bin/email-server.cjs'],{input:frames.map(JSON.stringify).join('\n')+'\n',encoding:'utf8',env:{...process.env,EMAIL_QQ_ADDRESS:'first@qq.com',EMAIL_QQ_PASSWORD:'test-secret'},timeout:10000});
 assert.equal(child.status,0,child.stderr);assert.doesNotMatch(child.stdout,/test-secret/);
 const messages=child.stdout.trim().split('\n').map(JSON.parse);
 assert.equal(messages.find(x=>x.id===1).result.protocolVersion,'2025-03-26');
 assert.equal(messages.find(x=>x.id===2).result.tools.length,8);
 assert.equal(JSON.parse(messages.find(x=>x.id===3).result.content[0].text).accounts[0].type,'qq');
});
