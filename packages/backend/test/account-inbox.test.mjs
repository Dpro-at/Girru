// The Inbox between two computers, without network: two sides that hand each other their requests directly.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {generateKeyPairSync,randomUUID} from 'node:crypto';
const {InboxMessages}=await import('../src/accounts/inbox-messages.ts'),{FriendStore}=await import('../src/accounts/friend-store.ts'),{deviceIdOf}=await import('../src/phone/protocol/encoding.ts');
const newKey=()=>{const key=generateKeyPairSync('ec',{namedCurve:'P-256'}).publicKey;return {peer:deviceIdOf(key),publicKey:key.export({type:'spki',format:'der'}).toString('base64url')};};
const folders=[];test.after(()=>{for(const f of folders)fs.rmSync(f,{recursive:true,force:true});});

/** One side: its key, its agents, and switches for what the account says about the other side. */
function side(t,name,publicId){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'inbox-'));folders.push(folder);
 const store=new FriendStore(folder);t.after(()=>store.close());
 const me={name,publicId,...newKey(),deviceId:randomUUID(),folder,store,agents:[{agentId:'agent_'+name,name:name+' helper'}],online:true,approved:true,friend:true,linkId:'link-1',main:true,signedIn:true,told:[],sent:[],other:null,mode:'device'};
 const channel={async request(peer,operation,input){const o=me.other;me.sent.push({peer,operation,input});
  if(!o.signedIn||peer!==o.peer)throw Error('computer_owner_host_unavailable');
  const wire=JSON.parse(JSON.stringify(input));
  try{return operation.startsWith('person.')?await o.inbox.receiveFriend(me.peer,{operation,input:wire}):await o.inbox.receiveDevice({deviceId:me.deviceId,label:me.name,publicKey:me.publicKey},{operation,input:wire});}
  catch(error){me.refusal=error.message;throw Error('computer_owner_request_refused');}}};
 me.chat={chats:async()=>({chats:[],unread:0}),messages:async()=>({messages:[],more:null}),send:async(linkId,text)=>({personal:[linkId,text]}),remove:async()=>({deleted:true}),cancel:async()=>({cancelled:true,mayHaveArrived:false}),clear:async()=>({cleared:true})};
 me.inbox=new InboxMessages({ownerId:()=>'owner',scope:async()=>'account',control:()=>me.signedIn?channel:null,
  friends:async()=>me.signedIn&&me.friend?[{linkId:me.linkId,person:{publicId:me.other.publicId,nickname:me.other.name},computers:[{publicKey:me.other.publicKey,presence:me.other.online?'online':'unknown',main:true}]}]:[],
  main:async()=>({state:'set',here:me.main}),
  device:async id=>{if(!me.signedIn)throw Error('account_sign_in_required');const o=me.other;return me.approved&&id===o.deviceId?{deviceId:o.deviceId,label:o.name,publicKey:o.publicKey,online:o.online}:null;},
  agents:async()=>me.agents,chat:()=>me.chat,store:()=>store,
  system:async()=>({messages:[{id:'n1',direction:'in',text:'Update ready',state:'received',at:1}],more:null}),
  tell:async(threadId,who)=>me.told.push(who),told:async()=>{}});
 me.act=(action,more={})=>me.inbox.act({action,...more},me.signedIn);
 me.texts=async threadId=>(await me.act('inbox-messages',{threadId})).messages.map(m=>[m.direction,m.text,m.state]);
 me.mine=async()=>(await me.act('inbox')).threads.filter(x=>x.kind!=='system');
 return me;
}
function pair(t){const a=side(t,'mac','GR-AAAA-BBBB'),b=side(t,'sara','GR-CCCC-DDDD');a.other=b;b.other=a;return [a,b];}
const settle=async(...sides)=>{for(const s of sides){s.inbox.deliver();await s.inbox.settled();}};
const toDevice=async(a,more={})=>(await a.act('inbox-open',{deviceId:a.other.deviceId,...more})).thread;
const toFriend=async(a,more={})=>(await a.act('inbox-open',{linkId:a.linkId,...more})).thread;

