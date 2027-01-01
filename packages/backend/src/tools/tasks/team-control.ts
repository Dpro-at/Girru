/**
 * TEAM-CONTROL-01: the main agent sees and manages the team the way the owner's pages do.
 *
 * Every write reuses the service behind an existing owner page (tool grants, permissions,
 * MCP servers and the "Found, not added" list, departments, who reports to whom, agent
 * delete) and runs only after the owner approves that exact call (registry approval +
 * ownerCommandActor). Reads never return secret values: MCP env/header names only.
 *
 * Limits on top of the pages' own rules:
 *  - never changes the main agent itself or any primary agent (no self-escalation);
 *  - never grants the team-administration tools themselves (only the owner does, on the page);
 *  - an MCP server found in another app is added disabled and without its secrets;
 *    enabling a local program needs the exact launch line the owner saw;
 *  - delete needs the preview hash read just before (what goes with it is shown first).
 */
import {createHash} from 'node:crypto';
import type {Tool,ToolExecutionContext} from '../types.js';
import type {Actor} from '../../repositories/actor.js';
import {repositories} from '../../repositories/index.js';
import {all,one,sql} from '../../repositories/sql-steps.js';
import {audited,id,managed,onlyFields,safeAgent} from './team-admin.js';
import {isTeamAdminName} from './team-admin-authority.js';
import {teamFoldersTool} from './team-folders.js';

/** An error whose code the model sees (managed() passes `code` through). */
const refuse=(code:string,detail?:string)=>Object.assign(Error(code),{code:detail?`${code}: ${detail.slice(0,300)}`:code});
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const list=(v:unknown,max=200):string[]=>{
 if(v===undefined)return [];
 if(!Array.isArray(v)||v.length>max||v.some(x=>typeof x!=='string'||!x.trim()||x.length>200))throw refuse('invalid_input');
 return [...new Set(v as string[])];
};
const parse=(text:unknown)=>{try{return typeof text==='string'?JSON.parse(text):text;}catch{return null;}};
const group=(rows:{agent_id:string;name:string}[])=>{const m=new Map<string,string[]>();for(const r of rows)m.set(r.agent_id,[...(m.get(r.agent_id)??[]),r.name]);return m;};

async function registered(){
 const {createAgentToolsRegistry}=await import('../index.js');
 return (await createAgentToolsRegistry({workspaceDir:process.cwd()})).listRegistered().filter(t=>!t.selfOnly);
}
/** An agent the main agent may change: exists, not itself, not a primary agent. */
async function target(a:Actor,c:ToolExecutionContext,raw:unknown){
 const agentId=id(raw);
 if(agentId===c.agentId)throw refuse('not_allowed_target','the main agent cannot change itself');
 const row=await repositories.agents.getConfig(a,agentId);
 if(!row)throw Error('not_found');
 if(row.is_primary===1)throw refuse('not_allowed_target','a primary agent is changed only by the owner');
 return row;
}
/** Secret-looking parts of a launch line or address never reach the model: URL user/password and query values,
 *  the value after a --token/--key/--password/--secret style flag, NAME=value with such a name, and long tokens. */
