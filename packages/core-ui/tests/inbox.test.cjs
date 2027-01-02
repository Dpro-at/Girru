require('./load.cjs');const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const C=require('../src/inbox-client.ts'),T=require('../src/InboxThread.tsx'),{InboxSection}=require('../src/InboxSection.tsx'),html=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
const quiet={request:()=>new Promise(()=>{})};
const last=(text,direction='in')=>({text,direction,state:direction==='in'?'received':'delivered',at:Date.now()});
const atlas={agentId:'a1',name:'Atlas'},nova={agentId:'a2',name:'Nova'};
const thread=(id,kind,peer,more={})=>({id,kind,peer,as:null,readOnly:false,last:null,unread:0,...more});
const sara=thread('friend:GR-AAAA-BBBB','friend',{type:'friend',publicId:'GR-AAAA-BBBB',name:'Sara',agent:null});
const hers=thread('t2','friend-agent',{type:'friend',publicId:'GR-AAAA-BBBB',name:'Sara',agent:atlas});
const studio=thread('t3','device',{type:'device',deviceId:'d1',name:'Studio Mac',agent:null});
const onStudio=thread('t4','device-agent',{type:'device',deviceId:'d1',name:'Studio Mac',agent:nova});
const system=thread('system','system',{type:'system'},{readOnly:true});
const set={state:'set',here:true};
const pane=(t,more={})=>html(T.InboxThreadPane,{client:quiet,active:true,thread:t,presence:null,block:null,mainName:'Studio',draft:'',notice:'',onDraft(){},onNotice(){},onChanged(){},onBack(){},onOpenComputers(){},...more});

test('the bridge lets exactly the Inbox fields through',async()=>{const {allowedComputer}=await import('../src/computer-contract.js'),p='/api/computers/account/people';
 for(const body of [{action:'inbox'},{action:'inbox-messages',threadId:'t',looking:true},{action:'inbox-messages',threadId:'t',before:3},{action:'inbox-agents',linkId:'l'},{action:'inbox-open',deviceId:'d',agentId:'a',asAgentId:'b'},{action:'inbox-send',threadId:'t',text:'hi'},{action:'inbox-cancel',threadId:'t',messageId:'m'}])assert.equal(allowedComputer('POST',p,body),true,body.action);
 assert.equal(allowedComputer('POST',p,{action:'inbox-send',threadId:'t',text:'hi',as:'x'}),false);});

test('the adapter sends each call as the service expects it',async()=>{const sent=[],client={request:async r=>{sent.push(r.body);return {status:200,body:{}};}};
 await C.inboxApi.list(client);await C.inboxApi.page(client,'t',{looking:true});await C.inboxApi.page(client,'t',{before:5});await C.inboxApi.agents(client,{linkId:'l'});await C.inboxApi.open(client,{deviceId:'d',agentId:'a'});await C.inboxApi.send(client,'t','hi');await C.inboxApi.cancel(client,'t','m');
 assert.deepEqual(sent,[{action:'inbox'},{action:'inbox-messages',threadId:'t',looking:true},{action:'inbox-messages',threadId:'t',before:5},{action:'inbox-agents',linkId:'l'},{action:'inbox-open',deviceId:'d',agentId:'a'},{action:'inbox-send',threadId:'t',text:'hi'},{action:'inbox-cancel',threadId:'t',messageId:'m'}]);
 await assert.rejects(C.inboxApi.send({request:async()=>({status:409,body:{code:'account_inbox_read_only'}})},'system','x'),/account_inbox_read_only/);});

test('every kind says who it is, and an agent is never shown without its owner',()=>{
 assert.deepEqual([sara,hers,studio,onStudio,system].map(t=>[C.threadName(t),C.threadRole(t)]),[['Sara','Friend'],['Atlas','Sara’s agent'],['Studio Mac','Your computer'],['Nova','Agent on Studio Mac'],['Girru','System notice · Read only']]);
 assert.equal(C.threadRole({...sara,as:nova}),'Friend · you write as Nova');});

test('search finds the name, the owner and the text; an opened thread without messages is in the list once',()=>{
 assert.ok(C.threadMatches(hers,'atl')&&C.threadMatches(hers,'SARA')&&C.threadMatches({...studio,last:last('the poster')},'poster'));assert.ok(!C.threadMatches(studio,'atlas'));
 assert.deepEqual(C.withOpened([sara],studio).map(t=>t.id),['t3',sara.id]);assert.equal(C.withOpened([studio],studio).length,1);assert.deepEqual(C.withOpened([sara],null),[sara]);});

test('a message notice opens its own thread in the Inbox',()=>{const hash='a'.repeat(40);
 assert.equal(C.noticeThread('orbit',hash),hash);assert.equal(C.noticeThread('orbit','GR-AAAA-BBBB'),sara.id);assert.equal(C.noticeThread('inbox','system'),'system');assert.equal(C.noticeThread('orbit','something'),null);});

