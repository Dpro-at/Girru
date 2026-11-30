'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { probe, decide, candidates } = require('../src/data-discovery.cjs');
const backend = path.resolve(__dirname, '../../backend');
const Database = require(require.resolve('better-sqlite3', { paths: [backend] }));
test('automatic fresh workspace is isolated, persisted and keeps existing files untouched', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dpro-fresh-workspace-'));
  try {
    fs.writeFileSync(path.join(root, 'existing.txt'), 'keep');
    const { createWorkspace, readSelection } = require('../src/workspace-selection.cjs');
    const dir = createWorkspace(root);
    assert.equal(path.dirname(dir), path.join(root, 'workspaces'));
    assert.equal(readSelection(root), fs.realpathSync(dir));
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'workspace.json'))).newWorkspace, true);
    assert.equal(fs.readFileSync(path.join(root, 'existing.txt'), 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { fs.rmSync(root, {recursive:true,force:true}); }
});
test('read-only discovery distinguishes owner, system accounts, empty and corrupt DB without mutation', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dpro-discovery-'));
  try {
    for (const [name, id, role, state] of [['owner','real','owner','existing'],['admin','real','admin','existing'],['system','1','admin','unconfigured'],['mock','mock-user','owner','unconfigured'],['user','real','user','unconfigured']]) {
      const dir = path.join(root, name); fs.mkdirSync(dir); const file = path.join(dir, 'agent-player.db');
      const db = new Database(file); db.exec('CREATE TABLE users (id TEXT, role TEXT)'); db.prepare('INSERT INTO users VALUES (?,?)').run(id, role); db.close();
      const before = fs.readFileSync(file); assert.equal((await probe(process.execPath, backend, dir)).state, state); assert.deepEqual(fs.readFileSync(file), before);
    }
    const broken = path.join(root, 'broken'); fs.mkdirSync(broken); fs.writeFileSync(path.join(broken,'agent-player.db'),'broken');
    assert.equal((await probe(process.execPath, backend, broken)).state, 'unreadable');
    assert.equal((await probe(process.execPath, backend, path.join(root,'absent'))).state, 'missing');
    assert.equal(fs.existsSync(path.join(root,'absent')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('fail closed on ambiguity, unreadable database or stale selection', () => {
  const one = { dir: '/a', state: 'existing' }, two = { dir:'/b', state:'existing' };
  assert.deepEqual(decide([one]),{kind:'existing',dir:'/a'});
  // SIGNIN-01: no choice screen. The newest workspace with an owner wins; broken data is never treated as new.
  assert.deepEqual(decide([{...one,lastUsed:'2026-01-01 10:00:00'},{...two,lastUsed:'2026-11-01 10:00:00'}]),{kind:'existing',dir:two.dir});
  assert.deepEqual(decide([{...one,lastUsed:'2026-12-01 10:00:00'},{...two,lastUsed:'2026-11-01 10:00:00'}]),{kind:'existing',dir:'/a'});
  assert.deepEqual(decide([one,{dir:'/bad',state:'unreadable'}]),{kind:'existing',dir:'/a'});
  assert.deepEqual(decide([{dir:'/bad',state:'unreadable'}]),{kind:'unreadable'});
  assert.deepEqual(decide([one],'/missing'),{kind:'missing'},'a saved workspace that is gone never switches account silently');
  assert.deepEqual(decide([{dir:'/fresh',state:'missing'}],'/stale'),{kind:'missing'});
  assert.deepEqual(decide([{dir:'/empty',state:'unconfigured'}]),{kind:'new'});
  assert.deepEqual(decide([{dir:'/empty',state:'unconfigured'}],'/empty'),{kind:'existing',dir:'/empty'});
  assert.deepEqual(decide([{dir:'/fresh',state:'missing'}]),{kind:'new'});
  assert.deepEqual(decide([]),{kind:'new'});
  assert.deepEqual(decide([one,two],'/b'),{kind:'existing',dir:'/b'});
});
test('explicit test data prevents discovery escaping into personal paths', () => {
  const rows=candidates({defaultDir:'/personal',home:'/home/user',cwd:'/repo',backendDir:'/repo/packages/backend',explicitDir:'/test'});
  assert.deepEqual(rows,[path.resolve('/test')]);
});

test('a verified saved workspace opens without waiting for unrelated legacy probes',async()=>{
 const {discover}=require('../src/data-discovery.cjs');const calls=[];
 const rows=await discover('node','backend',['/slow-old','/saved','/other'],'/saved',async(_,__,dir)=>{
  calls.push(dir);assert.equal(dir,'/saved','unrelated paths must not be opened');return {dir,state:'existing'};
 });
 assert.deepEqual(calls,['/saved']);assert.deepEqual(decide(rows,'/saved'),{kind:'existing',dir:'/saved'});
});
test('an unavailable saved workspace is probed once and never silently switches account',async()=>{
 const {discover}=require('../src/data-discovery.cjs');
 for(const state of ['missing','unreadable','unconfigured']){
  const calls=[];const rows=await discover('node','backend',['/other','/saved'],'/saved',async(_,__,dir)=>{calls.push(dir);return {dir,state:dir==='/saved'?state:'existing'};});
  assert.deepEqual(calls,['/saved','/other']);assert.equal(rows.length,2);assert.deepEqual(decide(rows,'/saved'),state==='unconfigured'?{kind:'existing',dir:'/saved'}:{kind:state==='unreadable'?'unreadable':'missing'});
 }
});
test('fresh installs and explicit folder-picker scans retain full ambiguity checks',async()=>{
 const {discover}=require('../src/data-discovery.cjs');const calls=[];
 const rows=await discover('node','backend',['/a','/b'],null,async(_,__,dir)=>{calls.push(dir);return {dir,state:'existing'};});
 assert.deepEqual(calls,['/a','/b']);assert.equal(decide(rows).kind,'existing');
 const explicit=await discover('node','backend',['/test'],'/saved',async(_,__,dir)=>({dir,state:'existing'}));assert.deepEqual(explicit,[{dir:'/test',state:'existing'}]);
});


test('explicit trial data preserves saved workspaces inside its profile, never external symlinks', () => {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'girru-saved-profile-'));
 try {
  const workspaces=path.join(root,'workspaces'), saved=path.join(workspaces,'saved'), outside=path.join(root,'outside');
  fs.mkdirSync(saved,{recursive:true});fs.mkdirSync(outside);
  const options={defaultDir:'/personal',home:'/personal',cwd:'/repo',backendDir:'/repo/backend',explicitDir:path.join(root,'test'),workspaceRoot:workspaces};
  assert.deepEqual(candidates({...options,savedDir:saved}),[fs.realpathSync(saved),options.explicitDir]);
  fs.symlinkSync(outside,path.join(workspaces,'escape'),'dir');
  assert.deepEqual(candidates({...options,savedDir:path.join(workspaces,'escape')}),[options.explicitDir]);
 } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('a separate profile looks only at its own folders, never a checkout .data or an old install', () => {
  const d = require('../src/data-discovery.cjs');
  const dirs = d.candidates({ defaultDir: '/p/data', home: '/h', cwd: '/r/packages/desktop', backendDir: '/r/packages/backend', savedDir: null, isolated: true });
  assert.deepEqual(dirs, [require('node:path').resolve('/p/data')]);
});
