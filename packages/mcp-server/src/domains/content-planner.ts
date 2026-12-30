import {BackendError,type BackendClient} from '../backend.js';
/** The Content Planner app's own agent tools, for coding apps. The app checks every rule; no operation approves or sends a post. */
export class PlannerInputError extends Error{}
const FORMATS=['text','image','short-video','long-video','carousel','story','link'],STATES=['draft','needs_review','approved','scheduled','published','problem'];
/** operation -> [tool of the app, fields it takes, fields it needs] */
const OPS:Record<string,[string,string[],string[]]>={
 overview:['planner_overview',[],[]],
 calendar:['planner_calendar',['from','to','accounts','platforms','statuses','formats','search','unplanned','limit'],[]],
 free_times:['planner_free_times',['account','from','days'],['account']],
 save_post:['planner_save_post',['id','revision','account','title','body','format','files','day','time','zone','topic','note','source'],[]],
 check_double:['planner_check_double',['account','id','body','files'],['account']],
 ask_review:['planner_ask_review',['id'],['id']],
 progress:['planner_progress',['done','total'],['done','total']],
 handoff:['planner_handoff',['id'],['id']],
 record_result:['planner_record_result',['id','revision','result','link','detail'],['id','revision','result']],
 history:['planner_history',['id'],['id']],
 save_account:['planner_save_account',['id','platform','type','name','handle','url','paused','strategy'],[]],
 save_platform:['planner_save_platform',['id','name','url','composeUrl','allowsProgram','ruleNote','ruleSource','platformFormats','steps','recheck'],[]],
 save_note:['planner_save_note',['id','account','body','source'],['body']],
 remove:['planner_remove',['kind','id','restore'],['kind','id']],
};
/** Lists and the platform's format facts have their own names here, because one tool carries every operation. */
const APP_NAME:Record<string,string>={accounts:'account',platforms:'platform',statuses:'status',formats:'format',platformFormats:'formats'};
const S=(maxLength:number,description?:string)=>({type:'string',maxLength,...(description?{description}:{})}),L=(description:string,values?:string[])=>({type:'array',maxItems:60,items:values?{type:'string',enum:values}:{type:'string',maxLength:300},description});
const PROPERTIES:Record<string,Record<string,unknown>>={
 id:S(64,'Id of the post, account, platform or note. With save_*: only to change one.'),account:S(64,'Account id from overview.'),platform:S(64,'Platform id from overview.'),
 from:S(10,'YYYY-MM-DD.'),to:S(10,'YYYY-MM-DD.'),days:{type:'integer',minimum:1,maximum:92},limit:{type:'integer',minimum:1,maximum:100},search:S(200),unplanned:{type:'boolean',description:'calendar: only posts without a day.'},
 accounts:L('calendar: only these account ids.'),platforms:L('calendar: only these platform ids.'),statuses:L('calendar: only these states.',STATES),formats:L('calendar: only these formats.',FORMATS),
 done:{type:'integer',minimum:0,maximum:500,description:'progress: how many posts are ready so far.'},total:{type:'integer',minimum:1,maximum:500,description:'progress: how many you prepare now.'},
 revision:{type:'integer',minimum:1,description:'save_post: the revision you read. record_result: the one handoff gave.'},title:S(300),body:S(65000,'The whole text of the post, or the note.'),format:{type:'string',enum:FORMATS},
 files:{type:'array',maxItems:10,items:{type:'string',maxLength:4096},description:'Full paths of pictures or films on this computer. They are linked, not copied.'},
 day:S(10,'YYYY-MM-DD.'),time:S(5,'HH:MM in the time zone.'),zone:S(64,'For example Europe/Vienna.'),topic:S(200),note:S(8000,'For the owner; never posted.'),source:S(2000),
 result:{type:'string',enum:['scheduled','published','problem','unsure','stopped','signed_out']},link:S(2000,'Link to the real post.'),detail:S(2000,'For scheduled: where it was seen in the platform’s own queue, with day and time.'),
 type:{type:'string',enum:['profile','page','group','channel']},name:S(200),handle:S(300,'Handle or ID.'),url:S(2000),paused:{type:'boolean'},
 strategy:{type:'object',description:'How this one account speaks.',properties:Object.fromEntries(['about','topics','language','tone','daily','times','hashtags','rules','lesson'].map(k=>[k,S(4000)])),additionalProperties:false},
 composeUrl:S(2000),allowsProgram:{type:'string',enum:['yes','no','unknown']},ruleNote:S(1000),ruleSource:S(2000,'Page with the rule. A "yes" needs one.'),
 platformFormats:{type:'object',description:'save_platform: per format {works, schedule: yes|no|unknown, limits, source}. A "yes" needs the platform’s own page as source.'},steps:S(4000),recheck:{type:'boolean'},
 kind:{type:'string',enum:['post','account','platform','note']},restore:{type:'boolean',description:'remove: true brings it back.'},
};
export const CONTENT_PLANNER_TOOL={
 name:'content_planner',title:'Content Planner',
 description:'Owner-session only. The Content Planner app of Girru: social posts, accounts and platforms on this computer. Start with overview (accounts with their own strategy, platforms with what they can do, notes, what waits). Read: calendar, free_times, history (id), check_double (before writing). Change, only on the owner’s instruction: save_post (a draft for one account; give id and revision to change it), ask_review, progress (done, total: one quiet card for the owner while you prepare several posts), save_account, save_platform, save_note, remove (kind, id; restore brings it back; nothing changes on the platform). handoff gives an APPROVED post for posting by hand; record_result writes down what really happened. No operation approves, sends or schedules a post: the owner approves in Girru, and changing a post takes the approval back. Never mix the voice or facts of two accounts. If a result is not certain, record unsure and do not post again.',
 inputSchema:{type:'object',properties:{operation:{type:'string',enum:Object.keys(OPS)},...PROPERTIES},required:['operation'],additionalProperties:false},
} as const;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function fits(key:string,v:unknown){const p=PROPERTIES[key];switch(p.type){
 case 'string':return typeof v==='string'&&(p.enum?(p.enum as string[]).includes(v):v.length<=Number(p.maxLength));
 case 'integer':return Number.isSafeInteger(v)&&Number(v)>=Number(p.minimum)&&Number(v)<=Number(p.maximum??Number.MAX_SAFE_INTEGER);
 case 'boolean':return typeof v==='boolean';
 case 'array':{const of=p.items as {enum?:string[];maxLength?:number};return Array.isArray(v)&&v.length<=Number(p.maxItems)&&v.every(x=>typeof x==='string'&&(of.enum?of.enum.includes(x):x.length<=Number(of.maxLength)));}
 default:return record(v)&&JSON.stringify(v).length<=40000;}}
