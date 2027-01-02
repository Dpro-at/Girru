import {CODING_APPS,CODING_APP_MODEL,codingAppOf,type CodingAppKind} from '../llm/provider-registry.js';
import {launchTrackedSubscription} from './subscription-launcher.js';
import {launchWindowsSubscription,stopWindowsSubscriptions} from './subscription-launcher-win.js';
import {findSession,readSession,nativeSessionId} from '../memory/import/local-agents.js';
/** Explicit owner-selected CLI sessions; never an agent tool or a channel provider. */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {dataPath} from '../config/data-root.js';
import {SubscriptionProcesses} from './subscription-processes.js';
import {minimalChildEnv,safeChildCwd} from '../tools/exec-policy.js';
import {overlapsRunningApp} from '../config/backend-root.js';
import {storeP6Enabled} from './store-p6.js';
import {storeP7Enabled} from './store-p7.js';
import {windowsAppCliDirs} from './windows-app-clis.js';
import {MAX_IMAGE_BYTES,sniffImage} from './chat-images.js';
import {readRegularFile} from './read-regular-file.js';
import {STDERR_TAIL_BYTES,errorHint,failureHint,subscriptionError,subscriptionUsage,type SubscriptionUsage} from './subscription-report.js';
export type SubscriptionKind=CodingAppKind;
export const subscriptionModel=(value:unknown):value is string=>typeof value==='string'&&CODING_APP_MODEL.test(value);
// Log registry labels and fixed categories only. A model can contain a session ID.
const logReasons = [
  'cli_timeout', 'cli_tool_limit', 'cli_tool_invalid', 'cli_input_invalid',
  'cli_tool_result_too_large', 'cli_missing', 'cli_unavailable', 'not_signed_in',
  'cli_usage_limit', 'usage_limit', 'subscription_org_blocked', 'cancelled',
];
export function subscriptionFailureFields(model: string | undefined, error: unknown, stopped: boolean) {
  const message = error instanceof Error ? error.message : '';
  const reason = stopped ? 'stopped' : /^cli_exit_-?\d{1,4}$/.test(message) ? 'cli_exit'
    : logReasons.find(code => code === message) ?? 'unclassified';
  // The exit code and one fixed word about the cause (never the app's own text) make a stopped reply explainable.
  const exit = reason === 'cli_exit' ? { exit: Number(message.slice('cli_exit_'.length)) } : {};
  const hint = stopped ? undefined : errorHint(error);
  return { provider: codingAppOf(model)?.modelPrefix ?? 'unknown', reason, ...exit, ...(hint ? { hint } : {}) };
}

