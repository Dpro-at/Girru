// AVATAR-SETS-01: avatar sets over HTTP, from a Store copy on 127.0.0.1 whose list is signed with a throwaway key.
// GIRRU_TEST_AVATAR_SETS_DIR=<folder with avatar-sets.json> also downloads every character of those real sets.
// Run: node --import tsx --test test/store-avatar-sets-download.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const data = mkdtempSync(path.join(tmpdir(),'girru-avatar-download-'));
mkdirSync(path.join(data,'.data'));
Object.assign(process.env,{HOME:data,AGENT_PLAYER_DATA_DIR:path.join(data,'.data'),DATABASE_PATH:path.join(data,'.data','agent-player.db'),
  JWT_SECRET:'x'.repeat(64),NODE_ENV:'test'});
delete process.env.GIRRU_AVATAR_SETS_DIR; delete process.env.GIRRU_STORE_REPO;

// The key first, then the list of trusted keys with it, then everything that reads that list.
const signatures = await import('../src/security/qsl/signatures.ts');
const key = signatures.generateCompositeKeyPair(), keyId = 'store-test';
registerHooks({load(url,context,next) {
  if (!/\/trust-roots\.[jt]s(\?|$)/.test(url)) return next(url,context);
  return {format:'module',shortCircuit:true,source:`export const UPDATE_SIGNING_PINNED = true;
    export const STORE_INDEX_KEYS = ${JSON.stringify([{keyId,publicKey:signatures.encodeCompositePublicKey(key.publicKey)}])};`};
}});
const q = await import('../src/security/qsl/index.ts');