const SECRET_NAME=/(token|key|secret|passw|pwd|auth|bearer|credential|session|cookie)/i;
export function redactLaunch(text:unknown,launchLine=false):string|null{
 if(typeof text!=='string'||!text)return null;
 const parts=text.split(/\s+/);
 return parts.map((part,i)=>{
  if(/^[a-z][a-z0-9+.-]*:\/\//i.test(part)){
   try{const u=new URL(part);if(u.username||u.password){u.username='hidden';u.password='';}for(const k of [...u.searchParams.keys()])u.searchParams.set(k,'hidden');return u.toString();}catch{return 'hidden-address';}
  }
  const eq=/^(-{0,2}[A-Za-z0-9_.-]+)=(.*)$/.exec(part);
  if(eq&&SECRET_NAME.test(eq[1]))return `${eq[1]}=hidden`;
  if(i>0&&/^-{1,2}[A-Za-z0-9_.-]+$/.test(parts[i-1])&&SECRET_NAME.test(parts[i-1]))return 'hidden';
  if(/^(sk|pk|ghp|gho|ghs|xox[abp]|ya29|AKIA)[A-Za-z0-9_-]{8,}/.test(part))return 'hidden';
  // A launch line's program may be a long name; every other long token is hidden.
  if(!(launchLine&&i===0)&&/^[A-Za-z0-9_\-+/=]{32,}$/.test(part))return 'hidden';
  return part;
 }).join(' ');
}
const mcpView=(s:any)=>({id:s.id,name:s.name,description:s.description,transport:s.transport,enabled:s.enabled,active:s.active,status:s.status,lastError:redactLaunch(typeof s.lastError==='string'?s.lastError.slice(0,300):null),
 launch:redactLaunch(s.transport==='stdio'?[s.command,...(s.args??[])].filter(Boolean).join(' '):s.url,s.transport==='stdio'),launchHash:s.launchHash,launchApproved:s.launchApproved,
 secretNames:[...Object.keys(s.env??{}),...Object.keys(s.headers??{})],tools:(s.tools??[]).map((t:any)=>t.qualifiedName??t.name)});

/** Every agent with what it can do: specialties, skills, tools, MCP, memory access and modes. */
async function teamView(a:Actor){
 const agents=await repositories.agents.listConfigs(a);
 const [specialties,skills,grants,permissions,profiles]=await sql().read((function*(){
  return [
   yield* all<{agent_id:string;name:string}>('SELECT s.agent_id,t.name FROM agent_specialties s JOIN specialty_templates t ON t.id=s.template_id ORDER BY t.name'),
   yield* all<{agent_id:string;name:string}>('SELECT a.agent_id,k.name FROM central_agent_skills a JOIN central_skills k ON k.id=a.skill_id ORDER BY k.name'),
   yield* all<{agent_id:string;name:string}>('SELECT agent_id,tool_name AS name FROM agent_tool_grants ORDER BY tool_name'),
   yield* all<{agent_id:string;memory_read:string;memory_write:string;shared_memory:number;modes:string}>('SELECT agent_id,memory_read,memory_write,shared_memory,modes FROM agent_permissions'),
   yield* all<{agent_id:string;source:string;parent_agent_id:string|null}>('SELECT agent_id,source,parent_agent_id FROM agent_grant_profiles'),
  ] as const;
 })());
 const sp=group(specialties),sk=group(skills),gr=group(grants);
 const perm=new Map(permissions.map(p=>[p.agent_id,p])),prof=new Map(profiles.map(p=>[p.agent_id,p]));
 return {agents:agents.slice(0,300).map(row=>{
  const tools=gr.get(row.id)??[],p=perm.get(row.id),g=prof.get(row.id);
  return {...safeAgent(row),reportsTo:(row as any).reports_to??null,parentAgentId:g?.parent_agent_id??null,
   specialties:sp.get(row.id)??[],skills:sk.get(row.id)??[],
   // 'legacy-pending' = never opened: it gets its default tools on first use.
   tools:{source:g?.source??'not_set',count:tools.length,mcp:tools.filter(t=>t.startsWith('mcp')),other:tools.filter(t=>!t.startsWith('mcp'))},
   memory:p?{read:parse(p.memory_read),write:parse(p.memory_write),shared:p.shared_memory===1}:'defaults',
   modes:p?parse(p.modes):'defaults'};
 }),total:agents.length};
}

