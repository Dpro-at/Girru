// SETUPS-01 (boards SU1–SU5): Setups in the Store window — the place is a grid of covers, a Setup's page
// says what it brings with one main button, the add sheet asks for the company and lists every part,
// and only the Setup routes the window knows pass the request gates.
require('./load.cjs');const {test}=require('node:test');const assert=require('node:assert/strict');const React=require('../node_modules/react');const {renderToStaticMarkup}=require('../node_modules/react-dom/server');
const {readFileSync}=require('node:fs');const {join}=require('node:path');
const {allowedRequest}=require('../src/session.ts');const {allowed}=require('../scripts/application-server.cjs');
const {storeSetupPath,storeSetupAddPath,storeSetupRemovePath,storeSetupJobPath,storeResponse}=require('../src/apps-contract.js');
const {SetupsPlace,SetupPage,whenWords}=require('../src/StoreSetups.tsx');
const src=readFileSync(join(__dirname,'../src/StoreSetups.tsx'),'utf8'),view=readFileSync(join(__dirname,'../src/StoreView.tsx'),'utf8');
const sha='a'.repeat(64),job='0b7c1f5e-1111-2222-3333-444455556666';
const setup={team:[{id:'mira',name:'Mira',role:'Marketing lead',specialty:'social-media-manager',skills:['social-planning'],job:'Plans the month.',portrait:{path:'setups/x/media/agent-mira-v1.png',sha256:sha}},{id:'cole',name:'Cole',role:'Content writer',specialty:'copywriter',skills:['content-studio'],job:'Writes posts.'}],apps:['seo','browser'],work:[{id:'plan',title:'Plan the week',by:'mira',when:{repeat:'weekly',day:'mon',time:'09:00'},ask:'Plan for {company}.'}],needs:['Add your website in the SEO app.']};
const item=(over={})=>({id:'store:marketing-agency',kind:'setup',source:'girru',name:'Marketing agency',summary:'Plan, write and publish.',description:'',icon:'send',maker:'Girru',verified:true,version:'1.0.0',updated:'2026-12-05',category:'marketing',permissions:['Adds 2 agents'],worksWith:[],languages:['English'],images:[{sha256:sha,alt:'Studio',role:'cover'}],state:'available',present:false,update:null,hash:sha,setup,...over});
const app=(id,name,state)=>({id:'store:'+id,kind:'app',source:'girru',name,summary:'',description:'',icon:null,maker:'Girru',verified:true,version:'1.0.0',updated:null,category:'marketing',permissions:['Reads web pages'],worksWith:[],languages:[],images:[],state,present:state==='installed',update:null,hash:sha});
const raw={schema:1,featured:null,collections:[],categories:[],limited:[],storeAsOf:null,items:[item(),app('seo','SEO','installed'),app('browser','Browser','available')]};

