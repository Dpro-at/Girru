// LIVE-TALK-02: the character alone on the stage; Mood, Moves and Body live in the look menu.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../src/ChatVoice.tsx'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../src/voice-chat.css'),'utf8');
test('no side panel; mood and moves open from the look menu',()=>{
 assert.doesNotMatch(src,/live-talk-side/);assert.doesNotMatch(css,/live-talk-side/);
 assert.match(src,/className="live-talk-submenu"/);
 assert.match(src,/setSub\(v=>v==='mood'\?null:'mood'\)/);assert.match(src,/setSub\(v=>v==='moves'\?null:'moves'\)/);
});
test('half or full body is the agent\'s own avatar view, saved like Settings › Avatar › Show',()=>{
 assert.match(src,/body:\{action:'view',view:v\}/);
 assert.match(src,/avatarChanged\(primary\.id\)/);
 assert.match(src,/else setView\(before\)/,'a refused change is put back');
});
test('captions: the reply of this talk is shown as it is written, with a meter while listening',()=>{
 assert.match(src,/startKeys\.current\.has\(voiceTurnKey\(t\)\)/);
 assert.match(src,/writing&&<i className="live-talk-caret"\/>/);
 assert.match(src,/liveMicLevel\.value\*140/);
 assert.match(fs.readFileSync(path.join(__dirname,'../src/meeting-voice.ts'),'utf8'),/liveMicLevel\.value = level;/);
 assert.match(src,/k==='l'&&!e\.metaKey&&!e\.ctrlKey/);
});
