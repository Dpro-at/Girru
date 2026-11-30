// MEETING-JOIN-01: one click into the meeting, invitations on the People panel or through the main agent.
require('./load.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {allowedMeetings,meetingsResponse}=require('../src/meetings-contract.js');
const src=f=>fs.readFileSync(path.join(__dirname,'../src',f),'utf8');
const meeting={id:'m1',conversationId:'c1',title:'Meeting',objective:'',state:'active',version:4,count:1,cursor:1,activeRunId:null,speaker:null,summary:'',selection:{mode:'agents',departments:[],agentIds:['main'],headsOnly:false},decisions:[],reviewReady:false,coordinator:{id:'main',name:'Main agent',department:null,role:'main'}};

test('one click sends only a request id (and the chat project); set-up fields stay validated',()=>{
 assert.equal(allowedMeetings('POST','/api/meetings',{requestId:'r-1'}),true);
 assert.equal(allowedMeetings('POST','/api/meetings',{requestId:'r-1',projectId:'p-1'}),true);
 assert.equal(allowedMeetings('POST','/api/meetings',{requestId:'r-1',extra:1}),false);
 assert.equal(allowedMeetings('POST','/api/meetings',{requestId:'r-1',title:'',objective:'x',selection:{mode:'all',departments:[],agentIds:[],headsOnly:false}}),false);
 assert.equal(meetingsResponse('/api/meetings',201,{meeting}).meeting.count,1);
});

test('attendance replies keep who was there before (Undo) and who changed, nothing else',()=>{
 const r=meetingsResponse('/api/meetings/m1/attendance',200,{meeting,joined:2,left:0,present:3,previous:['main'],joinedIds:['sara','omar'],leftIds:[],secret:'x'});
 assert.deepEqual(r.previous,['main']);assert.deepEqual(r.joinedIds,['sara','omar']);assert.equal(r.joined,2);assert.equal(r.secret,undefined);
 assert.deepEqual(meetingsResponse('/api/meetings/m1/attendance',200,{meeting,previous:['../x']}).previous,[]);
 // Undo is a plain replace with exactly the previous agents.
 assert.equal(allowedMeetings('POST','/api/meetings/m1/attendance',{requestId:'u-1',expectedVersion:4,mode:'replace',selection:{mode:'agents',departments:[],agentIds:['main'],headsOnly:false}}),true);
});

test('the Invite picker sends exactly the chosen scope (Everyone or Departments, no single-agent tab)',()=>{
 const {inviteSelection}=require('../src/MeetingPeople.tsx');
 assert.deepEqual(inviteSelection('all',new Set(),true),{mode:'all',departments:[],agentIds:[],headsOnly:true});
 assert.deepEqual(inviteSelection('departments',new Set(['legal','finance']),true),{mode:'departments',departments:['finance','legal'],agentIds:[],headsOnly:true});
 assert.equal(inviteSelection('departments',new Set(),false),null);
});

test('v2 side panel: titled "In the meeting", lists only who is in, Invite… opens the picker on demand',()=>{
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{MeetingPeople}=require('../src/MeetingPeople.tsx');
 const client={getSnapshot:()=>({user:{id:'o',username:'mohamed',role:'owner'}}),request:async()=>({status:200,body:{}})};
 const html=renderToStaticMarkup(React.createElement(MeetingPeople,{client,meeting,onChanged(){},onAnswer(){},onClose(){}}));
 for(const t of['aria-label="In the meeting"','<b>In the meeting</b>','aria-label="Who is in the meeting"','aria-haspopup="dialog"','aria-expanded="false"','Invite…','1 in the meeting'])assert.ok(html.includes(t),t);
 for(const t of['Everyone','Departments','Only department heads','>People<','class="primary"'])assert.ok(!html.includes(t),'no picker until asked: '+t);
 const done=renderToStaticMarkup(React.createElement(MeetingPeople,{client,meeting:{...meeting,state:'completed'},onChanged(){},onAnswer(){},onClose(){}}));
 assert.ok(!done.includes('Invite…'),'a finished meeting only lists people');
 const src2=src('MeetingPeople.tsx');
 assert.ok(src2.includes("[['all', 'Everyone'], ['departments', 'Departments']]")&&!src2.includes("'agents', 'People'"),'picker has two choices');
});

test('agent rows line up with "You": buttons do not centre their content',()=>{
 const css=src('styles.css');
 assert.ok(css.includes('.app-shell .meeting-person { display:flex; align-items:center; justify-content:flex-start;'));
 assert.ok(/button \{[^}]*justify-content:center/.test(css),'the base button rule that caused the stagger still exists');
});

test('an empty meeting chat suggests whom to invite; suggestions are sent as the owner\'s words',()=>{
 const {MEETING_SUGGESTIONS}=require('../src/ChatView.tsx'),view=src('ChatView.tsx');
 assert.deepEqual(MEETING_SUGGESTIONS.map(c=>c.label),['Invite the department heads','Invite everyone','Invite a department…']);
 assert.equal(MEETING_SUGGESTIONS[0].send,'Invite the department heads');assert.equal(MEETING_SUGGESTIONS[2].send,undefined);
 assert.ok(view.includes("c.send ? void controller.send(c.send) : (setPane('people'), setInviteRequest(r => ({ n: r.n + 1, scope: 'departments' })))"));
 assert.ok(view.includes('meetingChips.length > 0 ?')&&view.includes('const empty = s.turns.length === 0'),'only while the meeting chat is empty');
 assert.ok(view.includes('inviteRequest={inviteRequest}'));
});

test('the main agent\'s invitation shows as a card with Undo from the tool\'s last line',()=>{
 const {meetingInviteSummary}=require('../src/ChatView.tsx');
 const v=meetingInviteSummary('Joined: Sara (finance, head), Omar (legal, head). 3 present now. The owner can undo this in the meeting.\nBefore this change: main, lena.');
 assert.equal(v.text,'Joined: Sara (finance, head), Omar (legal, head). 3 present now.');assert.deepEqual(v.previous,['main','lena']);
 assert.deepEqual(meetingInviteSummary('Not done: no.').previous,[]);
 assert.deepEqual(meetingInviteSummary('x\nBefore this change: ../a, ok.').previous,['ok']);
});

test('wiring: one click starts at once, the meeting panel is a side panel, ⇧⌘M and ⌥⌘I, no set-up sheet',()=>{
 const view=src('ChatView.tsx'),meetings=src('Meetings.tsx');
 assert.ok(!meetings.includes('function NewMeeting')&&!meetings.includes('Review invited agents')&&!meetings.includes('What should we decide?'));
 assert.match(meetings,/meetingRequest\(client, 'POST', ROOT, \{ requestId: uuid\(\)/);
 assert.ok(meetings.includes('onOpenPeople ? onOpenPeople() : setParticipants(true)'));
 assert.ok(view.includes("onStarted={() => setPane('people')} onOpenPeople={() => setPane('people')}"));
 assert.ok(view.includes("e.metaKey && e.shiftKey && !e.altKey && e.code === 'KeyM' && meetingAllowed.current"));
 assert.ok(view.includes("const own = meetingOn.current ? 'people' : 'details'"));
 assert.ok(view.includes("c.name === 'meeting_attendance' && !c.running && !c.isError && c.output ? <MeetingInviteCard"));
});

test('a clear labelled Meeting button sits in the chat toolbar (not only inside ⋯)',()=>{
 const view=src('ChatView.tsx');
 assert.ok(view.includes('{canMeet && !meetingMeta && <button type="button" className="chat-start-meeting" aria-label="Start meeting"'));
 assert.ok(view.includes('<UiIcon name="users" size={14}/><span>Meeting</span></button>'));
});
