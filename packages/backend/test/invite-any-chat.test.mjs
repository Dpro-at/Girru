// INVITE-ANY-CHAT-01: the owner's main agent invites (and dismisses) agents in an ordinary chat and in a
// project chat, not only in meetings. The first invitation makes the chat a live meeting on the SAME
// conversation (in_chat=1): it keeps its project and sidebar place. Owner gates unchanged.
import test from 'node:test';import assert from 'node:assert/strict';import{mkdtempSync,mkdirSync,writeFileSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';import{pathToFileURL}from'node:url';import{randomBytes,randomUUID}from'node:crypto';
const base=process.cwd(),dir=mkdtempSync(join(tmpdir(),'girru-invite-any-chat-')),load=f=>import(pathToFileURL(join(base,f)).href);const warm=join(dir,'warm.ts');writeFileSync(warm,'export const ready: boolean = true;');await import(pathToFileURL(warm).href);mkdirSync(join(dir,'.data'));process.chdir(dir);process.env.HOME=dir;process.env.USERPROFILE=dir;process.env.DATABASE_PATH=join(dir,'.data','db.sqlite');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const{getDatabase,closeDatabase}=await load('src/db/database.ts'),db=getDatabase();await db.initialize();
for(const[id,role]of[['owner-a','owner'],['owner-b','owner'],['member','user']])db.prepare('INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,?,?,?)').run(id,id+'@example.test',id,'test',role,'active');
db.prepare('DELETE FROM agents_config').run();
const seed=db.prepare('INSERT INTO agents_config(id,name,department,role,is_primary) VALUES(?,?,?,?,?)');
for(const a of[['main','Main agent',null,'main',1],['sara','Sara','finance','manager',0],['fin-2','Finn','finance','specialist',0],['omar','Omar','legal','manager',0],['leg-2','Lena','legal','specialist',0]])seed.run(...a);
const T=await load('src/tools/meetings/attendance.ts'),M=await load('src/services/meetings.ts');
const{default:Fastify}=await import('fastify'),{meetingRoutes}=await load('src/api/routes/meetings.ts'),{generateToken}=await load('src/auth/jwt.ts');
const{withStatus}=await load('src/api/routes/chat-conversations.ts'),{findConversation}=await load('src/repositories/chat-conversations.ts');
const app=Fastify();await app.register(meetingRoutes,{startTurn:async x=>({code:202,body:{runId:x.runId}})});await app.ready();
const call=(method,url,body,who='owner-a')=>app.inject({method,url,payload:body,headers:who?{authorization:'Bearer '+generateToken(who,1)}:{}});
const chat=(user='owner-a',agent='main',project=null,title='Budget questions')=>{const id=randomUUID();db.prepare('INSERT INTO chat_sessions(id,user_id,title,model,agent_id,project_id) VALUES(?,?,?,?,?,?)').run(id,user,title,'default',agent,project);return id;};
const ctx=(sessionId,over={})=>({workspaceDir:dir,userId:'owner-a',sessionId,agentId:'main',chatPlan:true,...over});
const meetingOf=id=>db.prepare('SELECT * FROM meetings WHERE conversation_id=?').get(id);
const present=id=>db.prepare('SELECT p.agent_id FROM meeting_participants p JOIN meetings m ON m.id=p.meeting_id WHERE m.conversation_id=? AND p.attending=1 ORDER BY p.agent_id').all(id).map(r=>r.agent_id);
const tool=(p,c)=>T.meetingAttendanceTool.execute(p,c);
test.after(async()=>{await app.close();await(await load('src/services/discovery-fs.ts')).discoveryFs.close();closeDatabase();process.chdir(base);rmSync(dir,{recursive:true,force:true,maxRetries:10});});

test('inviting in an ordinary chat makes it a live meeting on the same chat, which stays in Recents',async()=>{
 const plain=chat();
 assert.equal(T.meetingHostSync(ctx(plain)),true,'offered to the chat\'s own agent');
 const r=await tool({who:'departments',departments:['Finance'],heads_only:true},ctx(plain));
 assert.equal(r.error,undefined,JSON.stringify(r));assert.match(r.content[0].text,/Joined: Sara \(finance, head\)/);
 const m=meetingOf(plain);assert.ok(m,'meeting attached to this chat');assert.equal(m.in_chat,1);assert.equal(m.state,'active');assert.equal(m.coordinator_agent_id,'main');
 assert.deepEqual(present(plain),['main','sara']);
 assert.equal(r.details.meetingAttendance.meetingId,m.id);assert.equal(r.details.meetingAttendance.inChat,true);assert.deepEqual(r.details.meetingAttendance.previous,['main']);
 const row=db.prepare('SELECT title,project_id,agent_id FROM chat_sessions WHERE id=?').get(plain);
 assert.deepEqual({...row},{title:'Budget questions',project_id:null,agent_id:'main'},'the chat keeps its title, project and agent');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_sessions WHERE user_id=?').get('owner-a').n,1,'no new conversation');
 // The next owner message does not rename the chat (the objective is already set).
 await M.nameMeetingFromFirstMessage('owner-a',plain,'What should we cut first?');
 assert.equal(db.prepare('SELECT title FROM chat_sessions WHERE id=?').get(plain).title,'Budget questions');
 // Sidebar: marked as a chat with guests, not as a meeting.
 const [listed]=await withStatus('owner-a',[await findConversation('owner-a',plain)]);
 assert.deepEqual(listed.meeting,{id:m.id,state:'active',inChat:true});
 // The People pane reads the same meeting record.
 const read=(await call('GET','/api/meetings?conversationId='+plain)).json().meetings[0];assert.equal(read.id,m.id);assert.equal(read.inChat,true);assert.equal(read.count,2);
 // A second invitation reuses the same meeting.
 const again=await tool({who:'agents',agents:['Lena']},ctx(plain));assert.equal(again.error,undefined);
 assert.equal(meetingOf(plain).id,m.id);assert.deepEqual(present(plain),['leg-2','main','sara']);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM meetings WHERE conversation_id=?').get(plain).n,1);
});

test('inviting in a project chat keeps the project; dismiss updates the roster and version',async()=>{
 db.prepare('INSERT INTO chat_projects(id,user_id,name,slug) VALUES(?,?,?,?)').run('proj-1','owner-a','Website','website');
 const code=chat('owner-a','main','proj-1','Fix the checkout');
 let r=await tool({who:'agents',agents:['Omar','Finn']},ctx(code));assert.equal(r.error,undefined,JSON.stringify(r));
 assert.equal(db.prepare('SELECT project_id FROM chat_sessions WHERE id=?').get(code).project_id,'proj-1');
 const m=meetingOf(code);assert.equal(m.in_chat,1);assert.deepEqual(present(code),['fin-2','main','omar']);
 const before=Number(m.version);
 r=await tool({action:'remove',who:'agents',agents:['Omar']},ctx(code));assert.equal(r.error,undefined);assert.match(r.content[0].text,/Left: Omar/);
 assert.deepEqual(present(code),['fin-2','main']);assert.ok(Number(meetingOf(code).version)>before,'version moves so the People pane refreshes');
 // "Dismiss everyone" leaves only the main agent.
 r=await tool({action:'remove',who:'everyone'},ctx(code));assert.equal(r.error,undefined);assert.deepEqual(present(code),['main']);
 const roster=(await call('GET','/api/meetings/roster?meetingId='+m.id)).json();assert.deepEqual(roster.agents.map(a=>a.id),['main']);
 const [listed]=await withStatus('owner-a',[await findConversation('owner-a',code)]);assert.equal(listed.projectId,'proj-1');assert.equal(listed.meeting.inChat,true);
});

test('dismissing in a chat without guests changes nothing and starts no meeting',async()=>{
 const plain=chat();
 for(const action of['remove','keep_only']){const r=await tool({action,who:'everyone'},ctx(plain));assert.equal(r.error,undefined);assert.match(r.content[0].text,/Nobody else is in this chat/);}
 assert.equal(meetingOf(plain),undefined);
});

test('owner gates: other people\'s chats, other agents, channels, tasks and delegated runs are refused',async()=>{
 const own=chat(),theirs=chat('owner-b'),members=chat('member'),archived=chat();
 db.prepare("UPDATE chat_sessions SET archived_at=CURRENT_TIMESTAMP WHERE id=?").run(archived);
 const cases=[ctx(own,{agentId:'sara'}),ctx(theirs),ctx(theirs,{userId:'owner-a'}),ctx(members,{userId:'member'}),ctx(own,{chatPlan:false}),ctx(own,{toolPolicy:{}}),ctx(own,{taskId:'t'}),ctx(own,{taskRun:{runId:'r',stepIndex:0,idempotencyKey:'k'}}),ctx(own,{delegatedFrom:['main']}),ctx(own,{delegation:{leadAgentId:'main',runId:'r',cardId:null,taskNo:null,conversationId:own}}),ctx(archived),ctx('no-such-chat')];
 for(const c of cases){const r=await tool({who:'everyone'},c);assert.equal(r.error,'meeting_attendance_refused',JSON.stringify(c));assert.equal(T.meetingHostSync(c),false,JSON.stringify(c));}
 for(const id of[own,theirs,members,archived])assert.equal(meetingOf(id),undefined,'refused calls start nothing');
 const{createAgentToolsRegistry}=await load('src/tools/index.ts');
 assert.ok(!(await createAgentToolsRegistry(ctx(own,{toolPolicy:{kind:'channel',channel:'telegram',conversationId:own,allowedDestinations:[],allowedTools:new Set(['meeting_attendance'])}}))).getAll().some(t=>t.name==='meeting_attendance'),'never offered in a channel turn');
});

test('the app and MCP can attach guests to an owner chat over HTTP (owner only, idempotent)',async()=>{
 const plain=chat(),theirs=chat('owner-b');
 assert.equal((await call('POST','/api/meetings',{requestId:randomUUID(),conversationId:plain},'member')).statusCode,403);
 assert.equal((await call('POST','/api/meetings',{requestId:randomUUID(),conversationId:theirs})).statusCode,404);
 assert.equal((await call('POST','/api/meetings',{requestId:randomUUID(),conversationId:plain,title:'x'})).statusCode,400);
 const requestId=randomUUID(),first=await call('POST','/api/meetings',{requestId,conversationId:plain});assert.equal(first.statusCode,201,first.body);
 const m=first.json().meeting;assert.equal(m.conversationId,plain);assert.equal(m.inChat,true);assert.equal(m.count,1);
 const again=await call('POST','/api/meetings',{requestId:randomUUID(),conversationId:plain});assert.equal(again.json().meeting.id,m.id,'one meeting per chat');
 const r=await call('POST',`/api/meetings/${m.id}/attendance`,{requestId:randomUUID(),expectedVersion:m.version,mode:'invite',selection:{mode:'departments',departments:['legal'],agentIds:[],headsOnly:false}});
 assert.equal(r.statusCode,200,r.body);assert.deepEqual(present(plain),['leg-2','main','omar']);
});

test('a meeting started for a failed first invitation is removed again',async()=>{
 const plain=chat();
 const{meeting,created}=await M.startMeetingInChat('owner-a',plain,{coordinatorId:'main'});assert.equal(created,true);
 await M.dropUnusedChatMeeting('owner-a',meeting.id);assert.equal(meetingOf(plain),undefined);
 // A meeting that was used is never dropped.
 await tool({who:'agents',agents:['Sara']},ctx(plain));const used=meetingOf(plain);
 await M.dropUnusedChatMeeting('owner-a',used.id);assert.ok(meetingOf(plain));
 // Meetings started as meetings are never dropped.
 const started=(await call('POST','/api/meetings',{requestId:randomUUID()})).json().meeting;
 await M.dropUnusedChatMeeting('owner-a',started.id);assert.ok(db.prepare('SELECT id FROM meetings WHERE id=?').get(started.id));assert.equal(started.inChat,false);
});
