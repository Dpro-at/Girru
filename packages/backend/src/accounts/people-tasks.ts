/**
 * CP17 D: tasks with people from other Girru accounts.
 *
 * A person's computer may only offer a task or return an answer. Nothing runs until this
 * computer's owner allowed it: once, in a project the owner picks, or always for one friend in
 * one project (person-task-rules.ts). The friend never picks or learns the project. The task runs
 * in a normal "Ask me" chat of the owner's own agent. Only the task text goes out. The answer
 * never leaves by itself: the owner reads the draft (secrets removed, at most 8000 characters),
 * may edit it, and presses Send answer. Never agents, settings, memory, chats, files or
 * backups. The relay passes messages and stores nothing.
 */
import {createHash,randomUUID} from 'node:crypto';
import type {Actor} from '../repositories/actor.js';
import {lockName,one,q,run,sql} from '../repositories/sql-steps.js';
import {markFriendTask} from '../services/person-task-chat.js';
import {createConversationStep,deleteConversation,findConversation,listProjects} from '../repositories/chat-conversations.js';
import {chosenProject,dropPersonTaskRule,keepPersonTaskRule,personTaskRule,personTaskRules} from './person-task-rules.js';
import type {ComputerOwnerChannel} from '../devices/control-channel.js';
import {deviceIdOf} from '../phone/protocol/encoding.js';
import {peerKey} from '../phone/protocol/e2e.js';
import {chatRuns} from '../services/chat-runs.js';
import {onSessionRunFinished} from '../services/session-run-hooks.js';
import {redactImportText} from '../memory/import/redact.js';

export const PERSON_TASK_CHARS=4000;
export const PERSON_ANSWER_CHARS=8000;
const MAX_WAITING_PER_PERSON=20;
/** "Always allow" starts no more while this many of the friend's tasks run or wait for the owner's answer; the next ones wait for Allow. */
const MAX_OPEN_ALWAYS=3;
/** People get their own small pool of relay slots, so they can never use up the owner's own computers' slots. */
const MAX_PEOPLE_PINS=40;

/** What the account service shares about a person's computer: only its key (to seal and deliver) and whether it is on. */
export interface PeopleComputer {publicKey:string;presence:string;viaGoogle?:boolean;/** Their main computer: what friends send goes there. Absent from older services and while they have not chosen one. */main?:boolean}
export interface PeopleLink {linkId:string;person:{publicId:string;nickname:string|null};computers:PeopleComputer[]}
export interface PersonTaskRow {id:string;user_id:string;account_id:string;direction:'out'|'in';link_id:string;person_id:string;person_name:string;device_id:string;text:string;state:'waiting'|'running'|'review'|'done'|'declined'|'failed';answer:string;session_id:string|null;delivered:number;created_at:number;updated_at:number}

interface Deps {
  ownerId:()=>string;
  scope:()=>string;
  actor:()=>Actor;
  control:()=>ComputerOwnerChannel|null;
  /** The linked people from the account service (cached by the caller for a few seconds unless forced). */
  linked:(force:boolean)=>Promise<PeopleLink[]>;
  /** This computer's task setup, if chosen: its agent does the task; its project is only suggested, the owner picks. */
  destination:()=>{projectId?:string|null;agentId?:string|null}|null;
  start?:typeof import('../api/routes/chat-conversations.js').startTurn;
}

const nameOf=(p:PeopleLink['person'])=>p.nickname??p.publicId;
const peerOf=(c:PeopleComputer)=>deviceIdOf(peerKey(c.publicKey));
const ID=/^[a-f0-9-]{36}$/;
/** Names one received task on this computer only, when its id alone does not. Never a valid wire id, so no sender can offer one. */
const LOCAL_REF=/^ref-[a-f0-9]{64}$/;
const localRef=(r:PersonTaskRow)=>'ref-'+createHash('sha256').update(JSON.stringify(['girru-people-task-ref-v1',r.user_id,r.account_id,r.device_id,r.link_id,r.id])).digest('hex');
/** Ids that more than one computer used for a task it sent here (parameters: owner, account). */
const SHARED_IDS="SELECT id FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' GROUP BY id HAVING COUNT(*)>1";
/** One friend link of one owner and account: starting their tasks and changing their permission happen one after another. */
const linkLock=(userId:string,accountId:string,linkId:string)=>`people-tasks:${userId}:${accountId}:${linkId}`;
function cleanAnswer(text:string){return redactImportText(text).text.replace(/\[SECRET:[^\]]+\]/gi,'[redacted]').slice(0,PERSON_ANSWER_CHARS);}