/** The coding app's own model after the slash (subscription:claude/opus, subscription:codex/gpt-6.1-sol), or undefined for its default (CORE-PICKER-02). */
export const subscriptionVariant=(model:string):string|undefined=>model.match(/\/([a-z0-9][a-z0-9.-]{0,40})$/)?.[1];
const CLAUDE_VARIANTS=[{id:'fable',label:'Fable'},{id:'opus',label:'Opus'},{id:'sonnet',label:'Sonnet'},{id:'haiku',label:'Haiku'}];
/** CH3: Antigravity's own model keys (agy --model); Default stays the CLI's pick for the account. */
export const GEMINI_VARIANTS:readonly {id:string;label:string;note:string}[]=[{id:'gemini-3.1-pro',label:'Gemini Pro',note:'Long documents and research'},{id:'gemini-3.8-flash',label:'Gemini Flash',note:'Quick'}];
/** Models the owner can pick for a coding app: Claude Code's aliases; Codex's own list for this account (~/.codex/models_cache.json, visible ones only); Gemini Pro/Flash. */
export async function subscriptionVariants(kind:SubscriptionKind,home=os.homedir()):Promise<{id:string;label:string;note?:string}[]>{
 if(kind==='claude')return CLAUDE_VARIANTS;
 if(kind==='gemini')return GEMINI_VARIANTS.map(v=>({...v}));
 try{
  const raw=JSON.parse(await fs.readFile(path.join(home,'.codex','models_cache.json'),'utf8'));const list=Array.isArray(raw?.models)?raw.models:Array.isArray(raw)?raw:[];
  return list.filter((m:any)=>m&&m.visibility==='list'&&typeof m.slug==='string'&&/^[a-z0-9][a-z0-9.-]{0,40}$/.test(m.slug)).slice(0,20)
   .map((m:any)=>({id:m.slug,label:typeof m.display_name==='string'&&m.display_name.trim()?m.display_name.trim().slice(0,40):m.slug}));
 }catch{return [];}
}
let processTracker:SubscriptionProcesses|undefined;
let processesStopping=false;
export function subscriptionProcesses():SubscriptionProcesses{
 if(processesStopping)throw Error('cli_shutting_down');
 if(!processTracker)processTracker=new SubscriptionProcesses(dataPath('subscription-processes'),{pythonPath:process.platform==='darwin'?'/usr/bin/python3':undefined});
 return processTracker;
}
export async function recoverSubscriptionProcesses():Promise<void>{
 // SUB2 (P7): on Windows each reply runs in a job that ends with its leader, so there is no journal to recover.
 if(windowsJobs())return;
 try{await fs.access(dataPath('subscription-processes'));}catch{if(!subscriptionEnabled())return;}
 const result=await subscriptionProcesses().sweepOrphans();
 if(result.skipped)console.warn('[Subscription] Some saved process records could not be safely recovered.');
}
export async function stopSubscriptionProcesses():Promise<void>{
 processesStopping=true;
 if(windowsJobs()){stopWindowsSubscriptions();return;}
 if(processTracker){const result=await processTracker.shutdown();if(result.skipped)console.warn('[Subscription] Some process records need later recovery.');}
}
/** SUB2 (P7): Windows replies run through Job Objects (subscription-launcher-win.ts). */
const windowsJobs=()=>process.platform==='win32'&&storeP7Enabled();
export const subscriptionEnabled=()=>process.env.DPRO_SUBSCRIPTION_CHAT==='1'&&process.env.AGENT_PLAYER_ISOLATED!=='1'&&!processesStopping;
/** CLIs that a desktop app keeps inside its own bundle (relative to an Applications folder). Searched last: a CLI on PATH wins. */
export const BUNDLED_CLI_DIRS=['ChatGPT.app/Contents/Resources/codex-cli/bin','Codex.app/Contents/Resources/codex-cli/bin'];
/** True when a CLI was found inside a desktop app's bundle, so a terminal command must name its full path. */
export const bundledCli=(file:string)=>/\.app[\\/]Contents[\\/]/.test(file);
/** Where the CLIs are installed. An app opened from the Dock gets a short PATH, so the usual install folders are searched too (CORE-PICKER-01): Homebrew, npm under fnm/nvm/volta. */
export async function subscriptionSearchDirs(home=os.homedir(),pathEnv=process.env.PATH??''):Promise<string[]>{
 const versions=async(dir:string,tail:string[])=>{try{return (await fs.readdir(dir)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true})).map(v=>path.join(dir,v,...tail));}catch{return [];}};
 const dirs=[path.join(home,'.local','bin'),...pathEnv.split(path.delimiter).filter(Boolean),'/opt/homebrew/bin','/usr/local/bin',path.join(home,'.volta','bin'),path.join(home,'.npm-global','bin'),
  ...await versions(path.join(home,'.local','share','fnm','node-versions'),['installation','bin']),...await versions(path.join(home,'.nvm','versions','node'),['bin']),
  // The Codex desktop app (ChatGPT.app, bundle com.openai.codex) carries its own `codex` CLI; it is never put on PATH.
  ...(process.platform==='darwin'?BUNDLED_CLI_DIRS.flatMap(rel=>['/Applications',path.join(home,'Applications')].map(base=>path.join(base,rel))):[]),
  // Google's Antigravity installer puts `agy` here on Windows; Girru's own PATH was read before an install from the settings page.
  ...(process.platform==='win32'?[path.join(process.env.LOCALAPPDATA||path.join(home,'AppData','Local'),'agy','bin')]:[]),
  // WIN-CLI-01: the Claude and Codex desktop apps keep their own CLI outside PATH on Windows.
  ...(process.platform==='win32'?await windowsAppCliDirs({home}):[])];
 return [...new Set(dirs.filter(d=>path.isAbsolute(d)))];
}
/** Where a chat without a project folder lets a coding app work: one private, empty folder per conversation, outside Girru's data (CORE-PICKER-03). */
export const chatWorkspacesRoot=()=>process.env.DPRO_CHAT_WORKSPACES?path.resolve(process.env.DPRO_CHAT_WORKSPACES):path.join(os.homedir(),'.dpro','chat-workspaces');
const CONVERSATION_ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/;
export async function chatWorkspace(conversationId:string):Promise<string>{
 if(!CONVERSATION_ID.test(conversationId))throw Error('project_required');
 const dir=path.join(chatWorkspacesRoot(),conversationId.replace(/:/g,'_'));await fs.mkdir(dir,{recursive:true,mode:0o700});return dir;
}
export async function removeChatWorkspace(conversationId:string):Promise<void>{
 if(!CONVERSATION_ID.test(conversationId))return;await fs.rm(path.join(chatWorkspacesRoot(),conversationId.replace(/:/g,'_')),{recursive:true,force:true});
}
export async function subscriptionBinary(kind:SubscriptionKind){
 // SUB2 (P7): on Windows only the program itself (.exe) is started, never a .cmd shim (WIN-CLI-01: with or without P7).
 const win=process.platform==='win32',name=CODING_APPS.find(p=>p.app.kind===kind)!.app.command+(win?'.exe':'');
 for(const dir of await subscriptionSearchDirs()){const file=path.join(dir,name);try{if((await fs.stat(file)).isFile()){if(!win)await fs.access(file,fs.constants.X_OK);return file;}}catch{}}
 return null;
}
/** CHAT-GAPS-01: images a coding app may see — only files of Girru's own chat-images folder, at most 4 (Codex takes them with -i). */
export function chatImageFiles(files:readonly unknown[]|undefined):string[]{
 const base=path.resolve(dataPath('chat-images'))+path.sep;
 return (files??[]).filter((f):f is string=>typeof f==='string'&&path.isAbsolute(f)&&path.resolve(f).startsWith(base)&&/\.(png|jpg|gif|webp)$/.test(f)).slice(0,4).map(f=>path.resolve(f));
}
/** CHAT-GAPS-01: the image files a coding app will see for this chat model. Codex takes them with -i; Claude Code gets them as
 * base64 image blocks in one stream-json user message (only files that read back as a PNG, JPEG, GIF or WebP of at most 5 MB).
 * Antigravity's stream-json input accepts only text blocks (its own error: content block type not supported, only one type), so Gemini sees none. */
