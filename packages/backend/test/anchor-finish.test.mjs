import test from 'node:test';
import assert from 'node:assert/strict';
import {witnessOrFinish} from '../src/devices/desktop-custody.ts';

const h=c=>c.repeat(64);
function world({local,pending,server}){const calls=[];const channel={async request(op,input){calls.push(op);if(op==='anchor-read')return local;if(op==='anchor-pending-read')return pending;if(op==='anchor-advance'){assert.deepEqual(input.expected,local);local=input.next;return {advanced:true};}throw Error('unexpected '+op);}};
  const witness=async a=>{if(JSON.stringify(a)===JSON.stringify(server))return;if(a.sequence<server.sequence)throw Error('computer_device_restore_unknown');server=a;};
  return {channel,witness,calls,get local(){return local;}};}

test('a computer closed after the account moved on finishes its noted step instead of being locked out',async()=>{const old={generation:1,sequence:4,membershipHash:h('a')},next={generation:1,sequence:5,membershipHash:h('a')};
  const w=world({local:old,pending:{expected:old,next},server:next});await witnessOrFinish(w.channel,'p',w.witness);assert.deepEqual(w.local,next);});

test('without a matching noted step an older local anchor still means a restored copy',async()=>{const old={generation:1,sequence:4,membershipHash:h('a')},next={generation:1,sequence:5,membershipHash:h('a')},other={generation:1,sequence:6,membershipHash:h('a')};
  await assert.rejects(witnessOrFinish(world({local:old,pending:null,server:next}).channel,'p',world({local:old,pending:null,server:next}).witness),/restore_unknown/);
  const w=world({local:old,pending:{expected:old,next},server:other});await assert.rejects(witnessOrFinish(w.channel,'p',w.witness),/restore_unknown/);assert.deepEqual(w.local,old,'not moved');});
