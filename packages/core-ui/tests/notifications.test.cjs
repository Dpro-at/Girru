require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
// NOTIFY-01: the one notification system on the page — wire contract, card rules, store, cards.
const C=require('../src/notifications-contract.js');
const {allowed}=require('../scripts/application-server.cjs'),{allowedRequest}=require('../src/session.ts');
const gates=[C.allowedNotice.bind(null),(m,p,b)=>allowedRequest(m,p,b),(m,p,b)=>allowed(m,p,b)];
test('wire: feed, list, answer, read, forget, settings and page cards pass; nothing else',()=>{
 for(const gate of gates){
  assert.ok(gate('GET','/api/notifications/feed?after=0&wait=1',undefined));
  assert.ok(gate('GET','/api/notifications/feed?after=1765500000000',undefined));
  assert.ok(gate('GET','/api/notifications?limit=100',undefined));
  assert.ok(gate('POST','/api/notifications/ab12cd34/answer',{actionId:'allow'}));
  assert.ok(gate('POST','/api/notifications/ab12cd34/answer',{choiceId:'teal'}));
  assert.ok(gate('POST','/api/notifications/ab12cd34/answer',{text:'Use the teal one'}));
  assert.ok(gate('PATCH','/api/notifications/ab12cd34',{read:true}));
  assert.ok(gate('DELETE','/api/notifications/ab12cd34',undefined));
  assert.ok(gate('PATCH','/api/notifications/read-all',undefined));
  assert.ok(gate('GET','/api/notifications/settings',undefined));
  assert.ok(gate('PUT','/api/notifications/settings',{cardPosition:'bottom-left',touchIdJoin:false}));
  assert.ok(gate('POST','/api/notifications/cards',{title:'Backup finished',kind:'info'}));
  for(const [m,p,b] of [
   ['GET','/api/notifications/feed?after=x',undefined],['GET','/api/notifications/feed?after=1&wait=9',undefined],['GET','/api/notifications?limit=100000',undefined],
   ['POST','/api/notifications/ab/answer',{actionId:'a',text:'b'}],['POST','/api/notifications/ab/answer',{text:''}],['POST','/api/notifications/ab/answer',{text:'x'.repeat(501)}],
   ['PATCH','/api/notifications/ab',{withdraw:true}],['PATCH','/api/notifications/ab',{read:1}],['PATCH','/api/notifications/ab',{as:'agent:x',progress:{value:1}}],
   ['PUT','/api/notifications/settings',{cardPosition:'middle'}],['PUT','/api/notifications/settings',{emailAddress:'a@b.c'}],['PUT','/api/notifications/settings',{}],
   ['POST','/api/notifications/cards',{title:'x',source:'agent:mira'}],['POST','/api/notifications/cards',{title:'x',source:'app:trading'}],['POST','/api/notifications/cards',{title:''}],
   ['POST','/api/notifications/agent',{title:'x'}],['DELETE','/api/notifications',undefined],['POST','/api/notifications',{title:'x'}],['GET','/api/notifications/schedules',undefined],
  ])assert.equal(!!gate(m,p,b),false,`${m} ${p} ${JSON.stringify(b)}`);
 }
});
test('response: only the card fields pass; odd values are dropped',()=>{
 const r=C.noticeResponse(200,{notices:[{id:'ab12',title:'T',body:'B',source:'agent:mira',kind:'evil',priority:'security',state:'open',isRead:false,payload:{actions:[{id:'a',label:'A',style:'primary'},{id:'bad id',label:'x'}],script:'x',pointTo:'javascript:x'},meta:{join:{deviceId:'d',kind:'add',label:'MacBook'},secret:'x'},changedAt:5,userId:'u'}],cursor:5},'/api/notifications/feed?after=0&wait=1');
 assert.equal(r.cursor,5);const n=r.notices[0];
 assert.equal(n.kind,'info');assert.deepEqual(n.payload,{actions:[{id:'a',label:'A',style:'primary'}]});assert.equal(n.meta.join.label,'MacBook');assert.equal(n.meta.secret,undefined);assert.equal(n.userId,undefined);
 const kinds=k=>C.noticeResponse(200,{notices:[{id:'ab13',title:'T',source:'system:computers',kind:'info',priority:'security',state:'open',isRead:false,payload:{},meta:{join:{deviceId:'d',kind:k,label:'Mac'}},changedAt:6}],cursor:6},'/api/notifications/feed?after=0&wait=1').notices[0].meta.join.kind;
 assert.equal(kinds('added'),'added','ACCOUNT-ONLINE-01: the quiet "was added" card keeps its kind');assert.equal(kinds('joined'),'joined');assert.equal(kinds('evil'),'add');
 assert.deepEqual(C.noticeResponse(429,{code:'notify_rate_limited',detail:'x'},'/api/notifications/cards'),{code:'notify_rate_limited'});
 assert.equal(C.noticeResponse(200,{settings:{cardPosition:'nope',emailAddress:'a@b.c'}},'/api/notifications/settings').settings.cardPosition,'top-right');
 assert.equal(C.noticeResponse(200,{settings:{emailAddress:'a@b.c'}},'/api/notifications/settings').settings.emailAddress,undefined);
});
test('do not disturb, places mirrored for right-to-left, cards that wait',()=>{
 const {dndActive,placeFor,waitsForYou,DEFAULT_NOTICE_SETTINGS:S}=require('../src/notice-store.ts');
 assert.equal(dndActive({...S,dndUntil:new Date(Date.now()+60000).toISOString()}),true);
 assert.equal(dndActive({...S,dndEnabled:true,dndStart:'22:00',dndEnd:'07:00'},new Date(2026,11,12,23,0)),true);
 assert.equal(dndActive({...S,dndEnabled:true,dndStart:'22:00',dndEnd:'07:00'},new Date(2026,11,12,12,0)),false);
 assert.equal(placeFor('top-right',true),'top-left');assert.equal(placeFor('bottom-center',true),'bottom-center');assert.equal(placeFor('bottom-left',false),'bottom-left');
 assert.equal(waitsForYou({state:'open',kind:'needs-you'}),true);assert.equal(waitsForYou({state:'answered',kind:'question'}),false);assert.equal(waitsForYou({state:'open',kind:'info'}),false);
});
test('store: a live join card shows at the side, Later sets it aside, an answered card leaves',async()=>{
 const {createNoticeStore}=require('../src/notice-store.ts');
 const join={id:'n1',title:'MacBook Air wants to join your account',body:'',source:'system:computers',kind:'needs-you',priority:'security',state:'open',type:'warning',isRead:false,groupKey:'join-x',payload:{actions:[{id:'allow',label:'Allow',style:'primary'},{id:'deny',label:'Don’t allow',style:'normal'}]},meta:{join:{deviceId:'x',kind:'add',label:'MacBook Air',osFamily:'macos'}},answer:null,createdAt:'2026-12-12T10:00:00Z',changedAt:10};
 let feeds=[{notices:[join],cursor:10}],answered=null;
 const client={request:async({method,path,body})=>{
  if(path==='/api/notifications?limit=100')return {status:200,body:{notices:[],unreadCount:0}};
  if(path==='/api/notifications/settings')return {status:200,body:{settings:{cardPosition:'top-right'}}};
  if(path.startsWith('/api/notifications/feed')){const f=feeds.shift();if(f)return {status:200,body:f};await new Promise(r=>setTimeout(r,20));return {status:200,body:{notices:[],cursor:10}};}
  if(path==='/api/notifications/n1/answer'){answered=body;return {status:200,body:{notice:{...join,state:'answered',answer:{actionId:'deny',at:'x'},isRead:true,changedAt:11}}};}
  return {status:404,body:{}};
 }};
 const s=createNoticeStore(client);await s.start();
 for(let i=0;i<20&&!s.getSnapshot().stack.length;i++)await new Promise(r=>setTimeout(r,10));
 assert.deepEqual(s.getSnapshot().stack,['n1'],'the join request shows as a side card');
 s.later('n1');assert.deepEqual(s.getSnapshot().stack,[]);assert.equal(s.getSnapshot().notices.length,1,'Later keeps it in the center');
 await s.answer('n1',{actionId:'deny'});assert.deepEqual(answered,{actionId:'deny'});assert.equal(s.getSnapshot().notices[0].state,'answered');
 s.stop();
});
test('the join card draws Allow and Don’t allow, a question its choices, never a coloured side edge',()=>{
 const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),{NoticeCard}=require('../src/Notifications.tsx'),{createNoticeStore}=require('../src/notice-store.ts');
 const store=createNoticeStore({request:async()=>({status:200,body:{}})}),client={request:async()=>({status:200,body:{}})};
 const base={body:'',priority:'normal',state:'open',type:'info',isRead:false,groupKey:null,meta:null,answer:null,createdAt:'2026-12-12T10:00:00Z',changedAt:1};
 const join=renderToStaticMarkup(React.createElement(NoticeCard,{client,store,notice:{...base,id:'n1',title:'x',source:'system:computers',kind:'needs-you',priority:'security',payload:{actions:[]},meta:{join:{deviceId:'x',kind:'add',label:'MacBook Air',osFamily:'macos'}}},mode:'side'}));
 assert.match(join,/<b>MacBook Air<\/b> wants to join your account/);assert.match(join,/>Allow</);assert.match(join,/>Don’t allow</);assert.match(join,/role="alertdialog"/);
 const q=renderToStaticMarkup(React.createElement(NoticeCard,{client,store,notice:{...base,id:'n2',title:'Which logo?',source:'agent:mira',kind:'question',payload:{question:{choices:[{id:'teal',label:'Teal'},{id:'white',label:'White'}],text:{max:500}}}},mode:'side'}));
 assert.match(q,/>Teal</);assert.match(q,/>White</);assert.match(q,/textarea/);
 const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/notifications.css'),'utf8');
 assert.doesNotMatch(css,/border-(left|inline-start)\s*:\s*[2-9]px/,'D-NO-SIDE-EDGE');
});