export class PeopleTasks {
  private stopHook:(()=>void)|null=null;
  /** Computers this module pinned for linked people (never the owner's own computers). */
  private peoplePins=new Set<string>();
  private pinnedOn:ComputerOwnerChannel|null=null;
  private retrying:Promise<void>|null=null;
  constructor(private deps:Deps){}

  start(){if(!this.stopHook)this.stopHook=onSessionRunFinished((sessionId,runId,status)=>this.sessionFinished(sessionId,runId,status));}
  stop(){this.stopHook?.();this.stopHook=null;}

  /** Pins linked people's computers so the relay lets them reach this one. A computer added by Google sign-in alone counts only after its owner confirmed it (Keep or a code compare on another of their computers). Every task still waits for Allow, every answer for Send. */
  async pinLinked(force=false){
    const control=this.deps.control();if(!control)return [];
    /* After a new sign-in there is a new channel and nobody is known to it yet. */
    if(this.pinnedOn!==control){this.pinnedOn=control;this.peoplePins.clear();}
    const links=await this.deps.linked(force);
    if(this.pinnedOn!==control)return links;
    /* Rebuilt from the current links each time: a removed person's computers lose their slot at once. */
    const wanted=new Map<string,string>();
    /* Main computers first, so they are never the ones without a place. */const all=links.flatMap(l=>l.computers.filter(c=>!c.viaGoogle)).sort((x,y)=>(y.main?1:0)-(x.main?1:0));for(const c of all)if(wanted.size<MAX_PEOPLE_PINS)wanted.set(peerOf(c),c.publicKey);
    for(const id of [...this.peoplePins])if(!wanted.has(id)){control.unpin(id);this.peoplePins.delete(id);}
    for(const [id,key] of wanted){if(this.peoplePins.has(id)||control.pinnedPublicKey(id))continue;try{control.pin(key);this.peoplePins.add(id);}catch{/* the channel is full: this one waits */}}
    /* Not waited for: a computer that is off takes seconds to give up, and the list is needed now. */
    this.retrying??=this.retryUndelivered().catch(()=>{}).finally(()=>{this.retrying=null;});
    return links;
  }

  private where(){return [this.deps.ownerId(),this.deps.scope()] as const;}
  private async row(direction:'out'|'in',deviceId:string,id:string){const [u,a]=this.where();return q.one<PersonTaskRow>('SELECT * FROM people_tasks WHERE user_id=? AND account_id=? AND direction=? AND device_id=? AND id=?',u,a,direction,deviceId,id);}
  /** Changes one task, in the account it was read from, and only while it is still in one of the two `from` states and in the same chat: a late writer never undoes a newer choice. */
  private async set(r:PersonTaskRow,fields:Partial<Pick<PersonTaskRow,'state'|'answer'|'delivered'>>,from:readonly [PersonTaskRow['state'],PersonTaskRow['state']]){
    const next={...r,...fields};
    return (await q.run("UPDATE people_tasks SET state=?,answer=?,delivered=?,updated_at=? WHERE user_id=? AND account_id=? AND direction=? AND device_id=? AND link_id=? AND id=? AND COALESCE(session_id,'')=? AND state IN (?,?)",next.state,next.answer,next.delivered,Date.now(),r.user_id,r.account_id,r.direction,r.device_id,r.link_id,r.id,r.session_id??'',...from)).changes===1;
  }

  /** The owner's list: tasks sent to people and tasks people sent here (newest first). Received tasks that share an id carry their local reference instead, so each one can still be answered. */
  async list(){const [u,a]=this.where(),rows=await q.all<PersonTaskRow>('SELECT * FROM people_tasks WHERE user_id=? AND account_id=? ORDER BY created_at DESC LIMIT 100',u,a),shared=new Set((await q.all<{id:string}>(SHARED_IDS,u,a)).map(x=>x.id));return rows.map(r=>({id:r.direction==='in'&&shared.has(r.id)?localRef(r):r.id,direction:r.direction,linkId:r.link_id,person:{publicId:r.person_id,name:r.person_name},text:r.text,state:r.state,answer:r.answer,sessionId:r.direction==='in'?r.session_id:null,createdAt:r.created_at,updatedAt:r.updated_at}));}

