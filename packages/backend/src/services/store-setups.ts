/**
 * Setups from the Store (SETUPS-01, boards SU1–SU6): a ready company added with one approval.
 *
 * A setup in the store repository only points at store items (specialties, skills, apps) and
 * describes agents and regular tasks in plain words; it carries no code. Adding one is a job the
 * window follows: the apps it needs (each checked like a Store add), the team (one agent per
 * member, hired from the member's specialty and linked to it), their skills, one company note the
 * team can read, and the regular tasks on the company board. Every part is written down as it is
 * made, with a fingerprint, so:
 *  - a failed add takes back everything it made, newest first;
 *  - the Setup's page can say per part "As added" or "Changed by you";
 *  - Remove (after a backup) takes away only what the Setup added and the owner did not change,
 *    and keeps everything the team wrote (chats, cards' history, an app that holds data).
 * The owner approves a hash of exactly what was shown (the setup and the apps' permissions);
 * if the store changes in between, the add is refused.
 */
import {createHash,randomUUID} from 'node:crypto';
import {q} from '../repositories/sql-steps.js';
import {readStoreRepo,type RepoRead} from './store-repo.js';
import {SETUP_DAYS,type StoreManifest,type StoreSetup} from './store-index.js';
import {consentHash,installFromStore,uninstallFromStore} from './store-catalogue.js';
import {addJob,installedApps} from './store-install.js';
import {SpecialtyTemplates} from './specialty-templates.js';
import {centralSkills} from '../skills/central-store.js';
import {addPinnedFact,removePinnedFact,parsePinnedScope} from '../memory/scopes/pinned.js';
import {listBoards,createCard} from './task-board.js';
import {setCardSchedule} from './card-schedules.js';
import {agentConfigs} from '../repositories/agents-config.js';
import {userActor} from '../repositories/actor.js';
import {backUpNow} from './backups.js';
import {AgentNameTakenError} from './agent-names.js';
import type {RuntimeFetch} from './code-runtime.js';

