require('./load.cjs');
// AVATAR-TALK-RUNTIME-01: the face talks with frames of its own talking take, picked like the skill's tool.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const tt=require('../src/talk-take.ts');
const ls=require('../src/lip-sync.ts');
const dir=path.join(__dirname,'fixtures','talk-take');
// talk.json and the wanted mouths come from the Avatar Designer tool run on an approved take (numbers only).
const raw=JSON.parse(fs.readFileSync(path.join(dir,'talk.json'),'utf8'));
const voices=JSON.parse(fs.readFileSync(path.join(dir,'voices.json'),'utf8'));
const ix=tt.parseTalkIndex(raw);

test('talk.json is read field by field and refused when it does not fit',()=>{
 assert.ok(ix,'the tool output is accepted');
 assert.equal(ix.frames,raw.frames);assert.equal(ix.costs.mbp.length,ix.frames);
 assert.equal(tt.parseTalkIndex({...raw,fps:30}),null,'only 24 frames per second');
 assert.equal(tt.parseTalkIndex({...raw,openOf:raw.openOf.slice(1)}),null,'every list has one value per frame');
 assert.equal(tt.parseTalkIndex({...raw,jump:raw.jump.slice(4)}),null,'the jump table is frames × frames');
 assert.equal(tt.parseTalkIndex({...raw,rest:raw.frames}),null,'the pause frame is a cell');
 assert.equal(tt.parseTalkIndex({...raw,at:[raw.size[0]-10,0]}),null,'a cell stays on the canvas');
 assert.equal(tt.parseTalkIndex({...raw,costs:{...raw.costs,wide:undefined}}),null,'every shape has its costs');
 assert.equal(tt.parseTalkIndex({...raw,extra:'x'}).extra,undefined,'unknown fields are dropped');
 assert.equal(tt.parseTalkIndex(null),null);assert.equal(tt.parseTalkIndex([]),null);
});

test('the face picks the same frames as the tool (English and Arabic proof)',()=>{
 const jumps=tt.talkJumps(ix);
 for(const lang of ['en','ar'])assert.deepEqual(tt.planTalk(ix,voices[lang].wanted,jumps),voices[lang].cells,lang);
});

test('silence shows the pause frame and pressed lips really close',()=>{
 const quiet=Array.from({length:24},()=>({shape:'closed',open:0}));
 const cells=tt.planTalk(ix,quiet);
 assert.ok(cells.every(c=>ix.openOf[c]<=25),'a closed mouth');
 const lips=tt.planTalk(ix,[{shape:'open',open:0.8},{shape:'mbp',open:0},{shape:'mbp',open:0},{shape:'open',open:0.8}]);
 assert.ok(ix.openOf[lips[1]]<=25&&ix.openOf[lips[2]]<=25,'m/b/p shut');
});

test('one frame at a time it plays on when the next frame fits',()=>{
 const jumps=tt.talkJumps(ix);
 const c=tt.nextTalkCell(ix,jumps,ix.rest,{shape:'closed',open:0});
 assert.ok(c>=0&&c<ix.frames);
 assert.ok(ix.openOf[c]<=25);
 assert.deepEqual(tt.cellOrigin(16,[140,68],17),[140,68]);
});

test('the kit plays the take only with its three parts and talk.json',()=>{
 assert.equal(tt.hasTalkTake({talk_rest:'a',talk_mouths:'b',talk:'c'}),true);
 assert.equal(tt.hasTalkTake({talk_rest:'a',talk_mouths:'b'}),false);
 const src='data:application/json;base64,'+Buffer.from(JSON.stringify(raw)).toString('base64');
 assert.equal(tt.talkIndexOf(src).frames,raw.frames);
 assert.equal(tt.talkIndexOf('data:image/png;base64,AAAA'),null);
 assert.equal(tt.talkIndexOf('data:application/json;base64,'+Buffer.from('{').toString('base64')),null);
 const eyes=tt.parseTalkIndex(raw).eyes;assert.ok(eyes&&eyes.frames===4);
 const d=tt.nextTalkBlink(eyes,()=>0.5);assert.ok(d>=eyes.everySeconds[0]&&d<=eyes.everySeconds[1]);
});

test('the whole reply\'s mouth comes from the timed sounds and the voice loudness',()=>{
 const steps=[{viseme:'a',start:0.1,end:0.4},{viseme:'mbp',start:0.4,end:0.55},{viseme:'o',start:0.5,end:0.9}];
 const track=ls.talkTrack(steps,()=>({level:0.8,tilt:0.5}),1);
 assert.equal(track.length,Math.ceil(1.3*ls.TALK_FPS));
 assert.equal(track[0].shape,'closed');
 const lips=track.slice(Math.round(0.47*ls.TALK_FPS),Math.round(0.55*ls.TALK_FPS));
 assert.ok(lips.length&&lips.every(r=>r.shape==='mbp'||r.shape==='closed'),'pressed lips shut it');
 assert.ok(track.some(r=>r.open>0.4),'it opens');
 const silent=ls.clipLevels(new Float32Array(48000),48000)(0.5);
 assert.equal(silent.level,0,'no voice, no opening');
});