  /** Sends a task to one of the person's computers that is on now; nothing waits on the relay. */
  async send(linkId:unknown,text:unknown){
    const control=this.deps.control();if(!control)throw Error('account_sign_in_required');
    if(typeof linkId!=='string'||!ID.test(linkId))throw Error('account_input_invalid');
    const body=typeof text==='string'?text.trim():'';if(!body||body.length>PERSON_TASK_CHARS)throw Error('account_people_task_text');
    const link=(await this.pinLinked(true)).find(l=>l.linkId===linkId);if(!link)throw Error('account_people_unavailable');
    const main=link.computers.filter(c=>c.main&&!c.viaGoogle),targets=(main.length?main:link.computers.filter(c=>!c.viaGoogle)).sort((x,y)=>(y.presence==='online'?1:0)-(x.presence==='online'?1:0));
    if(!targets.length)throw Error('account_people_offline');
    const id=randomUUID(),[u,a]=this.where(),now=Date.now();
    for(const target of targets){
      const device=peerOf(target);
      try{
        const r=await control.request(device,'person.task.offer',{taskId:id,text:body});
        if(r?.received!==true)continue;
        await q.run("INSERT INTO people_tasks(id,user_id,account_id,direction,link_id,person_id,person_name,device_id,text,state,answer,session_id,delivered,created_at,updated_at) VALUES(?,?,?,'out',?,?,?,?,?,'waiting','',NULL,1,?,?)",id,u,a,link.linkId,link.person.publicId,nameOf(link.person),device,body,now,now);
        return {sent:true,taskId:id,to:{name:nameOf(link.person)}};
      }catch{/* That computer is off or did not answer: try the next one. */}
    }
    throw Error('account_people_offline');
  }

  /** A request from another computer on the shared channel; only linked people's computers get here. */
  async receive(peer:string,request:{operation:string;input:unknown}){
    const links=await this.deps.linked(false).then(l=>l.some(x=>x.computers.some(c=>!c.viaGoogle&&peerOf(c)===peer))?l:this.deps.linked(true));
    const link=links.find(l=>l.computers.some(c=>!c.viaGoogle&&peerOf(c)===peer));
    if(!link)throw Error('account_people_unavailable');
    const input=request.input as Record<string,unknown>;
    if(!input||typeof input!=='object'||Array.isArray(input))throw Error('account_input_invalid');
    const [u,a]=this.where(),now=Date.now();
    if(request.operation==='person.task.offer'){
      if(Object.keys(input).sort().join(',')!=='taskId,text'||typeof input.taskId!=='string'||!ID.test(input.taskId)||typeof input.text!=='string')throw Error('account_input_invalid');
      const text=input.text.trim();if(!text||text.length>PERSON_TASK_CHARS)throw Error('account_input_invalid');
      if(await this.row('in',peer,input.taskId))return {received:true};
      const waiting=await q.one<{n:number}>("SELECT COUNT(*) AS n FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND person_id=? AND state='waiting'",u,a,link.person.publicId);
      if(Number(waiting?.n??0)>=MAX_WAITING_PER_PERSON)throw Error('account_people_capacity');
      const added=await q.run("INSERT INTO people_tasks(id,user_id,account_id,direction,link_id,person_id,person_name,device_id,text,state,answer,session_id,delivered,created_at,updated_at) VALUES(?,?,?,'in',?,?,?,?,?,'waiting','',NULL,1,?,?) ON CONFLICT DO NOTHING",input.taskId,u,a,link.linkId,link.person.publicId,nameOf(link.person),peer,text,now,now);
      /* Only the offer that was really new may start by itself, once. The friend's computer is answered first and is not told. */
      if(added.changes===1){const r=await this.row('in',peer,input.taskId);if(r)this.background(this.startAlways(r));}
      return {received:true};
    }
    if(request.operation==='person.task.answer'){
      if(Object.keys(input).sort().join(',')!=='answer,state,taskId'||typeof input.taskId!=='string'||!ID.test(input.taskId)||!['done','declined','failed'].includes(String(input.state))||typeof input.answer!=='string')throw Error('account_input_invalid');
      const r=await this.row('out',peer,input.taskId);
      if(!r||r.link_id!==link.linkId)throw Error('account_people_unavailable');
      if(r.state==='waiting'||r.state==='running')await this.set(r,{state:input.state as PersonTaskRow['state'],answer:input.answer.slice(0,PERSON_ANSWER_CHARS)},['waiting','running']);
      return {received:true};
    }
    throw Error('account_input_invalid');
  }

