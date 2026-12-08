require('./load.cjs');
// AVATAR-01 (AV4, AV6, AV7): the mouth from the voice sound, the layer player and the face card.
const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const ls=require('../src/lip-sync.ts');
const {AvatarFace}=require('../src/AvatarFace.tsx');
const {AgentFaceCard}=require('../src/AgentFaceCard.tsx');

// A dB spectrum with energy only around `hz` (fft 1024 at 48 kHz → 46.9 Hz per bin).
const spectrum=(hz,db=-30)=>{const a=new Float32Array(512).fill(-120);const i=Math.round(hz/(48000/1024));for(let k=i-1;k<=i+1;k++)a[k]=db;return a;};

test('the speech band decides how loud; silence and sound outside the band stay shut',()=>{
 assert.equal(ls.bandLevel(new Float32Array(512).fill(-120),48000,1024).level,0);
 assert.ok(ls.bandLevel(spectrum(400),48000,1024).level>0.2,'a voice at 400 Hz opens');
 assert.ok(ls.bandLevel(spectrum(5000),48000,1024).level<0.05,'a hiss at 5 kHz does not');
 assert.ok(ls.bandLevel(spectrum(200),48000,1024).tilt<ls.bandLevel(spectrum(1300),48000,1024).tilt,'low sound sits low in the band');
});

test('the mouth opens fast, closes between syllables, and picks a vowel shape',()=>{
 let m={open:0,shape:'closed'};
 for(let i=0;i<6;i++)m=ls.nextMouth(m,0.9,0.5,1/60);
 assert.ok(m.open>0.5,'open within 100 ms');assert.equal(m.shape,'open');
 for(let i=0;i<12;i++)m=ls.nextMouth(m,0,0.5,1/60);
 assert.equal(m.shape,'closed','closed again within 200 ms');
 assert.equal(ls.nextMouth({open:0,shape:'closed'},0.1,0.5,0.05).open,0,'breath noise is gated');
 assert.equal(ls.mouthShape(0.8,0.1),'round');assert.equal(ls.mouthShape(0.8,0.9),'wide');assert.equal(ls.mouthShape(0.3),'half');
 assert.ok(ls.MOUTH_LEAD_SECONDS>=0.02&&ls.MOUTH_LEAD_SECONDS<=0.05,'the mouth leads the sound a little');
});

test('a missing mouth picture falls back to the nearest one the set has',()=>{
 const has=p=>['mouth_closed','mouth_open'].includes(p);
 assert.equal(ls.mouthPart('round',has),'mouth_open');assert.equal(ls.mouthPart('half',has),'mouth_open');assert.equal(ls.mouthPart('closed',has),'mouth_closed');
 assert.equal(ls.mouthPart('open',()=>false),null);
 assert.equal(ls.mouthPart('mbp',has),'mouth_closed');assert.equal(ls.mouthPart('fv',has),'mouth_closed');assert.equal(ls.mouthPart('l',has),'mouth_open');
 assert.equal(ls.mouthPart('fv',p=>p==='mouth_fv'),'mouth_fv');
 const t=[...Array(50)].map((_,i)=>ls.previewLevel(i/25).level);assert.ok(Math.max(...t)>0.5&&Math.min(...t)<0.2,'the preview talks in syllables');
 for(let i=0;i<20;i++){const d=ls.nextBlinkDelay();assert.ok(d>=2000&&d<=6000);}
 assert.equal(ls.speech.getSnapshot().speaking,false);
});

test('without an avatar the face is the letter; drawing makes no request',()=>{
 let calls=0;const client={request:async()=>{calls++;return {status:200,body:{current:null}};}};
 const html=renderToStaticMarkup(React.createElement(AvatarFace,{client,agentId:'mira',name:'Mira',size:34}));
 assert.match(html,/M/);assert.equal(calls,0,'loading starts after drawing, never during it');
});