test('own computers write both ways in one thread, in order, and a notice never has the text',async t=>{const [a,b]=pair(t),thread=await toDevice(a);
 assert.equal(thread.kind,'device');assert.equal(thread.as,null);
 for(const text of ['one violet-77','two'])await a.act('inbox-send',{threadId:thread.id,text});await settle(a);
 const [there]=await b.mine();assert.equal(there.kind,'device');assert.equal(there.unread,2);assert.equal(there.peer.deviceId,a.deviceId);
 assert.deepEqual(await b.texts(there.id),[['in','one violet-77','received'],['in','two','received']]);
 await b.act('inbox-send',{threadId:there.id,text:'back'});await settle(b);
 assert.deepEqual((await a.texts(thread.id)).at(-1),['in','back','received']);assert.equal((await a.mine()).length,1);
 assert.ok(b.told.length&&!JSON.stringify(b.told).includes('violet'));
 await b.act('inbox-messages',{threadId:there.id,looking:true});assert.equal((await b.act('inbox')).unread,0);
 assert.ok(!fs.readFileSync(path.join(b.folder,'messages.db')).includes('violet-77'),'encrypted in the file');
 assert.deepEqual(b.store.chats({user:'owner',account:'account'}),[],'not among the personal chats');});

test('an offline computer: it waits here, can be cancelled, and arrives later',async t=>{const [a,b]=pair(t),thread=await toDevice(a);b.online=false;
 const first=(await a.act('inbox-send',{threadId:thread.id,text:'never mind'})).message;await a.act('inbox-send',{threadId:thread.id,text:'keep'});await settle(a);
 assert.equal(a.sent.length,0);assert.equal((await a.act('inbox-messages',{threadId:thread.id})).messages[0].held,'offline');
 assert.deepEqual(await a.act('inbox-cancel',{threadId:thread.id,messageId:first.id}),{cancelled:true,mayHaveArrived:false});
 b.online=true;await settle(a);
 assert.deepEqual(await b.texts((await b.mine())[0].id),[['in','keep','received']]);
 const sent=(await a.act('inbox-messages',{threadId:thread.id})).messages[0];assert.equal(sent.state,'delivered');
 await assert.rejects(a.act('inbox-cancel',{threadId:thread.id,messageId:sent.id}),/not_waiting/);});

test('cancelled after a try: the other copy is asked to go, and a late one stays away',async t=>{const [a,b]=pair(t),thread=await toDevice(a);b.signedIn=false;
 const m=(await a.act('inbox-send',{threadId:thread.id,text:'maybe'})).message;await settle(a);const tried=a.sent[0];assert.equal(tried.operation,'inbox.send');
 assert.equal((await a.act('inbox-cancel',{threadId:thread.id,messageId:m.id})).mayHaveArrived,true);
 b.signedIn=true;await settle(a);assert.equal(a.sent.at(-1).operation,'inbox.delete');
 await b.inbox.receiveDevice({deviceId:a.deviceId,label:a.name,publicKey:a.publicKey},{operation:'inbox.send',input:tried.input});
 assert.equal((await b.mine()).length,0);});

test('never another way: a removed computer, or the same one with a new key, gets nothing',async t=>{for(const change of [(a)=>{a.approved=false;},(a,b)=>{Object.assign(b,newKey());}]){const [a,b]=pair(t),thread=await toDevice(a);b.online=false;
 await a.act('inbox-send',{threadId:thread.id,text:'for that one only'});await settle(a);change(a,b);b.online=true;await settle(a);
 assert.equal(a.sent.length,0);assert.equal((await a.texts(thread.id))[0][2],'failed');
 await assert.rejects(a.act('inbox-send',{threadId:thread.id,text:'again'}),/computer_unavailable/);}});

test('signed out nothing leaves and nothing fails; reading still works, writing does not',async t=>{const [a,b]=pair(t),thread=await toDevice(a);b.online=false;
 await a.act('inbox-send',{threadId:thread.id,text:'later'});await settle(a);a.signedIn=false;b.online=true;await settle(a);
 assert.equal(a.sent.length,0);assert.deepEqual(await a.texts(thread.id),[['out','later','waiting']]);
 await assert.rejects(a.act('inbox-send',{threadId:thread.id,text:'x'}),/sign_in_required/);
 a.signedIn=true;await settle(a);assert.equal((await a.texts(thread.id))[0][2],'delivered');});

