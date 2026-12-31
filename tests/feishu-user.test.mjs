import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArgs, run } from '../plugins/cli/feishu/skills/feishu-user/scripts/lark-user.mjs';

const cases = [
  ['chats', []], ['find-chat', ['产品']], ['find-user', ['张三']],
  ['history', ['ou_test']], ['history', ['oc_test','token']], ['search', ['上线']],
  ['get', ['om_test,om_second']], ['preview-send', ['ou_test','key1','hello']],
  ['send', ['oc_test','key1','hello']], ['preview-reply', ['om_test','key2','hi']],
  ['reply', ['om_test','key2','hi']],
];
for (const [action,args] of cases) {
  test(action + ' forces user identity', () => {
    const actual = buildArgs(action, args);
    assert.equal(actual.at(-1), '--as=user');
    assert.equal(actual.filter(x=>x.startsWith('--as')).length, 1);
    assert.equal(actual.includes('--dry-run'), action.startsWith('preview-'));
  });
}
test('rejects unauthorized actions and argument injection', () => {
  for (const action of ['api','bot','config','auth','event','delete']) assert.throws(()=> buildArgs(action, []));
  assert.throws(()=>buildArgs('chats',['a','--as=bot']));
  assert.throws(()=>buildArgs('send',['--as=bot','key','text']));
  assert.throws(()=>buildArgs('reply',['bad','key','text']));
  assert.throws(()=>buildArgs('send',['ou_test','key','hello','--as=bot']));
  assert.equal(buildArgs('search',['--as=bot'])[2], '--query=--as=bot');
});
test('write preview and actual differ only by dry-run; text is exact JSON', () => {
  const args=['oc_test','key_1','@./secret\n--as=bot; $(nope)'];
  const preview=buildArgs('preview-send',args);
  const actual=buildArgs('send',args);
  assert.deepEqual(preview.filter(x=>x!=='--dry-run'), actual);
  const content=actual.find(x=>x.startsWith('--content='));
  assert.equal(JSON.parse(content.slice('--content='.length)).text,args[2]);
});
test('forwards CLI status including permission and risk gate without retry or shell', () => {
  let invoked=0;
  const code=run(['history','oc_test'],{command:()=> 'mock-lark-cli',spawn:(cmd,args,opts)=>{
    invoked++; assert.equal(cmd,'mock-lark-cli');assert.equal(opts.shell,false);
    assert.equal(args.at(-1),'--as=user');return {status:10};
  }});
  assert.equal(invoked,1); assert.equal(code,10);
});