/** Day words for a weekly task, as the window says them. */
const DAY_NAMES:Record<string,string>={sun:'Sunday',mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday'};
export type SetupPartKind='app'|'agent'|'note'|'task';
/** One thing a setup added (mine=false: the owner had it before, so Remove never touches it). */
export interface SetupPart{kind:SetupPartKind;key:string;ref:string;mine:boolean;print:string|null;board?:string}
export type SetupStep='apps'|'team'|'skills'|'about'|'work';
export interface SetupJob{id:string;owner:string;setup:string;step:SetupStep;done:boolean;ok?:boolean;message?:string;restart?:'auto'|'manual'|null}
export type PartState='as-added'|'changed'|'gone'|'had';
export interface SetupPartView{kind:SetupPartKind;key:string;name:string;sub:string;state:PartState;on?:boolean;ref:string;board?:string}
export type SetupStatus={state:'available'|'adding'|'added';company:string|null;addedAt:string|null;version:string|null;parts:SetupPartView[];job:string|null};

const SLUG=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CONTROL=/[\u0000-\u001f\u007f‪-‮⁦-⁩]/;
const sha=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const slugOf=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const jobs=new Map<string,SetupJob>();
export function setupJob(id:string):SetupJob|null{return jobs.get(id)??null;}

/** The setup item and the apps it adds, from the reviewed index. */
function setupOf(repo:RepoRead,id:string):{item:StoreManifest&{setup:StoreSetup};apps:StoreManifest[]}|null{
 const item=repo.index?.items.find(x=>x.id==='girru:'+id&&x.kind==='setup');
 if(!item?.setup)return null;
 const apps=item.setup.apps.map(a=>repo.index!.items.find(x=>x.id==='girru:'+a&&x.kind==='app')).filter((x):x is StoreManifest=>!!x);
 return {item:item as StoreManifest&{setup:StoreSetup},apps};
}
/**
 * What the owner approves: the setup as shown and what each of its apps asks for.
 * The window shows these words; any change in the store makes the add refused.
 */
const bare=(id:string)=>id.replace(/^[a-z-]+:/,'');
export const setupHash=(item:StoreManifest&{setup:StoreSetup},apps:StoreManifest[])=>sha([bare(item.id),item.version,item.permissions,item.setup,apps.map(a=>[bare(a.id),a.version,a.permissions])]);

/** What the window shows on the Setups place: every setup with its state for this owner. */
export async function setupsFor(ownerId:string):Promise<Record<string,{state:SetupStatus['state'];company:string|null}>>{
 const rows=await q.all<{setup_id:string;state:string;company:string}>('SELECT setup_id,state,company FROM store_setups WHERE owner_id=?',ownerId).catch(()=>[]);
 return Object.fromEntries(rows.map(r=>[r.setup_id,{state:r.state==='added'?'added':'adding',company:r.company}]));
}

type Row={owner_id:string;setup_id:string;version:string;company:string;state:string;parts_json:string;added_at:string};
const readRow=(ownerId:string,id:string)=>q.one<Row>('SELECT * FROM store_setups WHERE owner_id=? AND setup_id=?',ownerId,id);
const parts=(r:Row|null|undefined):SetupPart[]=>{try{const v=JSON.parse(r?.parts_json??'[]');return Array.isArray(v)?v:[];}catch{return [];}};
const saveParts=(ownerId:string,id:string,list:SetupPart[],state?:'added')=>q.run(`UPDATE store_setups SET parts_json=?,${state?'state=?,':''}updated_at=CURRENT_TIMESTAMP WHERE owner_id=? AND setup_id=?`,...(state?[JSON.stringify(list),state]:[JSON.stringify(list)]),ownerId,id);

/** An agent as the owner sees it: name, words, skills and specialties. */
async function agentPrint(agentId:string):Promise<string|null>{
 const a=await q.one<{name:string;description:string;system_prompt:string}>('SELECT name,description,system_prompt FROM agents_config WHERE id=?',agentId);
 if(!a)return null;
 const skills=(await q.all<{skill_id:string}>('SELECT skill_id FROM central_agent_skills WHERE agent_id=? ORDER BY skill_id',agentId)).map(r=>r.skill_id);
 const specialties=(await q.all<{template_id:string}>('SELECT template_id FROM agent_specialties WHERE agent_id=? ORDER BY template_id',agentId)).map(r=>r.template_id);
 return sha([a.name,a.description,a.system_prompt,skills,specialties]);
}
/** A regular task as the owner sees it: its words, who does it and when (not whether it is paused). */
async function taskPrint(cardId:string):Promise<string|null>{
 const c=await q.one<{title:string;description:string;archived:number}>('SELECT title,description,archived FROM board_cards WHERE id=?',cardId);
 if(!c||Number(c.archived))return null;
 const s=await q.one<{every:string;at_time:string;weekday:number|null;agent_id:string|null}>('SELECT every,at_time,weekday,agent_id FROM card_schedules WHERE card_id=?',cardId);
 return sha([c.title,c.description,s?[s.every,s.at_time,s.weekday,s.agent_id]:null]);
}
async function notePrint(ownerId:string,factId:string):Promise<string|null>{
 const f=await q.one<{text:string}>('SELECT text FROM memory_pinned_facts WHERE owner_id=? AND id=?',ownerId,factId);
 return f?sha([f.text]):null;
}
const printOf=(ownerId:string,p:SetupPart)=>p.kind==='agent'?agentPrint(p.ref):p.kind==='task'?taskPrint(p.ref):p.kind==='note'?notePrint(ownerId,p.ref):Promise.resolve(null);

const fill=(text:string,company:string,offer:string)=>text.replaceAll('{company}',company).replaceAll('{offer}',offer||'not written yet');
function cut(text:string,max:number){if(text.length<=max)return text;const s=text.slice(0,max-1);return s.slice(0,Math.max(s.lastIndexOf(' '),max-40)).trimEnd()+'…';}

export type SetupAddInput={hash:string;company:string;offer:string;startWork:boolean};
export type SetupResult={ok:true;job?:string;state?:SetupStatus['state'];removed?:string[];kept?:string[];backup?:string|null;restart?:'auto'|'manual'|null}|{ok:false;code:'not_found'|'changed'|'refused'|'invalid_input'|'busy'|'backup_failed';message:string};

/** Checks the owner's words for the add sheet (SU3): a company name, and what it sells to whom. */
export function parseSetupAdd(x:unknown):SetupAddInput|null{
 if(!x||typeof x!=='object'||Array.isArray(x))return null;
 const v=x as Record<string,unknown>;
 if(Object.keys(v).some(k=>!['hash','company','offer','startWork'].includes(k)))return null;
 if(typeof v.hash!=='string'||!/^[a-f0-9]{64}$/.test(v.hash)||typeof v.company!=='string'||typeof v.offer!=='string'||typeof v.startWork!=='boolean')return null;
 const company=v.company.trim(),offer=v.offer.trim();
 if(!company||company.length>80||offer.length>200||CONTROL.test(company)||CONTROL.test(offer))return null;
 return {hash:v.hash,company,offer,startWork:v.startWork};
}

/** Start adding a setup (owner only). The window follows the job (SU4). */
export async function startSetupAdd(ownerId:string,id:string,input:SetupAddInput,options:{repo?:()=>Promise<RepoRead>;restart?:()=>boolean;fetch?:RuntimeFetch}={}):Promise<SetupResult>{
 if(!SLUG.test(id))return {ok:false,code:'not_found',message:'This Setup is not in the Store.'};
 const repo=await (options.repo??readStoreRepo)();
 const found=setupOf(repo,id);
 if(!found)return {ok:false,code:'not_found',message:'This Setup is not in the Store any more.'};
 const {item,apps}=found;
 if(apps.length!==item.setup.apps.length)return {ok:false,code:'refused',message:'An app this Setup needs is not in the Store any more.'};
 if(setupHash(item,apps)!==input.hash)return {ok:false,code:'changed',message:'This Setup changed since you saw it. Read what it adds again.'};
 if([...jobs.values()].some(j=>j.owner===ownerId&&!j.done))return {ok:false,code:'busy',message:'Another Setup is being added. Wait until it is ready.'};
 const had=await readRow(ownerId,id);
 if(had)return {ok:false,code:'refused',message:had.state==='added'?'You already have this Setup.':'This Setup is being added.'};
 await q.run('INSERT INTO store_setups(owner_id,setup_id,version,company,state,parts_json) VALUES(?,?,?,?,?,?)',ownerId,id,item.version??'',input.company,'adding','[]');
 const job:SetupJob={id:randomUUID(),owner:ownerId,setup:id,step:'apps',done:false};
 jobs.set(job.id,job);
 void runAdd(job,ownerId,id,item,apps,input,repo,options).catch(()=>undefined);
 return {ok:true,job:job.id,state:'adding'};
}

async function runAdd(job:SetupJob,ownerId:string,id:string,item:StoreManifest&{setup:StoreSetup},apps:StoreManifest[],input:SetupAddInput,repo:RepoRead,options:{restart?:()=>boolean;fetch?:RuntimeFetch}){
 const made:SetupPart[]=[];
 const note=async(p:SetupPart)=>{made.push(p);await saveParts(ownerId,id,made);};
 let restartWanted=false;
 try{
  // 1. Apps it needs that the owner does not have yet (each checked like an add from the Store).
  job.step='apps';
  const have=await installedApps();
  for(const app of apps){
   const key=app.id.slice(6),storeId='store:'+key;
   if(have[key]){await note({kind:'app',key,ref:storeId,mine:false,print:null});continue;}
   const r=await installFromStore(ownerId,storeId,consentHash({id:storeId,version:app.version,permissions:app.permissions}),{repo:async()=>repo,restart:()=>{restartWanted=true;return false;},...(options.fetch?{fetch:options.fetch}:{})});
   if(!r.ok)throw new Error(`${app.name}: ${r.message}`);
   if(r.job){
    for(;;){const j=addJob(r.job);if(!j)throw new Error(`${app.name} could not be added.`);if(j.done){if(!j.ok)throw new Error(`${app.name}: ${j.message||'it could not be added.'}`);break;}await new Promise(res=>setTimeout(res,250));}
   }
   restartWanted=true;
   await note({kind:'app',key,ref:storeId,mine:true,print:null});
  }
  // 2. The team: one agent per member, hired from the member's specialty and linked to it.
  job.step='team';
  const templates=new SpecialtyTemplates();await templates.initialize();
  const library=await templates.list() as Array<{id:string;name:string;revision:number}>;
  const agents=new Map<string,string>();
  for(const m of item.setup.team){
   const t=library.find(x=>slugOf(x.name)===m.specialty&&x.revision>0);
   if(!t)throw new Error(`The specialty for ${m.name} is not in this Girru.`);
   let agentId:string|null=null;
   for(let n=1;n<=9&&!agentId;n++){
    try{agentId=(await templates.hire(ownerId,{templateId:t.id,revision:t.revision,requestId:randomUUID(),name:n===1?m.name:`${m.name} ${n}`,confirmed:true,confirmRisky:false,linked:true})).id;}
    catch(e){if(!(e instanceof AgentNameTakenError))throw e;}
   }
   if(!agentId)throw new Error(`No free name for ${m.name}.`);
   await q.run('UPDATE agents_config SET description=? WHERE id=?',`${m.role}: ${m.job}`,agentId);
   agents.set(m.id,agentId);
   await note({kind:'agent',key:m.id,ref:agentId,mine:true,print:null});
  }
  // 3. Their skills (from the skills that come with Girru), added to what each one has.
  job.step='skills';
  for(const m of item.setup.team){
   const agentId=agents.get(m.id)!,want:string[]=[];
   for(const name of m.skills){const s=await q.one<{id:string}>('SELECT id FROM central_skills WHERE name=?',name);if(!s)throw new Error(`The skill ${name} is not in this Girru.`);want.push(s.id);}
   const now=await centralSkills().assignments(agentId);
   await centralSkills().assign(agentId,[...new Set([...now.selected,...want])],now.revision);
  }
  // 4. What the team knows about the company: one note they all read.
  job.step='about';
  const fact=await addPinnedFact(ownerId,parsePinnedScope('company'),cut(fill(item.setup.about,input.company,input.offer),500),ownerId);
  await note({kind:'note',key:'about',ref:fact.id,mine:true,print:null});
  // 5. The regular work, on the company board; paused when the owner chose not to start it yet.
  job.step='work';
  const board=(await listBoards(ownerId))[0];
  const column=board?await q.one<{id:string}>('SELECT id FROM board_columns WHERE board_id=? ORDER BY position LIMIT 1',board.id):null;
  if(item.setup.work.length&&(!board||!column))throw new Error('The board has no column for the regular work.');
  for(const w of item.setup.work){
   const agentId=agents.get(w.by)!;
   const card=await createCard(ownerId,board!.id,{columnId:column!.id,title:w.title,description:cut(fill(w.ask,input.company,input.offer),5000),agents:[agentId]});
   await note({kind:'task',key:w.id,ref:card.id,board:board!.id,mine:true,print:null});
   await setCardSchedule(ownerId,board!.id,card.id,{every:w.when.repeat,at:w.when.time,...(w.when.repeat==='weekly'?{weekday:SETUP_DAYS.indexOf(w.when.day!)}:{}),agentId,paused:!input.startWork,notify:'important',newChat:true});
  }
  // Fingerprints of everything as added, then it is ready.
  for(const p of made)if(p.mine)p.print=await printOf(ownerId,p);
  await saveParts(ownerId,id,made,'added');
  job.restart=restartWanted?(options.restart?.()?'auto':'manual'):null;
  job.ok=true;job.done=true;
 }catch(e){
  await undo(ownerId,made);
  await q.run('DELETE FROM store_setups WHERE owner_id=? AND setup_id=?',ownerId,id).catch(()=>undefined);
  job.ok=false;job.message=`It could not be added, so nothing was kept. ${String((e as Error)?.message??e).slice(0,300)}`;
  job.restart=restartWanted?'manual':null;job.done=true;
 }
 setTimeout(()=>jobs.delete(job.id),10*60_000).unref?.();
}

/** Takes back parts this Setup made, newest first (a failed add, or Remove after its checks). */
async function undo(ownerId:string,list:SetupPart[]):Promise<string[]>{
 const kept:string[]=[];
 for(const p of [...list].reverse()){
  if(!p.mine)continue;
  try{
   if(p.kind==='task')await q.run('DELETE FROM board_cards WHERE id=?',p.ref);
   else if(p.kind==='note')await removePinnedFact(ownerId,p.ref);
   else if(p.kind==='agent'){
    // The hire's bookkeeping row points at the agent without a cascade.
    await q.run('DELETE FROM template_hire_requests WHERE agent_id=?',p.ref);
    if(await q.one('SELECT id FROM agents_config WHERE id=?',p.ref))await agentConfigs.deleteConfig(userActor({id:ownerId,role:'owner'}),p.ref);
   }else if(p.kind==='app'){
    // An app that already holds data is kept (removing it would need the owner's own OK in My apps).
    const r=await uninstallFromStore(ownerId,p.ref,{});
    if(!r.ok)kept.push(p.key);
   }
  }catch{kept.push(p.key);}
 }
 return kept;
}

/** The Setup's page (SU2/SU5): its state for this owner and every part it added with its state now. */
export async function setupStatus(ownerId:string,id:string,options:{repo?:()=>Promise<RepoRead>}={}):Promise<SetupStatus|null>{
 if(!SLUG.test(id))return null;
 const repo=await (options.repo??readStoreRepo)().catch(():RepoRead=>({index:null,asOf:null,fresh:false}));
 const setup=setupOf(repo,id)?.item.setup??null;
 const row=await readRow(ownerId,id);
 if(!row)return setup?{state:'available',company:null,addedAt:null,version:null,parts:[],job:null}:null;
 const job=[...jobs.values()].find(j=>j.owner===ownerId&&j.setup===id&&!j.done)?.id??null;
 const views:SetupPartView[]=[];
 for(const p of parts(row)){
  const member=setup?.team.find(m=>m.id===p.key),work=setup?.work.find(w=>w.id===p.key);
  const now=p.mine?await printOf(ownerId,p):null;
  const state:PartState=!p.mine?'had':p.kind==='app'?((await installedApps())[p.key]?'as-added':'gone'):now===null?'gone':now===p.print?'as-added':'changed';
  if(p.kind==='agent'){const a=await q.one<{name:string}>('SELECT name FROM agents_config WHERE id=?',p.ref);views.push({kind:p.kind,key:p.key,ref:p.ref,name:a?.name??member?.name??p.key,sub:member?member.role:'',state});}
  else if(p.kind==='task'){const s=await q.one<{paused:number}>('SELECT paused FROM card_schedules WHERE card_id=?',p.ref);views.push({kind:p.kind,key:p.key,ref:p.ref,...(p.board?{board:p.board}:{}),name:work?.title??p.key,sub:work?`${work.when.repeat==='daily'?'Every day':`Every ${DAY_NAMES[work.when.day??'mon']}`} at ${work.when.time}`:'',state,...(state!=='gone'?{on:!!s&&!Number(s.paused)}:{})});}
  else if(p.kind==='note')views.push({kind:p.kind,key:p.key,ref:p.ref,name:`About ${row.company}`,sub:'What the team knows about your company',state});
  else{const app=repo.index?.items.find(x=>x.id==='girru:'+p.key);views.push({kind:p.kind,key:p.key,ref:p.ref,name:app?.name??p.key,sub:p.mine?'Added by this Setup':'You had it already',state});}
 }
 return {state:row.state==='added'?'added':'adding',company:row.company,addedAt:row.added_at,version:row.version,parts:views,job};
}

/**
 * Remove (D4): a backup first, then only what the Setup added and the owner did not change.
 * Agents or tasks the owner changed, apps that hold data and everything the team wrote stay.
 */
export async function removeSetup(ownerId:string,id:string,options:{confirm?:boolean;backup?:()=>Promise<{id:string}>}={}):Promise<SetupResult>{
 if(!SLUG.test(id))return {ok:false,code:'not_found',message:'You do not have this Setup.'};
 const row=await readRow(ownerId,id);
 if(!row)return {ok:false,code:'not_found',message:'You do not have this Setup.'};
 if(row.state!=='added')return {ok:false,code:'busy',message:'This Setup is still being added.'};
 if(options.confirm!==true)return {ok:false,code:'refused',message:'Removing a Setup needs your OK.'};
 let backup:string|null=null;
 try{backup=(await (options.backup??(()=>backUpNow('manual')))()).id;}
 catch(e){if((e as {code?:string})?.code!=='not_supported_on_postgres')return {ok:false,code:'backup_failed',message:'The backup before removing could not be made, so nothing was removed.'};}
 const list=parts(row),others=(await q.all<Row>('SELECT * FROM store_setups WHERE owner_id=? AND setup_id<>?',ownerId,id)).flatMap(parts);
 const go:SetupPart[]=[],kept:string[]=[];
 for(const p of list){
  if(!p.mine)continue;
  // An app another added Setup still uses stays.
  if(p.kind==='app'&&others.some(o=>o.kind==='app'&&o.key===p.key)){kept.push(p.key);continue;}
  if(p.kind!=='app'){const now=await printOf(ownerId,p);if(now===null)continue;if(now!==p.print){kept.push(p.key);continue;}}
  go.push(p);
 }
 const failed=await undo(ownerId,go);
 await q.run('DELETE FROM store_setups WHERE owner_id=? AND setup_id=?',ownerId,id);
 return {ok:true,state:'available',removed:go.map(p=>p.key).filter(k=>!failed.includes(k)),kept:[...kept,...failed],backup};
}
