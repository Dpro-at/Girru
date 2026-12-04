// SYNC-BACKUP-01 (boards SB1, SB3b): the Sync switch on a place, the footer sync button and the both-changed choice.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {allowedBackups,backupsResponse}=require('../src/backups-contract.js');const {allowed}=require('../scripts/application-server.cjs');const {allowedRequest}=require('../src/session.ts');
const {lastSyncWords,canSync,canChangeFolder,placeFolderValue}=require('../src/SettingsBackups.tsx');const {BothChangedSheet,FooterSyncButton,JoinBring,MoveWorkSheet}=require('../src/BackupSync.tsx');
const did='11111111-2222-3333-4444-555555555555',bid='20261203-140500-manual';

test('sync requests: only these shapes pass, in all three gates',()=>{
 for(const [m,p,b] of [['GET','/api/backups/sync'],['POST','/api/backups/sync'],['POST','/api/backups/sync',{}],['POST','/api/backups/sync',{keep:'here'}],['POST','/api/backups/sync',{keep:'there'}],['PUT',`/api/backups/destinations/${did}/sync`,{on:true}],['PUT',`/api/backups/destinations/${did}/sync`,{on:false}]]){
  assert.ok(allowedBackups(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['GET','/api/backups/sync',{}],['POST','/api/backups/sync',{keep:'both'}],['POST','/api/backups/sync',{keep:'here',force:true}],['DELETE','/api/backups/sync'],
  ['PUT',`/api/backups/destinations/${did}/sync`,{on:'yes'}],['PUT',`/api/backups/destinations/${did}/sync`,{on:true,folder:'x'}],['POST',`/api/backups/destinations/${did}/sync`,{on:true}],['PUT','/api/backups/destinations/not-an-id/sync',{on:true}]]){
  assert.equal(allowed(m,p,b),false,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
});

test('sync answers: only what the page shows, the same when projected twice',()=>{
 const raw={place:{id:did,label:'SFTP server',type:'sftp',config:{host:'h'}},lastSyncAt:'2026-12-03T14:05:00.000Z',lastSyncFrom:{computer:'Mac Studio',instance:'abcdef12'},lastDirection:'brought',changed:false,
  newer:{id:bid,createdAt:'2026-12-03T15:00:00.000Z',origin:{computer:'Office PC',instance:'12345678'},bothChanged:true,secret:'x'},error:null,thisComputer:'MacBook Air',running:false,fingerprint:'must-never-return'};
 const once=backupsResponse('/api/backups/sync',200,raw);
 assert.deepEqual(once,backupsResponse('/api/backups/sync',200,once));
 assert.ok(!JSON.stringify(once).includes('must-never-return'));assert.equal(once.place.config,undefined);assert.equal(once.newer.secret,undefined);
 assert.equal(once.newer.bothChanged,true);
 assert.deepEqual(backupsResponse('/api/backups/sync',200,{result:'sent',backupId:bid,extra:1}),{result:'sent',backupId:bid});
 assert.deepEqual(backupsResponse('/api/backups/sync',200,{result:'brought',backupId:bid,from:{computer:'Mac Studio',instance:'abcdef12'},undoId:'20261203-140600-before-restore',restart:true,restarting:true}),
  {result:'brought',backupId:bid,from:{computer:'Mac Studio',instance:'abcdef12'},undoId:'20261203-140600-before-restore',restarting:true});
 assert.equal(backupsResponse('/api/backups/sync',200,{result:'both-changed',there:{id:'../x'},here:{computer:'A'}}).there,null);
 assert.deepEqual(backupsResponse(`/api/backups/destinations/${did}/sync`,200,{syncId:did,previous:null}),{syncId:did,previous:null});
 const list=backupsResponse('/api/backups/destinations',200,{destinations:[{id:did,type:'sftp',label:'S',config:{},enabled:true,sync:true,createdAt:'2026-12-03T00:00:00.000Z',status:{}}]});
 assert.equal(list.destinations[0].sync,true);
});

test('words: when and from which computer; the Sync switch only on places outside this disk',()=>{
 const now=new Date('2026-12-03T14:17:00.000Z');
 assert.equal(lastSyncWords({lastSyncAt:null,lastSyncFrom:null,thisComputer:'A'},now),'not synced yet');
 assert.match(lastSyncWords({lastSyncAt:'2026-12-03T14:05:00.000Z',lastSyncFrom:{computer:'Mac Studio',instance:'x'},thisComputer:'A'},now),/^synced .+ from Mac Studio$/);
 assert.match(lastSyncWords({lastSyncAt:'2026-12-03T14:05:00.000Z',lastSyncFrom:{computer:'A',instance:'x'},thisComputer:'A'},now),/from this computer$/);
 assert.equal(canSync({type:'sftp',folder:''}),true);assert.equal(canSync({type:'dropbox',folder:''}),true);
 assert.equal(canSync({type:'folder',folder:'/Volumes/Backup Drive'}),true);assert.equal(canSync({type:'folder',folder:'\\\\nas\\share'}),true);
 assert.equal(canSync({type:'folder',folder:'/Users/me/Backups'}),false);
});

test('both changed: one choice, this computer first, the other kept as a backup',()=>{
 const html=renderToStaticMarkup(React.createElement(BothChangedSheet,{there:{id:bid,createdAt:'2026-12-03T14:05:00.000Z',origin:{computer:'Mac Studio',instance:'x'}},here:'MacBook Air',busy:false,onKeep(){},onClose(){}}));
 assert.match(html,/Both computers changed/);assert.match(html,/kept as a backup/);
 assert.match(html,/aria-checked="true"[^>]*><strong>This computer<\/strong><small>MacBook Air/);assert.match(html,/Mac Studio/);
 assert.match(html,/Keep this computer/);assert.equal((html.match(/class="primary"/g)||[]).length,1);
});

test('the footer button shows nothing until it knows a place syncs',()=>{
 const client={request:async()=>({status:200,body:{place:null}})};
 assert.equal(renderToStaticMarkup(React.createElement(FooterSyncButton,{client,onOpenBackups(){}})),'');
});

test('SB2 join: only these shapes pass; answers never carry a key, a sign-in or a place',()=>{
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
 const brought=backupsResponse('/api/backups/join',200,{result:'brought',backupId:bid,from:{computer:'Mac Studio',instance:'abcdef12'},undoId:'20261203-140600-before-restore',restarting:true,secrets:{MASTER_ENCRYPTION_KEY:'x'},dataKey:{key:'y'},signIn:{password:'z'}});
 assert.deepEqual(brought,{result:'brought',backupId:bid,from:{computer:'Mac Studio',instance:'abcdef12'},undoId:'20261203-140600-before-restore',restarting:true});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'none',reason:'sync_off'}),{result:'none',reason:'sync_off'});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'wait',place:{config:{}}}),{result:'wait'});
 assert.deepEqual(backupsResponse('/api/backups/join',200,{result:'boom'}),{result:'unavailable'});
});