test('writing is blocked for a reason, and what is not known yet is no reason to say it ended',()=>{const o={signedIn:true,main:set,linked:true,listed:true},b=(t,more)=>C.inboxBlock(t,{...o,...more});
 assert.equal(b(system),'read-only');assert.equal(b(sara),null);assert.equal(b(sara,{signedIn:null}),'reading');assert.equal(b(sara,{signedIn:false}),'signed-out');assert.equal(b(sara,{linked:false}),'ended');assert.equal(b(sara,{linked:null}),'reading','nothing is sent before the friend is known');assert.equal(b(sara,{linked:null,signedIn:false}),'signed-out');
 assert.equal(b(hers,{main:{state:'set',here:false}}),'elsewhere');assert.equal(b(studio,{main:null}),null,'own computers need no main computer');assert.equal(b(studio,{listed:false}),'gone');assert.equal(b(studio,{listed:null}),'reading');assert.equal(b(onStudio,{listed:null,signedIn:false}),'signed-out');});

test('a row shows unread, time, preview and presence, also to a screen reader',()=>{
 const row=html(T.InboxRow,{thread:{...hers,unread:2,last:last('The <b>list</b> is ready')},presence:'online',selected:true,onSelect(){}});
 assert.match(row,/aria-current="page"/);assert.match(row,/data-unread="true"/);assert.match(row,/2 new messages/);assert.match(row,/<time/);assert.match(row,/Online/);assert.match(row,/&lt;b&gt;list/,'text only');
 const read=html(T.InboxRow,{thread:{...studio,last:last('Note','out')},presence:null,selected:false,onSelect(){}});assert.match(read,/You: <bdi>Note<\/bdi>/);assert.doesNotMatch(read,/data-unread|computer-dot/,'unknown presence shows no dot');});

test('the reply line names exactly one receiver, and an agent apart from its owner',()=>{const line=t=>html(T.ReplyTarget,{thread:t}).replace(/<[^>]+>/g,'').trim();
 assert.equal(line(sara),'Replying to Sara · Friend');assert.equal(line(hers),'Replying to Atlas, Sara’s agent · Separate from your chat with Sara');assert.match(line(onStudio),/^Replying to Nova, the agent on Studio Mac/);assert.match(line({...sara,as:nova}),/You write as Nova/);});

test('a message says where it is; what waits says why and can be taken back',()=>{const m=(state,more={})=>({id:'1',direction:'out',text:'x',state,at:1,...more}),note=(waiting,presence=null)=>html(T.WaitingNote,{thread:studio,waiting,presence,busy:false,onCancel(){}});
 assert.match(html(T.InboxBubble,{message:m('waiting')}),/Not delivered yet/);assert.match(html(T.InboxBubble,{message:m('delivered')}),/Delivered/);assert.match(html(T.InboxBubble,{message:m('failed')}),/Not sent/);assert.doesNotMatch(html(T.InboxBubble,{message:{...m('received'),direction:'in'}}),/Delivered|Not sent/);
 assert.match(note([m('waiting',{held:'offline'})]),/Waiting for Studio Mac.*Offline right now.*Cancel message/s);assert.match(note([m('waiting',{held:'refused'})]),/older/);assert.match(note([m('waiting')],'offline'),/Offline right now/);
 assert.doesNotMatch(note([m('waiting'),m('waiting',{id:'2'})]),/Cancel message/,'with more than one, each message has its own');assert.match(html(T.InboxBubble,{message:m('waiting'),onCancel(){}}),/Cancel message/);assert.equal(note([]),'');});

test('the thread keeps message and task apart; agents say that no work starts; notices cannot be answered',()=>{
 const friend=pane(sara,{onTask(){},asking:1,onAsking(){}});assert.match(friend,/<textarea/);assert.match(friend,/inbox-separator.*Send a task/s);assert.match(friend,/1 task waits for your answer/);assert.doesNotMatch(friend,/No work starts/);
 assert.match(pane(hers),/This is only a message\..*No work starts without a task you approve/s);assert.doesNotMatch(pane(studio),/Send a task/);
 const notice=pane(system,{block:'read-only'});assert.doesNotMatch(notice,/<textarea|Replying to/);assert.match(notice,/You cannot reply/);
 assert.match(pane(studio,{block:'gone'}),/not in your account any more/);assert.match(pane(sara,{block:'ended'}),/You and Sara are not connected any more/);});

test('an agent from elsewhere never borrows the face of an own agent with the same name',()=>{const {AgentFacesProvider}=require('../src/AgentFace.tsx');
 const own=renderToStaticMarkup(React.createElement(AgentFacesProvider,{client:null,agents:[{id:'mine',name:'Atlas'}]},React.createElement(T.InboxAvatar,{thread:hers,presence:null})));
 assert.equal(own,html(T.InboxAvatar,{thread:hers,presence:null}));});

test('the page renders before the first answer without inventing a conversation',()=>{const page=html(InboxSection,{client:quiet,active:true,onOpenOrbit(){},onOpenComputers(){}});
 assert.match(page,/Search conversations/);assert.match(page,/Reading your messages/);assert.doesNotMatch(page,/inbox-row|No conversations yet/);});

test('English, German and Arabic have every word of the Inbox',()=>{const read=l=>JSON.parse(fs.readFileSync(path.join(__dirname,'../../../locales',l,'inbox.json'),'utf8')),base=o=>[...new Set(Object.keys(o).map(k=>k.replace(/_(?:zero|one|two|few|many|other)$/,'')))].sort();
 assert.deepEqual(base(read('de')),base(read('en')));assert.deepEqual(base(read('ar')),base(read('en')));});
