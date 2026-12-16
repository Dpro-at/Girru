// A speech model counts as installed only when its downloaded files exist, not just its marker.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
test('a model whose files were removed shows as not installed, so the voice page offers Download again',async t=>{
 const {createLocalVoice}=await import(pathToFileURL(path.join(__dirname,'../scripts/voice-engine/local-voice.mjs')).href);
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'girru-voice-files-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const directory=path.join(root,'voices'),modelCache=path.join(root,'models');await fs.mkdir(directory,{recursive:true});
 await fs.writeFile(path.join(directory,'chatterbox-multilingual-v3.installed.json'),'{"installed":true}');
 const voice=createLocalVoice({directory,modelCache,python:path.join(root,'python')});
 const installed=async()=>(await voice.call({action:'models'})).models.find(m=>m.id==='chatterbox-multilingual-v3').installed;
 assert.equal(await installed(),false);
 const snap=path.join(modelCache,'models--mlx-community--chatterbox-multilingual-v3','snapshots','abc');
 await fs.mkdir(snap,{recursive:true});assert.equal(await installed(),false);
 await fs.writeFile(path.join(snap,'config.json'),'{}');assert.equal(await installed(),true);
});
