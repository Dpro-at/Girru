import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
// Browser 2.0 in the Girru Store is a plain package that uses the Chromium inside Girru: no separate download.
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'girru-browser-package-store-'));process.env.HOME=temp;process.env.AGENT_PLAYER_DATA_DIR=path.join(temp,'data');process.env.GIRRU_APP_RUNTIMES_DIR=path.join(temp,'runtimes');process.env.GIRRU_STORE_URL='http://127.0.0.1:44999';
test.after(()=>fs.rmSync(temp,{recursive:true,force:true}));

test('Browser without a separate download is offered, added and removed like any Store app',async()=>{
 const version='2.0.0',hash=b=>createHash('sha256').update(b).digest('hex');
 const payload={'agentplayer.plugin.json':Buffer.from(JSON.stringify({id:'browser',name:'Browser',version,type:'app',main:'index.js',permissions:['tools','database']})),'index.js':Buffer.from('export default {};'),'app-host.npm':Buffer.from(JSON.stringify({schema:1,host:'browser',protocolVersion:1})),'package.json':Buffer.from('{"type":"module"}')};
 const files=Object.entries(payload).map(([path,bytes])=>({path,sha256:hash(bytes),size:bytes.length}));
 const item={id:'girru:browser',kind:'app',source:'girru',name:'Browser',summary:'Synthetic Browser 2.0',description:'Uses the Chromium inside Girru',icon:'globe',maker:'Girru',version,updated:'2026-12-01',category:'productivity',permissions:['Agents browse in tabs of their own'],worksWith:[],languages:['English']};
 const repo={index:{schema:1,featured:null,collections:[],items:[item]},packages:{'girru:browser':{files,sha256:hash(JSON.stringify(files))}},runtimes:{},asOf:new Date().toISOString(),fresh:true};
 process.env.JWT_SECRET='synthetic-browser-package-jwt-key-'.repeat(3);process.env.NODE_ENV='test';
 const {getDatabase}=await import('../src/db/database.ts');const database=getDatabase();await database.initialize();
 const {readStore,localCatalogue,installFromStore,uninstallFromStore}=await import('../src/services/store-catalogue.ts'),{addJob}=await import('../src/services/store-install.ts');
 const previousFetch=globalThis.fetch;let requests=0;globalThis.fetch=async url=>{requests++;const bytes=payload[String(url).split('/').at(-1)];if(!bytes)throw Error('Unexpected network in synthetic Store');return{ok:true,status:200,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)};};
 try{
  const source=()=>localCatalogue({home:temp,repo:async()=>repo});
  const before=(await readStore('synthetic-owner',source())).items.find(x=>x.id==='store:browser');
  assert.equal(before.state,'available');assert.equal(before.version,version);
  assert.equal((await installFromStore('synthetic-owner','store:browser','0'.repeat(64),{repo:async()=>repo})).code,'changed');assert.equal(requests,0);
  const result=await installFromStore('synthetic-owner','store:browser',before.hash,{repo:async()=>repo,restart:()=>false});assert.equal(result.ok,true,result.message);assert.equal(result.state,'adding');
  const end=Date.now()+10000;while(!addJob(result.job).done&&Date.now()<end)await new Promise(r=>setTimeout(r,10));assert.equal(addJob(result.job).ok,true,addJob(result.job).message);
  assert.ok(requests>0);assert.equal(fs.existsSync(path.join(process.env.GIRRU_APP_RUNTIMES_DIR,'browser')),false,'no separate Browser download');
  const after=(await readStore('synthetic-owner',source())).items.find(x=>x.id==='store:browser');assert.equal(after.state,'installed');assert.equal(after.present,true);
  const removed=await uninstallFromStore('synthetic-owner','store:browser',{restart:()=>false});assert.equal(removed.ok,true,removed.message);
  assert.equal((await readStore('synthetic-owner',source())).items.find(x=>x.id==='store:browser').state,'available');
 }finally{globalThis.fetch=previousFetch;database.close();}
});