test('agents of an own computer: a separate thread, and the reply comes from that agent',async t=>{const [a,b]=pair(t);
 assert.deepEqual(await a.act('inbox-agents',{deviceId:b.deviceId}).then(r=>[r.live,r.agents]),[true,[{agentId:'agent_sara',name:'sara helper'}]]);
 const plain=await toDevice(a),thread=await toDevice(a,{agentId:'agent_sara'});assert.equal(thread.kind,'device-agent');assert.notEqual(thread.id,plain.id);
 await a.act('inbox-send',{threadId:thread.id,text:'to the agent'});await settle(a);
 const [there]=await b.mine();assert.equal(there.kind,'device');assert.deepEqual(there.as,{agentId:'agent_sara',name:'sara helper'});
 await b.act('inbox-send',{threadId:there.id,text:'as the agent'});await settle(b);
 assert.deepEqual((await a.texts(thread.id)).map(x=>x[1]),['to the agent','as the agent']);assert.deepEqual(await a.texts(plain.id),[]);
 b.agents=[];await a.act('inbox-send',{threadId:thread.id,text:'gone?'});await settle(a);assert.equal((await a.texts(thread.id)).at(-1)[2],'failed');
 await assert.rejects(toDevice(a,{asAgentId:'agent_other'}),/agent_unavailable/);});

test('a friend sees and reaches only agents shared with them, and only as long as they are',async t=>{const [a,b]=pair(t);
 assert.deepEqual((await a.act('inbox-agents',{linkId:a.linkId})).agents,[]);
 await assert.rejects(toFriend(a,{agentId:'agent_sara'}),/agent_unavailable/);await assert.rejects(toFriend(a,{asAgentId:'agent_mac'}),/not_shared/);
 await assert.rejects(b.act('inbox-share-agent',{linkId:b.linkId,agentId:'agent_sara',shared:true}),/input_invalid/,'needs a confirmation');
 assert.equal((await b.act('inbox-share-agent',{linkId:b.linkId,agentId:'agent_sara',shared:true,confirmed:true})).agents[0].shared,true);
 const thread=await toFriend(a,{agentId:'agent_sara'});assert.equal(thread.kind,'friend-agent');assert.equal(thread.peer.publicId,b.publicId);
 await a.act('inbox-send',{threadId:thread.id,text:'hello agent'});await settle(a);assert.equal(a.sent.at(-1).operation,'person.inbox.send');
 assert.equal((await b.mine())[0].as.agentId,'agent_sara');
 await b.act('inbox-share-agent',{linkId:b.linkId,agentId:'agent_sara',shared:false,confirmed:true});
 await a.act('inbox-send',{threadId:thread.id,text:'still?'});await settle(a);assert.equal((await a.texts(thread.id)).at(-1)[2],'failed');
 assert.equal((await b.texts((await b.mine())[0].id)).length,1);});

test('writing as an own agent is shown under its owner; the name cannot hide letters',async t=>{const [a,b]=pair(t);a.agents=[{agentId:'agent_mac',name:'Girru\u202e\n official'}];
 await a.act('inbox-share-agent',{linkId:a.linkId,agentId:'agent_mac',shared:true,confirmed:true});
 const thread=await toFriend(a,{asAgentId:'agent_mac'});assert.equal(thread.kind,'friend');await a.act('inbox-send',{threadId:thread.id,text:'hi'});await settle(a);
 const [there]=await b.mine();assert.equal(there.kind,'friend-agent');assert.deepEqual(there.peer,{type:'friend',publicId:a.publicId,name:'mac',agent:{agentId:'agent_mac',name:'Girru official'}});assert.equal(b.told[0],'Girru official (mac)');});

test('a removed friend: nothing more is sent, and the shared agents are forgotten',async t=>{const [a,b]=pair(t);
 for(const s of [a,b])await s.act('inbox-share-agent',{linkId:s.linkId,agentId:s.agents[0].agentId,shared:true,confirmed:true});
 const thread=await toFriend(a,{agentId:'agent_sara'});b.online=false;await a.act('inbox-send',{threadId:thread.id,text:'late'});await settle(a);
 a.friend=false;b.online=true;const before=a.sent.length;await settle(a);assert.equal(a.sent.length,before);assert.equal((await a.texts(thread.id))[0][2],'failed');
 a.friend=true;assert.equal((await a.act('inbox-shared',{linkId:a.linkId})).agents[0].shared,false);});

