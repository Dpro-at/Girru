import type {SessionClient} from './session';
import type {SpaceRow} from './GenVRHome';

export const livePath='/api/genvr/live';
/** Some of the looks, shown before the first Live; an unknown id opens the page with every look. */
export const liveLooks:readonly{id:string;en:string;ar:string}[]=[
 {id:'voxel',en:'Block Valley',ar:'وادي المكعبات'},{id:'esports',en:'Arena',ar:'الساحة'},
 {id:'podcast',en:'Velvet Podcast',ar:'بودكاست المخمل'},{id:'breaking',en:'Breaking News',ar:'خبر عاجل'},
 {id:'code',en:'Code Studio',ar:'مختبر الكود'},{id:'anime',en:'Anime Studio',ar:'رسم الأنمي'},
 {id:'arabic',en:'Arabic News',ar:'الأخبار العربية'},{id:'lofi',en:'Lo-Fi Room',ar:'غرفة هادئة'},
];
export type Management='rename'|'remove'|'restore'|'duplicate';
export type LiveInfo={id:string;name:string;kit:string;template?:boolean;revision:number;mode:'wide'|'tall';platforms:string[];updated:number};
export function liveRow(item:LiveInfo):SpaceRow{
 return {kind:'live',id:item.id,title:item.name,updatedAt:new Date(item.updated).toISOString(),live:item}
}
export async function liveRequest(client:SessionClient,method:'GET'|'POST'|'PUT',id='',body?:unknown){
 if(id&&!/^[a-f0-9-]{36}$/i.test(id))throw Error('live_400');
 const result=await client.request({method,path:livePath+(id?'/'+id:''),...(body?{body}:{})} as never);
 if(result.status!==200)throw Error((result.body as {code?:string})?.code||'live_error');
 return result.body as LiveInfo & {items:LiveInfo[];design:unknown;renamed:number};
}
export function liveSession(client:SessionClient){
 const revisions=new Map<string,number>();
 return async(operation:string,value:any)=>{
  if(operation==='live-list'){
   const {items}=await liveRequest(client,'GET');
   for(const row of items)if(!revisions.has(row.id))revisions.set(row.id,row.revision);
   return items.map(({id,name,kit,template})=>({id,name,kit,template}));
  }
  if(operation==='live-read'){
   const {id,name,kit,revision,design,renamed}=await liveRequest(client,'GET',value);
   revisions.set(id,revision);return {id,name,kit,design,renamed:!!renamed}
  }
  const id=value.id,revision=revisions.get(id)??0;
  if(operation!=='live-write'&&operation!=='live-manage')throw Error('live_400');
  const result=operation==='live-write'?await liveRequest(client,'PUT',id,{revision,record:value}):
   await liveRequest(client,'POST',id,{revision,action:value.action,...(value.name?{name:value.name}:{})});
  revisions.set(result.id,result.revision);
  return result
 }
}