const files = new Map(), broken = new Map(), asked = [];
let slow = 0;
const server = createServer(async (request,response) => {
  const name = request.url.slice(1), bytes = files.get(name), fault = broken.get(name);
  asked.push(name);
  if (fault === 'redirect') return void response.writeHead(302,{location:'https://example.com/other.glb'}).end();
  if (!bytes) return void response.writeHead(404).end();
  response.writeHead(200,{'content-length':bytes.length});
  if (fault === 'cut') { response.write(bytes.subarray(0,Math.ceil(bytes.length/2))); return void setTimeout(() => response.destroy(),30); }
  const sent = fault === 'changed' ? Buffer.from(bytes.map((b,i) => i === bytes.length-1 ? b^1 : b)) : bytes;
  if (!slow) return void response.end(sent);
  const half = Math.ceil(sent.length/2);
  response.write(sent.subarray(0,half));
  setTimeout(() => response.end(sent.subarray(half)),slow);
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
process.env.GIRRU_STORE_URL = `http://127.0.0.1:${server.address().port}`;
const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
await getDatabase().initialize();
const service = await import('../src/services/store-avatar-sets.ts');
after(async () => { server.closeAllConnections(); server.close(); await closeDatabase(); rmSync(data,{recursive:true,force:true}); });

const joints = ['Hips','Spine','Spine1','Spine2','Neck','Head',
  ...['Left','Right'].flatMap(side => ['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot'].map(joint => side+joint))];
function glb(name) {
  const json = JSON.stringify({asset:{version:'2.0',extras:{name}},buffers:[{byteLength:4}],nodes:joints.map((joint,i) => ({
    name:joint, ...(i === 0 ? {children:joints.slice(1).map((_,index) => index+1)} : {}),
  })),skins:[{joints:joints.map((_,i) => i)}],animations:['Idle','Walk','Run'].map(clip => ({name:clip,channels:[{}]}))});
  const payload = Buffer.from(json.padEnd(Math.ceil(json.length/4)*4)), result = Buffer.alloc(32+payload.length);
  result.write('glTF'); result.writeUInt32LE(2,4); result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(payload.length,12); result.write('JSON',16); payload.copy(result,20);
  result.writeUInt32LE(4,20+payload.length); result.write('BIN\0',24+payload.length);
  return result;
}
const listed = (name,bytes) => { files.set(name,bytes); return {file:name,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}; };
const names = ['one','two','three'];
const picture = Buffer.from([137,80,78,71,13,10,26,10]);
const set = {id:'pilot',kind:'avatar',type:'3d-set',name:'Pilot',summary:'Complete characters',version:'1.0.0',updated:'2026-12-25',
  owner:{id:'girru',name:'Girru'},maker:'Girru',license:'CC0-1.0',source:{designer:'Girru',url:'https://girru.dev',license:'CC0-1.0'},
  cover:'one',abilities:{bodyMoves:true,expressions:true,mouth:true},
  characters:names.map(id => ({id,name:id,thumb:id,styles:[]})),
  options:names.map(id => ({id,character:id,style:null,head:[.3,.08,.4],clips:['Idle','Walk','Run'],moves:{idle:'Idle',walk:'Walk',run:'Run'},...listed(`pilot/options/${id}.glb`,glb(id))})),
  pictures:Object.fromEntries(names.map(id => [id,listed(`pilot/pictures/${id}.png`,picture)]))};
const items = [set], real = process.env.GIRRU_TEST_AVATAR_SETS_DIR;
if (real) for (const item of JSON.parse(readFileSync(path.join(real,'avatar-sets.json'),'utf8')).items) {
  items.push(item);
  for (const file of [...item.options,...Object.values(item.pictures)]) files.set(file.file,readFileSync(path.join(real,file.file)));
}
const indexText = JSON.stringify({schema:1,items});
files.set('avatar-sets.json',Buffer.from(indexText));

async function install(setId,option) {
  const {job} = await service.startAvatarSetInstall('owner',setId,option);
  const steps = [];
  for (;;) {
    const step = service.avatarSetJob('owner',job);
    steps.push(step);
    if (['done','failed','cancelled'].includes(step.state)) { await new Promise(resolve => setImmediate(resolve)); return {...step,steps}; }
    await new Promise(resolve => setTimeout(resolve,5));
  }
}

test('a list without a valid signature is refused',async () => {
  await assert.rejects(service.listAvatarSets());
  const statement = q.buildStoreStatement({keyId,seq:1,issued:new Date(Date.now()-1000),validDays:30,indexText:indexText+' ',setupsText:null});
  files.set('avatar-sets.sig.json',Buffer.from(q.signStoreStatement(key.privateKey,statement)));
  await assert.rejects(service.listAvatarSets());
});

test('a signed set with expressions and speech is listed and its characters download one by one',async () => {
  const statement = q.buildStoreStatement({keyId,seq:2,issued:new Date(Date.now()-1000),validDays:30,indexText,setupsText:null});
  files.set('avatar-sets.sig.json',Buffer.from(q.signStoreStatement(key.privateKey,statement)));
  assert.equal((await service.listAvatarSets()).items[0].abilities.mouth,true);
  assert.equal((await service.readAvatarSetPicture('pilot','one')).type,'image/png');
  slow = 60;
  const first = await install('pilot','one');
  slow = 0;
  assert.equal(first.state,'done',JSON.stringify(first));
  assert.ok(first.steps.some(step => step.state === 'downloading' && step.received > 0 && step.received < step.total),'progress is reported');
  assert.deepEqual(readFileSync(path.join(data,'.data/avatar-library/avatars',first.libraryId,'model.glb')),files.get('pilot/options/one.glb'));
  asked.length = 0;
  assert.equal((await install('pilot','one')).libraryId,first.libraryId);
  assert.ok(!asked.includes('pilot/options/one.glb'),'an installed character is not downloaded again');
});

test('a set character has the set picture for small faces, read from the Store once',async () => {
  const {libraryCover,useLibraryAvatar,agentFace} = await import('../src/services/avatar-library.ts');
  const {libraryId} = await install('pilot','one');
  asked.length = 0;
  assert.deepEqual(await libraryCover(libraryId),{type:'image/png',data:picture.toString('base64'),box:{x:.3,y:.08,w:.4,h:.4}});
  assert.ok(asked.includes('pilot/pictures/one.png'));
  asked.length = 0;
  await useLibraryAvatar('agent-face',libraryId);
  const face = await agentFace('agent-face');
  assert.equal(face.data,picture.toString('base64'));
  assert.deepEqual(face.box,{x:.3,y:.08,w:.4,h:.4},'the small face knows where the head is');
  assert.equal((await (await import('../src/services/agent-avatar.ts')).avatarStatus('agent-face')).view,'full','a 3D character shows its whole body until the owner chooses');
  assert.ok(!asked.includes('pilot/pictures/one.png'),'the picture is kept with the character');
});

test('a cut, changed or redirected file installs nothing, and trying again works',async () => {
  const file = 'pilot/options/two.glb';
  for (const [fault,code] of [['cut','store_unavailable'],['changed','file_mismatch'],['redirect','store_unavailable']]) {
    broken.set(file,fault);
    const result = await install('pilot','two');
    assert.equal(result.state,'failed',fault);
    assert.equal(result.code,code,fault);
    assert.ok(!(await service.readAvatarSet('pilot')).installed.some(item => item.option === 'two'),fault);
  }
  broken.clear();
  assert.equal((await install('pilot','two')).state,'done');
});

test('Downloads has one row per set; its button gets every character, and a broken one can be tried again',async () => {
  const {createDownloadCentre} = await import('../src/services/downloads/download-centre.ts');
  const {avatarSetDownloads} = await import('../src/services/downloads/avatar-set-downloads.ts');
  const list = [], handlers = {}, centre = createDownloadCentre({folder:path.join(data,'downloads'),list,handlers,refresh:avatarSetDownloads(list,handlers)});
  const until = async state => { for (let i = 0; i < 200; i++) { const row = await centre.item('avatar-set-pilot'); if (row.state === state) return row; await new Promise(r => setTimeout(r,20)); } assert.fail(state); };
  const size = id => set.options.find(option => option.id === id).size;
  const row = (await centre.overview()).items.find(item => item.id === 'avatar-set-pilot');
  assert.deepEqual([row.group,row.state,row.managed,row.name,row.size],['characters','available',true,'Pilot',size('three')],'one and two are already here');
  assert.match(row.licence.words,/^Open to everyone/);
  broken.set('pilot/options/three.glb','changed');
  await centre.add({id:'avatar-set-pilot'});
  assert.equal((await until('failed')).reason,'file_mismatch');
  broken.clear(); asked.length = 0;
  await centre.add({id:'avatar-set-pilot'});
  await until('added');
  assert.deepEqual(asked.filter(file => file.endsWith('.glb')),['pilot/options/three.glb'],'only the missing character is got');
  assert.equal((await service.readAvatarSet('pilot')).installed.length,3);
  assert.equal(list.length,items.length,'a set is listed once');
});

test('sets inside the characters file work without the Store and need no download row',async () => {
  const {CHARACTER_PACK,CHARACTER_ZIP} = await import('../src/services/downloads/characters.ts');
  const {avatarSetDownloads} = await import('../src/services/downloads/avatar-set-downloads.ts');
  const pack = path.join(data,'.data','downloads',CHARACTER_PACK), root = path.join(pack,'files','sets');
  const put = (name,bytes) => { mkdirSync(path.dirname(path.join(root,name)),{recursive:true}); writeFileSync(path.join(root,name),bytes); };
  const write = version => {
    const moved = JSON.parse(JSON.stringify(set).replaceAll('pilot/','packed/')), sets = [{...moved,id:'packed',name:'Packed',here:'/elsewhere'},{...set,version}];
    for (const item of sets) for (const file of [...item.options,...Object.values(item.pictures)]) put(file.file,files.get(file.file.replace('packed/','pilot/')));
    put('avatar-sets.json',JSON.stringify({schema:1,items:sets}));
  };
  write('0.9.0');
  assert.ok(!(await service.listAvatarSets()).items.some(item => item.id === 'packed'),'no receipt, no sets');
  writeFileSync(path.join(pack,'item.json'),JSON.stringify({id:CHARACTER_PACK,...CHARACTER_ZIP}));
  asked.length = 0;
  let sets = (await service.listAvatarSets()).items;
  assert.deepEqual(sets.slice(0,2).map(item => [item.id,item.version,item.onComputer]),[['packed','1.0.0',true],['pilot','1.0.0',false]],'the Store has the later pilot');
  assert.ok(!JSON.stringify(sets).includes(data),'no local path leaves the service');
  write('1.0.0');
  assert.deepEqual((await service.listAvatarSets()).items.map(item => item.id).slice(0,2),['packed','pilot']);
  assert.equal((await service.readAvatarSet('pilot')).onComputer,true,'the same version is not got again');
  assert.equal((await service.readAvatarSetPicture('packed','one')).type,'image/png');
  assert.equal((await install('packed','two')).state,'done');
  assert.deepEqual(asked,[],'nothing is asked from the Store');
  const list = []; await avatarSetDownloads(list,{})();
  assert.ok(!list.some(row => ['avatar-set-packed','avatar-set-pilot'].includes(row.id)));
  const store = process.env.GIRRU_STORE_URL; process.env.GIRRU_STORE_URL = 'http://127.0.0.1:9';
  try {
    sets = (await service.listAvatarSets()).items;
    assert.deepEqual(sets.map(item => item.id),['packed','pilot']);
    assert.equal((await install('packed','three')).state,'done');
  } finally { process.env.GIRRU_STORE_URL = store; }
  put('packed/options/one.glb',Buffer.from('changed'));
  assert.equal((await install('packed','one')).code,'file_mismatch');
  rmSync(pack,{recursive:true,force:true});
});

test('every character of the given real sets downloads',{skip:!real},async context => {
  for (const item of items.slice(1)) {
    const start = Date.now();
    for (const option of item.options) assert.equal((await install(item.id,option.id)).state,'done',`${item.id}/${option.id}`);
    assert.equal((await service.readAvatarSet(item.id)).installed.length,item.options.length);
    context.diagnostic(`${item.id}: ${item.options.length} characters, ${Date.now()-start} ms`);
  }
});
