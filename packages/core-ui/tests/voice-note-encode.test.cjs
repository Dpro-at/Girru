// CHAT-VOICE-01: a spoken answer becomes an OGG/Opus voice note for Telegram and WhatsApp, with the
// voice engines' own Python (no download, no install). The real check runs only where an engine is set up.
require('./load.cjs');
const {test}=require('node:test'), assert=require('node:assert/strict');
const {allowedChatVoice,chatVoiceResponse,MAX_ENCODE_BASE64}=require('../src/chat-voice-contract.js');
const {createVoiceEncoder,enginePythons}=require('../scripts/voice-encode.cjs');

const wav=(samples,rate=22050)=>{const b=Buffer.alloc(44+samples*2);b.write('RIFF',0,'latin1');b.writeUInt32LE(36+samples*2,4);b.write('WAVE',8,'latin1');b.write('fmt ',12,'latin1');b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36,'latin1');b.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)b.writeInt16LE(Math.round(8000*Math.sin(i/8)),44+i*2);return b;};

test('the encode request carries only a base64 answer within the limit',()=>{
 const path='/api/chat/voice', audio=wav(100).toString('base64');
 assert.equal(allowedChatVoice('POST',path,{action:'encode',audio}),true);
 assert.equal(allowedChatVoice('POST',path,{action:'encode',audio,path:'/tmp/x'}),false);
 assert.equal(allowedChatVoice('POST',path,{action:'encode',audio:'not base64!'}),false);
 assert.equal(allowedChatVoice('POST',path,{action:'encode',audio:'A'.repeat(MAX_ENCODE_BASE64+4)}),false);
 assert.deepEqual(chatVoiceResponse(200,{type:'audio/ogg',note:'T2dnUw=='}),{type:'audio/ogg',note:'T2dnUw=='});
 assert.deepEqual(chatVoiceResponse(200,{type:'audio/wav',note:'T2dnUw=='}),{});
});

test('without a voice engine the encoder says so and refuses what is not a WAV',async()=>{
 const none=createVoiceEncoder({pythons:()=>[]});
 await assert.rejects(none.encode(wav(100)),{code:'voice_unavailable'});
 await assert.rejects(none.encode(Buffer.from('OggS not a wav')),{code:'invalid_input'});
 await assert.rejects(none.encode(Buffer.alloc(6*1024*1024+1)),{code:'invalid_input'});
});

const engine=enginePythons()[0];
test('a WAV answer becomes an OGG/Opus voice note (any sample rate)',{skip:!engine&&'no voice engine on this computer'},async()=>{
 const note=await createVoiceEncoder().encode(wav(22050));
 assert.equal(note.type,'audio/ogg');
 assert.equal(note.data.toString('latin1',0,4),'OggS');
 assert.ok(note.data.includes(Buffer.from('OpusHead')));
});