test('the panel avatar (AV16) shows the lead big with name and state; hidden = the small face; nothing without an agent',()=>{
 const {panelAgentId,AVATAR_HIDDEN_KEY}=require('../src/AgentFaceCard.tsx');
 const snap=(o)=>({agents:[{id:'main',name:'Main Agent',primary:true}],runId:null,conversations:[],...o});
 const controller=s=>({subscribe:()=>()=>{},getSnapshot:()=>s});
 const client={request:async()=>({status:200,body:{current:null}})};
 const html=renderToStaticMarkup(React.createElement(AgentFaceCard,{client,controller:controller(snap()),onAvatarSettings(){}}));
 assert.match(html,/class="panel-avatar"/);assert.match(html,/panel-avatar-square/);assert.match(html,/Main Agent/);assert.match(html,/>ready</);assert.match(html,/click to open the avatar view, right-click for the menu/);
 assert.doesNotMatch(html,/agent-face-card/,'the 32 px face is replaced by the square');
 assert.match(renderToStaticMarkup(React.createElement(AgentFaceCard,{client,controller:controller(snap({runId:'r1'})),onAvatarSettings(){}})),/>working</);
 assert.equal(renderToStaticMarkup(React.createElement(AgentFaceCard,{client,controller:controller(snap({agents:[]})),onAvatarSettings(){}})),'');
 // Hidden is a view setting of this window: the small face comes back.
 const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 try{store.set(AVATAR_HIDDEN_KEY,'1');const small=renderToStaticMarkup(React.createElement(AgentFaceCard,{client,controller:controller(snap()),onAvatarSettings(){}}));
  assert.match(small,/agent-face-card/);assert.doesNotMatch(small,/panel-avatar-square/);}finally{delete globalThis.localStorage;}
 // Several agents: the speaking one, else the chat's lead, else the primary.
 const agents=[{id:'main',primary:true},{id:'mira'},{id:'cole'}];
 assert.equal(panelAgentId(agents,'cole','mira'),'cole');
 assert.equal(panelAgentId(agents,null,'mira'),'mira');
 assert.equal(panelAgentId(agents,'stranger',null),'main');
 assert.equal(panelAgentId([], null, null),null);
 const lead=renderToStaticMarkup(React.createElement(AgentFaceCard,{client,controller:controller(snap({agents:[{id:'main',name:'Main Agent',primary:true},{id:'mira',name:'Mira'}],activeId:'c1',conversations:[{id:'c1',agentId:'mira'}]})),onAvatarSettings(){}}));
 assert.match(lead,/aria-label="Mira, ready"/);
});

test('the face card lives in the chat side panel; the waveform starts the live talk; no grey phone button',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,'../src',f),'utf8');
 assert.doesNotMatch(read('SignedInShell.tsx'),/AgentFaceCard/);
 assert.match(read('ChatDetails.tsx'),/\{switcher\}\s*\{face\}/);
 assert.match(read('ChatView.tsx'),/face=\{client && owner && mode === 'live' \? <AgentFaceCard/);
 const voice=read('ChatVoice.tsx');
 assert.match(voice,/<UiIcon name="waveform"\/>/);assert.doesNotMatch(voice,/name="headset"|voice-phone|Call a phone number/);
});

test('AV13: hand-pose frames are counted and eased (slow out of rest, slow into contact)',()=>{
 const {poseFrameCount,poseEase}=require('../src/AvatarFace.tsx');
 const imgs={think_arm_right_1:'a',think_arm_right_2:'b',think_arm_right_3:'c',wave_arm_right:'w'};
 assert.equal(poseFrameCount(imgs,'think'),3); assert.equal(poseFrameCount(imgs,'wave'),0);
 assert.equal(poseEase(0),0); assert.equal(poseEase(1),1); assert.equal(poseEase(0.5),0.5);
 assert.ok(poseEase(0.1)<0.02&&poseEase(0.9)>0.98);
});


test('gestures while talking: explain or point, rarely repeated, held then rested; close ones pass the ready arm',()=>{
 const {nextTalkGesture,TALK_GESTURE_TIMING:t,POSE_READY_PROGRESS,poseEase,hasReadyArm}=require('../src/AvatarFace.tsx');
 const frames=g=>({[`${g}_arm_right_1`]:'a',[`${g}_arm_right_2`]:'b'});
 const kit={...frames('explain'),...frames('point'),...frames('wave'),...frames('think')};
 assert.equal(nextTalkGesture(kit,null,()=>0),'explain');
 assert.equal(nextTalkGesture(kit,'explain',()=>0),'point','not the same pose twice in a row');
 for(let i=0;i<50;i++)assert.ok(['explain','point'].includes(nextTalkGesture(kit,null)),'wave and think keep their meaning');
 assert.equal(nextTalkGesture(frames('wave'),null),null,'no talking poses, no gestures');
 assert.equal(nextTalkGesture(frames('point'),'point',()=>0),'point','one pose may repeat');
 assert.deepEqual([t.holdS,t.gapS],[[1,2],[2,5]]);assert.ok(t.chainChance>0&&t.chainChance<0.5);
 assert.ok(Math.abs(poseEase(POSE_READY_PROGRESS)-0.25)<0.001,'chaining turns at the 25 % key');
 assert.equal(hasReadyArm(kit),false);assert.equal(hasReadyArm({ready_arm_right:'r'}),true);
});