  /** What the owner chooses from: their own projects by name, and the friends they always allow. Folders are never listed. */
  async setup(){
    const [u,a]=this.where(),projects=(await listProjects(u)).slice(0,200).map(p=>({id:p.id,name:p.name})),wanted=this.deps.destination()?.projectId;
    const rules=await sql().read(personTaskRules(u,a)),links=rules.length?await this.deps.linked(false).catch(()=>null):null;
    return {projects,suggestedProjectId:projects.some(p=>p.id===wanted)?wanted!:null,rules:await Promise.all(rules.map(async r=>{
      const project=await sql().read(chosenProject(u,r.project_id)),friend=!links||links.some(l=>l.linkId===r.link_id&&l.person.publicId===r.person_id);
      return {linkId:r.link_id,person:{publicId:r.person_id,name:r.person_name},project:{id:r.project_id,name:project?.name??null},state:!friend?'friend_gone' as const:project?.print!==r.project_print?'project_changed' as const:'active' as const,createdAt:r.created_at};
    }))};
  }

  /** Allow: the task runs here in the project the owner picked. `always` also allows this friend's next tasks in that project. */
  async allow(taskId:unknown,projectId:unknown,always:unknown=false){
    if(always!==undefined&&typeof always!=='boolean')throw Error('account_input_invalid');
    if(typeof projectId!=='string'||!projectId||projectId.length>128)throw Error('account_people_project_required');
    /* Read before anything is waited for: "Stop always" pressed from here on wins over this choice. */
    const stops=new Map(this.stops);
    const r=await this.incoming(taskId);if(r.state!=='waiting')throw Error('account_people_unavailable');
    const started=await this.begin(r,projectId,false);
    if(always!==true)return {allowed:true,sessionId:started.sessionId,always:false};
    /* The task already runs: a choice that could not be kept only means the next one asks again. */
    const lock=linkLock(started.userId,started.accountId,r.link_id),current=()=>this.stops.get(lock)===stops.get(lock);
    const kept=await sql().tx(function*(){
      yield* lockName(lock);
      if(!current())throw Error('account_people_rule_changed');
      yield* keepPersonTaskRule(started.userId,started.accountId,{link_id:r.link_id,person_id:r.person_id,person_name:r.person_name,project_id:projectId,project_print:started.projectPrint});
    }).then(()=>true,()=>false);
    /* Taken back while it was being kept: the rule is already gone again, or goes next. */
    return {allowed:true,sessionId:started.sessionId,always:kept&&current()};
  }

  /** How often "Always allow" was taken back per friend link, so a choice that is still starting cannot bring it back. */
  private stops=new Map<string,number>();
  /** The owner takes "Always allow" back: this friend's next task waits again. */
  async stopAlways(linkId:unknown){
    if(typeof linkId!=='string'||!ID.test(linkId))throw Error('account_input_invalid');
    const [u,a]=this.where(),lock=linkLock(u,a,linkId);
    this.stops.set(lock,(this.stops.get(lock)??0)+1);
    await sql().tx(function*(){yield* lockName(lock);yield* dropPersonTaskRule(u,a,linkId);});
    return {stopped:true};
  }

  /** Tried once, when the task arrives. Whatever does not fit any more leaves it waiting for the owner. */
  private async startAlways(r:PersonTaskRow){
    const [u,a]=this.where(),rule=await sql().read(personTaskRule(u,a,r.link_id));
    if(rule)await this.begin(r,rule.project_id,true);
  }
  private starting=new Set<Promise<void>>();
  private background(work:Promise<void>){
    const job:Promise<void>=work.catch(e=>{const m=e instanceof Error?e.message:'';console.warn('account_people_task_waits',/^[a-z0-9_]{1,80}$/.test(m)?m:'unknown');}).finally(()=>{this.starting.delete(job);});
    this.starting.add(job);
  }
  /** Everything that started by itself so far is decided. */
  async settled(){while(this.starting.size)await Promise.all([...this.starting]);}