async function agentProfile(a:Actor,raw:unknown){
 const agentId=id(raw),row=await repositories.agents.getConfig(a,agentId);
 if(!row)throw Error('not_found');
 const available=await registered();
 const [grants,permissions,specialties,skills]=await Promise.all([
  repositories.agents.grantView(a,agentId,available),
  (await import('../agent-permissions.js')).getAgentPermissionsView(agentId),
  sql().read(all<{id:string;name:string;revision:number}>('SELECT t.id,t.name,t.revision FROM agent_specialties s JOIN specialty_templates t ON t.id=s.template_id WHERE s.agent_id=?',agentId)),
  sql().read(all<{name:string}>('SELECT k.name FROM central_agent_skills a JOIN central_skills k ON k.id=a.skill_id WHERE a.agent_id=?',agentId)),
 ]);
 const byName=new Map(available.map(t=>[t.name,t]));
 return {agent:{...safeAgent(row),reportsTo:(row as any).reports_to??null},specialties,skills:skills.map(s=>s.name),
  grants:grants&&{version:grants.version,source:grants.source,parentAgentId:grants.parentAgentId,
   tools:grants.grants.map(g=>({tool:g.tool,scopes:g.scopes,mcp:!!byName.get(g.tool)?.mcp,registered:byName.has(g.tool)}))},
  permissions};
}

/** Tools that exist and the main agent may hand out (names for team_access_apply grants). */
async function grantable(){
 return (await registered()).filter(t=>!isTeamAdminName(t.name)).map(t=>({name:t.name,mcp:t.mcp?{server:t.mcp.serverName,tool:t.mcp.toolName}:null,execClass:!!t.execClass}))
  .sort((x,y)=>x.name.localeCompare(y.name));
}

async function deletePreview(a:Actor,c:ToolExecutionContext,raw:unknown){
 const row=await target(a,c,raw);
 const effects=await sql().read((function*(){
  const subs=yield* all<{id:string;name:string}>('SELECT a.id,a.name FROM agent_grant_profiles p JOIN agents_config a ON a.id=p.agent_id WHERE p.parent_agent_id=? AND p.agent_id<>?',row.id,row.id);
  const reports=yield* all<{id:string;name:string}>('SELECT id,name FROM agents_config WHERE reports_to=?',row.id);
  const sessions=yield* one<{n:number}>('SELECT COUNT(*) AS n FROM chat_sessions WHERE agent_id=?',row.id);
  return {subAgentsDeletedToo:subs,reportsMoveUp:reports,chats:Number(sessions?.n??0)};
 })());
 // Its sub-agents go with it: the same targets rule applies to each (never the caller, never a primary agent).
 for(const sub of effects.subAgentsDeletedToo)await target(a,c,sub.id);
 return {agent:safeAgent(row),effects,irreversible:true,previewHash:hash({id:row.id,version:row.version,effects})};
}

export async function teamControlRead(p:Record<string,any>,c:ToolExecutionContext,a:Actor):Promise<unknown>{
 switch(p.action){
  case 'team_view':return teamView(a);
  case 'agent_profile':return agentProfile(a,p.agentId);
  case 'grantable_tools':return {tools:await grantable()};
  case 'mcp_servers':return {servers:(await (await import('../../mcp-client/index.js')).listServers()).map(mcpView)};
  case 'mcp_server':{const s=await (await import('../../mcp-client/index.js')).getServer(id(p.id));if(!s)throw Error('not_found');return {server:mcpView(s)};}
  case 'mcp_found':{
   const {McpFoundList}=await import('../../mcp-client/found.js');
   const {rows,girru,skipped}=await new McpFoundList().list(a.userId!);
   // Found in the owner's other coding apps and Store apps; values of secrets are never read out.
   return {found:rows.map(r=>({key:r.key,name:r.name,transport:r.transport,target:redactLaunch(r.target),secretNames:r.secretNames,state:r.state,serverId:r.serverId,issue:r.issue,
    foundIn:r.sources.map(s=>({origin:s.origin,project:s.project,appName:s.appName}))})),girru,skipped};
  }
  case 'departments':{const {departmentsOverview}=await import('../../services/departments.js');return departmentsOverview(a.userId!);}
  case 'department_delete_preview':{const {previewDeleteDepartment}=await import('../../memory/scopes/lifecycle.js');return previewDeleteDepartment(a.userId!,id(p.id));}
  case 'agent_delete_preview':return deletePreview(a,c,p.agentId);
  default:throw Error('invalid_input');
 }
}