test('the mouth follows the sounds of the spoken text, in English and Arabic',()=>{
 const vs=require('../src/visemes.ts');
 const names=t=>vs.textVisemes(t).map(u=>u.viseme);
 assert.deepEqual(names('mama'),['mbp','a','mbp','a']);
 assert.deepEqual(names('food'),['fv','u','l'],'oo is one round sound');
 assert.deepEqual(names('see'),['l','i'],'consonants are a small neutral mouth, not a wide smile');
 assert.deepEqual(names('مرحبا'),['mbp','a','l','a','l','a','mbp','a'],'unmarked Arabic gets assumed vowels between consonants');
 assert.deepEqual(vs.textVisemes('مرحبا').filter(u=>u.implied).length,3);
 assert.deepEqual(names('مَرْ'),['mbp','a','l'],'written marks are used as they are');
 assert.ok(!names('شلونك هسه شنو صار').includes('e'),'Iraqi consonants never show the wide e/i mouth');
 assert.deepEqual(names('  Hi.  '),['l','i'],'quiet start and end are trimmed');
 assert.ok(names('one, two').includes('rest'),'a comma is a pause');
 const steps=vs.visemeTimeline('Hello there',2);
 assert.ok(steps[0].start>=0.05&&steps.at(-1).end<=1.9,'quiet start and tail');
 for(let i=1;i<steps.length;i++)assert.equal(steps[i].start,steps[i-1].end);
 assert.equal(vs.visemeAt(steps,0),'rest');assert.equal(vs.visemeAt(steps,1.99),'rest');
 assert.equal(vs.visemeAt(steps,steps[1].start+0.001),steps[1].viseme);
 assert.equal(vs.visemeShape('mbp'),'mbp');assert.equal(vs.visemeShape('rest'),'closed');assert.equal(vs.visemeShape('o'),'round');assert.equal(vs.visemeShape('i'),'wide');assert.equal(vs.visemeShape('a'),'open');
 assert.deepEqual(vs.visemeTimeline('',3),[]);
});

test('lips close on m/b/p and in silence, pictures never flicker, the preview speaks real shapes',()=>{
 const ls=require('../src/lip-sync.ts');
 let m={open:0,shape:'closed'};
 for(let i=0;i<8;i++)m=ls.nextVisemeMouth(m,'a',0.8,1/60,1);
 assert.equal(m.shape,'open');assert.ok(m.open>0.5);
 for(let i=0;i<8;i++)m=ls.nextVisemeMouth(m,'mbp',0.8,1/60,1);
 assert.equal(m.shape,'mbp','lips together while loud');assert.ok(m.open<0.1);
 let n={open:0.5,shape:'open'};for(let i=0;i<8;i++)n=ls.nextVisemeMouth(n,'o',0.02,1/60,1);
 assert.equal(n.shape,'closed','silence shuts it');
 assert.equal(ls.nextVisemeMouth({open:0.5,shape:'open'},'o',0.8,1/60,0.02).shape,'open','held until the minimum time');
 assert.equal(ls.nextVisemeMouth({open:0.5,shape:'open'},'o',0.8,1/60,0.06).shape,'round');
 assert.equal(ls.nextVisemeMouth({open:0.5,shape:'wide'},'mbp',0.8,1/60,0.02).shape,'mbp','pressed lips show at once, even right after another shape');
 const seen=new Set();for(let t=0;t<8;t+=0.02)seen.add(ls.previewViseme(t));
 for(const v of ['mbp','a','e','o','l','rest'])assert.ok(seen.has(v),`preview has ${v}`);
});

// AVATAR-LIPSYNC-02: the mouth keeps time with the voice: syllables, pauses and assumed Arabic vowels.
const vt=require('../src/voice-timing.ts');
// A made-up voice: 500 Hz syllables (each 0.18 s loud, 0.06 s soft), with a silence in the middle.
function voice(plan,rate=16000){const out=[];for(const [kind,sec] of plan){const n=Math.round(sec*rate);for(let i=0;i<n;i++){const t=i/rate;const env=kind==='syl'?Math.sin(Math.PI*Math.min(1,t/0.18))**2:0;out.push(env*0.5*Math.sin(2*Math.PI*500*(out.length/rate)));}}return new Float32Array(out);}
const plan=[['pause',0.3],['syl',0.24],['syl',0.24],['syl',0.24],['pause',0.8],['syl',0.24],['syl',0.24],['pause',0.4]];

