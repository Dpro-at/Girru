// Content Planner (board P9): which posts of a reply become cards, and that only the owner's window shows them.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server');
const {turnPlannerPosts}=require('../src/turns.ts'),{MomentsContext,PlannerPosts}=require('../src/ChatMoments.tsx');
const call=(name,output,more={})=>({id:'c',name,output,...more}),tools=(...calls)=>[{kind:'tools',step:1,calls}];
test('saved and reviewed posts are found once, newest last, also when the answer was cut',()=>{
 const out=id=>JSON.stringify({post:{id,title:'T'},twins:[]});
 assert.deepEqual(turnPlannerPosts(tools(call('planner_save_post',out('p1')),call('planner_save_post',out('p2')),call('planner_ask_review',out('p1').slice(0,40)))),['p2','p1']);
 assert.deepEqual(turnPlannerPosts(tools(call('planner_save_post',out('p1'),{isError:true}),call('planner_remove',out('p3')),call('planner_save_post','not_found: gone'),call('planner_save_post','{"post":{"id":"../x"}}'))),[]);
});
test('without the owner no card is drawn',()=>{
 const html=v=>renderToStaticMarkup(React.createElement(MomentsContext.Provider,{value:v},React.createElement(PlannerPosts,{ids:['p1']})));
 assert.equal(html({storeClient:{request:async()=>({status:200})}}),'');
});

const P=require('../src/chat-planner.ts'),contract=require('../src/conversation-contract.js');
const post=(id,o={})=>({id,account:'a',title:'T'+id,body:'',format:'short-video',media:[],day:'2027-01-04',time:'09:00',zone:'UTC',status:'needs_review',revision:1,...o});
test('posts the agent shows and posts in news become cards; anything else in the answer does not',()=>{
 assert.deepEqual(turnPlannerPosts(tools(call('planner_show','{"show":["p1","p2"],"posts":[{"id":"p1","ti'))),['p1','p2']);
 assert.deepEqual(turnPlannerPosts([{kind:'news',from:'content-planner',code:'ready',posts:['p3']}]),['p3']);
 assert.deepEqual(turnPlannerPosts([{kind:'news',from:'other',code:'ready',posts:['p3']}]),[]);
});
test('one film for several accounts is one card; more than three films are a plan by day',()=>{
 const film={media:[{path:'/f.mp4',size:9}]},g=P.groupPosts([post('1',{...film}),post('2',{...film,account:'b'}),post('3',{...film}),post('4')]);
 assert.deepEqual(g.map(x=>x.posts.map(p=>p.id)),[['1','2'],['3'],['4']]);
 const many=Array.from({length:30},(_,i)=>post(String(i),{day:'2027-01-'+String(4+i%9).padStart(2,'0')}));
 assert.equal(P.isPlan(many),true);assert.equal(P.isPlan(many.slice(0,3)),false);
 const w=P.planDays(many);assert.equal(w.days.length,7);assert.equal(w.days.reduce((n,d)=>n+d.posts.flat().length,0)+w.more,30);
 const two=P.planDays([post('1',{...film}),post('2',{media:[{path:'/copy.mp4',size:9}],account:'b'}),post('3',{...film,account:'b'})]).days[0].posts.map(g=>g.map(p=>p.id));assert.deepEqual(two,[['1','3'],['2']]);
 const same=a=>({media:[{path:a,size:1,sha256:'abc'}]});assert.deepEqual(P.planDays([post('1',same('/a')),post('2',{...same('/b'),account:'b'})]).days[0].posts.length,1);
});
test('every post has one next step, and a move shows the time before',()=>{
 const a={signedOut:false},step=(o,acc=a,gone=false)=>P.nextStep(post('1',o),acc,gone,'2027-01-04 10:00');
 assert.deepEqual([step({}),step({time:null}),step({status:'approved'}),step({status:'approved',day:'2027-02-01'}),step({status:'scheduled'}),step({status:'published'}),step({status:'problem'}),step({},{signedOut:true}),step({},a,true)],['review','time','hand','later','scheduled','posted','problem','signin','file']);
 const ev=[{action:'changed',revision:2,detail:'The yes was taken back. Time before: 2027-01-01 08:00'}];
 assert.deepEqual(P.timeBefore(ev,post('1',{revision:2})),{day:'2027-01-01',time:'08:00'});assert.equal(P.timeBefore(ev,post('1',{revision:3})),null);
});
test('news keeps its shape on the way to the page',()=>{
 const wire=parts=>contract.conversationResponse('/api/chat/conversations/11111111-1111-4111-8111-111111111111/messages',200,{conversation:{id:'11111111-1111-4111-8111-111111111111',title:'t',agentId:null,projectId:null,pinned:false,preview:'',createdAt:'2027-01-01',updatedAt:'2027-01-01'},activeRunId:null,messages:[{id:'m1',role:'assistant',content:'x',status:'complete',runId:'news-1234567890',createdAt:'2027-01-01',parts}]}).messages[0].parts;
 assert.deepEqual(wire([{kind:'news',from:'content-planner',code:'ready',posts:['p1','../x'],count:2,extra:1}]),[{kind:'news',from:'content-planner',code:'ready',posts:['p1'],count:2}]);
 assert.deepEqual(wire([{kind:'news',from:'<b>',code:'ready'}]),[]);
});