  /** Checks the link with the account now, then takes the task and makes its chat in one step, so it can never start twice. */
  private async begin(r:PersonTaskRow,projectId:string,byRule:boolean){
    const [u,a]=this.where(),links=await this.deps.linked(true);
    if(!links.some(l=>l.linkId===r.link_id&&l.person.publicId===r.person_id&&l.computers.some(c=>!c.viaGoogle&&peerOf(c)===r.device_id)))throw Error('account_people_link_changed');
    const [nowUser,nowAccount]=this.where();if(nowUser!==u||nowAccount!==a)throw Error('account_runtime_changed');
    const agentId=this.deps.destination()?.agentId??null,chatId=randomUUID();
    const title=`From ${r.person_name}: ${r.text.replace(/\s+/g,' ').slice(0,60)}`;
    const project=await sql().tx(function*(){
      /* Held until the task is taken, so two offers can never both count the same free place. */
      yield* lockName(linkLock(u,a,r.link_id));
      const found=yield* chosenProject(u,projectId);if(!found)throw Error('account_people_project_missing');
      if(byRule){
        const rule=yield* personTaskRule(u,a,r.link_id);
        if(!rule||rule.person_id!==r.person_id||rule.project_id!==projectId||rule.project_print!==found.print)throw Error('account_people_rule_changed');
        const open=yield* one<{n:number}>("SELECT COUNT(*) AS n FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND link_id=? AND state IN ('running','review')",u,a,r.link_id);
        if(Number(open?.n??0)>=MAX_OPEN_ALWAYS)throw Error('account_people_capacity');
      }
      const taken=yield* run("UPDATE people_tasks SET state='running',session_id=?,updated_at=? WHERE user_id=? AND account_id=? AND direction='in' AND device_id=? AND link_id=? AND id=? AND state='waiting'",chatId,Date.now(),u,a,r.device_id,r.link_id,r.id);
      if(taken.changes!==1)throw Error('account_people_unavailable');
      yield* createConversationStep(u,{title,agentId,projectId,mode:'ask'},chatId);yield* markFriendTask(u,chatId);
      return found;
    });
    const message=`${r.text}\n\n(A task from ${r.person_name}, a person you work with on another Girru account. Only your final answer goes back to them, so end with a clear, short report. Never include secrets, keys or private notes.)`;
    const runId=`person-${randomUUID()}`;/* Only this run and later runs in this one chat can fill the draft; the owner still sends it. */
    /* Asked again until the run really begins: the owner may have ended the task, or taken "Always allow" back, in between. */
    const canStart=()=>sql().read((function*(){
      const mine=yield* one<{state:string}>("SELECT state FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND device_id=? AND link_id=? AND id=? AND session_id=?",u,a,r.device_id,r.link_id,r.id,chatId);
      if(mine?.state!=='running')return false;
      if(!byRule)return true;
      const rule=yield* personTaskRule(u,a,r.link_id);
      return !!rule&&rule.person_id===r.person_id&&rule.project_id===projectId&&rule.project_print===project.print;
    })());
    let accepted=false;
    try{
      const c=await findConversation(u,chatId),start=this.deps.start??(await import('../api/routes/chat-conversations.js')).startTurn;
      if(c&&await canStart())accepted=(await start({userId:u,role:'owner',c,runId,message,displayMessage:r.text,canStart,onFinished:async status=>{await this.sessionFinished(chatId,runId,status);}})).code===202;
    }catch{/* decided below */}
    /* Back to waiting only when nothing runs: a start that failed halfway must not run a second time. */
    if(!accepted&&!chatRuns.get(runId)){
      const back=await q.run("UPDATE people_tasks SET state='waiting',session_id=NULL,updated_at=? WHERE user_id=? AND account_id=? AND direction='in' AND device_id=? AND link_id=? AND id=? AND state='running' AND session_id=?",Date.now(),u,a,r.device_id,r.link_id,r.id,chatId);
      if(back.changes===1)await deleteConversation(u,chatId).catch(()=>false);
      /* Also when the owner ended the task meanwhile: it stays ended, but it never counts as started. */
      throw Error('account_people_task_start');
    }
    return {userId:u,accountId:a,sessionId:chatId,projectPrint:project.print};
  }

