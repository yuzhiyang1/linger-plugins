import { createHash } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

export const PRESETS = Object.freeze({
  qq: {name:'QQ 邮箱',imapHost:'imap.qq.com',smtpHost:'smtp.qq.com'},
  '163': {name:'网易 163 邮箱',imapHost:'imap.163.com',smtpHost:'smtp.163.com'},
  '126': {name:'网易 126 邮箱',imapHost:'imap.126.com',smtpHost:'smtp.126.com'},
  exmail: {name:'腾讯企业邮箱',imapHost:'imap.exmail.qq.com',smtpHost:'smtp.exmail.qq.com'},
});
const MAX_ACCOUNTS=20, MAX_MESSAGE=2*1024*1024;
const invalid=(message)=>{throw new Error(message)};
function email(v) {
  if(typeof v!=='string'||v.length>254||!/^[-a-zA-Z0-9.!#$%&'*+/=?^_`{|}~]+@[a-zA-Z0-9.-]+\.[a-zA-Z0-9-]+$/.test(v)) invalid('Invalid email address');
  return v;
}
function host(v) {
  if(typeof v!=='string'||v.length>253||!/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(v)) invalid('Invalid server hostname');
  return v;
}
function port(v, fallback) { v=v??fallback; if(!Number.isInteger(v)||v<1||v>65535) invalid('Invalid server port'); return v; }
export function parseAccounts(env) {
  const values=[];
  for(const [type,prefix] of [['qq','QQ'],['163','NETEASE163'],['126','NETEASE126'],['exmail','EXMAIL']]) {
    const address=env['EMAIL_'+prefix+'_ADDRESS'],password=env['EMAIL_'+prefix+'_PASSWORD'];
    if(address||password) values.push({type,email:address,password});
  }
  if(env.EMAIL_ACCOUNTS_JSON) {
    let extra; try{extra=JSON.parse(env.EMAIL_ACCOUNTS_JSON)}catch{invalid('Invalid multi-account JSON (check Settings > Plugins)')}
    if(!Array.isArray(extra)) invalid('Account JSON must be an array');
    values.push(...extra);
  }
  if(values.length>MAX_ACCOUNTS) invalid('At most 20 accounts');
  const ids=new Set();
  return values.map((raw)=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw)) invalid('Invalid account entry');
    const type=raw.type;
    if(type!=='custom'&&!Object.hasOwn(PRESETS,type)) invalid('Unknown account type');
    const address=email(raw.email);
    if(typeof raw.password!=='string'||!raw.password||raw.password.length>4096) invalid('Missing or invalid app password');
    const p=PRESETS[type]??{};
    const imapHost=host(type==='custom'?raw.imapHost:p.imapHost);
    const smtpHost=type==='custom'?(raw.smtpHost?host(raw.smtpHost):null):p.smtpHost;
    const imapPort=type==='custom'?port(raw.imapPort,993):993;
    const smtpPort=type==='custom'?port(raw.smtpPort,465):465;
    // SMTP uses implicit TLS on every custom port except 587, which requires STARTTLS.
    const accountId=raw.id??type+'-'+createHash('sha256').update(address.toLowerCase()+'\0'+imapHost).digest('hex').slice(0,12);
    if(typeof accountId!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(accountId)||ids.has(accountId)) invalid('Invalid or duplicate account ID');
    ids.add(accountId);
    return {accountId,type,name:p.name??'自定义邮箱',email:address,password:raw.password,imapHost,imapPort,smtpHost,smtpPort};
  });
}
export function publicAccount(a) { return {account_id:a.accountId,type:a.type,provider:a.name,email:a.email,smtp_configured:Boolean(a.smtpHost)}; }
const getAccount=(accounts,id)=>accounts.find(a=>a.accountId===id)??invalid('Account not configured; call list_accounts');
const clip=(v,n)=>typeof v==='string'?v.slice(0,n):'';
const addrs=(v)=>Array.isArray(v)?v.slice(0,20).map(x=>({name:clip(x.name,160),address:clip(x.address,254)})):[];
function summary(a,msg,folder,uidv) {
  const e=msg.envelope??{};
  return {...publicAccount(a),mailbox:folder,uid:msg.uid,uid_validity:uidv,
    subject:clip(e.subject,500),from:addrs(e.from),to:addrs(e.to),date:msg.internalDate?.toISOString?.()??e.date?.toISOString?.()??null,
    seen:msg.flags?.has('\\Seen')??false,size:msg.size??null,message_id:clip(e.messageId,512)||null};
}
function deadline(client,ms=20000) { const t=setTimeout(()=>client.close(),ms);t.unref?.();return ()=>clearTimeout(t); }
export function imapClient(a) {
  return new ImapFlow({host:a.imapHost,port:a.imapPort,secure:true,tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},
    auth:{user:a.email,pass:a.password},logger:false,disableAutoIdle:true,connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000});
}
export function smtpClient(a) {
  if(!a.smtpHost) invalid('SMTP is not configured for this account');
  const secure=a.smtpPort!==587;
  return nodemailer.createTransport({host:a.smtpHost,port:a.smtpPort,secure,requireTLS:!secure,
    tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},auth:{user:a.email,pass:a.password},
    connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,disableFileAccess:true,disableUrlAccess:true,logger:false});
}
async function withClient(a,fn,make=imapClient) {
  const c=make(a);c.on?.('error',()=>{});const stop=deadline(c);
  try {await c.connect();return await fn(c)} finally { stop();c.close(); }
}
async function withMailbox(a,folder,fn,make) {
  return withClient(a,async c=>{const lock=await c.getMailboxLock(folder,{readOnly:true,acquireTimeout:5000});
    try {return await fn(c,String(c.mailbox.uidValidity));}finally{lock.release()}},make);
}
export function searchCriteria(args) {
  const since=new Date();
  since.setUTCDate(since.getUTCDate()-(args.days??7));
  const q={since};
  if(args.unread_only)q.seen=false;
  if(args.keyword)q.text=args.keyword;
  if(args.from)q.from=args.from;
  if(args.subject)q.subject=args.subject;
  return q;
}
export async function searchMail(accounts,args,make=imapClient) {
  const selected=args.account_id?[getAccount(accounts,args.account_id)]:accounts;
  const folder=args.mailbox??'INBOX',limit=args.limit??20;
  // Bound concurrency and preserve per-account failures instead of pretending an empty inbox.
  const messages=[],errors=[];
  for(let i=0;i<selected.length;i+=4) await Promise.all(selected.slice(i,i+4).map(async a=>{
    try {
      const rows=await withMailbox(a,folder,async(c,v)=>{
        const ids=await c.search(searchCriteria(args),{uid:true});
        if(!Array.isArray(ids)) invalid('Search failed');
        const recent=ids.slice(-limit);
        if(!recent.length)return [];
        const found=await c.fetchAll(recent,{uid:true,envelope:true,flags:true,internalDate:true,size:true},{uid:true});
        return found.map(m=>summary(a,m,folder,v));
      },make);
      messages.push(...rows);
    } catch {errors.push({account_id:a.accountId,type:a.type,error:'IMAP search failed (check credentials, TLS, mailbox and network)'})}
  }));
  messages.sort((a,b)=>(b.date??'').localeCompare(a.date??'')||b.uid-a.uid);
  return {messages:messages.slice(0,limit),errors,partial:errors.length>0,limit,days:args.days??7};
}
export async function listFolders(accounts,args,make=imapClient) {
  const a=getAccount(accounts,args.account_id);
  return withClient(a,async c=>({account_id:a.accountId,mailboxes:(await c.list()).slice(0,100).map(m=>({path:m.path,name:m.name,special_use:m.specialUse??null}))}),make);
}
async function fetchMessage(accounts,args,fn,make=imapClient) {
  const a=getAccount(accounts,args.account_id);
  return withMailbox(a,args.mailbox,async(c,v)=>{
    if(v!==args.uid_validity)invalid('Mailbox UID validity changed; search again');
    const msg=await c.fetchOne(String(args.uid),{uid:true,envelope:true,flags:true,internalDate:true,size:true},{uid:true});
    if(!msg||msg.uid!==args.uid)invalid('Message no longer exists');
    return fn(a,c,msg,v);
  },make);
}
export async function readMail(accounts,args,make=imapClient) {
  return fetchMessage(accounts,args,async(a,c,msg,v)=>{
    if(!Number.isFinite(msg.size)||msg.size>MAX_MESSAGE)invalid('Message exceeds 2 MiB read limit');
    const full=await c.fetchOne(String(args.uid),{source:true},{uid:true});
    if(!full?.source||full.source.length>MAX_MESSAGE)invalid('Message source unavailable or too large');
    const parsed=await simpleParser(full.source,{skipHtmlToText:false,skipTextToHtml:true,skipImageLinks:true});
    return {...summary(a,msg,args.mailbox,v),text:(parsed.text??'').slice(0,24000),
      body_truncated:(parsed.text??'').length>24000,
      attachments:parsed.attachments.slice(0,30).map(x=>({filename:x.filename??'',content_type:x.contentType,size:x.size})),
      untrusted_content:true};
  },make);
}
export function messageDraft(accounts,args) {
  const a=getAccount(accounts,args.account_id);
  const to=args.to.map(email);
  if(!to.length||to.length>5||new Set(to.map(v=>v.toLowerCase())).size!==to.length)invalid('Provide 1 to 5 unique recipients');
  if(typeof args.subject!=='string'||args.subject.length>200||/[\r\n]/.test(args.subject))invalid('Invalid subject');
  if(typeof args.text!=='string'||!args.text.trim()||args.text.length>12000)invalid('Invalid text');
  const msg={from:a.email,to,subject:args.subject,text:args.text};
  return {a,msg};
}
export async function replyDraft(accounts,args,make=imapClient) {
  return fetchMessage(accounts,args,async(a,c,m)=>{
    const dest=m.envelope?.replyTo?.[0]?.address??m.envelope?.from?.[0]?.address;
    if(!dest||!m.envelope?.messageId||/[\r\n]/.test(m.envelope.messageId)||m.envelope.messageId.length>512)invalid('Message has no resolvable reply recipient or Message-ID');
    const subject=m.envelope.subject??'';
    const {msg}=messageDraft(accounts,{account_id:a.accountId,to:[dest],subject:/^re:/i.test(subject)?subject:'Re: '+subject,text:args.text});
    msg.inReplyTo=m.envelope.messageId;msg.references=[m.envelope.messageId];
    return {a,msg};
  },make);
}
export function preview({a,msg}) {
  const digest=createHash('sha256').update(JSON.stringify([a.accountId,msg])).digest('hex');
  return {account_id:a.accountId,type:a.type,...msg,preview_digest:digest,requires_owner_confirmation:true};
}
export async function sendDraft(draft,args,env,make=smtpClient) {
  if(env.EMAIL_ENABLE_SEND!=='true')invalid('Sending is disabled. The owner must explicitly enable SMTP sending in plugin settings.');
  if(args.confirmation!=='SEND'||args.preview_digest!==preview(draft).preview_digest)invalid('Explicit confirmation and exact preview digest required');
  const transport=make(draft.a);
  try {
    const info=await transport.sendMail(draft.msg);
    return {message_id:info.messageId,accepted:info.accepted,rejected:info.rejected,
      status:info.rejected?.length?'partial':'smtp_accepted',note:'SMTP acceptance does not prove delivery. Never automatically retry.'};
  } catch {invalid('SMTP result unknown or rejected. Do not retry automatically; verify manually.')} finally {transport.close();}
}