export async function chatImagesSeenBy(model:string|undefined,files:readonly unknown[]|undefined):Promise<string[]>{
 if(model?.startsWith('subscription:codex'))return chatImageFiles(files);
 if(!model?.startsWith('subscription:claude'))return [];
 return (await claudeImageBlocks(chatImageFiles(files))).map(b=>b.file);
}
type ClaudeImageBlock={type:'image';source:{type:'base64';media_type:string;data:string}};
/** Claude takes an image of at most 5 MB as base64, so a file is sent only up to 3.75 MB; a bigger one gets the notice. */
export const CLAUDE_IMAGE_RAW_BYTES=Math.floor(5*1024*1024/4)*3;
/** Reads the chat's own image files (chatImageFiles: at most 4, only the images folder) into Claude image blocks; an unreadable or wrong file is left out. */
export async function claudeImageBlocks(files:readonly string[]):Promise<(ClaudeImageBlock&{file:string})[]>{
 const out:(ClaudeImageBlock&{file:string})[]=[];
 for(const file of chatImageFiles(files)){
  try{const bytes=await fs.readFile(file);const type=bytes.length<=CLAUDE_IMAGE_RAW_BYTES?sniffImage(bytes):null;if(type)out.push({file,type:'image',source:{type:'base64',media_type:type,data:bytes.toString('base64')}});}catch{}
 }
 return out;
}
/** The one stream-json user message for Claude Code: the prompt as text, then the images. Only the keys Claude Code accepts on a plain user line. */
export const claudeStreamMessage=(prompt:string,blocks:readonly ClaudeImageBlock[])=>JSON.stringify({type:'user',message:{role:'user',content:[{type:'text',text:prompt},...blocks.map(b=>({type:'image',source:{type:'base64',media_type:b.source.media_type,data:b.source.data}}))]},parent_tool_use_id:null})+'\n';
/** stdin budget for a Claude Code turn with images: the 200000-byte prompt (JSON escaping can grow it up to 6x) plus 4 base64 images of at most 5 MB, plus the JSON around them. */
export const CLAUDE_IMAGE_STDIN_BYTES=6*200000+4*Math.ceil(MAX_IMAGE_BYTES/3)*4+4096;
/** The chat's thinking level for a coding app: Quick→low, Deep→high, Normal (or anything else)→the app's own default.
 * Only these two fixed strings can ever reach a CLI argument (codex exec -c model_reasoning_effort, claude --effort, agy --effort). */
