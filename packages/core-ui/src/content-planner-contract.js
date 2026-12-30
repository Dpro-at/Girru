/** Content Planner app routes the page may use. The rules themselves live in the app; this only narrows what may be asked. */
const PREFIX='/api/ext/content-planner/';
const OPS=['calendar','needs','save-post','remove-post','ask-review','approve','take-back','handoff','result','history','save-account','remove-account','save-platform','save-note','remove-note','save-settings','free-times','posters','save-poster','media','import'];
const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const plannerRoute=path=>typeof path==='string'&&path.startsWith(PREFIX);
export function allowedPlanner(method,path,body){if(!plannerRoute(path))return false;const op=path.slice(PREFIX.length);return op==='state'?method==='GET'&&body===undefined:method==='POST'&&OPS.includes(op)&&record(body);}
/** A refusal keeps its code and its one plain sentence; anything else that failed says only that it is unavailable. */
export function plannerResponse(status,body){if(status===200){if(!record(body))throw Error('protocol');return body;}return {code:record(body)&&typeof body.code==='string'&&/^[a-z_]{1,40}$/.test(body.code)?body.code:'unavailable',error:record(body)&&typeof body.error==='string'?body.error.slice(0,300):''};}
