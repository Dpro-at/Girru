// SETUPS-01 (boards SU1–SU6): a Setup from the Store adds its team (hired from specialties and linked),
// their skills, one company note and the regular tasks with one approval; a failed add takes back what it
// made; Remove makes a backup first and keeps what the owner changed. No network: the store is a fake.
// Run: node --import tsx --test test/store-setups.test.mjs
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'ap-store-setups-'));
process.env.AGENT_PLAYER_DATA_DIR=root;process.env.HOME=root;
process.env.DATABASE_PATH=path.join(root,'test.db');
process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');process.env.JWT_SECRET=randomBytes(64).toString('hex');
process.env.GIRRU_STORE_REPO='off';
const {getDatabase,closeDatabase}=await import('../src/db/database.ts');
const db=getDatabase();await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('setup-owner','owner@example.invalid','Setup fixture','fixture','owner','active')").run();
const {parseStoreIndex}=await import('../src/services/store-index.ts');
const {setupHash,startSetupAdd,setupJob,setupStatus,removeSetup,parseSetupAdd}=await import('../src/services/store-setups.ts');
const {centralSkills}=await import('../src/skills/central-store.ts');
await centralSkills().initialize();await centralSkills().seedBundled();
after(()=>{closeDatabase();fs.rmSync(root,{recursive:true,force:true});});
const OWNER='setup-owner';

const setup=(over={})=>({
 team:[
  {id:'cole',name:'Cole',role:'Content writer',specialty:'copywriter',skills:['content-studio'],job:'Writes posts.'},
  {id:'sana',name:'Sana',role:'SEO analyst',specialty:'seo-specialist',skills:['search-visibility','web-search'],job:'Checks pages.'},
 ],
 apps:[],
 work:[
  {id:'draft',title:'Draft the day’s posts',by:'cole',when:{repeat:'daily',time:'10:00'},ask:'Draft posts for {company}.'},
  {id:'seo',title:'Weekly SEO check',by:'sana',when:{repeat:'weekly',day:'mon',time:'11:00'},ask:'Check the website of {company}.'},
 ],
 needs:['Add your website in the SEO app.'],
 about:'{company} is the owner’s company. What it sells, and to whom: {offer}.',
 ...over,
});
const item=(s=setup())=>({id:'girru:small-agency',kind:'setup',source:'girru',name:'Small agency',summary:'Write and check.',description:'',icon:'megaphone',maker:'Girru',verified:true,version:'1.0.0',updated:'2026-12-05',category:'marketing',permissions:['Adds 2 agents'],worksWith:[],languages:['English'],setup:s});
const repoOf=(s)=>async()=>({index:parseStoreIndex({schema:1,featured:null,collections:[],items:[item(s)]}),asOf:null,fresh:true});
const hashOf=async(repo)=>{const i=(await repo()).index.items[0];return setupHash(i,[]);};
async function finish(job){for(let n=0;n<400;n++){const j=setupJob(job);if(j?.done)return j;await new Promise(r=>setTimeout(r,25));}throw new Error('job did not finish');}
const input=(hash,o={})=>({hash,company:'Northwind Studio',offer:'Websites for bakeries',startWork:false,...o});

test('the index keeps a valid setup and leaves out a broken one without breaking the Store',()=>{
 const ok=parseStoreIndex({schema:1,featured:null,collections:[],items:[item(),{...item(setup({work:[{id:'x',title:'X',by:'nobody',when:{repeat:'daily',time:'10:00'},ask:'a'}]})),id:'girru:broken'},{...item(setup({work:[{id:'m',title:'M',by:'cole',when:{repeat:'monthly',day:'1',time:'10:00'},ask:'a'}]})),id:'girru:monthly'}]});
 assert.deepEqual(ok.items.map(x=>x.id),['girru:small-agency']);
 assert.equal(ok.items[0].setup.team[1].skills.length,2);
 assert.equal(parseSetupAdd({hash:'a'.repeat(64),company:'  ',offer:'',startWork:true}),null,'a company name is needed');
 assert.equal(parseSetupAdd({hash:'a'.repeat(64),company:'X',offer:'',startWork:true,extra:1}),null);
});

test('adding needs the hash of exactly what was shown',async()=>{
 const r=await startSetupAdd(OWNER,'small-agency',input('b'.repeat(64)),{repo:repoOf(setup())});
 assert.equal(r.ok,false);assert.equal(r.code,'changed');
 assert.equal((await setupStatus(OWNER,'small-agency',{repo:repoOf(setup())})).state,'available');
});


