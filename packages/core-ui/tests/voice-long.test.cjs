// VOICE-LONG-01: a long spoken answer is kept as a voice message (made 16 kHz), not dropped to read-aloud only.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fitWav,readWav}=require('../src/wav-join.js');
function tone(seconds,rate,bits=16,format=1){
 const n=Math.round(seconds*rate),step=bits/8,data=Buffer.alloc(n*step);
 for(let i=0;i<n;i++){const x=0.5*Math.sin(2*Math.PI*220*i/rate);if(format===3)data.writeFloatLE(x,i*4);else data.writeInt16LE(Math.round(x*32767),i*2);}
 const h=Buffer.alloc(44);h.write('RIFF',0,'latin1');h.writeUInt32LE(36+data.length,4);h.write('WAVEfmt ',8,'latin1');h.writeUInt32LE(16,16);
 h.writeUInt16LE(format,20);h.writeUInt16LE(1,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*step,28);h.writeUInt16LE(step,32);h.writeUInt16LE(bits,34);h.write('data',36,'latin1');h.writeUInt32LE(data.length,40);
 return new Uint8Array(Buffer.concat([h,data]));
}
const CAP=6*1024*1024;
test('a short answer stays as it is; a 3-minute 24 kHz answer (8.6 MB) fits 6 MB at 16 kHz and keeps its length',()=>{
 const short=tone(10,24000);assert.equal(fitWav(short,CAP),short);
 const long=tone(180,24000);assert.ok(long.length>CAP);
 const out=fitWav(long,CAP),w=readWav(out);
 assert.ok(out.length<=CAP);assert.deepEqual([w.rate,w.bits,w.channels,w.format],[16000,16,1,1]);
 assert.ok(Math.abs(w.data.length/w.byteRate-180)<0.01);
 const v=new DataView(w.data.buffer,w.data.byteOffset,w.data.length);let peak=0;for(let i=0;i<16000;i++)peak=Math.max(peak,Math.abs(v.getInt16(i*2,true)));
 assert.ok(peak>14000&&peak<17500,'the sound keeps its level: '+peak);
});
test('float 44.1 kHz engines too, and the chat keeps the smaller copy instead of only reading it aloud',()=>{
 const f=tone(60,44100,32,3);assert.ok(f.length>CAP);
 const out=fitWav(f,CAP);assert.ok(out&&out.length<=CAP);assert.equal(readWav(out).rate,16000);
 assert.equal(fitWav(new Uint8Array(CAP+10),CAP),null);
 const cv=fs.readFileSync(path.join(__dirname,'../src/ChatVoice.tsx'),'utf8');
 assert.match(cv,/const kept=wav&&wav\.seconds<=180\?fitWav\(wav\.bytes,MAX_VOICE_BYTES\):null;/);
 assert.match(cv,/attachVoiceReply\(t\.runId,base64\(kept\),wav\.seconds\)/);
});
