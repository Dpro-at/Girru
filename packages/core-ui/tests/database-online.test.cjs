// REMOTE-DB-01 boards DB1–DB3: what Settings › Database may ask for, what comes back, and the footer words.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {allowedBackups,backupsResponse}=require('../src/backups-contract.js');
const {allowedRequest}=require('../src/session.ts');
const {onlineState,keyFromText}=require('../src/SettingsDatabase.tsx');
const place='0f8fad5b-d9cb-469f-a165-70867728950e';

test('only the Database requests pass, each with its exact body',()=>{
 for(const [m,p,b] of [['GET','/api/backups/online',undefined],['POST','/api/backups/online',{placeId:place}],['DELETE','/api/backups/online',undefined],['POST','/api/backups/online/send',undefined],['POST','/api/backups/online/check',{placeId:place}],['POST','/api/backups/online/own-user',{placeId:place}],['POST','/api/backups/online/full-copy',undefined],['GET','/api/backups/online/recovery-key',undefined],['POST','/api/backups/online/unlock',{placeId:place,key:'7K3M-0000'}],['POST','/api/backups/online',{placeId:place,password:'correct horse battery'}],['POST','/api/backups/online/unlock',{placeId:place,password:'correct horse battery'}]]){
  assert.equal(allowedBackups(m,p,b),true,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),true,`${m} ${p} (session)`);
 }
 for(const [m,p,b] of [['POST','/api/backups/online',{placeId:'../x'}],['POST','/api/backups/online',{placeId:place,key:'x'}],['POST','/api/backups/online/send',{x:1}],['POST','/api/backups/online/recovery-key',undefined],['GET','/api/backups/online/other',undefined],['PUT','/api/backups/online',{placeId:place}],['POST','/api/backups/online/unlock',{placeId:place}],['POST','/api/backups/online/unlock',{placeId:'../x',key:'k'}],['POST','/api/backups/online/unlock',{placeId:place,key:'k',owner:'x'}],['GET','/api/backups/online/unlock',undefined]]){
  assert.equal(allowedBackups(m,p,b),false,`${m} ${p}`);
 }
});

test('the status passes back without anything extra; the recovery key only in its own shape',()=>{
 const v=backupsResponse('/api/backups/online',200,{on:true,placeId:place,since:'2026-12-05T10:00:00.000Z',busy:false,waiting:3,lastSentAt:1764928800000,lastReceivedAt:null,problem:null,problemAt:null,needsUpdate:false,computers:[{id:'cabc',me:true,lastAt:1764928800000,secret:'x'}],place:{id:place,label:'My server',type:'sftp',where:'girru-online@db.example.com',config:{privateKey:'NOPE'}},signIn:{password:'NOPE'}});
 assert.equal(JSON.stringify(v).includes('NOPE'),false);
 assert.deepEqual(v.computers,[{id:'cabc',me:true,lastAt:1764928800000}]);
 assert.equal(v.place.where,'girru-online@db.example.com');
 const shown='7K3M-0000-ABCD-EFGH-JKMN-PQRS-TVWX-YZ12-3456-789A-BCDE-FGHJ-KM00';
 assert.equal(backupsResponse('/api/backups/online/recovery-key',200,{key:shown}).key,shown);
 assert.equal(backupsResponse('/api/backups/online/recovery-key',200,{key:'abcd-EF_1-x2'}).key,'');
 assert.deepEqual(backupsResponse('/api/backups/online/unlock',200,{restarting:true,undoId:'NOPE/../x',secret:'k'}),{restarting:true,undoId:''});
 assert.equal(backupsResponse('/api/backups/online/recovery-key',200,{key:'<script>'}).key,'');
 assert.equal(backupsResponse('/api/backups/online/check',200,{label:'S',where:'root@h',power:'god'}).power,'limited');
});

test('the footer is quiet when all is well and red only when the owner must act',()=>{
 const base={on:true,busy:false,waiting:0,problem:null,problemAt:null,lastSentAt:Date.now(),needsUpdate:false};
 assert.equal(onlineState(base).text,'Online');
 assert.equal(onlineState({...base,problem:'online_memory_encrypted'}).text,'Paused');
 assert.match(onlineState({...base,problem:'online_memory_encrypted'}).tip,/Memory encryption is on/);
 assert.equal(onlineState({...base,waiting:2}).text,'Sending…');
 assert.equal(onlineState({...base,waiting:12},false).text,'12 waiting');
 assert.equal(onlineState({...base,waiting:12},false).kind,'wait');
 assert.equal(onlineState({...base,problem:'online_server_not_answering',problemAt:Date.now()}).kind,'warn');
 assert.equal(onlineState({...base,problem:'online_wrong_key'}).kind,'err');
 assert.equal(onlineState({...base,needsUpdate:true}).text,'Needs you');
});

test('DB4 1b: the recovery key is found in a saved key file or typed text',()=>{
 const shown='7K3M-0000-ABCD-EFGH-JKMN-PQRS-TVWX-YZ12-3456-789A-BCDE-FGHJ-KM00';
 assert.equal(keyFromText(`Girru recovery key\n\n${shown}\n\nKeep this file safe. With it, your work online can be opened again if every computer is lost.\n`),shown);
 assert.equal(keyFromText(shown.toLowerCase().replace(/-/g,' ')),shown);
 assert.equal(keyFromText('Keep this file safe with your work then open again'),'');
 assert.equal(keyFromText('7K3M-0000'),'');
});

test('KEEP-ONLINE: the Girru password goes only with a place, and only to keep online or open the work',()=>{
 for(const b of [{placeId:place,password:''},{placeId:place,password:'x'.repeat(257)},{placeId:place,password:'p',key:'k'},{placeId:'../x',password:'p'},{password:'p'}])assert.equal(allowedBackups('POST','/api/backups/online',b),false,JSON.stringify(b).slice(0,60));
 for(const p of ['/api/backups/online/check','/api/backups/online/own-user','/api/backups/online/send'])assert.equal(allowedBackups('POST',p,{placeId:place,password:'p'}),false,p);
 const v=backupsResponse('/api/backups/online',200,{on:true,placeId:place,computers:[],keyFrom:'password'});assert.equal(v.keyFrom,'password');
 assert.equal(backupsResponse('/api/backups/online',200,{on:true,placeId:place,computers:[],keyFrom:'x'}).keyFrom,undefined);
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/SettingsDatabase.tsx'),'utf8');assert.doesNotMatch(src,/localStorage|sessionStorage|console\./);
});
