// REPORT-01: agents prepare a problem report draft; they can never send it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {problemReportDefinition,problemReportTool} from '../src/domains/problem-report.ts';
test('agents draft, read and drop a report, and nothing sends it',async()=>{
 const calls=[],backend={request:async(method,path,body)=>{calls.push({method,path,body});return {draft:null};}};
 const r=await problemReportTool({operation:'draft',what:'Memory page is empty',page:'Memory'},backend);
 assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/problem-reports/draft',body:{what:'Memory page is empty',page:'Memory'}});
 assert.match(r.message,/not sent/);
 await problemReportTool({operation:'read'},backend);assert.equal(calls.at(-1).path,'/api/problem-reports/draft');
 await problemReportTool({operation:'drop'},backend);assert.equal(calls.at(-1).method,'DELETE');
 for(const op of ['send','preview','link'])await assert.rejects(()=>problemReportTool({operation:op},backend));
 await assert.rejects(()=>problemReportTool({operation:'draft',what:''},backend));
 assert.ok(!calls.some(c=>c.path.includes('/send')||c.path.includes('/link')),'never sends or links');
 assert.deepEqual(problemReportDefinition.inputSchema.properties.operation.enum,['draft','read','drop']);
});
