const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const load=()=>import('../src/content-planner-contract.js');
test('the page can only ask the planner for its own operations',async()=>{
 const {allowedPlanner,plannerRoute}=await load(),at='/api/ext/content-planner/';
 assert.equal(allowedPlanner('GET',at+'state',undefined),true);
 assert.equal(allowedPlanner('POST',at+'approve',{id:'p'}),true);
 for(const [m,p,b] of [['POST',at+'state',{}],['GET',at+'approve',undefined],['POST',at+'approve',null],['POST',at+'approve',[]],['POST',at+'publish',{}],['POST',at+'../trading/x',{}],['POST',at+'approve/../state',{}],['DELETE',at+'remove-post',{}]])assert.equal(allowedPlanner(m,p,b),false,`${m} ${p}`);
 assert.equal(plannerRoute('/api/ext/trading/state'),false);
});
test('a refusal keeps its reason, any other failure says only unavailable',async()=>{
 const {plannerResponse}=await load();
 assert.deepEqual(plannerResponse(200,{ok:true}),{ok:true});assert.throws(()=>plannerResponse(200,null));
 assert.equal(plannerResponse(400,{code:'wrong_link',error:'This is not a link.'}).code,'wrong_link');
 assert.equal(plannerResponse(500,{code:'SQLITE <b>',error:7}).code,'unavailable');assert.equal(plannerResponse(500,{error:7}).error??'','');
});
test('Arabic and German carry every planner text of the English file',()=>{
 const read=l=>JSON.parse(fs.readFileSync(path.join(__dirname,`../../../locales/${l}/content-planner.json`),'utf8')),keys=o=>Object.entries(o).flatMap(([k,v])=>typeof v==='object'?keys(v).map(x=>k+'.'+x):[k.replace(/_(zero|one|two|few|many|other)$/,'')]);
 const en=new Set(keys(read('en')));for(const l of ['ar','de'])assert.deepEqual([...new Set(keys(read(l)))].sort(),[...en].sort(),l);
});
test('the page may ask an agent only for one text, and only for its own job',async()=>{
 const {allowedRewrite,rewriteRoute,rewriteResponse}=await load(),at='/api/store/apps/content-planner/rewrite',v={agentId:'a',title:'t',body:'b',platform:'X',format:'text',limits:'',strategy:{}};
 assert.equal(allowedRewrite('POST',at,v),true);assert.equal(allowedRewrite('GET',at+'/3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b',undefined),true);
 for(const [m,p,b] of [['GET',at,undefined],['POST',at,null],['POST',at,{...v,tools:['x']}],['GET',at+'/../x',undefined],['DELETE',at,undefined]])assert.equal(allowedRewrite(m,p,b),false,m+' '+p);
 assert.equal(rewriteRoute('/api/store/apps/trading/rewrite'),false);
 const job=at+'/3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';assert.deepEqual(rewriteResponse(job,200,{state:'done',title:'a',body:'b',note:'',secret:1}),{state:'done',title:'a',body:'b',note:''});
});

test('a film sent from GenVR never ends in silence: without the app its page opens and says how to add it', () => {
  const shell = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/SignedInShell.tsx'), 'utf8');
  assert.match(shell, /onSendFilm=\{film=>\{askPlanner\(\{film\}\);[^}]*if\(!apps\.has\('app:content-planner'\)\)setPage\('content-planner'\);\}\}/);
});