test('the voice clip gives where it speaks, where it pauses and its syllable peaks',()=>{
 const env=vt.speechEnvelope(voice(plan),16000);
 const spans=vt.voicedSpans(env);
 assert.equal(spans.length,2,'two spoken parts around the silence');
 assert.ok(Math.abs(spans[0].start-0.3)<0.08&&Math.abs(spans[1].start-1.82)<0.1,JSON.stringify(spans));
 const peaks=vt.syllablePeaks(env,spans);
 assert.equal(peaks.length,5,JSON.stringify(peaks));
 assert.ok(peaks.every(p=>spans.some(s=>p>=s.start&&p<=s.end)));
 assert.deepEqual(vt.voicedSpans(vt.speechEnvelope(new Float32Array(16000),16000)),[],'silence is no speech');
});

test('vowels land on the syllables, the pause stays shut, and silence gives no timing',()=>{
 const vs=require('../src/visemes.ts');
 const env=vt.speechEnvelope(voice(plan),16000),spans=vt.voicedSpans(env),peaks=vt.syllablePeaks(env,spans);
 const steps=vt.voiceTimeline(vs.textVisemes('ba ba ba. ba ba'),env);
 assert.ok(steps&&steps.length);
 const vowels=steps.filter(s=>s.viseme==='a');
 assert.equal(vowels.length,5);
 vowels.forEach((v,i)=>assert.ok(peaks[i]>=v.start-0.03&&peaks[i]<=v.end+0.03,`vowel ${i} at its syllable ${peaks[i]} in ${v.start}-${v.end}`));
 const gap=[spans[0].end+0.05,spans[1].start-0.05];
 for(let t=gap[0];t<gap[1];t+=0.05)assert.equal(vs.visemeAt(steps,t),'rest','no sound during the voice pause');
 for(let i=1;i<steps.length;i++)assert.ok(steps[i].start>=steps[i-1].start);
 assert.equal(vt.voiceTimeline(vs.textVisemes('ba'),vt.speechEnvelope(new Float32Array(16000),16000)),null);
 const arabic=vt.voiceTimeline(vs.textVisemes('مرحبا'),env);
 assert.ok(arabic.some(s=>s.implied),'assumed vowels are timed too');
});

test('assumed vowels take their look from the voice; loudness opens the mouth by degrees',()=>{
 const ls=require('../src/lip-sync.ts');
 assert.equal(ls.impliedVowel(0.1),'o');assert.equal(ls.impliedVowel(0.5),'a');assert.equal(ls.impliedVowel(0.9),'e');
 const settle=(level)=>{let m={open:0,shape:'closed'};for(let i=0;i<30;i++)m=ls.nextVisemeMouth(m,'a',level,1/60,1);return m.open;};
 assert.ok(settle(0.25)<settle(0.6)-0.15,'a soft syllable opens less than a loud one');
 const steps=[{viseme:'a',start:0,end:0.1,implied:true},{viseme:'l',start:0.1,end:0.2}];
 assert.equal(ls.stepAt(steps,0.05).implied,true);assert.equal(ls.stepAt(steps,0.15).viseme,'l');assert.equal(ls.stepAt(steps,0.3),null);
});

test('pose timing: per-pose speeds and a hand-wave loop only for kits that draw one',()=>{
 const {POSE_TIMING,poseTiming,poseLoop,loopFrame}=require('../src/AvatarFace.tsx');
 assert.deepEqual(poseTiming('point'),POSE_TIMING.default);
 const wave=poseTiming('wave'); assert.ok(wave.inS>0&&wave.outS>0&&wave.loop.frames===8);
 // An older kit with five wave frames keeps a plain raise and hold.
 assert.deepEqual(poseLoop(5,wave),{raise:5,loop:0});
 // Nine raise frames + eight loop frames: the raise stops at 9, the hold cycles 10..17.
 assert.deepEqual(poseLoop(17,wave),{raise:9,loop:8});
 const seen=[];for(let t=0;t<1.2;t+=0.075)seen.push(loopFrame(9,8,0.6,t));
 assert.equal(seen[0],10); assert.ok(seen.every(f=>f>=10&&f<=17)); assert.ok(seen.includes(17)); assert.equal(loopFrame(9,8,0.6,0.6),10);
 // Poses without a loop never get one.
 assert.deepEqual(poseLoop(17,poseTiming('think')),{raise:17,loop:0});
});

