// A new computer brings the owner's work through "Your work online" (JoinBring), and a backup place's folder can change.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {allowedBackups,backupsResponse}=require('../src/backups-contract.js');const {allowed}=require('../scripts/application-server.cjs');const {allowedRequest}=require('../src/session.ts');
const {canChangeFolder,placeFolderValue}=require('../src/SettingsBackups.tsx');const {JoinBring}=require('../src/JoinBring.tsx');
const did='11111111-2222-3333-4444-555555555555',bid='20261203-140500-manual';

test('the removed sync requests pass no gate',()=>{
 for(const [m,p,b] of [['GET','/api/backups/sync'],['POST','/api/backups/sync'],['POST','/api/backups/sync',{keep:'here'}],['POST','/api/backups/sync',{move:true}],['POST','/api/backups/sync',{standby:true}],['PUT',`/api/backups/destinations/${did}/sync`,{on:true}]]){
  assert.equal(allowedBackups(m,p,b),false,`${m} ${p}`);assert.equal(allowed(m,p,b),false,`bridge ${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 const list=backupsResponse('/api/backups/destinations',200,{destinations:[{id:did,type:'sftp',label:'S',config:{},enabled:true,sync:true,createdAt:'2026-12-03T00:00:00.000Z',status:{}}]});
 assert.equal(list.destinations[0].sync,undefined,'an older place with a sync flag still loads, without it');
});

test('join: only these shapes pass; answers never carry a key, a sign-in or a place',()=>{
 const dev='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 for(const [m,p,b] of [['GET','/api/backups/join'],['POST','/api/backups/join',{deviceId:dev,confirmed:true}]]){
  assert.ok(allowedBackups(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['GET','/api/backups/join',{}],['POST','/api/backups/join'],['POST','/api/backups/join',{deviceId:dev}],['POST','/api/backups/join',{deviceId:dev,confirmed:'yes'}],
  ['POST','/api/backups/join',{deviceId:'../x',confirmed:true}],['POST','/api/backups/join',{deviceId:dev,confirmed:true,keys:'x'}],['DELETE','/api/backups/join']]){
  assert.equal(allowed(m,p,b),false,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 assert.deepEqual(backupsResponse('/api/backups/join',200,{from:{deviceId:dev,label:'Mac Studio',publicKey:'k'}}),{from:{deviceId:dev,label:'Mac Studio'}});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{from:null}),{from:null});
 const brought=backupsResponse('/api/backups/join',200,{result:'brought',backupId:'',from:{computer:'Mac Studio',instance:''},undoId:bid,restarting:true,key:'x',signIn:{password:'z'}});
 assert.deepEqual(brought,{result:'brought',backupId:'',from:{computer:'Mac Studio',instance:''},undoId:bid,restarting:true});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'none',reason:'online_off'}),{result:'none',reason:'online_off'});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'none',reason:'sync_off'}),{result:'none',reason:'online_off'},'an older computer answers the same way');
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'wait',place:{config:{}}}),{result:'wait'});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'boom'}),{result:'unavailable'});
});

test('the bringing sheet shows nothing until a computer allowed this one',()=>{
 const client={request:async()=>({status:200,body:{from:null}})};
 assert.equal(renderToStaticMarkup(React.createElement(JoinBring,{client})),'');
});

test('when the other computer does not keep its work online: one sentence, and this computer starts with its own work',()=>{
 const {readFileSync}=require('node:fs'),path=require('node:path');
 const src=readFileSync(path.join(__dirname,'../src/JoinBring.tsx'),'utf8');
 assert.match(src,/x\.result==='none'\)\{offOn\.current\.add\(step\.from\.deviceId\);setStep\(\{from:step\.from,phase:'online-off'\}\)/);
 const en=JSON.parse(readFileSync(path.join(__dirname,'../../../locales/en/settings.json'),'utf8'));
 assert.match(en.toBringYourWorkHere,/turn on Keep my work online in Settings › Database on \{label\}/);
 assert.equal(en.thisComputerStartsWithIts,'This computer starts with its own work');
});

test('place folder: one shape passes in all three gates; the answer is the place without secrets',()=>{
 for(const b of [{folder:'/srv/backups'},{folder:'backups'},{folder:''}]){
  assert.ok(allowedBackups('PUT',`/api/backups/destinations/${did}/folder`,b));assert.ok(allowed('PUT',`/api/backups/destinations/${did}/folder`,b));assert.ok(allowedRequest('PUT',`/api/backups/destinations/${did}/folder`,b));
 }
 for(const [m,p,b] of [['POST',`/api/backups/destinations/${did}/folder`,{folder:'x'}],['PUT',`/api/backups/destinations/${did}/folder`,{folder:7}],['PUT',`/api/backups/destinations/${did}/folder`,{folder:'x',password:'y'}],['PUT',`/api/backups/destinations/${did}/folder`],['PUT','/api/backups/destinations/not-an-id/folder',{folder:'x'}],['PUT',`/api/backups/destinations/${did}/folder`,{folder:'x'.repeat(1025)}]]){
  assert.equal(allowed(m,p,b),false,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 const r=backupsResponse(`/api/backups/destinations/${did}/folder`,200,{destination:{id:did,type:'sftp',label:'S',config:{host:'h',path:'/srv/b',password:'x'},enabled:true,createdAt:'2026-12-04T00:00:00.000Z',status:{}}});
 assert.equal(r.destination.config.path,'/srv/b');assert.ok(!JSON.stringify(r).includes('"x"'));
});

test('place folder: which places can change it and what the sheet starts from',()=>{
 for(const t of ['sftp','s3','webdav','folder'])assert.equal(canChangeFolder({type:t}),true,t);
 for(const t of ['dropbox','gdrive','onedrive'])assert.equal(canChangeFolder({type:t}),false,t);
 assert.equal(placeFolderValue({type:'sftp',config:{path:'/srv/b'},folder:''}),'/srv/b');
 assert.equal(placeFolderValue({type:'s3',config:{prefix:'girru'},folder:''}),'girru');
 assert.equal(placeFolderValue({type:'webdav',config:{url:'https://d/x'},folder:''}),'https://d/x');
 assert.equal(placeFolderValue({type:'folder',config:{folder:'/Volumes/B'},folder:''}),'/Volumes/B');
});