export async function contentPlannerTool(args:Record<string,unknown>,backend:BackendClient){
 const op=typeof args.operation==='string'&&Object.hasOwn(OPS,args.operation)?OPS[args.operation]:null;if(!op)throw new PlannerInputError('Unknown Content Planner operation');
 const [tool,fields,needed]=op,out:Record<string,unknown>={};
 for(const [k,v] of Object.entries(args)){if(k==='operation')continue;if(!fields.includes(k))throw new PlannerInputError(`${args.operation} does not take "${k}"`);if(!fits(k,v))throw new PlannerInputError(`"${k}" is not valid`);out[APP_NAME[k]??k]=v;}
 for(const k of needed)if(out[k]===undefined)throw new PlannerInputError(`${args.operation} needs "${k}"`);
 let r:unknown;try{r=await backend.request('POST','/api/ext/content-planner/tool',{tool,args:out});}
 catch(e){if(e instanceof BackendError&&e.status===404)throw new BackendError('Content Planner is not ready in Girru. The owner adds or updates it in the App Store and starts Girru again.',404);throw e;}
 if(!record(r))throw new BackendError('Content Planner gave no answer',502);
 if(r.ok!==true)throw new BackendError(`Content Planner refused: ${typeof r.message==='string'?r.message:'it could not do this.'} (${typeof r.code==='string'?r.code:'planner_failed'})`,409);
 return {message:args.operation==='handoff'?'Approved post for posting by hand. Record what really happened with record_result.':'Content Planner. Nothing was sent; only the owner approves a post.',data:record(r.result)?r.result:{}};
}