test('SB2: the bringing sheet shows nothing until a computer allowed this one',()=>{
 const client={request:async()=>({status:200,body:{from:null}})};
 assert.equal(renderToStaticMarkup(React.createElement(JoinBring,{client})),'');
});

test('SB3a: move and Not now requests; the other computer is a name and times only',()=>{
 for(const b of [{move:true},{move:true,force:true},{standby:true}]){
  assert.ok(allowed('POST','/api/backups/sync',b),JSON.stringify(b));assert.ok(allowedRequest('POST','/api/backups/sync',b),JSON.stringify(b));
 }
 for(const b of [{move:false},{force:true},{standby:false},{move:true,standby:true},{move:true,keep:'here'},{move:true,force:false},{standby:true,force:true}]){
  assert.equal(allowed('POST','/api/backups/sync',b),false,JSON.stringify(b));assert.equal(allowedRequest('POST','/api/backups/sync',b),false,JSON.stringify(b));
 }
 const st=backupsResponse('/api/backups/sync',200,{place:{id:did,label:'S',type:'sftp'},lastSyncAt:null,lastSyncFrom:null,lastDirection:null,changed:false,newer:null,error:null,thisComputer:'A',running:false,
  otherActive:{computer:'Mac Studio',instance:'abcdef12',at:'2026-12-04T14:00:00.000Z',lastSyncAt:'2026-12-04T13:55:00.000Z',stale:false},standby:true});
 assert.deepEqual(st.otherActive,{computer:'Mac Studio',at:'2026-12-04T14:00:00.000Z',lastSyncAt:'2026-12-04T13:55:00.000Z',stale:false});assert.equal(st.standby,true);
 assert.deepEqual(backupsResponse('/api/backups/sync',200,{result:'other-active',computer:'Mac Studio',instance:'x',at:'2026-12-04T14:00:00.000Z',lastSyncAt:null,stale:true}),{result:'other-active',computer:'Mac Studio',at:'2026-12-04T14:00:00.000Z',lastSyncAt:null,stale:true});
 assert.deepEqual(backupsResponse('/api/backups/sync',200,{result:'other-unreachable',computer:'Mac Studio',lastSyncAt:'2026-12-04T13:55:00.000Z'}),{result:'other-unreachable',computer:'Mac Studio',lastSyncAt:'2026-12-04T13:55:00.000Z'});
 assert.deepEqual(backupsResponse('/api/backups/sync',200,{result:'standby'}),{result:'standby'});
});

test('SB3a sheet: one main button; off or not answering offers the last sync instead',()=>{
 const on=renderToStaticMarkup(React.createElement(MoveWorkSheet,{computer:'Mac Studio',lastSyncAt:'2026-12-04T13:55:00.000Z',unreachable:false,busy:false,onMove(){},onNotNow(){}}));
 assert.match(on,/Girru is open on Mac Studio/);assert.match(on,/Move work here/);assert.match(on,/sends its newest data first/);assert.match(on,/Not now/);
 assert.equal((on.match(/class="primary"/g)||[]).length,1);
 const off=renderToStaticMarkup(React.createElement(MoveWorkSheet,{computer:'Mac Studio',lastSyncAt:'2026-12-04T13:55:00.000Z',unreachable:true,busy:false,onMove(){},onNotNow(){}}));
 assert.match(off,/Use the sync from .+ and work here/);assert.match(off,/stays on Mac Studio/);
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

test('turning Sync on or off in Settings tells the footer button at once',()=>{
 const {readFileSync}=require('node:fs'),path=require('node:path');
 const settings=readFileSync(path.join(__dirname,'../src/SettingsBackups.tsx'),'utf8'),footer=readFileSync(path.join(__dirname,'../src/BackupSync.tsx'),'utf8');
 const {SYNC_CHANGED_EVENT}=require('../src/SettingsBackups.tsx');
 assert.equal(SYNC_CHANGED_EVENT,'girru:sync-place-changed');
 assert.match(settings,/announceSyncChange\(\);\s*await load\(\);/);assert.ok((settings.match(/announceSyncChange\(\)/g)||[]).length>=2,'sync switch and place removal');
 assert.match(footer,/addEventListener\(SYNC_CHANGED_EVENT,look\)/);assert.match(footer,/removeEventListener\(SYNC_CHANGED_EVENT,look\)/);
});