const EFFORT:Readonly<Record<string,'low'|'high'>>=Object.freeze({quick:'low',deep:'high'});
export const subscriptionEffort=(thinking:unknown):'low'|'high'|undefined=>typeof thinking==='string'&&Object.hasOwn(EFFORT,thinking)?EFFORT[thinking]:undefined;
/** STORE-MAP-01 P7 (G8): Claude Code's own auto memory is untrusted input; in Girru's runs it stays out of the prompt
 * (it still reaches Girru through the back-flow, as review proposals only). */
export const untrustedMemoryEnv=(kind:SubscriptionKind):Record<string,string>=>kind==='claude'&&storeP7Enabled()?{CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1'}:{};
export function subscriptionArgs(kind:SubscriptionKind,nativeId?:string,variant?:string,appToolsOnly=false,readOnly=false,editsOnly=false,addDirs:readonly string[]=[],images:readonly string[]=[],thinking?:unknown){
 const effort=subscriptionEffort(thinking);
 if(kind==='gemini'){if(nativeId)throw Error('session_missing');return ['--input-format','stream-json','--output-format','stream-json','--mode','plan','--sandbox','--disable-slash-commands','--print-timeout','180s',...(variant&&GEMINI_VARIANTS.some(v=>v.id===variant)?['--model',variant]:[]),...(effort?['--effort',effort]:[])];}
 const args=kind==='claude'?['-p','--output-format','json','--no-session-persistence','--safe-mode','--restricted','--permission-mode','acceptEdits','--permission-prompts','none','--tools','Read,Write,Edit,Glob,Grep','--strict-mcp-config','--mcp-config','{"mcpServers":{}}']:
 ['exec','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','workspace-write','--disable','plugins','--disable','skill_mcp_dependency_install','--json','-'];
 // CHAT-BUILD-01 (K3): a read-only call keeps Codex's shell for reading the project but it may not write anywhere.
 if(readOnly&&kind==='codex'&&!appToolsOnly)args[args.indexOf('--sandbox')+1]='read-only';
 // CHAT-BUILD-01 stage 3 (Mode "Accept edits"): the app may edit files in the chat's folders, never run commands.
 if(editsOnly&&!appToolsOnly){if(kind==='codex')args.splice(1,0,'--disable','shell_tool','--disable','unified_exec','-c','web_search="disabled"');for(const dir of addDirs.slice(0,8))args.splice(kind==='codex'?1:args.length,0,'--add-dir',dir);}
 if(appToolsOnly){if(kind==='claude')args[args.indexOf('--tools')+1]='';else{args[args.indexOf('--sandbox')+1]='read-only';args.splice(1,0,'--disable','shell_tool','--disable','unified_exec','-c','web_search="disabled"');}}
 if(nativeId){if(kind==='claude')args.push('--resume',nativeId,'--fork-session');else args.splice(args.length-1,1,'fork',nativeId,'-');}
 if(variant&&/^[a-z0-9][a-z0-9.-]{0,40}$/.test(variant)){if(kind==='claude')args.push('--model',variant);else args.splice(1,0,'-m',variant);}
 if(kind==='codex')args.splice(1,0,...chatImageFiles(images).flatMap(file=>['-i',file])); // in the order they were given: the text names them first, second, …
 // CHAT-GAPS-01: Claude Code takes images only through --input-format stream-json, which needs stream-json output, which needs --verbose in print mode.
 if(kind==='claude'&&chatImageFiles(images).length)args.splice(args.indexOf('--output-format'),2,'--input-format','stream-json','--output-format','stream-json','--verbose');
 if(effort){if(kind==='claude')args.push('--effort',effort);else args.splice(1,0,'-c',`model_reasoning_effort="${effort}"`);}
 return args;
}
export function subscriptionAnswer(kind:SubscriptionKind,stdout:string,streamed=false):string{
 if(kind==='gemini'){
  const rows=stdout.split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line));
  const init=rows.find(row=>row.event==='init')?.init;
  const results=rows.filter(row=>row.event==='result');const result=results[0]?.result;
  if(init?.permission_mode!=='request-review'||results.length!==1||result?.status!=='SUCCESS'||result.error||typeof result.response!=='string'||rows.some(row=>row.event==='step_update'&&row.step_update?.step_type==='tool'))throw Error('cli_failed');
  return result.response;
 }
 if(kind==='claude'){let row;if(streamed){const results=stdout.split('\n').filter(line=>line.trim()).map(line=>JSON.parse(line)).filter(r=>r?.type==='result');if(results.length!==1)throw Error('cli_failed');row=results[0];}else row=JSON.parse(stdout);if(row.api_error_code==='oauth_not_allowed_for_organization')throw Error('subscription_org_blocked');/* A reply refused because the plan's usage limit is reached says so (only the code, never the text). */if(row.is_error&&/usage limit|limit reached|rate.?limit|quota|out of (extra )?usage/i.test(String(row.result??'')+' '+String(row.api_error_code??'')))throw Error('cli_usage_limit');if(row.type!=='result'||row.is_error||typeof row.result!=='string')throw Error('cli_failed');return row.result;}
 const rows=stdout.split('\n').filter(Boolean).map(line=>JSON.parse(line));const answers=rows.filter(r=>r.type==='item.completed'&&r.item?.type==='agent_message'&&typeof r.item.text==='string');
 if(rows.some(r=>(r.type==='error'||r.type==='turn.failed')&&/usage limit|limit reached|rate.?limit|quota/i.test(JSON.stringify(r).slice(0,2000))))throw Error('cli_usage_limit');if(!answers.length||rows.some(r=>r.type==='error'||r.type==='turn.failed'))throw Error('cli_failed');return answers.map(r=>r.item.text).join('\n\n');
}
/** One coding-app call: 4 minutes for a reply; AUTO-STEPS-01: 15 minutes when it edits files (a big translation or a long change). */
export const SUBSCRIPTION_TIMEOUT_MS=240000,SUBSCRIPTION_EDIT_TIMEOUT_MS=900000;
/** A refusal the app itself named (plan limit, organisation), whatever its exit code. */
const namedRefusal=(error:unknown):error is Error=>error instanceof Error&&(error.message==='subscription_org_blocked'||error.message==='cli_usage_limit');
/** The folder a coding app works in: a real project folder, never the home folder or a whole disk. */
export async function subscriptionFolder(folder:string):Promise<string>{
 const cwd=await fs.realpath(safeChildCwd(folder));if(!(await fs.stat(cwd)).isDirectory()||cwd===os.homedir()||cwd===await fs.realpath(os.homedir()).catch(()=>os.homedir())||cwd===path.parse(cwd).root)throw Error('project_required');
 return cwd;
}
export async function runSubscription(model:string,folder:string,prompt:string,signal:AbortSignal,options:{appToolsOnly?:boolean;readOnly?:boolean;editsOnly?:boolean;addDirs?:readonly string[];images?:readonly string[];thinking?:unknown;agentId?:string|null;/** Codex names its run; its pictures lie in a folder of this name. */thread?:(id:string)=>void;/** The tokens the app counted for this call; not called when it did not say. */usage?:(u:SubscriptionUsage)=>void}={}):Promise<string>{
 if(!subscriptionEnabled()||!subscriptionModel(model))throw Error('cli_disabled');
 const cwd=await subscriptionFolder(folder);
 const kind=codingAppOf(model)!.app.kind,bin=await subscriptionBinary(kind);
 let nativeId:string|undefined;const opaque=model.split('/')[0].split(':')[2];
 if(opaque){const ref=await findSession(opaque);if(!ref||ref.source!==(kind==='claude'?'claude-code':'codex'))throw Error('session_missing');const session=await readSession(ref);if(!session.cwd||await fs.realpath(session.cwd)!==cwd)throw Error('session_folder_mismatch');nativeId=nativeSessionId(ref.source,ref.file)??undefined;if(!nativeId)throw Error('session_missing');}if(!bin)throw Error('cli_missing');if(signal.aborted)throw Error('cancelled');
 if(typeof prompt!=='string'||Buffer.byteLength(prompt,'utf8')>200000)throw Error('cli_input_invalid');
 // Claude Code with images: read them now (a file asked for that cannot be read stops the turn rather than answering without it).
 const imageBlocks=kind==='claude'&&chatImageFiles(options.images).length?await claudeImageBlocks(chatImageFiles(options.images)):[];
 if(imageBlocks.length!==(kind==='claude'?chatImageFiles(options.images).length:0))throw Error('cli_input_invalid');
 const streamed=imageBlocks.length>0,input=streamed?claudeStreamMessage(prompt,imageBlocks):undefined;
 if(input&&Buffer.byteLength(input,'utf8')>CLAUDE_IMAGE_STDIN_BYTES)throw Error('cli_input_invalid');
 const args=subscriptionArgs(kind,nativeId,subscriptionVariant(model),options.appToolsOnly,options.readOnly,options.editsOnly,(options.addDirs??[]).filter(dir=>!overlapsRunningApp(dir))/* never the running Girru program's own folder */,kind==='claude'?imageBlocks.map(b=>b.file):options.images,options.thinking);
 const env=minimalChildEnv({NO_COLOR:'1',TERM:'dumb',...untrustedMemoryEnv(kind)});env.PATH=[path.dirname(bin),env.PATH].filter(Boolean).join(path.delimiter);
 // STORE-MAP-01 P6: Girru is the trusted launcher; the coding app's girru-memory gets this run's session capability (never a folder path).
 const session=storeP6Enabled()?await import('../memory/bridge/service.js').then(m=>m.launchSession(cwd,kind,options.agentId??null)).catch(()=>null):null;if(session)Object.assign(env,session.env);
 const geminiConfig=kind==='gemini'?await geminiReplyConfig():undefined;
 if(geminiConfig){env.AGY_CLI_DISABLE_AUTO_UPDATE='1';env.AGY_CLI_NONINTERACTIVE_HEADLESS='1';}
 let launched;try{const o={cwd:geminiConfig?.dir??cwd,env,...(streamed?{maxInputBytes:CLAUDE_IMAGE_STDIN_BYTES}:{})};launched=windowsJobs()?await launchWindowsSubscription(bin,args,o):await launchTrackedSubscription(subscriptionProcesses(),bin,args,o);}catch(error){await geminiConfig?.cleanup();await session?.end();throw error;}
 const child=launched.child;
 return new Promise((resolve,reject)=>{
  let output='',errors='',bytes=0,failed=false,timedOut=false,tooLarge=false;
  const stop=()=>{if(failed)return;failed=true;if(child.connected)child.disconnect();else child.kill('SIGTERM');};
  // The reason a run ended without an answer is kept as a short code: timed out, or the app's exit code.
  const timer=setTimeout(()=>{timedOut=true;stop();},options.editsOnly?SUBSCRIPTION_EDIT_TIMEOUT_MS:SUBSCRIPTION_TIMEOUT_MS);signal.addEventListener('abort',stop,{once:true});
  const cleanup=()=>{void geminiConfig?.cleanup().catch(()=>{});void session?.end();clearTimeout(timer);signal.removeEventListener('abort',stop);};
  child.stdout!.on('data',chunk=>{bytes+=chunk.length;if(bytes>2*1024*1024){tooLarge=!failed;stop();}else output+=chunk.toString();});
  // Only the end of stderr is held, and only until it is turned into one fixed word.
  child.stderr!.on('data',chunk=>{errors=(errors+chunk.toString()).slice(-STDERR_TAIL_BYTES);});
  child.on('error',()=>{cleanup();reject(Error('cli_unavailable'));});
  void launched.completion.then(code=>{
   cleanup();const used=options.usage?subscriptionUsage(kind,output):null;if(used)options.usage!(used);
   if(failed){reject(signal.aborted?Error('cancelled'):timedOut?Error('cli_timeout'):subscriptionError('cli_failed',tooLarge?'output_too_large':undefined));return;}
   if(code!==0){try{subscriptionAnswer(kind,output,streamed);}catch(error){if(namedRefusal(error)){reject(error);return;}}reject(subscriptionError(Number.isInteger(code)?`cli_exit_${code}`:'cli_failed',failureHint(errors)));return;}
   try{const answer=subscriptionAnswer(kind,output,streamed).trim();if(!answer)throw Error('empty_answer');if(options.thread&&kind==='codex'){const id=/"thread_id":"([a-f0-9-]{36})"/.exec(output)?.[1];if(id)options.thread(id);}resolve(answer);}catch(error){reject(namedRefusal(error)?error:subscriptionError('cli_failed',error instanceof Error&&error.message==='empty_answer'?'empty_answer':'unreadable_answer'));}
  });
  if(signal.aborted||processesStopping){stop();return;}
  try{launched.start(kind==='gemini'?JSON.stringify({event:'user',message:{content:'Use no native tools, MCP, files, browser, shell, agents or schedules. Return only the requested text/JSON. Girru executes its own tools separately.\n'+prompt}})+'\n':input??prompt);}catch{stop();cleanup();reject(Error('cli_unavailable'));}
 });
}

