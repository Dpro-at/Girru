import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const data = await mkdtemp(path.join(tmpdir(),'girru-avatar-set-test-'));
const store = path.join(data,'catalogue');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.GIRRU_AVATAR_SETS_DIR = store;
process.env.GIRRU_STORE_REPO = 'off';
const service = await import('../src/services/store-avatar-sets.ts');

const joints = ['Hips','Spine','Spine1','Spine2','Neck','Head',
  ...['Left','Right'].flatMap(side => ['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot'].map(joint => side+joint))];
function fakeGlb() {
  const json = JSON.stringify({asset:{version:'2.0'},buffers:[{byteLength:4}],nodes:joints.map((name,i) => ({
    name, ...(i===0 ? {children:joints.slice(1).map((_,index)=>index+1)} : {}),
  })),skins:[{joints:joints.map((_,i) => i)}],
    animations:['Idle','Walk','Run'].map(name => ({name,channels:[{}]}))});
  const payload = Buffer.from(json.padEnd(Math.ceil(json.length/4)*4));
  const result = Buffer.alloc(32+payload.length);
  result.write('glTF'); result.writeUInt32LE(2,4); result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(payload.length,12); result.write('JSON',16); payload.copy(result,20);
  result.writeUInt32LE(4,20+payload.length); result.write('BIN\0',24+payload.length);
  return result;
}
const bytes=fakeGlb();
const picture=Buffer.from([137,80,78,71,13,10,26,10]);
const file=(name,data)=>({file:name,size:data.length,sha256:createHash('sha256').update(data).digest('hex')});
const option={id:'one',character:'one',style:null,clips:['Idle','Walk','Run'],moves:{idle:'Idle',walk:'Walk',run:'Run'},...file('pilot/options/one.glb',bytes)};
const set={id:'pilot',kind:'avatar',type:'3d-set',name:'Pilot',summary:'Test pilot',version:'1.0.0',updated:'2026-12-11',
  owner:{id:'girru',name:'Girru'},maker:'Designer',license:'CC0-1.0',source:{designer:'Designer',url:'https://example.com/pilot',license:'CC0-1.0'},
  cover:'front',abilities:{bodyMoves:true,expressions:false,mouth:false},
  characters:[{id:'one',name:'One',thumb:'front',styles:[]}],options:[option],pictures:{front:file('pilot/pictures/front.png',picture)}};
await mkdir(path.join(store,'pilot/options'),{recursive:true});
await mkdir(path.join(store,'pilot/pictures'),{recursive:true});
await writeFile(path.join(store,'avatar-sets.json'),JSON.stringify({schema:1,items:[set]}));
await writeFile(path.join(store,option.file),bytes);
await writeFile(path.join(store,set.pictures.front.file),picture);

test('validates listed files, serves preview and installs only the selected option',async () => {
  const x = await service.listAvatarSets();
  assert.equal(x.items.length,1);
  assert.equal(x.items[0].options[0].file,undefined);
  assert.equal((await service.readAvatarSet('pilot')).cover,'front');
  assert.equal((await service.readAvatarSetPicture('pilot','front')).type,'image/png');
  const preview=await service.previewAvatarSet('pilot','one');
  assert.equal(preview.type,'model/gltf-binary');
  assert.deepEqual(Buffer.from(preview.data,'base64'),bytes);
  const started=await service.startAvatarSetInstall('owner','pilot','one');
  assert.throws(()=>service.avatarSetJob('someone-else',started.job),{code:'not_found'});
  let result;
  for(let i=0;i<100;i++){
    result=service.avatarSetJob('owner',started.job);
    if(['done','failed'].includes(result.state)) break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(result.state,'done',JSON.stringify(result));
  assert.deepEqual(await readFile(path.join(data,'avatar-library/avatars',result.libraryId,'model.glb')),bytes);
  assert.equal((await service.readAvatarSet('pilot')).installed[0].libraryId,result.libraryId);
  const next=await service.startAvatarSetInstall('owner','pilot','one');
  assert.equal(service.avatarSetJob('owner',next.job,true).state,'cancelled');
  await writeFile(path.join(store,option.file),Buffer.alloc(bytes.length));
  await assert.rejects(service.previewAvatarSet('pilot','one'),{code:'file_mismatch'});
});

test('rejects catalog entries with paths outside the set', () => {
  const invalid=structuredClone(set);
  invalid.options[0].file='../one.glb';
  assert.throws(()=>service.parseAvatarSetsCatalogue(JSON.stringify({schema:1,items:[invalid]})),{code:'file_mismatch'});
});

test('private portraits are restricted to the explicit local catalogue', () => {
  const portrait = structuredClone(set);
  portrait.license = portrait.source.license = 'private-preview';
  portrait.abilities = {bodyMoves:false,expressions:true,mouth:true};
  portrait.options[0].clips = [];
  portrait.options[0].moves = null;
  const manifest = JSON.stringify({schema:1,items:[portrait]});
  assert.throws(() => service.parseAvatarSetsCatalogue(manifest), {code:'file_mismatch'});
  assert.equal(service.parseAvatarSetsCatalogue(manifest,true)[0].license,'private-preview');
});

test('a private set may hold complete characters with their own moves', () => {
  const complete = structuredClone(set);
  complete.license = complete.source.license = 'private-preview';
  complete.abilities = {bodyMoves:true,expressions:true,mouth:true};
  const parse = value => service.parseAvatarSetsCatalogue(JSON.stringify({schema:1,items:[value]}),true);
  assert.deepEqual(parse(complete)[0].options[0].moves,{idle:'Idle',walk:'Walk',run:'Run'});
  complete.options[0].clips = [];
  assert.throws(() => parse(complete),{code:'file_mismatch'});
});

test('the maker of a set chooses one of the Store licences', () => {
  const read = (license, source = license) => {
    const chosen = structuredClone(set);
    chosen.license = license; chosen.source.license = source;
    return service.parseAvatarSetsCatalogue(JSON.stringify({schema:1,items:[chosen]}))[0].license;
  };
  for (const license of ['own-art','CC0-1.0','CC-BY-4.0']) assert.equal(read(license),license);
  for (const license of ['private-preview','CC-BY-NC-4.0',undefined]) assert.throws(() => read(license),{code:'file_mismatch'});
  assert.throws(() => read('own-art','CC0-1.0'),{code:'file_mismatch'});
});

test('the head box of a choice must lie inside its picture',() => {
  const read=head => service.parseAvatarSetsCatalogue(JSON.stringify({schema:1,items:[{...set,options:[{...option,head}]}]}));
  assert.deepEqual(read([.3,.08,.4])[0].options[0].head,[.3,.08,.4]);
  for(const head of [[.8,.1,.4],[.1,.1],[-.1,0,.3],['0',0,.3],[0,0,.01],{x:0}])assert.throws(() => read(head),{code:'file_mismatch'});
});
