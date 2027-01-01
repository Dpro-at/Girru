export const VOICE_LIBRARY_PATH='/api/settings/voice';
export const VOICE_LANGUAGES=['ar','da','de','el','en','es','fi','fr','he','hi','it','ja','ko','ms','nl','no','pl','pt','ru','sv','sw','tr','zh','bg','hr','cs','et','hu','id','lv','lt','ro','sk','sl','uk','vi'];
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=v=>typeof v==='string'&&/^[a-z0-9-]{1,80}$/.test(v);
const text=(v,max)=>typeof v==='string'&&!!v.trim()&&v.length<=max;
const exact=(b,keys)=>Object.keys(b).sort().join(',')===keys.split(',').sort().join(',');
// Whose voice a copied sample is: the owner's own, or someone who said yes (their name is kept with the voice).
const speaker=v=>object(v)&&(exact(v,'kind')&&v.kind==='self'||exact(v,'kind,name')&&v.kind==='other'&&text(v.name,80));
/** VOICE-DIALECTS-01: a short sentence in each dialect, so the owner hears the difference before choosing. */
export const DIALECT_SAMPLES=Object.freeze({
 '':'مرحباً، كيف حالك؟ ماذا تريد أن نعمل اليوم؟',
 ar:'مرحباً، كيف حالك؟ ماذا تريد أن نعمل اليوم؟',
 'ar-iq':'هلو، شلونك؟ شنو تريد نسوي اليوم؟ اكو شغل هواية.',
 'ar-sa':'هلا والله، وش لونك؟ وش تبي نسوي اليوم؟',
 'ar-kw':'هلا، شلونك؟ شنو تبي نسوي اليوم؟ وايد شغل عندنا.',
 'ar-ae':'مرحبا، شحالك؟ شو تبا نسوي اليوم؟',
 'ar-qa':'هلا، شلونك؟ شنو تبي نسوي اليوم؟',
 'ar-om':'هلا، كيف حالك؟ ايش تبا نسوي اليوم؟',
});
/** VOICE-DIALECTS-01: the Arabic dialects a voice can speak (adapters trained in Voice Lab). */
export const VOICE_DIALECTS=Object.freeze(['ar','ar-iq','ar-sa','ar-kw','ar-ae','ar-qa','ar-om']);
export function allowedVoiceLibrary(method,path,b){
 if(path!==VOICE_LIBRARY_PATH)return false;
 if(method==='GET')return b===undefined;
 if(method!=='POST'||!object(b))return false;
 switch(b.action){
 case 'design':return exact(b,'action,language,voiceType,description,text')&&VOICE_LANGUAGES.includes(b.language)&&['male','female','child'].includes(b.voiceType)&&typeof b.description==='string'&&b.description.length<=400&&text(b.text,600);
 case 'save_design':return exact(b,'action,audioId,name')&&id(b.audioId)&&text(b.name,80);
 case 'clone':return (exact(b,'action,audio,name,language,consent')||exact(b,'action,audio,name,language,consent,speaker')&&speaker(b.speaker))&&b.consent===true&&VOICE_LANGUAGES.includes(b.language)&&text(b.name,80)&&typeof b.audio==='string'&&b.audio.length<=4194304&&/^[A-Za-z0-9+/]*={0,2}$/.test(b.audio);
 case 'assign':case 'preview':case 'export_voice':return exact(b,'action,voiceId')&&id(b.voiceId);
 case 'job':return exact(b,'action,jobId')&&id(b.jobId);
 case 'audio':return exact(b,'action,audioId')&&id(b.audioId);
 case 'speak':return exact(b,'action,voiceId,language,text')&&id(b.voiceId)&&VOICE_LANGUAGES.includes(b.language)&&text(b.text,1200);
 case 'prepare_previews':return exact(b,'action,model,confirm')&&b.model==='chatterbox-multilingual-v3'&&b.confirm===true;
 case 'preview_demo':return exact(b,'action,demoId,confirm')&&id(b.demoId)&&b.confirm===true;
 case 'default_engine':return exact(b,'action,model')&&['chatterbox-multilingual-v3','chatterbox-torch','supertonic-3','kitten-nano','piper-voices'].includes(b.model);
 case 'install_runtime':return exact(b,'action,model,confirm')&&['chatterbox-multilingual-v3','voice-design-4bit','chatterbox-torch','supertonic-3','kitten-nano','piper-voices'].includes(b.model)&&b.confirm===true;
 case 'install':case 'remove':return exact(b,'action,model,confirm')&&['voice-design-4bit','chatterbox-multilingual-v3','chatterbox-torch','supertonic-3','kitten-nano','piper-voices'].includes(b.model)&&b.confirm===true;
 case 'languages':return exact(b,'action,languages')&&Array.isArray(b.languages)&&b.languages.length>=1&&b.languages.length<=36&&b.languages.every(l=>VOICE_LANGUAGES.includes(l));
 case 'rename':return exact(b,'action,voiceId,name')&&id(b.voiceId)&&text(b.name,80);
 case 'forget':case 'restore':case 'duplicate':return exact(b,'action,voiceId')&&id(b.voiceId);
 case 'microphone':return exact(b,'action,deviceId')&&typeof b.deviceId==='string'&&/^[A-Za-z0-9+/=_-]{0,256}$/.test(b.deviceId);
 case 'dialect':return exact(b,'action,dialect')&&(b.dialect===''||VOICE_DIALECTS.includes(b.dialect));
 case 'preferences':return exact(b,'action,readAloud,language')&&typeof b.readAloud==='boolean'&&['auto',...VOICE_LANGUAGES].includes(b.language);
 default:return false;
 }
}
const voice=v=>({id:v.id,...(id(v.sourceId)?{sourceId:v.sourceId}:{}),name:v.name,language:v.language??'en',model:v.model,description:typeof v.description==='string'?v.description.slice(0,400):'',voiceType:v.voiceType,duration:v.duration,authorization:v.authorization??(v.consentAt?'consented-sample':'unknown'),...(object(v.speaker)&&['self','other'].includes(v.speaker.kind)?{speaker:{kind:v.speaker.kind,...(typeof v.speaker.name==='string'?{name:v.speaker.name.slice(0,80)}:{})}}:{})});
const recording=v=>({id:v.id,voiceId:v.voiceId,language:v.language,text:typeof v.text==='string'?v.text.slice(0,1200):'',duration:v.duration,createdAt:v.createdAt,design:v.design===true,voiceType:v.voiceType});
const FITS=['best','good','slow','unfit','no-language'];
const fit=f=>object(f)&&FITS.includes(f.label)?{label:f.label,missing:(Array.isArray(f.missing)?f.missing:[]).filter(l=>VOICE_LANGUAGES.includes(l)),needsSpace:f.needsSpace===true}:{label:'good',missing:[],needsSpace:false};
const num=v=>Number.isFinite(v)&&v>=0?Math.round(v):0;
const computer=c=>object(c)?{platform:typeof c.platform==='string'?c.platform.slice(0,20):'',arch:typeof c.arch==='string'?c.arch.slice(0,20):'',appleChip:typeof c.appleChip==='string'?c.appleChip.slice(0,40):'',memoryGB:num(c.memoryGB),freeGB:num(c.freeGB),graphics:object(c.graphics)&&typeof c.graphics.name==='string'?{name:c.graphics.name.slice(0,80),memoryGB:num(c.graphics.memoryGB)}:null}:null;
export function voiceLibraryResponse(status,b){
 if(!object(b))return {};
 if(status!==200)return {code:['voice_busy','voice_unavailable','voice_failed','forbidden','invalid_input'].includes(b.code)?b.code:'voice_failed'};
 if(Array.isArray(b.voices)&&Array.isArray(b.models))return {voices:b.voices.slice(0,100).filter(v=>object(v)&&id(v.id)&&text(v.name,80)).map(voice),recordings:(b.recordings??[]).slice(-100).filter(v=>object(v)&&id(v.id)).map(recording),engineId:id(b.engineId)?b.engineId:'',models:b.models.slice(0,8).map(m=>({id:m.id,name:m.name,installed:m.installed===true,downloadBytes:m.downloadBytes,license:m.license,languages:m.languages,platform:m.platform,compatible:m.compatible!==false,runtimeAvailable:m.runtimeAvailable===true,runtimeInstallAvailable:m.runtimeInstallAvailable===true,defaultable:m.defaultable===true,features:Array.isArray(m.features)?m.features.filter(x=>typeof x==='string').slice(0,5):[],note:typeof m.note==='string'?m.note.slice(0,300):'',fit:fit(m.fit)})),recommendedEngine:id(b.recommendedEngine)?b.recommendedEngine:'',computer:computer(b.computer),yourLanguages:(Array.isArray(b.yourLanguages)?b.yourLanguages:[]).filter(l=>VOICE_LANGUAGES.includes(l)),dialects:(Array.isArray(b.dialects)?b.dialects:[]).filter(d=>object(d)&&VOICE_DIALECTS.includes(d.id)&&VOICE_LANGUAGES.includes(d.language)).slice(0,20).map(d=>({id:d.id,language:d.language,name:text(d.name,60)?d.name:d.id})),dialect:VOICE_DIALECTS.includes(b.dialect)?b.dialect:'',forgottenVoices:(b.forgottenVoices??[]).slice(-100).filter(v=>object(v)&&id(v.id)).map(v=>({id:v.id,name:String(v.name??'').slice(0,80),forgottenAt:v.forgottenAt})),demos:(b.demos??[]).slice(0,30).map(d=>({id:d.id,name:d.name,language:d.language})),runtimeConfigured:b.runtimeConfigured===true,selectedVoiceId:id(b.selectedVoiceId)?b.selectedVoiceId:'',readAloud:b.readAloud===true,microphone:typeof b.microphone==='string'&&/^[A-Za-z0-9+/=_-]{0,256}$/.test(b.microphone)?b.microphone:'',language:['auto',...VOICE_LANGUAGES].includes(b.language)?b.language:'auto',busy:b.busy===true};
 if(typeof b.data==='string'&&b.data.length<=12*1024*1024&&/^[A-Za-z0-9+/]*={0,2}$/.test(b.data))return {data:b.data,mime:'audio/wav',...(typeof b.filename==='string'?{filename:b.filename.slice(0,120)}:{})};
 if(b.status==='done'&&object(b.result)&&!b.id)return {status:'done',result:{id:b.result.id,audioId:b.result.audioId,design:b.result.design===true,duration:b.result.duration,language:b.result.language}};
 if(id(b.id)&&['running','done','failed'].includes(b.status))return {id:b.id,status:b.status,errorCode:['disk_space','language_unsupported'].includes(b.errorCode)?b.errorCode:undefined,...(object(b.result)?{result:{audioId:b.result.audioId,id:b.result.id,design:b.result.design===true,duration:b.result.duration,language:b.result.language,voiceType:b.result.voiceType}}:{}),...(object(b.progress)?{progress:{completed:b.progress.completed,total:b.progress.total}}:{})};
 if(id(b.id))return voice(b);
 if(typeof b.voiceId==='string')return {voiceId:b.voiceId};
 if(b.ok===true)return {ok:true};
 return {};
}