/** One agent's tool change, checked with the page's rules; nothing is saved here. */
async function readGrants(a:Actor,c:ToolExecutionContext,agentId:unknown,draft:unknown){
 const row=await target(a,c,agentId);
 const d=onlyFields(draft,['add','remove','expectedVersion']),add=list(d.add),remove=list(d.remove);
 if(!add.length&&!remove.length)throw refuse('invalid_input','nothing to add or remove');
 if(add.some(isTeamAdminName))throw refuse('not_allowed_tool','team-administration tools are granted only by the owner');
 const available=await registered(),known=new Set(available.map(t=>t.name)),missing=add.filter(t=>!known.has(t));
 if(missing.length)throw refuse('not_allowed_tool',`unknown tools: ${missing.join(', ')}`);
 const view=await repositories.agents.grantView(a,row.id,available);
 if(!view)throw Error('not_found');
 if(d.expectedVersion!==view.version)throw Error('version_conflict');
 return {row,add,remove,available,view};
}
async function applyGrants(a:Actor,c:ToolExecutionContext,{row,add,remove,available,view}:Awaited<ReturnType<typeof readGrants>>){
 // Keep each remaining tool's scopes, as the page does (keepScopes); new tools start without limits.
 const next=[...view.grants.filter(g=>!remove.includes(g.tool)).map(g=>g.scopes?{tool:g.tool,scopes:g.scopes}:g.tool),...add.filter(t=>!view.grants.some(g=>g.tool===t))];
 const {GrantValidationError,GrantConflictError}=await import('../grants.js');
 let change;
 try{change=await repositories.agents.setGrants(a,row.id,{grants:next,expectedVersion:view.version},available);}
 catch(e){if(e instanceof GrantConflictError)throw Error('version_conflict');if(e instanceof GrantValidationError)throw refuse('invalid_input',e.message);throw e;}
 const added=change.after.filter(t=>!change.before.includes(t)),removed=change.before.filter(t=>!change.after.includes(t));
 (await import('../../services/audit-logger.js')).logAudit({event_type:'authz.permission.change',event_category:'authorization',severity:added.length?'warning':'info',user_id:a.userId!,resource_type:'agent',resource_id:row.id,action:'agent_tool_grants.update',success:true,metadata:{added,removed,via:'owner_approved_main_agent',agentId:c.agentId}});
 await audited(c,'team.access.grants',row.id);
 return {agentId:row.id,added,removed,version:change.version};
}

export const teamAccessApply=managed('team_access_apply','Main agent only, owner approval each call. Change what another (non-primary, not yourself) agent may use, with the same rules as the owner\'s Permissions page. action grants: agentId + draft {add?:[tool], remove?:[tool], expectedVersion} — names from team_admin_read grantable_tools (MCP tools are mcp:<server>:<tool>); a sub-agent never gets more than its parent; team-administration tools are never granted here. action grants_many: draft {changes:[{agentId, add?, remove?, expectedVersion}]} for up to 50 agents in one request — ALWAYS use it for more than one agent. action permissions: agentId + draft {memoryRead, memoryWrite, sharedMemory, modes, expectedVersion, confirmRisky?} — full replacement, read agent_profile first; "allow" for money/install/delete needs confirmRisky true and the owner sees it.',true,async(p,c,a)=>{
 if(p.action==='grants_many'){
  const {changes}=onlyFields(p.draft,['changes']);
  if(p.agentId!==undefined||!Array.isArray(changes)||!changes.length||changes.length>50||new Set(changes.map(x=>x?.agentId)).size!==changes.length)throw Error('invalid_input');
  // Every change is checked before the first one is saved.
  const ready=[];for(const raw of changes){const {agentId,...draft}=onlyFields(raw,['agentId','add','remove','expectedVersion']);ready.push(await readGrants(a,c,agentId,draft));}
  const changed=[],notChanged:string[]=[];
  for(const g of ready){try{changed.push(await applyGrants(a,c,g));}catch{notChanged.push(g.row.id);}}
  return {changed,...(notChanged.length?{notChanged}:{})};
 }
 if(p.action==='grants')return applyGrants(a,c,await readGrants(a,c,p.agentId,p.draft));
 const row=await target(a,c,p.agentId);
 if(p.action==='permissions'){
  const d=onlyFields(p.draft,['memoryRead','memoryWrite','sharedMemory','modes','expectedVersion','confirmRisky']);
  const perms=await import('../agent-permissions.js');
  try{
   const {before,after}=await perms.setAgentPermissions(row.id,d,d.expectedVersion,a.userId!);
   (await import('../../services/audit-logger.js')).logAudit({event_type:'authz.permission.change',event_category:'authorization',severity:'info',user_id:a.userId!,resource_type:'agent',resource_id:row.id,action:'agent_permissions.update',success:true,metadata:{via:'owner_approved_main_agent',agentId:c.agentId,beforeVersion:before.version,afterVersion:after.version}});
   await audited(c,'team.access.permissions',row.id);
   return {permissions:after};
  }catch(e){
   if(e instanceof perms.PermissionsConflictError)throw Error('version_conflict');
   if(e instanceof perms.PermissionsInputError)throw refuse(e.code,e.message);
   throw e;
  }
 }
 throw Error('invalid_input');
});

