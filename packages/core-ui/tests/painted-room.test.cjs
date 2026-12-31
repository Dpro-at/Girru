// The people of a painted room, half an hour without drawing: no jumps, nobody gets stuck, every paper reaches the basket.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const load=()=>import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../scripts/genvr-painted-room.js')).toString('base64'));
const places=[{kind:'home',at:[.545,.617],depth:3.65,high:.3},{kind:'sit',at:[.88,.727],depth:0},{kind:'look',at:[.44,.617],depth:3.65},{kind:'throw',at:[.19,.68],depth:0},{kind:'bin',at:[.41,.85],depth:.8}];
const things=[{a:-1.22,b:1.85,w:.5},{a:.89,b:.49,w:.3},{a:2.21,b:1.85,w:.39}];
function world(more=[]){return {places,world:{instances:[{itemId:'local.picture.room.x',instanceId:'room',transform:{position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]}},...more]}};}
function stage(w){const parts=new Map(),run={applyCommand({type,params:p}){if(type==='place_item'){assert.ok([...p.position,...p.scale,...p.rotation].every(Number.isFinite));parts.set(p.instanceId,p);}else if(type==='remove_item')parts.delete(p.instanceId);else Object.assign(parts.get(p.instanceId),p);return true;},upsertRemotePlayer(){},removeRemotePlayer(){}};
 return {parts,make:m=>m.livingRoom({run,world:w,room:{scale:1,yaw:0,floor:0,local:(x,z)=>[x,z],out:(a,b)=>[a,b],things:things.map(t=>({...t}))},plan:null,assets:new Map(),calm:false})};}
test('people live in the room without jumps, and the papers are cleared away',async()=>{
 const s=stage(world()),life=s.make(await load());life.people([1,2,3].map(id=>({id,look:''})),null);assert.equal(life.places.length,3);assert.ok(life.places.every(p=>p.high&&p.foot));
 const last=new Map(),stays=new Set();let seen=0;for(let i=0;i<30*1800;i++){if(i%3000===0)life.thrown();life.tick(1/30);seen=Math.max(seen,life.papers.length);
  for(const w of life.walkers){const q=last.get(w.id);if(q)assert.ok(Math.hypot(...w.at.map((v,k)=>v-q[k]))<.07,'jump '+w.job?.step);last.set(w.id,[...w.at]);if(w.job?.step==='stay')stays.add(w.job.place.id);}
  const owners=life.places.map(p=>p.owner).filter(Boolean);assert.equal(new Set(owners).size,owners.length);}
 assert.equal(stays.size,3);assert.ok(seen>0);for(let i=0;i<30*240&&life.papers.length;i++)life.tick(1/30);assert.equal(life.papers.length,0);assert.ok(![...s.parts.keys()].some(id=>id.startsWith('girru-paper-')));
});
test('the view of the hour is shown, or the nearest one that was painted',async()=>{
 const m=await load(),day={hour:'day'},night={hour:'night'};assert.equal(m.viewFor([night,day],'day'),day);assert.equal(m.viewFor([night,day],'sunset'),day);assert.equal(m.viewFor([night],'day'),night);assert.equal(m.viewFor([],'day'),null);
 const view=(name,z)=>({itemId:'local.picture.'+name,instanceId:name,name,transform:{position:[0,0,z],rotation:[0,0,0,1],scale:[6,3,1]}}),s=stage(world([view('View night',-5),view('View day',-5.1)])),life=s.make(m);
 await life.outside('day','clear');assert.ok(s.parts.has('View day'));await life.outside('night','clear');assert.ok(s.parts.has('View night')&&!s.parts.has('View day'));
});
test('a point of the picture becomes a place in the room, never outside its walls',async()=>{
 const m=await load(),[a,h,b]=m.pointInRoom([.5,.5],1.9);assert.ok(Math.abs(a)<1e-9&&Math.abs(h-1.45)<1e-9&&Math.abs(b)<1e-9);
 for(const u of [0,.1,.9,1])for(const v of [0,1])for(const d of [0,3.8]){const [x,y,z]=m.pointInRoom([u,v],d);assert.ok(Math.abs(x)<=2.6&&y>=0&&y<2.9&&Math.abs(z)<=1.9);}
});
