// MEETING-JOIN-01: one-click meetings (main agent only), the first message names them,
// and the main agent's meeting_attendance tool with the panel's owner gates and Undo.
import test from 'node:test';import assert from 'node:assert/strict';import{mkdtempSync,mkdirSync,writeFileSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';import{pathToFileURL}from'node:url';import{randomBytes,randomUUID}from'node:crypto';
const base=process.cwd(),dir=mkdtempSync(join(tmpdir(),'girru-meeting-join-')),load=f=>import(pathToFileURL(join(base,f)).href);const warm=join(dir,'warm.ts');writeFileSync(warm,'export const ready: boolean = true;');await import(pathToFileURL(warm).href);mkdirSync(join(dir,'.data'));process.chdir(dir);process.env.HOME=dir;process.env.USERPROFILE=dir;process.env.DATABASE_PATH=join(dir,'.data','db.sqlite');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const{getDatabase,closeDatabase}=await load('src/db/database.ts'),db=getDatabase();await db.initialize();
for(const[id,role]of[['owner-a','owner'],['owner-b','owner'],['member','user']])db.prepare('INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,?,?,?)').run(id,id+'@example.test',id,'test',role,'active');
db.prepare('DELETE FROM agents_config').run();
const seed=db.prepare('INSERT INTO agents_config(id,name,department,role,is_primary) VALUES(?,?,?,?,?)');
for(const a of[['main','Main agent',null,'main',1],['sara','Sara','finance','manager',0],['fin-2','Finn','finance','specialist',0],['omar','Omar','legal','manager',0],['leg-2','Lena','legal','specialist',0],['dan','Dana','data','specialist',0]])seed.run(...a);
const M=await load('src/services/meetings.ts'),{default:Fastify}=await import('fastify'),{meetingRoutes}=await load('src/api/routes/meetings.ts'),{generateToken}=await load('src/auth/jwt.ts');
const T=await load('src/tools/meetings/attendance.ts');
const app=Fastify();await app.register(meetingRoutes,{startTurn:async x=>({code:202,body:{runId:x.runId}})});await app.ready();
const call=(method,url,body,who='owner-a')=>app.inject({method,url,payload:body,headers:who?{authorization:'Bearer '+generateToken(who,1)}:{}});
let meeting;
const ctx=(over={})=>({workspaceDir:dir,userId:'owner-a',sessionId:meeting.conversationId,agentId:'main',chatPlan:true,...over});
const present=()=>db.prepare('SELECT agent_id FROM meeting_participants WHERE meeting_id=? AND attending=1 ORDER BY agent_id').all(meeting.id).map(r=>r.agent_id);
test.after(async()=>{await app.close();await(await load('src/services/discovery-fs.ts')).discoveryFs.close();closeDatabase();process.chdir(base);rmSync(dir,{recursive:true,force:true,maxRetries:10});});

test('one click starts a live meeting with only the main agent, owner only',async()=>{
 assert.equal((await call('POST','/api/meetings',{requestId:randomUUID()},'member')).statusCode,403);
 const r=await call('POST','/api/meetings',{requestId:randomUUID()});assert.equal(r.statusCode,201,r.body);meeting=r.json().meeting;
 assert.equal(meeting.title,'Meeting');assert.equal(meeting.objective,'');assert.equal(meeting.state,'active');assert.equal(meeting.count,1);assert.equal(meeting.coordinator.id,'main');
 assert.ok(meeting.cursor>=meeting.count,'no opening round to step through');
 assert.deepEqual(present(),['main']);
 // A meeting with a chosen selection still needs a topic and a question (unchanged contract).
 assert.equal((await call('POST','/api/meetings',{requestId:randomUUID(),title:'',objective:'x',selection:{mode:'all',departments:[],agentIds:[],headsOnly:false}})).statusCode,400);
});

test('the first owner message becomes the question and the title, once',async()=>{
 await M.nameMeetingFromFirstMessage('owner-a',meeting.conversationId,'How much should we keep for outside contracts next year?\nThink about Legal too.');
 const m=(await call('GET','/api/meetings/'+meeting.id)).json().meeting;
 assert.equal(m.title,'How much should we keep for outside contracts next year?');assert.match(m.objective,/Legal too/);
 assert.equal(db.prepare('SELECT title FROM chat_sessions WHERE id=?').get(meeting.conversationId).title,m.title);
 await M.nameMeetingFromFirstMessage('owner-a',meeting.conversationId,'Second message');
 assert.equal((await call('GET','/api/meetings/'+meeting.id)).json().meeting.title,m.title);
 // Another owner's message never names it.
 await M.nameMeetingFromFirstMessage('owner-b',meeting.conversationId,'Hijack');
 assert.equal((await call('GET','/api/meetings/'+meeting.id)).json().meeting.title,m.title);
});

test('meeting_attendance is only for the main agent in the owner\'s own live meeting',async()=>{
 const run=(c,p={who:'everyone'})=>T.meetingAttendanceTool.execute(p,c);
 for(const c of[ctx({agentId:'sara'}),ctx({userId:'owner-b'}),ctx({userId:'member'}),ctx({chatPlan:false}),ctx({toolPolicy:{}}),ctx({taskId:'t'}),ctx({taskRun:{runId:'r',stepIndex:0,idempotencyKey:'k'}}),ctx({delegatedFrom:['main']}),ctx({sessionId:'not-a-meeting'})]){
  const r=await run(c);assert.equal(r.error,'meeting_attendance_refused',JSON.stringify(c));
 }
 assert.equal(await T.meetingHost(ctx({agentId:'sara'})),null);
 assert.equal(T.meetingHostSync(ctx()),true);assert.equal(T.meetingHostSync(ctx({agentId:'omar'})),false);
 assert.deepEqual(present(),['main'],'refused calls changed nothing');
});

test('invite only the heads of Finance and Legal, then Undo restores who was there',async()=>{
 const r=await T.meetingAttendanceTool.execute({who:'departments',departments:['Finance','legal'],heads_only:true},ctx());
 assert.equal(r.error,undefined,JSON.stringify(r));assert.match(r.content[0].text,/Sara \(finance, head\)/);assert.match(r.content[0].text,/Omar \(legal, head\)/);
 const d=r.details.meetingAttendance;assert.deepEqual(d.previous,['main']);assert.deepEqual(d.joined.map(a=>a.id).sort(),['omar','sara']);assert.equal(d.present,3);
 assert.deepEqual(present(),['main','omar','sara']);
 const undo=await call('POST',`/api/meetings/${meeting.id}/attendance`,{requestId:randomUUID(),expectedVersion:d.version,mode:'replace',selection:{mode:'agents',departments:[],agentIds:d.previous,headsOnly:false}});
 assert.equal(undo.statusCode,200,undo.body);assert.deepEqual(undo.json().previous,['main','omar','sara']);assert.deepEqual(present(),['main']);
});

test('names, removal and keep-only; unclear requests are refused with the choices',async()=>{
 let r=await T.meetingAttendanceTool.execute({who:'departments',departments:['Marketing']},ctx());assert.equal(r.error,'meeting_attendance_refused');assert.match(r.content[0].text,/finance, legal|data/);
 r=await T.meetingAttendanceTool.execute({who:'departments',departments:['Data'],heads_only:true},ctx());assert.match(r.content[0].text,/data has no head/);
 r=await T.meetingAttendanceTool.execute({who:'agents',agents:['Lena','fin-2']},ctx());assert.equal(r.error,undefined);assert.deepEqual(present(),['fin-2','leg-2','main']);
 r=await T.meetingAttendanceTool.execute({action:'remove',who:'agents',agents:['Main agent','Lena']},ctx());assert.equal(r.error,undefined);assert.deepEqual(present(),['fin-2','main'],'the main agent always stays');
 r=await T.meetingAttendanceTool.execute({action:'keep_only',who:'everyone',heads_only:true},ctx());assert.equal(r.error,undefined);assert.deepEqual(present(),['main']);
 r=await T.meetingAttendanceTool.execute({who:'agents',agents:['Nobody']},ctx());assert.match(r.content[0].text,/could not tell which agent/);
 r=await T.meetingAttendanceTool.execute({action:'drop',who:'everyone'},ctx());assert.equal(r.error,'meeting_attendance_refused');
});

test('a finished meeting refuses attendance changes',async()=>{
 db.prepare("UPDATE meetings SET state='completed' WHERE id=?").run(meeting.id);
 const r=await T.meetingAttendanceTool.execute({who:'everyone'},ctx());assert.equal(r.error,'meeting_attendance_refused');
 db.prepare("UPDATE meetings SET state='active' WHERE id=?").run(meeting.id);
});

test('the tool is offered only to the main agent: of the meeting, or of the owner\'s own ordinary chat (INVITE-ANY-CHAT-01)',async()=>{
 const{createAgentToolsRegistry}=await load('src/tools/index.ts');
 const names=async c=>(await createAgentToolsRegistry(c)).getAll().map(t=>t.name);
 assert.ok((await names(ctx())).includes('meeting_attendance'));
 assert.ok(!(await names(ctx({agentId:'sara'}))).includes('meeting_attendance'));
 const other=randomUUID();db.prepare('INSERT INTO chat_sessions(id,user_id,title,model,agent_id) VALUES(?,?,?,?,?)').run(other,'owner-a','Chat','default','main');
 assert.ok((await names(ctx({sessionId:other}))).includes('meeting_attendance'),'the ordinary chat\'s own agent may invite');
 assert.ok(!(await names(ctx({sessionId:other,agentId:'sara'}))).includes('meeting_attendance'),'never another agent of that chat');
 const reg=await createAgentToolsRegistry(ctx({sessionId:other,agentId:'sara'}));const r=await reg.execute('meeting_attendance',{who:'everyone'});assert.ok(r.error,'refused for an agent that is not the chat\'s own');
});

test('chat suggestions: "department heads" means every head; one unnamed department still asks',async()=>{
 const A=await load('src/services/meeting-attendance.ts'),all={mode:'all',departments:[],agentIds:[],headsOnly:true};
 assert.deepEqual(A.attendanceCommand('Invite the department heads',['finance','legal']),{mode:'invite',selection:all});
 assert.deepEqual(A.attendanceCommand('Invite everyone',['finance','legal']),{mode:'invite',selection:{...all,headsOnly:false}});
 assert.equal(A.attendanceCommand('Invite the head of the department',['finance','legal']),'clarify');
 assert.deepEqual(A.attendanceCommand('Invite the finance department heads',['finance','legal']).selection,{mode:'departments',departments:['finance'],agentIds:[],headsOnly:true});
});
