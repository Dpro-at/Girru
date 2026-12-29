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
