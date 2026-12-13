import type {BackendClient} from '../backend.js';
// NOTIFY-01: agents send side cards through the one notification system, with the same limits as everywhere.
export const workspaceNotifyDefinition={name:'workspace_notify',title:'Notifications',description:'Send the signed-in person a side card through Girru’s one notification system, and read their answer later. send: kind info (fades by itself), question (choices up to 6 and/or a typed answer up to 500 characters), progress (value 0..1 or null while unknown) or rich (a display spec, schemaVersion 1); title up to 120 characters, body up to 300, optional open {place,id} to open a page when the person clicks. groupKey keeps one open card per thing you report on: sending again with the same groupKey updates it. update: change title, body or progress of your own card. withdraw: take your own card away. answer_of: the person’s answer to one of your cards (state answered, with choiceId or text), or that it is still open. list: your own recent cards. Limits: at most 10 cards a minute and 3 open questions. Agents never send security cards or Allow / Don’t allow buttons, and never answer cards: the person answers them in the window. Never put keys, passwords or private chat text in a card.',inputSchema:{type:'object',properties:{operation:{type:'string',enum:['send','update','withdraw','answer_of','list']},agent_id:{type:'string',maxLength:128},id:{type:'string',maxLength:64},kind:{type:'string',enum:['info','question','progress','rich']},title:{type:'string',maxLength:120},body:{type:'string',maxLength:300},groupKey:{type:'string',maxLength:64},question:{type:'object'},progress:{type:'object'},display:{type:'object'},open:{type:'object'}},required:['operation'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}} as const;
export class NotifyInputError extends Error{}
const AGENT=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/,ID=/^[A-Za-z0-9_.:-]{1,64}$/;
const pick=(a:Record<string,unknown>,keys:string[])=>Object.fromEntries(keys.filter(k=>a[k]!==undefined).map(k=>[k,a[k]]));
export async function workspaceNotifyTool(args:Record<string,unknown>,backend:BackendClient){
 const op=args.operation;
 const agent=args.agent_id===undefined?'mcp':args.agent_id;
 if(typeof agent!=='string'||!AGENT.test(agent))throw new NotifyInputError('agent_id must be an agent id');
 const source=`agent:${agent}`;
 const id=()=>{if(typeof args.id!=='string'||!ID.test(args.id))throw new NotifyInputError('id is required: the id send returned');return args.id;};
 const mine=async()=>{const r=await backend.request('GET',`/api/notifications?source=${encodeURIComponent(source)}&limit=50`) as any;return (Array.isArray(r?.notifications)?r.notifications:[]) as any[];};
 const view=(n:any)=>({id:n.id,kind:n.kind,title:n.title,state:n.state,isRead:n.isRead,answer:n.answer?{actionId:n.answer.actionId,choiceId:n.answer.choiceId,text:n.answer.text,at:n.answer.at}:null,createdAt:n.createdAt});
 switch(op){
  case 'send':{
   if(typeof args.title!=='string'||!args.title.trim())throw new NotifyInputError('title is required');
   const payload=pick(args,['question','progress','display','open']);
   const r=await backend.request('POST','/api/notifications/agent',{agentId:agent,title:args.title,...pick(args,['body','kind','groupKey']),payload}) as any;
   return {message:`Card sent (${r.notice.kind}). The person sees it at the side of the window${r.notice.kind==='question'?'; read their answer later with answer_of':''}.`,data:view(r.notice)};
  }
  case 'update':{
   const r=await backend.request('PATCH',`/api/notifications/${encodeURIComponent(id())}`,{as:source,...pick(args,['title','body','progress'])}) as any;
   return {message:'Card updated.',data:view(r.notice)};
  }
  case 'withdraw':{
   const r=await backend.request('PATCH',`/api/notifications/${encodeURIComponent(id())}`,{as:source,withdraw:true}) as any;
   return {message:'Card taken away.',data:view(r.notice)};
  }
  case 'answer_of':{
   const want=id(),n=(await mine()).find(x=>x.id===want);
   if(!n)throw new NotifyInputError('No card of yours with that id (cards older than 30 days are gone)');
   return {message:n.state==='answered'?'The person answered.':`No answer yet (${n.state}).`,data:view(n)};
  }
  case 'list':{const list=(await mine()).map(view);return {message:`${list.length} recent cards of yours.`,data:{cards:list}};}
  default:throw new NotifyInputError('operation must be send, update, withdraw, answer_of or list; agents never answer cards');
 }
}
