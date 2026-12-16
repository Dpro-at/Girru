// VOICE-SETUP-01: the voice change an agent offers shows as a card; only the owner's press does it, through the voice page's route.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {turnVoiceSetup}=require('../src/turns.ts');
const {allowedVoiceLibrary,VOICE_LIBRARY_PATH}=require('../src/voice-library-contract.js');
const call=(output,extra={})=>({kind:'tools',calls:[{id:'c',name:'voice_setup',input:{},output,...extra}]});
test('the newest valid offer line becomes the card; errors and odd lines are ignored',()=>{
 assert.equal(turnVoiceSetup([]),null);
 assert.deepEqual(turnVoiceSetup([call('Card shown.\n- [engine:chatterbox-multilingual-v3] download\nTell the owner.')]),{kind:'engine',id:'chatterbox-multilingual-v3',change:'download'});
 assert.deepEqual(turnVoiceSetup([call('- [engine:piper-voices] use'),call('- [voice:38c993c0-337e-4013-a055-b89c85354bf8] use')]),{kind:'voice',id:'38c993c0-337e-4013-a055-b89c85354bf8',change:'use'});
 assert.equal(turnVoiceSetup([call('- [engine:piper-voices] use',{isError:true})]),null);
 assert.equal(turnVoiceSetup([call('- [voice:v1] download')]),null);
 assert.equal(turnVoiceSetup([call('- [engine:../x] use')]),null);
});
test('the card only sends requests the voice page route already allows, and the reply shows it after the answer',()=>{
 for(const b of [{action:'install',model:'chatterbox-multilingual-v3',confirm:true},{action:'install_runtime',model:'piper-voices',confirm:true},{action:'default_engine',model:'piper-voices'},{action:'assign',voiceId:'38c993c0-337e-4013-a055-b89c85354bf8'},{action:'job',jobId:'38c993c0-337e-4013-a055-b89c85354bf8'}])
  assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,b),true,JSON.stringify(b));
 const card=fs.readFileSync(path.join(__dirname,'../src/ChatVoiceSetupCard.tsx'),'utf8');
 assert.match(card,/path: VOICE_LIBRARY_PATH/);assert.match(card,/setRow\(\{ phase: 'asking' \}\)/);assert.match(card,/row.undo && <button/);
 const view=fs.readFileSync(path.join(__dirname,'../src/ChatView.tsx'),'utf8');
 assert.match(view,/\{voiceSetup && !live && <VoiceSetupCard offer=\{voiceSetup\}\/>\}/);
 const en=require('../../../locales/en/chat.json');
 for(const k of ['voiceSetupHead','voiceSetupDownload','voiceSetupDownloadWords','voiceSetupDownloadButton','voiceSetupUse','voiceSetupDone','voiceSetupFailed','voiceSetupNoSpace'])assert.ok(en[k],k);
});
