'use strict';
// VOICE-SETTINGS-02: check this computer and the owner's languages, then say how well each voice engine fits.
const os=require('node:os'),fs=require('node:fs/promises'),{execFile}=require('node:child_process');
const GB=1024**3;
// Higher means a more natural voice; used only to choose between engines that fit equally well.
const QUALITY={'chatterbox-multilingual-v3':4,'chatterbox-torch':3,'supertonic-3':2,'piper-voices':1,'kitten-nano':0};
const LIGHT=new Set(['supertonic-3','kitten-nano','piper-voices']);
function nvidia(){
 if(process.platform==='darwin')return Promise.resolve(null);
 return new Promise(resolve=>{execFile('nvidia-smi',['--query-gpu=name,memory.total','--format=csv,noheader,nounits'],{timeout:3000,windowsHide:true},(error,out)=>{
  if(error)return resolve(null);const [name,memory]=String(out).split('\n')[0].split(',').map(s=>s.trim());
  resolve(name?{name:name.slice(0,80),memoryGB:Math.round(Number(memory)/1024)||0}:null);});});
}
async function checkComputer({home=os.homedir()}={}){
 const cpu=os.cpus()[0]?.model??'';
 let freeBytes=0;try{const s=await fs.statfs(home);freeBytes=s.bavail*s.bsize;}catch{/* unknown */}
 return {platform:process.platform,arch:process.arch,appleChip:process.platform==='darwin'&&process.arch==='arm64'?(cpu.match(/Apple [A-Z]\d+[\w ]*/)?.[0]?.trim()??'Apple chip'):'',
  memoryGB:Math.round(os.totalmem()/GB),graphics:await nvidia(),freeGB:Math.floor(freeBytes/GB)};
}
/** One label per engine: best | good | slow | unfit | no-language (with the missing languages). */
function engineFit(model,computer,languages){
 const missing=languages.filter(l=>!(model.languages??[]).includes(l));
 // A download needs its own size plus 2 GB to stay free.
 const needsSpace=!model.installed&&Number(model.downloadBytes)>0&&computer.freeGB*GB<Number(model.downloadBytes)+2*GB;
 const big=computer.memoryGB>=16,card=!!computer.graphics&&computer.graphics.memoryGB>=6;
 let label;
 if(model.compatible===false)label='unfit';
 else if(model.id==='supertonic-3')label=computer.appleChip||big?'good':'slow';
 else if(LIGHT.has(model.id))label='good';
 else if(model.id==='chatterbox-torch')label=card?'good':'slow';
 else if(model.id==='voice-design-4bit')label=computer.appleChip&&big?'good':'unfit';
 else label=computer.appleChip&&big?'good':computer.appleChip?'slow':'unfit';
 if(label!=='unfit'&&missing.length)label='no-language';
 return {label,missing,needsSpace};
}
/** Adds fit to every engine and picks the recommended one: the most natural engine that fits well, else the most natural that works. */
function recommend(models,computer,languages){
 const list=models.map(m=>({...m,fit:engineFit(m,computer,languages)}));
 const speakers=list.filter(m=>m.defaultable&&m.id in QUALITY),rank=(a,b)=>QUALITY[b.id]-QUALITY[a.id];
 const pick=speakers.filter(m=>m.fit.label==='good').sort(rank)[0]??speakers.filter(m=>m.fit.label==='slow').sort(rank)[0];
 if(pick)pick.fit={...pick.fit,label:'best'};
 return {models:list,recommendedEngine:pick?.id??''};
}
module.exports={checkComputer,engineFit,recommend,QUALITY};