test('only the Setup routes pass both request gates',()=>{
 for(const gate of [allowedRequest,allowed]){
  assert.equal(gate('GET',storeSetupPath('marketing-agency'),undefined),true);
  assert.equal(gate('GET',storeSetupJobPath(job),undefined),true);
  assert.equal(gate('POST',storeSetupAddPath('clinic'),{hash:sha,company:'Northwind',offer:'',startWork:true}),true);
  assert.equal(gate('POST',storeSetupRemovePath('clinic'),{confirm:true}),true);
  for(const [m,p,b] of [['POST',storeSetupAddPath('clinic'),{hash:sha,company:' ',offer:'',startWork:true}],['POST',storeSetupAddPath('clinic'),{hash:sha,company:'X',offer:'',startWork:true,extra:1}],['POST',storeSetupRemovePath('clinic'),{}],['GET',storeSetupAddPath('clinic'),undefined],['GET','/api/store/setups/../x',undefined],['GET',storeSetupPath('Clinic'),undefined],['POST',storeSetupPath('clinic'),{}]])assert.equal(gate(m,p,b),false,`${m} ${p}`);
 }
});
test('the Store read keeps a setup block, with pictures only by checksum',()=>{
 const out=storeResponse('/api/store',200,raw).items[0].setup;
 assert.equal(out.team[0].portrait,sha);assert.equal(out.team[1].portrait,null);assert.equal(JSON.stringify(out).includes('setups/x/media'),false);
 // The application server projects first, then the window: the checksum survives both.
 assert.equal(storeResponse('/api/store',200,storeResponse('/api/store',200,raw)).items[0].setup.team[0].portrait,sha);
 assert.equal(storeResponse('/api/store',200,{...raw,items:[item({setup:{...setup,team:[{...setup.team[0],portrait:'not-a-hash'}]}})]}).items[0].setup.team[0].portrait,null);
 assert.deepEqual(out.work[0].when,{repeat:'weekly',day:'mon',time:'09:00'});
 assert.throws(()=>storeResponse('/api/store',200,{...raw,items:[item({setup:{...setup,work:[{id:'m',title:'M',by:'mira',when:{repeat:'monthly',time:'09:00'},ask:''}]}})]}),/protocol/);
 const page=storeResponse(storeSetupPath('clinic'),200,{state:'added',company:'Northwind',addedAt:'2026-12-05 10:00:00',version:'1.0.0',job:null,parts:[{kind:'task',key:'plan',ref:'c1',board:'b1',name:'Plan the week',sub:'',state:'as-added',on:false},{kind:'agent',key:'mira',ref:'agent-1',name:'Mira',sub:'Marketing lead',state:'changed'}]});
 assert.equal(page.parts[0].board,'b1');assert.equal(page.parts[1].state,'changed');
 assert.equal(whenWords({repeat:'daily',time:'10:00'}),'Every day at 10:00');assert.equal(whenWords({repeat:'weekly',day:'mon',time:'09:00'}),'Every Monday at 09:00');
});
const client={getSnapshot:()=>({user:{id:'o',role:'owner'}}),request:async()=>({status:200,body:{}})};
const data=storeResponse('/api/store',200,raw);
test('SU1: the place is one quiet line and a cover card per Setup',()=>{
 const html=renderToStaticMarkup(React.createElement(SetupsPlace,{data,useMedia:()=>null,onOpen(){},onMenu:()=>()=>{}}));
 assert.match(html,/A Setup gives you a ready company in one step/);assert.match(html,/Marketing agency/);assert.match(html,/Made by Girru/);assert.match(html,/>Free</);
 assert.equal((html.match(/st-cover-card/g)||[]).length,1);
});
test('SU2: the page shows the team, the regular work, the apps and one main button',()=>{
 const html=renderToStaticMarkup(React.createElement(SetupPage,{client,data,useMedia:()=>null,item:data.items[0],onChanged(){},onOpenAgent(){},onOpenAgents(){},onOpenCard(){},onMenu(){},say(){}}));
 assert.match(html,/Mira — Marketing lead/);assert.match(html,/Every Monday at 09:00 · Mira/);assert.match(html,/Will be added/);assert.match(html,/Installed/);assert.match(html,/Add your website in the SEO app/);
 assert.equal((html.match(/class="primary"/g)||[]).length,1,'one main button');assert.match(html,/>Add…</);
});
test('the add sheet asks for the company and lists every part, apps’ asks included; remove keeps what was changed',()=>{
 assert.match(src,/Your company’s name/);assert.match(src,/What you sell, and to whom/);assert.match(src,/Start the \{setup\.work\.length\} regular tasks now/);
 assert.match(src,/a\.item\?\.permissions/);assert.match(src,/disabled=\{busy\|\|!company\.trim\(\)\}/);
 assert.match(src,/It keeps what you changed/);assert.match(src,/A backup is made first/);assert.match(src,/Girru takes back everything it added/);
 assert.match(view,/if\(x\.kind==='setup'\)\{setPage\(x\.id\);return;\}/,'a setup is never added from a list row');
 assert.doesNotMatch(src,/createObjectURL|https:\/\//);
});
