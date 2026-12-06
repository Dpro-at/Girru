// STORE-LOOK-01 (boards ST1–ST6): the Store looks like girru.dev/apps — covers, counts, one category menu,
// a Setups place (SETUPS-01: its count once the store is read, never "Soon"), and skills / add-ons as a list with the selected one beside it.
require('./load.cjs');const {test}=require('node:test');const assert=require('node:assert/strict');const React=require('../node_modules/react');const {renderToStaticMarkup}=require('../node_modules/react-dom/server');
const {readFileSync}=require('node:fs');const {join}=require('node:path');
const {allowedRequest}=require('../src/session.ts');const {allowed}=require('../scripts/application-server.cjs');
const {storeMediaPath}=require('../src/apps-contract.js');const {StoreWorkspace,addedItem}=require('../src/StoreView.tsx');
const src=readFileSync(join(__dirname,'../src/StoreView.tsx'),'utf8'),css=readFileSync(join(__dirname,'../src/store.css'),'utf8');
const sha='e'.repeat(64);

test('pictures are asked for by checksum only, through both request gates',()=>{
 for(const gate of [allowedRequest,allowed]){
  assert.equal(gate('GET',storeMediaPath(sha),undefined),true);
  for(const p of [storeMediaPath('E'.repeat(64)),storeMediaPath('../x'),storeMediaPath(sha)+'?x=1','/api/store/media/'])assert.equal(gate('GET',p,undefined),false,p);
  assert.equal(gate('POST',storeMediaPath(sha),{}),false);
 }
 assert.deepEqual(addedItem({name:'Mine',sourceId:'mine',origin:'private'}).images,[]);
});
test('the owner sees Setups after the kinds; members do not',()=>{
 const client={getSnapshot:()=>({user:{id:'o',role:'owner'}}),request:async()=>({status:200,body:{}})},props={onOpenApp(){},onPermissions(){},onAccounts(){}};
 const nav=renderToStaticMarkup(React.createElement(StoreWorkspace,{client,active:false,...props})).split('</nav>')[0];
 assert.ok(nav.indexOf('>Setups<')>nav.indexOf('>Specialties<'));assert.doesNotMatch(nav,/>Soon</);
 const member=renderToStaticMarkup(React.createElement(StoreWorkspace,{client:{...client,getSnapshot:()=>({user:{id:'m',role:'user'}})},active:false,...props}));
 assert.doesNotMatch(member,/>Setups</);
});
test('one category menu, cover cards, list + inspector, maker groups; no chip row',()=>{
 assert.doesNotMatch(src+css,/st-cat-row/);assert.match(src,/'All categories'/);assert.match(src,/aria-haspopup="menu"/);
 assert.match(src,/className="st-card st-cover-card"/);assert.match(src,/<Cover item=\{featured\}/);assert.match(src,/className="st-app-cover"/);
 assert.match(src,/grid=!searching&&!view\.local&&view\.kind==='app'/);assert.match(src,/function Inspector\(/);assert.match(src,/view\.kind==='skill'\|\|view\.kind==='specialty'\|\|view\.kind==='mcp'/);
 assert.match(src,/In \{localTitle\}/);assert.match(src,/x\.maker\|\|'Other'/);
 // One main button in the inspector; the rest of an item lives on its page.
 assert.equal((src.match(/function Inspector[\s\S]*?\n}/)[0].match(/className="primary"/g)||[]).length,1);
 assert.match(src,/`data:\$\{m\.type\};base64,\$\{m\.data\}`/);assert.doesNotMatch(src,/createObjectURL/);assert.doesNotMatch(src,/src=\{`\/api\/store\/media|https:\/\/raw\.githubusercontent/);
});