test('one approval adds the team, their skills, the company note and the paused regular work',async()=>{
 const repo=repoOf(setup());
 const r=await startSetupAdd(OWNER,'small-agency',input(await hashOf(repo)),{repo});
 assert.equal(r.ok,true);
 const j=await finish(r.job);assert.equal(j.ok,true,j.message);
 const s=await setupStatus(OWNER,'small-agency',{repo});
 assert.equal(s.state,'added');assert.equal(s.company,'Northwind Studio');
 const agents=s.parts.filter(p=>p.kind==="agent");
 assert.deepEqual(agents.map(a=>[a.name,a.state]),[['Cole','as-added'],['Sana','as-added']]);
 const sana=db.prepare('SELECT description FROM agents_config WHERE id=?').get(agents[1].ref);
 assert.equal(sana.description,'SEO analyst: Checks pages.');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM agent_specialties WHERE agent_id=?').get(agents[1].ref).n,1,'linked to its specialty');
 const skills=db.prepare('SELECT s.name FROM central_agent_skills a JOIN central_skills s ON s.id=a.skill_id WHERE a.agent_id=? ORDER BY s.name').all(agents[1].ref).map(x=>x.name);
 assert.deepEqual(skills,['search-visibility','web-search']);
 const note=s.parts.find(p=>p.kind==='note');
 assert.match(db.prepare('SELECT text FROM memory_pinned_facts WHERE id=?').get(note.ref).text,/Northwind Studio.*Websites for bakeries/);
 const tasks=s.parts.filter(p=>p.kind==='task');
 assert.deepEqual(tasks.map(t=>[t.name,t.sub,t.on]),[['Draft the day’s posts','Every day at 10:00',false],['Weekly SEO check','Every Monday at 11:00',false]]);
 const sched=db.prepare('SELECT every,at_time,weekday,agent_id,paused FROM card_schedules WHERE card_id=?').get(tasks[1].ref);
 assert.deepEqual({...sched},{every:'weekly',at_time:'11:00',weekday:1,agent_id:agents[1].ref,paused:1});
 assert.match(db.prepare('SELECT description FROM board_cards WHERE id=?').get(tasks[0].ref).description,/Northwind Studio/);
 const again=await startSetupAdd(OWNER,'small-agency',input(await hashOf(repo)),{repo});
 assert.equal(again.ok,false,'added once');
});

test('Remove makes a backup first, keeps what the owner changed and takes the rest away',async()=>{
 const repo=repoOf(setup());
 const before=await setupStatus(OWNER,'small-agency',{repo});
 const [cole,sana]=before.parts.filter(p=>p.kind==='agent');
 db.prepare('UPDATE agents_config SET description=? WHERE id=?').run('My own words for Cole',cole.ref);
 const changed=await setupStatus(OWNER,'small-agency',{repo});
 assert.equal(changed.parts.find(p=>p.key==='cole').state,'changed');
 assert.equal((await removeSetup(OWNER,'small-agency',{})).ok,false,'needs the OK');
 const failing=await removeSetup(OWNER,'small-agency',{confirm:true,backup:async()=>{throw new Error('disk full');}});
 assert.equal(failing.code,'backup_failed');
 assert.ok(db.prepare('SELECT id FROM agents_config WHERE id=?').get(sana.ref),'nothing removed without a backup');
 let backedUp=false;
 const r=await removeSetup(OWNER,'small-agency',{confirm:true,backup:async()=>{backedUp=true;return {id:'backup-1'};}});
 assert.equal(r.ok,true);assert.ok(backedUp);assert.equal(r.backup,'backup-1');
 assert.deepEqual(r.kept,['cole']);
 assert.ok(db.prepare('SELECT id FROM agents_config WHERE id=?').get(cole.ref),'changed agent stays');
 assert.equal(db.prepare('SELECT id FROM agents_config WHERE id=?').get(sana.ref),undefined,'unchanged agent goes');
 for(const p of before.parts.filter(p=>p.kind==='task'))assert.equal(db.prepare('SELECT id FROM board_cards WHERE id=?').get(p.ref),undefined);
 assert.equal(db.prepare('SELECT id FROM memory_pinned_facts WHERE id=?').get(before.parts.find(p=>p.kind==='note').ref),undefined);
 assert.equal((await setupStatus(OWNER,'small-agency',{repo})).state,'available');
});

test('adding again finds free names; a failed add takes back everything it made',async()=>{
 const good=repoOf(setup());
 const r=await startSetupAdd(OWNER,'small-agency',input(await hashOf(good),{startWork:true}),{repo:good});
 const j=await finish(r.job);assert.equal(j.ok,true,j.message);
 const s=await setupStatus(OWNER,'small-agency',{repo:good});
 assert.deepEqual(s.parts.filter(p=>p.kind==='agent').map(a=>a.name),['Cole 2','Sana 2'],'names once used stay with their agents');
 assert.ok(s.parts.filter(p=>p.kind==='task').every(t=>t.on),'started when the owner chose so');
 await removeSetup(OWNER,'small-agency',{confirm:true,backup:async()=>({id:'b'})});
 const agentsBefore=db.prepare('SELECT COUNT(*) n FROM agents_config').get().n,cardsBefore=db.prepare('SELECT COUNT(*) n FROM board_cards').get().n;
 const bad=repoOf(setup({team:[setup().team[0],{...setup().team[1],specialty:'no-such-specialty'}]}));
 const r2=await startSetupAdd(OWNER,'small-agency',input(await hashOf(bad)),{repo:bad});
 const j2=await finish(r2.job);
 assert.equal(j2.ok,false);assert.match(j2.message,/nothing was kept/);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM agents_config').get().n,agentsBefore,'the agent it hired is gone');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM board_cards').get().n,cardsBefore);
 assert.equal((await setupStatus(OWNER,'small-agency',{repo:bad})).state,'available');
});