test('what waited under an earlier friendship is not sent under a new one',async t=>{const [a,b]=pair(t);
 await b.act('inbox-share-agent',{linkId:b.linkId,agentId:'agent_sara',shared:true,confirmed:true});const thread=await toFriend(a,{agentId:'agent_sara'});
 b.online=false;await a.act('inbox-send',{threadId:thread.id,text:'old'});await settle(a);const before=a.sent.length;
 a.linkId='link-2';b.online=true;await settle(a);assert.equal(a.sent.length,before);assert.equal((await a.texts(thread.id))[0][2],'failed');});

test('wrong requests are refused: strangers, a personal message on this way, extra fields, another main computer',async t=>{const [a,b]=pair(t);
 const say=(input,peer=a.peer)=>b.inbox.receiveFriend(peer,{operation:'person.inbox.send',input}),from={agentId:'agent_mac',name:'x'},ok=()=>({messageId:randomUUID(),text:'x',from,to:null});
 await assert.rejects(say(ok(),newKey().peer),/people_unavailable/);await assert.rejects(say({...ok(),from:null}),/input_invalid/);
 await assert.rejects(say({...ok(),owner:'sara'}),/input_invalid/);await assert.rejects(say({...ok(),from:{...from,owner:'sara'}}),/input_invalid/);
 b.main=false;await assert.rejects(say(ok()),/not_main/);b.main=true;assert.deepEqual(await b.mine(),[]);});

test('the limit counts over all agents a friend claims, and the same message twice is one',async t=>{const [a,b]=pair(t),say=(n,id=randomUUID())=>b.inbox.receiveFriend(a.peer,{operation:'person.inbox.send',input:{messageId:id,text:'x',from:{agentId:'agent_'+n,name:'x'},to:null}});
 const id=randomUUID();await say(0,id);assert.deepEqual(await say(0,id),{received:true});assert.equal((await b.act('inbox')).unread,1);
 for(let i=1;i<50;i++)await say(i);await assert.rejects(say(50),/capacity/,'too many threads');
 for(let i=0;i<10;i++)await say(0);await assert.rejects(say(0),/capacity/,'too many in a minute');});

test('the system thread is read-only, and the personal chat keeps its own way',async t=>{const [a]=pair(t),list=await a.act('inbox');
 assert.deepEqual(list.threads.map(x=>[x.id,x.readOnly]),[['system',true]]);assert.equal((await a.act('inbox-messages',{threadId:'system'})).messages[0].text,'Update ready');
 for(const [action,more] of [['inbox-send',{text:'x'}],['inbox-clear',{confirmed:true}],['inbox-delete',{messageId:randomUUID(),mine:true,both:false}],['inbox-cancel',{messageId:randomUUID()}]])await assert.rejects(a.act(action,{threadId:'system',...more}),/read_only/);
 const personal=await toFriend(a);assert.equal(personal.id,'friend:'+a.other.publicId);
 assert.deepEqual(await a.act('inbox-send',{threadId:personal.id,text:'hi'}),{personal:['link-1','hi']});});

test('delete for both takes the other copy away; a computer with an older Girru keeps the message waiting',async t=>{const [a,b]=pair(t),thread=await toDevice(a);
 const m=(await a.act('inbox-send',{threadId:thread.id,text:'oops'})).message;await settle(a);assert.equal((await b.mine()).length,1);
 await a.act('inbox-delete',{threadId:thread.id,messageId:m.id,mine:true,both:true});await settle(a);assert.equal((await b.mine()).length,0);
 b.inbox.receiveDevice=async()=>{throw Error('account_peer_operation_refused');};await a.act('inbox-send',{threadId:thread.id,text:'hello?'});await settle(a);
 const [waits]=(await a.act('inbox-messages',{threadId:thread.id})).messages;assert.equal(waits.state,'waiting');assert.equal(waits.held,'refused');});
