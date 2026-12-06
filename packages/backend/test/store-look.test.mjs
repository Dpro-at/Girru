// STORE-LOOK-01 (boards ST1–ST6): Store items carry their pictures from the reviewed index, pictures are
// served only by a listed checksum after a size + sha256 check, and coding-app sources get readable makers.
// No network: the store repository is a fake. Run: node --import tsx --test test/store-look.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const backend=process.cwd(),root=mkdtempSync(join(tmpdir(),'ap-store-look-'));
process.env.AGENT_PLAYER_DATA_DIR=join(root,'.data');process.env.HOME=root;
const {parseStoreIndex}=await import(join(backend,'src/services/store-index.ts'));
const {storeMedia,forgetStoreMedia}=await import(join(backend,'src/services/store-media.ts'));
const {makerName}=await import(join(backend,'src/services/store-catalogue.ts'));
const {storeResponse}=await import(join(backend,'../core-ui/src/apps-contract.js'));
test.after(()=>rmSync(root,{recursive:true,force:true}));

const bytes=Buffer.from('a small fake jpeg'),sha=createHash('sha256').update(bytes).digest('hex');
const item=(images)=>({id:'girru:browser',kind:'app',source:'girru',name:'Browser',category:'productivity',images});
const index=(images)=>parseStoreIndex({schema:1,featured:null,collections:[],items:[item(images)]});

test('index keeps checked pictures, cover first, and drops bad ones without hiding the item',()=>{
 const ok=index([
  {path:'apps/browser/media/screenshot-new-tab-v1.png',sha256:'b'.repeat(64),size:10,type:'image/png',alt:'New tab'},
  {path:'apps/browser/media/cover-v1.jpg',sha256:sha,size:bytes.length,type:'image/jpeg',alt:'Mascots‮ browsing'},
  {path:'../secret/media/x.jpg',sha256:'c'.repeat(64),size:10,type:'image/jpeg'},
  {path:'apps/browser/media/big.jpg',sha256:'d'.repeat(64),size:3*1024*1024,type:'image/jpeg'},
  {path:'apps/browser/media/x.svg',sha256:'e'.repeat(64),size:10,type:'image/svg+xml'},
  {path:'apps/browser/media/y.jpg',sha256:'NOTHEX',size:10,type:'image/jpeg'},
 ]).items[0];
 assert.deepEqual(ok.images.map(x=>[x.role,x.sha256.slice(0,1)]),[['cover',sha.slice(0,1)],['screenshot','b']]);
 assert.equal(ok.images[0].alt,'Mascots browsing');
 assert.equal(index(undefined).items[0].images,undefined,'an item without pictures keeps its old shape');
});

test('a picture is served only when the index lists its checksum, and only if size and sha256 match',async()=>{
 const repo=async()=>({index:index([{path:'apps/browser/media/cover-v1.jpg',sha256:sha,size:bytes.length,type:'image/jpeg',alt:''}]),asOf:null,fresh:true});
 let calls=[];forgetStoreMedia();
 const fetch=async(url)=>{calls.push(url);return {ok:true,headers:{get:()=>String(bytes.length)},arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)};};
 assert.equal(await storeMedia('f'.repeat(64),{repo,fetch}),null,'unlisted checksum');
 assert.equal(await storeMedia('../x',{repo,fetch}),null,'not a checksum');
 assert.equal(calls.length,0);
 // A wrong or oversized download is refused and not kept.
 const wrong=async()=>({ok:true,headers:{get:()=>null},arrayBuffer:async()=>new TextEncoder().encode('other bytes!!!!!!').buffer});
 assert.equal(await storeMedia(sha,{repo,fetch:wrong}),null);
 const huge=async()=>({ok:true,headers:{get:()=>String(5*1024*1024)},arrayBuffer:async()=>{throw new Error('must not read');}});
 assert.equal(await storeMedia(sha,{repo,fetch:huge}),null);
 const got=await storeMedia(sha,{repo,fetch});
 assert.deepEqual(got,{type:'image/jpeg',data:bytes.toString('base64')});
 assert.match(calls[0],/\/apps\/browser\/media\/cover-v1\.jpg$/);
 // Kept in memory: no second download; nothing is written to the data folder.
 assert.deepEqual(await storeMedia(sha,{repo,fetch:async()=>{throw new Error('offline');}}),got);
 assert.equal(existsSync(join(root,'.data','store-media')),false);
});

test('a Setup agent portrait is served like any reviewed picture',async()=>{
 const portrait={path:'setups/clinic/media/agent-fay-v1.png',sha256:sha,size:bytes.length,type:'image/png',alt:'Fay'};
 const repo=async()=>({index:{items:[{id:'girru:clinic',kind:'setup',images:[],setup:{team:[{id:'fay',portrait}]}}]},asOf:null,fresh:true});
 const calls=[];forgetStoreMedia();
 const fetch=async(url)=>{calls.push(url);return {ok:true,headers:{get:()=>String(bytes.length)},arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)};};
 assert.deepEqual(await storeMedia(sha,{repo,fetch}),{type:'image/png',data:bytes.toString('base64')});
 assert.match(calls[0],/\/setups\/clinic\/media\/agent-fay-v1\.png$/);
});

test('coding-app sources read as their makers; unknown sources keep their name',()=>{
 assert.equal(makerName('claude-cowork'),'Anthropic · Cowork');
 assert.equal(makerName('claude-plugins-official'),'Anthropic · Plugins');
 assert.equal(makerName('openai-bundled'),'OpenAI');
 assert.equal(makerName('someone-else'),'someone-else');
});

test('the window contract strips picture paths and checks media answers',()=>{
 const body={schema:1,featured:null,collections:[],categories:[],limited:[],storeAsOf:null,items:[{id:'girru:browser',kind:'app',source:'girru',name:'Browser',summary:'',description:'',icon:null,maker:'Girru',verified:true,version:null,updated:null,category:'productivity',permissions:[],worksWith:[],languages:[],state:'available',present:false,update:null,hash:'a'.repeat(64),images:[{path:'apps/browser/media/cover-v1.jpg',sha256:sha,size:5,type:'image/jpeg',alt:'Cover',role:'cover'}]}]};
 const out=storeResponse('/api/store',200,body);
 assert.deepEqual(out.items[0].images,[{sha256:sha,alt:'Cover',role:'cover'}]);
 assert.ok(!JSON.stringify(out).includes('media/cover'));
 assert.deepEqual(storeResponse('/api/store/media/'+sha,200,{type:'image/jpeg',data:'AAAA'}),{type:'image/jpeg',data:'AAAA'});
 assert.throws(()=>storeResponse('/api/store/media/'+sha,200,{type:'text/html',data:'AAAA'}));
 assert.deepEqual(storeResponse('/api/store/media/'+sha,404,{code:'not_found'}),{code:'not_found'});
});
