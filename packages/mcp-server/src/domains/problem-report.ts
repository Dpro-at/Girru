import type {BackendClient} from '../backend.js';
// REPORT-01: agents may prepare a problem report for the person; only the person sends it from the window.
export const problemReportDefinition={name:'problem_report',title:'Problem report draft',description:'Prepare a draft problem report about Girru for the signed-in person (draft: what happened in plain words, optional page name), read it back (read) or drop it (drop). Never sends: the person opens Help › Report a Problem… (or the flag at the top of the window, ⌥⌘B), sees exactly what is sent, cleaned on this computer, and sends it with their own GitHub account to the public reports list. Never put keys, passwords or private chat text in a draft.',inputSchema:{type:'object',properties:{operation:{type:'string',enum:['draft','read','drop']},what:{type:'string',maxLength:4000},page:{type:'string',maxLength:40}},required:['operation'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}} as const;
export class ProblemReportInputError extends Error{}
export async function problemReportTool(args:Record<string,unknown>,backend:BackendClient){
 const op=args.operation;
 if(op==='read')return {message:'The draft waiting for the person (null when none).',data:await backend.request('GET','/api/problem-reports/draft')};
 if(op==='drop')return {message:'The draft was dropped.',data:await backend.request('DELETE','/api/problem-reports/draft')};
 if(op!=='draft')throw new ProblemReportInputError('operation must be draft, read or drop; sending is done by the person in the window');
 if(typeof args.what!=='string'||args.what.trim().length<3)throw new ProblemReportInputError('what is required: what happened, in plain words');
 if(args.page!==undefined&&typeof args.page!=='string')throw new ProblemReportInputError('page must be a page name');
 await backend.request('POST','/api/problem-reports/draft',{what:args.what,...(args.page!==undefined?{page:args.page}:{})});
 return {message:'Draft saved. It is not sent: ask the person to open Help › Report a Problem… (⌥⌘B), check what is sent and send it themselves.',data:{saved:true}};
}