  async decline(taskId:unknown){const r=await this.incoming(taskId);if(r.state!=='waiting')throw Error('account_people_unavailable');await this.finish(r,'declined','');return {declined:true};}

  private async incoming(taskId:unknown){
    const [u,a]=this.where();
    if(typeof taskId==='string'&&LOCAL_REF.test(taskId)){
      const r=(await q.all<PersonTaskRow>(`SELECT * FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND id IN (${SHARED_IDS})`,u,a,u,a)).find(x=>localRef(x)===taskId);
      if(!r)throw Error('account_people_unavailable');return r;
    }
    if(typeof taskId!=='string'||!ID.test(taskId))throw Error('account_input_invalid');
    /* The id comes from the sender, so two computers can use the same one. Then the id alone does not say which task is meant: nothing happens, only the local reference from the list works. */
    const found=await q.all<PersonTaskRow>("SELECT * FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND id=? LIMIT 2",u,a,taskId);
    if(found.length!==1)throw Error('account_people_unavailable');return found[0]!;
  }

  /** A run in a person's task chat ended: its reply becomes the draft answer the owner reviews.
   *  Nothing is sent from here; a later run in the same chat only replaces the draft. */
  private async sessionFinished(sessionId:string,runId:string,status:string){
    const [u,a]=this.where();
    const r=await q.one<PersonTaskRow>("SELECT * FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND session_id=? AND state IN ('running','review')",u,a,sessionId);
    if(!r)return;
    if(status==='complete'){
      const waits=await q.one<{n:number}>("SELECT COUNT(*) AS n FROM tool_approvals WHERE user_id=? AND session_id=? AND status='pending'",u,sessionId).catch(()=>({n:0}));
      if(Number(waits?.n??0)>0)return;
    }
    const draft=status==='complete'?cleanAnswer(chatRuns.get(runId)?.answer??''):'';
    await this.set(r,{state:'review',answer:draft||r.answer},['running','review']);
  }

  /** The owner read the draft and sends it (edited or not); it is cleaned once more before it leaves. */
  async sendAnswer(taskId:unknown,text:unknown){
    const r=await this.incoming(taskId);if(r.state!=='review'&&r.state!=='running')throw Error('account_people_unavailable');
    const answer=typeof text==='string'?cleanAnswer(text.trim()):'';if(!answer)throw Error('account_people_task_text');
    await this.finish(r,'done',answer);return {sent:true};
  }
  /** The owner chose not to send an answer: the person only learns it did not finish. */
  async dropAnswer(taskId:unknown){const r=await this.incoming(taskId);if(r.state!=='review'&&r.state!=='running')throw Error('account_people_unavailable');await this.finish(r,'failed','It did not finish on their computer.');return {sent:false};}

  private async finish(r:PersonTaskRow,state:'done'|'declined'|'failed',answer:string){
    /* Only from where the owner saw it: No and Allow at the same moment, or Send pressed twice, count once. */
    if(!await this.set(r,{state,answer,delivered:0},state==='declined'?['waiting','waiting']:['running','review']))throw Error('account_people_unavailable');
    /* Pins the person's computers if needed, then sends every answer still waiting (this one included). */
    await this.pinLinked(false).catch(()=>{});
  }
  private async deliver(r:PersonTaskRow){
    const control=this.deps.control();if(!control)return;
    const res=await control.request(r.device_id,'person.task.answer',{taskId:r.id,state:r.state,answer:r.answer});
    if(res?.received===true)await this.set(r,{delivered:1},[r.state,r.state]);
  }
  /** Answers that could not reach a person's computer go when it is seen again. */
  async retryUndelivered(){const [u,a]=this.where();for(const r of await q.all<PersonTaskRow>("SELECT * FROM people_tasks WHERE user_id=? AND account_id=? AND direction='in' AND delivered=0 LIMIT 10",u,a))await this.deliver(r).catch(()=>{});}
}
