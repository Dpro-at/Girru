'use strict';
// DOWNLOADS-01: the Apple-chip voice models (Natural voice, Voice designer) as App Store › Downloads keeps them:
// <data>/downloads/voice-<id>/files, with item.json naming the pinned revision. A copy counts only when the
// revision matches and every file has its exact size (Downloads checked each fingerprint when it kept them).
const fs=require('node:fs/promises'),path=require('node:path');
const MODELS=require('./apple-voice-models.json');
const downloadsRoot=env=>path.resolve(env.AGENT_PLAYER_DATA_DIR||path.join(process.cwd(),'.data'),'downloads');
/** { repo: folder } for one model when its Downloads copy is complete, else null. */
async function downloadedModel(id,env=process.env){
 const m=MODELS.find(x=>x.id===id);if(!m)return null;
 const kept=path.join(downloadsRoot(env),'voice-'+id),files=path.join(kept,'files');
 try{if(JSON.parse(await fs.readFile(path.join(kept,'item.json'),'utf8')).revision!==m.revision)return null;}catch{return null;}
 for(const f of m.files){try{if((await fs.stat(path.join(files,f.path))).size!==f.size)return null;}catch{return null;}}
 return {[m.repo]:files,...Object.fromEntries(m.parts.map(p=>[p.repo,path.join(files,p.into)]))};
}
/** Every complete Downloads copy, for the voice workers (GIRRU_MODEL_FOLDERS). */
async function downloadedFolders(env=process.env){
 const all={};for(const m of MODELS)Object.assign(all,await downloadedModel(m.id,env)??{});return all;
}
module.exports={APPLE_VOICE_MODELS:MODELS,downloadedModel,downloadedFolders};