/** One picture from the owner's Codex. No shell, no web, a new empty folder to stand in; only images of Girru's own chat folder go along.
 * Codex keeps its pictures in its own folder under the name of the run; this one is read and that copy is taken away again. */
export async function runCodexPicture(prompt:string,images:readonly string[],signal:AbortSignal):Promise<Buffer>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'girru-picture-'));let thread='';
 try{
  await runSubscription('subscription:codex',dir,prompt,signal,{appToolsOnly:true,images,thread:id=>{thread=id;}});
  const from=thread?path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'generated_images',thread):'';
  const names=from?(await fs.readdir(from).catch(()=>[])).filter(n=>/^[\w.-]+\.png$/i.test(n)):[];if(!names.length)throw Error('no_picture');
  const rows=await Promise.all(names.map(async n=>({n,t:(await fs.lstat(path.join(from,n))).mtimeMs})));rows.sort((a,b)=>b.t-a.t);
  const bytes=Buffer.from((await readRegularFile(path.join(from,rows[0]!.n),40*1024*1024,{root:from})).data);await fs.rm(from,{recursive:true,force:true});return bytes;
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}

/** Antigravity owns account credentials. A fresh empty workspace prevents loading project instructions.
 * Native tools remain governed by Antigravity plan/headless review; only Girru registry tools are requested. */
export async function geminiReplyConfig(root=os.tmpdir(),home=os.homedir()){
 const settings=path.join(home,'.gemini','antigravity-cli','settings.json');
 let config:any={};try{config=JSON.parse(await fs.readFile(settings,'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw Error('cli_config_unavailable');}
 if(config.modelProvider||config.toolPermission&&config.toolPermission!=='request-review'&&config.toolPermission!=='strict'||config.permissions?.allow?.length||config.hooks&&Object.keys(config.hooks).length)throw Error('cli_config_unsafe');
 const dir=await fs.mkdtemp(path.join(root,'dpro-antigravity-reply-'));
 return {dir,cleanup:()=>fs.rm(dir,{recursive:true,force:true})};
}
