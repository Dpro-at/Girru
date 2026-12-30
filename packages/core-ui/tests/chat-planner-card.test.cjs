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
