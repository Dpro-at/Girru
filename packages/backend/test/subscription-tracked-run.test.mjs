import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {basename,join} from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
const run=promisify(execFile),root=mkdtempSync(join(tmpdir(),'subscription-tracked-run-')),home=join(root,'home'),workspace=join(root,'workspace');mkdirSync(join(home,'.local','bin'),{recursive:true});mkdirSync(workspace);const binary=join(home,'.local','bin','claude');
const source=new URL('../src/services/subscription-chat.ts',import.meta.url).href;
async function fixture(program,code){writeFileSync(binary,'#!'+process.execPath+'\n'+program,{mode:0o700});const result=await run(process.execPath,['--import','tsx','--input-type=module','-e',`const api=await import(process.argv[1]);const [workspace,provider]=process.argv.slice(2);${code}`,'--',source,workspace,'subscription:'+basename(binary)],{env:{PATH:process.env.PATH,HOME:home,DPRO_SUBSCRIPTION_CHAT:'1',AGENT_PLAYER_DATA_DIR:join(root,'.data'),DATABASE_PATH:join(root,'.data','fixture.db')},timeout:15000,maxBuffer:65536});return result.stdout.trim().split("\n").pop();}
test('actual subscription runner uses tracked handshake and returns provider result without a real CLI',async()=>{
 const value=await fixture("let s='';process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>{process.stdout.write(JSON.stringify({type:'result',result:'fixture:'+s}));});",`const result=await api.runSubscription(provider,workspace,'literal fixture',new AbortController().signal);await api.stopSubscriptionProcesses();console.log(result);`);assert.equal(value,'fixture:literal fixture');
});
test('actual subscription cancellation terminates tracked group without returning partial output',async()=>{
 const value=await fixture("process.stdout.write('partial');setInterval(()=>{},1000);",`const c=new AbortController();const p=api.runSubscription(provider,workspace,'fixture',c.signal);setTimeout(()=>c.abort(),500);try{await p;throw Error('unexpected success');}catch(e){if(e.message!=='cancelled')throw e;}await api.stopSubscriptionProcesses();console.log('cancelled safely');`);assert.equal(value,'cancelled safely');
});

test('shutdown fences later subscription launches before a provider can start',async()=>{
 const value=await fixture("throw Error('must not start');",`await api.stopSubscriptionProcesses();try{await api.runSubscription(provider,workspace,'fixture',new AbortController().signal);throw Error('unexpected success');}catch(e){if(e.message!=='cli_disabled')throw e;}console.log('launch refused');`);assert.equal(value,'launch refused');
});

test('the runner passes on the reported tokens, and a failed run keeps its exit code and a safe hint',async()=>{
 const ok=await fixture("process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({type:'result',result:'hi',usage:{input_tokens:7,cache_creation_input_tokens:0,cache_read_input_tokens:90,output_tokens:3}})));",`let used;await api.runSubscription(provider,workspace,'x',new AbortController().signal,{usage:u=>{used=u;}});await api.stopSubscriptionProcesses();console.log(JSON.stringify(used));`);
 assert.deepEqual(JSON.parse(ok),{tokensIn:7,tokensCached:90,tokensOut:3});
 const bad=await fixture("process.stdin.resume();process.stdin.on('end',()=>{process.stderr.write('x'.repeat(200000)+'\\nerror: unknown option --private-words');process.exitCode=3;});",`try{await api.runSubscription(provider,workspace,'x',new AbortController().signal);console.log('unexpected');}catch(e){await api.stopSubscriptionProcesses();console.log(JSON.stringify([e.message,api.subscriptionFailureFields(provider,e,false)]));}`);
 assert.deepEqual(JSON.parse(bad),['cli_exit_3',{provider:'subscription:claude',reason:'cli_exit',exit:3,hint:'bad_option'}]);
});

test('a refusal the app names keeps its reason, whatever the exit code',async()=>{
 const refuse=(row,code)=>{
   // The fake CLI reads the response as data, even when it contains quotes or newlines.
   writeFileSync(join(home,'.local','bin','response.json'),JSON.stringify({row,code}));
   return fixture(`const {row,code}=require('./response.json');
     process.stdin.resume();
     process.stdin.on('end',()=>{process.stdout.write(JSON.stringify(row));process.exitCode=code;});`,
     `try{await api.runSubscription(provider,workspace,'x',new AbortController().signal);console.log('unexpected');}catch(e){await api.stopSubscriptionProcesses();console.log(e.message);}`);
 };
 const limit={type:'result',is_error:true,result:'usage limit reached'},org={type:'result',is_error:true,api_error_code:'oauth_not_allowed_for_organization',result:'x'};
 for(const code of [0,1]){assert.equal(await refuse(limit,code),'cli_usage_limit');assert.equal(await refuse(org,code),'subscription_org_blocked');}
 assert.equal(await refuse({type:'result',is_error:true,result:'other'},0),'cli_failed');
});