export const teamMcpApply=managed('team_mcp_apply','Main agent only, owner approval each call. MCP servers, with the same rules as the owner\'s MCP page. action add_found: draft {key} from team_admin_read mcp_found — adds a server found in another coding app, disabled and WITHOUT its secret values (the owner adds those on the page). action enable: id + draft {launch, launchHash} copied exactly from team_admin_read mcp_server so the owner sees the program that will run; a launch line with hidden secret parts is refused (owner_page_required) and only the owner turns it on, on the MCP page. action disable: id. Giving its tools to an agent is team_access_apply grants.',true,async(p,c,a)=>{
 const mcp=await import('../../mcp-client/index.js');
 const wrap=async<T>(work:()=>Promise<T>)=>{try{return await work();}catch(e:any){if(e instanceof mcp.McpConfigError||e instanceof mcp.McpPolicyError||e?.code)throw refuse(e.code??'mcp_refused',e.message);throw e;}};
 if(p.action==='add_found'){
  const d=onlyFields(p.draft,['key']);
  if(typeof d.key!=='string'||!/^[a-f0-9]{64}$/.test(d.key))throw Error('invalid_input');
  const {McpFoundList}=await import('../../mcp-client/found.js');
  const result=await wrap(()=>new McpFoundList().add(a.userId!,d.key,false));
  await audited(c,'team.mcp.add_found',result.id);
  return {...result,enabled:false,note:'Added disabled, without secret values.'};
 }
 const serverId=id(p.id);
 if(p.action==='enable'){
  const d=onlyFields(p.draft,['launch','launchHash']),server=await mcp.getServer(serverId);
  if(!server)throw Error('not_found');
  const view=mcpView(server),raw=server.transport==='stdio'?[server.command,...(server.args??[])].filter(Boolean).join(' '):(server.url ?? '');
  // The owner must approve the exact program. When any part had to be hidden from the model, the approval
  // card could not show it all, so only the owner enables it, on the MCP page.
  if(view.launch!==raw)throw refuse('owner_page_required','this launch line holds hidden parts; ask the owner to turn it on in Settings › MCP');
  if(d.launch!==view.launch||(server.transport==='stdio'&&d.launchHash!==server.launchHash))throw refuse('launch_mismatch','read mcp_server again and copy launch and launchHash exactly');
  const out=await wrap(()=>mcp.enableServer(serverId,server.transport==='stdio'?{launchHash:d.launchHash}:{},a.userId!));
  await audited(c,'team.mcp.enable',serverId);
  return {server:mcpView(out)};
 }
 if(p.action==='disable'){
  if(p.draft!==undefined&&Object.keys(onlyFields(p.draft,[])).length)throw Error('invalid_input');
  const out=await wrap(()=>mcp.disableServer(serverId));
  await audited(c,'team.mcp.disable',serverId);
  return {server:mcpView(out)};
 }
 throw Error('invalid_input');
});

