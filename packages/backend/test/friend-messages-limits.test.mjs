// The limits for what a friend's computer may write here, and the notice about a changed main computer.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {generateKeyPairSync,randomUUID} from 'node:crypto';
const {FriendMessages}=await import('../src/accounts/friend-messages.ts'),{FriendStore}=await import('../src/accounts/friend-store.ts'),{deviceIdOf}=await import('../src/phone/protocol/encoding.ts');
const key=generateKeyPairSync('ec',{namedCurve:'P-256'}).publicKey,peer={id:deviceIdOf(key),publicKey:key.export({type:'spki',format:'der'}).toString('base64url')};
const person={publicId:'GR-AAAA-BBBB',nickname:'sara'},scope={user:'o',account:'a'};
function make(t){const store=new FriendStore(fs.mkdtempSync(path.join(os.tmpdir(),'friends-')));t.after(()=>store.close());let asked=0;
 const f=new FriendMessages({ownerId:()=>'o',scope:async()=>'a',control:()=>({request:async()=>({received:true})}),friends:async()=>[{linkId:'l',person,linkedAt:1,computers:[{publicKey:peer.publicKey,presence:'online',main:true}]}],main:async()=>{asked++;return {state:'set',here:true};},tell:async()=>{},told:async()=>{},store:()=>store});
 return {f,store,asked:()=>asked,say:(operation,input)=>f.receive(peer.id,{operation,input})};}
test('deletions of messages that are not here count like new messages; of those here they always work',async t=>{const {say,store}=make(t),first=randomUUID();
 await say('person.message.send',{messageId:first,text:'hi'});
 for(let i=0;i<59;i++)await say('person.message.delete',{messageId:randomUUID()});
 await assert.rejects(()=>say('person.message.delete',{messageId:randomUUID()}),/capacity/);
 await assert.rejects(()=>say('person.message.send',{messageId:randomUUID(),text:'x'}),/capacity/);
 assert.deepEqual(await say('person.message.delete',{messageId:first}),{received:true});assert.equal(store.messages(scope,person.publicId).messages.length,0);});
test('only the newest deleted IDs are kept per friend',t=>{const {store}=make(t);for(let i=0;i<2100;i++)store.removedByFriend(scope,person.publicId,'l','d'+i);
 assert.ok(store.receivedSince(scope,person.publicId,0)<=2002);assert.ok(store.one(scope,person.publicId,'in','d2099'));assert.equal(store.one(scope,person.publicId,'in','d0'),undefined);});
test('a friend who deletes very much never pushes out the IDs of own deleted messages',t=>{const {store}=make(t);
 store.add(scope,{id:'mine',direction:'out',person:person.publicId,name:'sara',link:'l',text:'x',state:'delivered',at:1,read:true});store.remove(scope,person.publicId,'out','mine',false);
 for(let i=0;i<2100;i++)store.removedByFriend(scope,person.publicId,'l','d'+i);
 assert.equal(store.one(scope,person.publicId,'out','mine')?.gone,1);assert.equal(store.one(scope,person.publicId,'in','d0'),undefined);});
test('the main computer is asked also when nothing waits to be sent',async t=>{const {f,asked}=make(t);f.tick();await f.settled();assert.equal(asked(),1);});
test('a changed main computer is told once, and again when telling failed',async t=>{const {f}=make(t);let told=0;const tell=async()=>{told++;};
 await f.mainSeen('one',tell);assert.equal(told,0,'the first one known is no change');
 await assert.rejects(()=>f.mainSeen('two',async()=>{throw Error('x');}));await f.mainSeen('two',tell);await f.mainSeen('two',tell);assert.equal(told,1);});
