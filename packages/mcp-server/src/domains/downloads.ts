import type {BackendClient} from '../backend.js';
// DOWNLOADS-01: agents read App Store › Downloads and suggest an item; the owner decides in the window.
// Adding (which accepts the publisher's terms), pausing, stopping and forgetting are the owner's only: not offered here.
const NEVER='Agents never add, accept terms, pause, stop or forget downloads: the owner does that in App Store › Downloads. Never say an item is on this computer unless downloads_list shows it as added.';
export const downloadsListDefinition={name:'downloads_list',title:'Downloads',description:'List what Girru can bring to this computer from App Store › Downloads (our own parts and outside items from a checked list): name, publisher, group (girru, phones, characters, models, pictures), state (added, downloading, waiting, paused, failed, available, checking = not ready yet, not-here = not for this system), size in bytes, licence in plain words, who uses it, and any open suggestion. Use it before suggesting an item. '+NEVER,inputSchema:{type:'object',properties:{group:{type:'string',enum:['girru','phones','characters','models','pictures']}},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}} as const;
export const downloadSuggestDefinition={name:'download_suggest',title:'Suggest a download',description:'Ask the owner to add one item from App Store › Downloads when a task really needs something Girru does not have yet. Give the item id from downloads_list and why in one short sentence (up to 200 characters); say its size and licence to the owner in your reply. The owner sees it under Needs you and decides. '+NEVER,inputSchema:{type:'object',properties:{id:{type:'string',pattern:'^[a-z0-9][a-z0-9-]{1,59}$'},why:{type:'string',minLength:1,maxLength:200},agent_name:{type:'string',maxLength:60}},required:['id','why'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}} as const;
export class DownloadsInputError extends Error{}
const ID=/^[a-z0-9][a-z0-9-]{1,59}$/;
const GROUPS=new Set(['girru','phones','characters','models','pictures']);
const view=(row:any)=>({id:row.id,name:row.name,publisher:row.publisher,group:row.group,state:row.state,size:row.size,required:Boolean(row.required),licence:row.licence?.words??'',usedBy:Array.isArray(row.usedBy)?row.usedBy:[],...(row.received!==undefined?{received:row.received}:{}),...(row.suggested?{suggested:{by:row.suggested.by,why:row.suggested.why}}:{})});
export async function downloadsListTool(args:Record<string,unknown>,backend:BackendClient){
 for(const k of Object.keys(args))if(k!=='group')throw new DownloadsInputError(`unknown field ${k}`);
 if(args.group!==undefined&&(typeof args.group!=='string'||!GROUPS.has(args.group)))throw new DownloadsInputError('group must be girru, phones, characters, models or pictures');
 const r=await backend.request('GET','/api/downloads') as any;
 const items=(Array.isArray(r?.items)?r.items:[]).filter((row:any)=>!args.group||row.group===args.group).map(view);
 return {message:`${items.length} items in Downloads. ${NEVER}`,data:{items}};
}
export async function downloadSuggestTool(args:Record<string,unknown>,backend:BackendClient){
 for(const k of Object.keys(args))if(!['id','why','agent_name'].includes(k))throw new DownloadsInputError(`unknown field ${k}`);
 if(typeof args.id!=='string'||!ID.test(args.id))throw new DownloadsInputError('id is required: an id from downloads_list');
 if(typeof args.why!=='string'||!args.why.trim()||args.why.length>200)throw new DownloadsInputError('why is required: one short sentence, up to 200 characters');
 const by=typeof args.agent_name==='string'&&args.agent_name.trim()?args.agent_name.trim().slice(0,60):'An agent';
 const r=await backend.request('POST',`/api/downloads/${encodeURIComponent(args.id)}/suggest`,{why:args.why.trim(),by}) as any;
 if(r?.asked===false)return {message:'It is already on this computer; nothing to ask.',data:{id:args.id,state:'added'}};
 return {message:'Suggested. The owner sees it under Needs you in App Store › Downloads and decides; it is not on this computer until downloads_list shows it as added.',data:{id:args.id,asked:true}};
}