/** Merge and delete move every member: refuse when that would move the main agent itself or a primary agent. */
async function membersMayMove(a:Actor,c:ToolExecutionContext,departmentId:string){
 // The same members the department service moves (detachDepartmentStep): by id, or by name for rows not linked yet.
 const members=await sql().read((function*(){
  const d=yield* one<{norm_name:string}>('SELECT norm_name FROM departments WHERE owner_id=? AND id=?',a.userId!,departmentId);
  if(!d)return yield* all<{id:string}>('SELECT id FROM agents_config WHERE department_id=?',departmentId);
  return yield* all<{id:string}>('SELECT id FROM agents_config WHERE department_id=? OR (department_id IS NULL AND LOWER(department)=?)',departmentId,d.norm_name);
 })());
 for(const m of members)await target(a,c,m.id);
}

export const teamDepartmentApply=managed('team_department_apply','Main agent only, owner approval each call. Departments and who reports to whom, with the same rules as the owner\'s Departments page. action create: draft {name}. action update: id + draft {version, name?, letter?, color?, leadAgentId?}. action merge: id + draft {into}. action delete: id + draft {expectedPreviewHash} from team_admin_read department_delete_preview. action move: draft {agentIds:[...], department?: name, reportsTo?: agentId|null} — moves up to 50 agents at once (never yourself or a primary agent).',true,async(p,c,a)=>{
 const owner=a.userId!,deps=await import('../../services/departments.js'),{ScopeInputError}=await import('../../memory/scopes/store.js');
 const {invalidateScopeTree}=await import('../../memory/scopes/tree.js');
 const wrap=async<T>(work:()=>Promise<T>)=>{try{const out=await work();invalidateScopeTree(owner);return out;}catch(e){if(e instanceof ScopeInputError)throw refuse(e.code,e.message);throw e;}};
 let out:unknown;
 switch(p.action){
  case 'create':{const d=onlyFields(p.draft,['name']);out={department:await wrap(async()=>(await import('../../memory/scopes/store.js')).createDepartment(owner,d.name,owner))};break;}
  case 'update':{const d=onlyFields(p.draft,['version','name','letter','color','leadAgentId']);
   // Same targets as every other change: never itself or a primary agent as a lead.
   if(d.leadAgentId!==undefined&&d.leadAgentId!==null)await target(a,c,d.leadAgentId);
   if(d.leadAgentId!==undefined){
    // Replacing or clearing a lead changes the current lead too.
    const current=await sql().read(one<{lead_agent_id:string|null}>('SELECT lead_agent_id FROM departments WHERE owner_id=? AND id=?',owner,id(p.id)));
    if(current?.lead_agent_id&&current.lead_agent_id!==d.leadAgentId)await target(a,c,current.lead_agent_id);
   }
   // A rename renames every member's department.
   if(d.name!==undefined)await membersMayMove(a,c,id(p.id));
   out={department:await wrap(()=>deps.updateDepartment(owner,id(p.id),d))};break;}
  case 'merge':{const d=onlyFields(p.draft,['into']);await membersMayMove(a,c,id(p.id));out=await wrap(()=>deps.mergeDepartments(owner,id(p.id),id(d.into),owner));break;}
  case 'delete':{const d=onlyFields(p.draft,['expectedPreviewHash']);await membersMayMove(a,c,id(p.id));out=await wrap(async()=>(await import('../../memory/scopes/lifecycle.js')).deleteDepartment(owner,id(p.id),d.expectedPreviewHash));break;}
  case 'move':{
   const d=onlyFields(p.draft,['agentIds','department','reportsTo']),ids=list(d.agentIds,50);
   if(!ids.length||d.department===undefined&&d.reportsTo===undefined)throw Error('invalid_input');
   if(d.department!==undefined&&(typeof d.department!=='string'||d.department.length>120))throw Error('invalid_input');
   const rows=[];for(const agentId of ids)rows.push(await target(a,c,agentId)); // all checked before any change
   const {setReportsTo}=await import('../../services/agent-org.js');const moved=[];
   for(const row of rows){
    let agent=row;
    if(d.department!==undefined&&d.department!==row.department)agent=await repositories.agents.updateConfig(a,row.id,{department:d.department||null,expectedVersion:row.version});
    if(d.reportsTo!==undefined){const r=await setReportsTo(row.id,{reportsTo:d.reportsTo,expectedVersion:agent.version}).catch((e:any)=>{throw refuse(e?.code??'move_refused',`${row.name}: ${e?.message??'refused'}`);});agent={...agent,version:r.version};}
    moved.push({id:row.id,name:row.name,department:d.department??row.department});
   }
   out={moved};break;
  }
  default:throw Error('invalid_input');
 }
 await audited(c,'team.department.'+p.action,String(p.id??'team'));
 return out;
});

