/** Content Planner app routes the page may use. The rules themselves live in the app; this only narrows what may be asked. */
const PREFIX='/api/ext/content-planner/';
const OPS=['calendar','needs','save-post','remove-post','ask-review','approve','take-back','handoff','result','history','save-account','remove-account','save-platform','save-note','remove-note','save-settings','free-times','posters','save-poster','media','import','import-look','post','look','twins','check-link','reschedule','remove-platform','signed-out','upload-start','upload-part','upload-film','upload-drop','tidy-look','tidy','backup','restore-look','restore'];
const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const plannerRoute=path=>typeof path==='string'&&path.startsWith(PREFIX);
export function allowedPlanner(method,path,body){if(!plannerRoute(path))return false;const op=path.slice(PREFIX.length);return op==='state'?method==='GET'&&body===undefined:method==='POST'&&OPS.includes(op)&&record(body);}
/** A refusal keeps its code and its one plain sentence; anything else that failed says only that it is unavailable. */
export function plannerResponse(status,body){if(status===200){if(!record(body))throw Error('protocol');return body;}return {code:record(body)&&typeof body.code==='string'&&/^[a-z_]{1,40}$/.test(body.code)?body.code:'unavailable',error:record(body)&&typeof body.error==='string'?body.error.slice(0,300):''};}
/** One piece of a film is 1 MB, written as text. */
export const PLANNER_PART_PATH=PREFIX+'upload-part',PLANNER_PART_LIMIT=1_600_000;
/** "Write it again in this account's voice": Girru itself asks the agent the owner chose; the app never does. */
const REWRITE='/api/store/apps/content-planner/rewrite',job=/^\/api\/store\/apps\/content-planner\/rewrite\/[0-9a-f-]{36}$/;
export const rewriteRoute=path=>path===REWRITE||(typeof path==='string'&&job.test(path));
export function allowedRewrite(method,path,body){if(path!==REWRITE)return rewriteRoute(path)&&method==='GET'&&body===undefined;return method==='POST'&&record(body)&&Object.keys(body).every(k=>['agentId','title','body','platform','format','limits','strategy'].includes(k))&&typeof body.agentId==='string'&&typeof body.body==='string'&&body.body.length<=20000&&record(body.strategy);}
export function rewriteResponse(path,status,body){if(status!==200)return plannerResponse(status,body);if(path===REWRITE){if(!record(body)||!/^[0-9a-f-]{36}$/.test(body.jobId))throw Error('protocol');return {jobId:body.jobId};}
 if(!record(body)||!['running','done','error'].includes(body.state))throw Error('protocol');if(body.state==='running')return {state:'running'};if(body.state==='error')return {state:'error',...plannerResponse(500,body)};
 if(!['title','body','note'].every(k=>typeof body[k]==='string'))throw Error('protocol');return {state:'done',title:body.title,body:body.body,note:body.note};}