test('motion clip: one animated picture per gesture, its play time read from the file',()=>{
 const {webpClipSeconds}=require('../src/AvatarFace.tsx');
 const {AVATAR_PARTS}=require('../src/agent-avatar-contract.js');
 assert.ok(AVATAR_PARTS.includes('wave_clip'));
 for(const g of ['clap','ok']) assert.ok(AVATAR_PARTS.includes(`${g}_clip`),g);
 const chunk=(id,payload)=>{const b=Buffer.alloc(8+payload.length+(payload.length&1));b.write(id,0,'latin1');b.writeUInt32LE(payload.length,4);payload.copy(b,8);return b;};
 const anmf=ms=>{const p=Buffer.alloc(16);p.writeUIntLE(ms,12,3);return chunk('ANMF',p);};
 const webp=parts=>{const body=Buffer.concat([Buffer.from('WEBP','latin1'),...parts]);const h=Buffer.alloc(8);h.write('RIFF',0,'latin1');h.writeUInt32LE(body.length,4);return new Uint8Array(Buffer.concat([h,body]));};
 assert.equal(webpClipSeconds(webp([chunk('VP8X',Buffer.alloc(10)),chunk('ANIM',Buffer.alloc(6)),anmf(83),anmf(83),anmf(84)])),0.25);
 assert.equal(webpClipSeconds(webp([chunk('VP8 ',Buffer.alloc(9))])),null,'a still picture is not a clip');
 assert.equal(webpClipSeconds(new Uint8Array(Buffer.from('not a picture'))),null);
 assert.ok(AVATAR_PARTS.includes('clip_rest'),'a clip kit may carry its rest frame');
 const {retimeWebp}=require('../src/AvatarFace.tsx');
 const clip=webp([chunk('VP8X',Buffer.alloc(10)),chunk('ANIM',Buffer.alloc(6)),anmf(500),anmf(84),anmf(84),anmf(500)]);
 const fast=retimeWebp(clip,1.2);
 assert.equal(fast.length,clip.length,'only durations change');
 assert.ok(Math.abs(webpClipSeconds(fast)-(0.5+0.07+0.07+0.5))<1e-9,'middle frames quicker, the rest hold at both ends kept');
 assert.equal(webpClipSeconds(clip),1.168,'the source is not changed');
 assert.equal(retimeWebp(clip,1),clip);
});

// AVATAR-TALK-RUNTIME-01: a kit with a talking take talks with frames of its own video over its pause frame.
test('a talking-take kit shows its pause frame and never the painted face or mouth',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const {LayerPlayer,CLIP_FADE_MS,GESTURE_PAUSE_SECONDS,GESTURE_WAIT_SECONDS}=require('../src/AvatarFace.tsx');
 const talk='data:application/json;base64,'+fs.readFileSync(path.join(__dirname,'fixtures','talk-take','talk.json')).toString('base64');
 const px='data:image/png;base64,iVBORw0KGgo=';
 const images={talk_rest:px,talk_mouths:px,talk_eyes:px,talk,face:px,body:px,eyes_open:px,mouth_closed:px,clip_rest:px,clap_clip:px};
 for(const talking of ['quiet','voice','preview']){
  const html=renderToStaticMarkup(React.createElement(LayerPlayer,{images,agentId:'mira',size:240,talking,view:'half'}));
  assert.match(html,/data-take/);assert.match(html,/avatar-layer-talk_rest/);
  assert.doesNotMatch(html,/avatar-layer-(face|body|mouth_closed|eyes_open|clip_rest)"/,talking);
 }
 const painted=renderToStaticMarkup(React.createElement(LayerPlayer,{images:{...images,talk:'data:application/json;base64,e30='},agentId:'mira',size:240,talking:'quiet',view:'half'}));
 assert.doesNotMatch(painted,/data-take/,'a broken talk.json keeps the painted face');
 assert.equal(CLIP_FADE_MS,150);assert.equal(GESTURE_PAUSE_SECONDS,0.4);assert.equal(GESTURE_WAIT_SECONDS,3);
 const {AVATAR_PARTS,AVATAR_LAYERS}=require('../src/agent-avatar-contract.js');
 for(const p of ['talk_rest','talk_mouths','talk_eyes','talk'])assert.ok(AVATAR_PARTS.includes(p),p);
 assert.equal(AVATAR_LAYERS,128,'the page allows what the backend allows');
 const {talksFromTake,TAKE_LINE}=require('../src/AvatarSettings.tsx');
 assert.equal(talksFromTake({kind:'layers',parts:['talk_rest','talk_mouths','talk']}),true);
 assert.equal(talksFromTake({kind:'layers',parts:['talk_rest']}),false);
 assert.equal(TAKE_LINE,'Talks with frames from its video');
});