export const teamAgentDelete=managed('team_agent_delete','Main agent only, owner approval each call. Permanently delete one agent (never yourself or a primary agent), with the same rules as the owner\'s Agents page: its sub-agents are deleted with it and the agents reporting to it move up. Read team_admin_read agent_delete_preview first, tell the owner what goes with it, then pass agentId + draft {expectedPreviewHash}. Cannot be undone.',true,async(p,c,a)=>{
 if(p.action!=='delete')throw Error('invalid_input');
 const d=onlyFields(p.draft,['expectedPreviewHash']),preview=await deletePreview(a,c,p.agentId);
 if(d.expectedPreviewHash!==preview.previewHash)throw refuse('preview_changed','read agent_delete_preview again');
 await repositories.agents.deleteConfig(a,preview.agent.id);
 await audited(c,'team.agent.delete',preview.agent.id);
 return {deleted:preview.agent,subAgentsDeleted:preview.effects.subAgentsDeletedToo.length,reportsMovedUp:preview.effects.reportsMoveUp.length};
});

/**
 * R40 (Mohamed, 2026-12-17): Mind may ask to change what it can reach on this computer, like the owner's
 * Settings › Permissions choice. Every call waits for the owner's Allow in Approvals ('other': no mode lifts it);
 * the never-list (keys, Girru data, other people's folders) stays whatever the level.
 */
export const mindReachApply=managed('mind_reach_apply','Main agent only, owner approval each call. Change what you (Mind) can open on this computer, the same choice as Settings › Permissions › What Mind can reach. action set: draft {level}: projects (only project folders), read (read any folder in the home folder; changing a file outside a project asks the owner) or change (also change files anywhere in the home folder; deleting still asks). Read the current level with team_admin_read mind_reach first and tell the owner why you need more. Keys, passwords, Girru\u2019s data and other people\u2019s folders stay closed at every level.',true,async(p,c)=>{
 if(p.action!=='set')throw Error('invalid_input');
 const d=onlyFields(p.draft,['level']);
 const {mindReach,setMindReach,MIND_REACH_LEVELS}=await import('../core/mind-reach.js');
 if(!(MIND_REACH_LEVELS as readonly string[]).includes(d.level))throw Error('invalid_input');
 const from=await mindReach(c.userId!),to=await setMindReach(c.userId!,d.level);
 await repositories.audit.record(c.actor,{event_type:'data.update',event_category:'data_modification',severity:'warning',resource_type:'mind_reach',resource_id:c.userId!,action:'mind_reach.set',success:true,metadata:{from,to,via:'owner_approved_main_agent',agentId:c.agentId,sessionId:c.sessionId}});
 return {from,to,note:'Saved. You use it from your next step.'};
});

export const teamControlTools:Tool[]=[teamAccessApply,teamMcpApply,teamDepartmentApply,teamAgentDelete,mindReachApply,teamFoldersTool];
