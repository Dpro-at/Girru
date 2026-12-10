require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {allowedBackups,backupsResponse,backupsRoute}=require('../src/backups-contract.js');const {allowed}=require('../scripts/application-server.cjs');const {allowedRequest}=require('../src/session.ts');
const {AppSettings}=require('../src/AppSettings.tsx');const {backupWhen,backupKind,nextWhen,SettingsBackups,placeChip,base}=require('../src/SettingsBackups.tsx');
const id='20261029-030000-daily';
test('backups requests: only the page’s own, in both gates',()=>{
 for(const [m,p,b] of [['GET','/api/backups'],['POST','/api/backups',{}],['POST','/api/backups',{kind:'before-update'}],['PUT','/api/backups/folder',{folder:'/Users/x/Girru Backups'}],['PUT','/api/backups/retention',{keepDays:7}],['PUT','/api/backups/retention',{keepDays:3}],['PUT','/api/backups/retention',{keepDays:365}],['POST',`/api/backups/${id}/restore`],['POST',`/api/backups/${id}/show`],['DELETE',`/api/backups/${id}`]]){
  assert.ok(allowedBackups(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['POST','/api/backups',{kind:'daily'}],['POST','/api/backups',{kind:'manual',extra:1}],['GET','/api/backups',{}],['PUT','/api/backups/folder',{folder:''}],['PUT','/api/backups/folder',{folder:'/x',move:true}],['PUT','/api/backups/retention',{keepDays:2}],['PUT','/api/backups/retention',{keepDays:7,extra:1}],['PUT','/api/backups/retention',{keepDays:1.5}],['PUT','/api/backups/retention',{days:7}],['POST','/api/backups/../../etc/restore'],['POST',`/api/backups/${id}/restore`,{force:true}],['GET',`/api/backups/${id}`],['DELETE','/api/backups/all'],['POST',`/api/backups/${id}/copy`]]){
  assert.equal(allowed(m,p,b),false,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 assert.ok(backupsRoute('/api/backups/x'));assert.equal(backupsRoute('/api/backupsx'),false);
});
test('backups answers: only what the page shows, the same when projected twice',()=>{
 const b={id,kind:'daily',at:'2026-10-29T01:00:00.000Z',checked:true,size:64e6,parts:{data:true,audit:true,keys:true},keepUntil:'2026-11-12T01:00:00.000Z',dir:'/secret/path',entries:[{path:'secrets.env'}]};
 const body={available:true,folder:'/Users/x/Girru Backups',cloud:false,defaultFolder:'/Users/x/Girru Backups',runsAt:'03:00',keeps:{days:14,sundays:4,beforeUpdateDays:30},running:false,last:b,next:'2026-10-30T01:00:00.000Z',lastError:null,lastRestore:null,backups:[b,{id:'../bad'}],token:'must-never-return'};
 const once=backupsResponse('/api/backups',200,body),twice=backupsResponse('/api/backups',200,once);
 assert.deepEqual(once,twice);assert.equal(once.backups.length,1);assert.ok(!JSON.stringify(once).includes('must-never-return'));assert.ok(!JSON.stringify(once).includes('/secret/path'));assert.ok(!JSON.stringify(once).includes('secrets.env'));
 assert.deepEqual(backupsResponse('/api/backups',200,{backup:b}),{backup:backupsResponse('/api/backups',200,{backup:b}).backup});
 assert.deepEqual(backupsResponse(`/api/backups/${id}/restore`,200,{restarting:true,undoId:'20261029-184000-before-restore'}),{restarting:true,undoId:'20261029-184000-before-restore'});
 assert.deepEqual(backupsResponse('/api/backups',400,{error:'Choose a folder',code:'invalid_folder',stack:'x'}),{code:'invalid_folder',error:'Choose a folder'});
 assert.deepEqual(backupsResponse('/api/backups',200,{available:false,reason:'On PostgreSQL, use pg_dump'}),{available:false,reason:'On PostgreSQL, use pg_dump'});
 // Retention: only the chosen number of days passes back; the keeps fields project with safe defaults.
 assert.deepEqual(backupsResponse('/api/backups/retention',200,{keepDays:7,secret:'no'}),{keepDays:7});
 assert.deepEqual(backupsResponse('/api/backups/retention',200,{keepDays:'x'}),{keepDays:0});
 const keepsBody={available:true,folder:'/Users/x/Girru Backups',cloud:false,defaultFolder:'/Users/x/Girru Backups',runsAt:'03:00',keeps:{days:7,sundays:4,beforeUpdateDays:30,min:3,max:3650,presets:[3,7,14]},running:false,last:null,next:'2026-10-30T01:00:00.000Z',lastError:null,lastRestore:null,backups:[]};
 const keeps=backupsResponse('/api/backups',200,keepsBody).keeps;
 assert.deepEqual(keeps,{days:7,sundays:4,beforeUpdateDays:30,min:3,max:3650,presets:[3,7,14]});
});
test('destinations: the page can list/add/push/test/remove a place, and secrets never pass back',()=>{
 const did='11111111-2222-3333-4444-555555555555';
 for(const [m,p,b] of [['GET','/api/backups/destinations'],['POST','/api/backups/destinations',{type:'folder',folder:'/Volumes/Drive'}],['POST','/api/backups/destinations',{type:'folder',folder:'/Volumes/Drive',label:'Drive'}],
  // the self-hosted types, with their own settings and secrets (secrets allowed inbound, never echoed)
  ['POST','/api/backups/destinations',{type:'sftp',host:'nas',username:'u',password:'p'}],['POST','/api/backups/destinations',{type:'sftp',host:'nas',username:'u',privateKey:'K',port:2222,path:'b',passphrase:'x',label:'NAS'}],
  ['POST','/api/backups/destinations',{type:'webdav',url:'https://dav/me',username:'u',password:'p'}],['POST','/api/backups/destinations',{type:'s3',endpoint:'https://s3',bucket:'b',accessKeyId:'AK',secretAccessKey:'SK',region:'eu',prefix:'g'}],
  // Dropbox, Google Drive and OneDrive are connectable now: Add carries the Connect flow's opaque connection reference (+ optional account), never a token
  ['POST','/api/backups/destinations',{type:'dropbox',connectionId:'cred_11111111-2222-3333-4444-555555555555'}],['POST','/api/backups/destinations',{type:'dropbox',connectionId:'cred_11111111-2222-3333-4444-555555555555',account:'me@x',label:'Dropbox'}],
  ['POST','/api/backups/destinations',{type:'gdrive',connectionId:'cred_11111111-2222-3333-4444-555555555555'}],['POST','/api/backups/destinations',{type:'gdrive',connectionId:'cred_11111111-2222-3333-4444-555555555555',account:'me@gmail.test',label:'Drive'}],
  ['POST','/api/backups/destinations',{type:'onedrive',connectionId:'cred_11111111-2222-3333-4444-555555555555'}],['POST','/api/backups/destinations',{type:'onedrive',connectionId:'cred_11111111-2222-3333-4444-555555555555',account:'me@onedrive.test',label:'OneDrive'}],
  // pre-save Test takes the same per-kind shape as Add
  ['POST','/api/backups/destinations/test',{type:'folder',folder:'/Volumes/Drive'}],['POST','/api/backups/destinations/test',{type:'webdav',url:'https://dav/me',username:'u',password:'p'}],['POST','/api/backups/destinations/test',{type:'s3',endpoint:'https://s3',bucket:'b',accessKeyId:'AK',secretAccessKey:'SK'}],
  ['DELETE',`/api/backups/destinations/${did}`],['POST',`/api/backups/destinations/${did}/test`],['POST',`/api/backups/destinations/${did}/push`],['POST',`/api/backups/destinations/${did}/push`,{backupId:id}]]){
  assert.ok(allowedBackups(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['POST','/api/backups/destinations',{type:'folder',folder:'/x',secret:'k'}],['POST','/api/backups/destinations',{type:'folder'}],['PUT','/api/backups/destinations',{}],['GET','/api/backups/destinations',{}],['DELETE','/api/backups/destinations/not-a-uuid'],['POST',`/api/backups/destinations/${did}/push`,{backupId:'../bad'}],['POST',`/api/backups/destinations/${did}/test`,{}],
  // self-hosted: missing a required field, an unknown key, no secret, a bad port
  ['POST','/api/backups/destinations',{type:'sftp',host:'nas',username:'u'}],['POST','/api/backups/destinations',{type:'sftp',host:'nas',username:'u',password:'p',evil:1}],['POST','/api/backups/destinations',{type:'sftp',host:'nas',username:'u',password:'p',port:0}],
  ['POST','/api/backups/destinations',{type:'webdav',url:'https://dav',username:'u'}],['POST','/api/backups/destinations',{type:'s3',endpoint:'https://s3',bucket:'b',accessKeyId:'AK'}],
  // cloud with stray settings, an unknown type, and a connectable cloud place missing its connection or carrying a stray key
  ['POST','/api/backups/destinations',{type:'gdrive',folder:'/x'}],['POST','/api/backups/destinations',{type:'ftp',host:'h'}],
  ['POST','/api/backups/destinations',{type:'dropbox'}],['POST','/api/backups/destinations',{type:'dropbox',connectionId:'cred_x',evil:1}],['POST','/api/backups/destinations',{type:'dropbox',connectionId:'cred_x',password:'p'}],
  ['POST','/api/backups/destinations',{type:'gdrive'}],['POST','/api/backups/destinations',{type:'gdrive',connectionId:'cred_x',evil:1}],
  ['POST','/api/backups/destinations',{type:'onedrive'}],['POST','/api/backups/destinations',{type:'onedrive',connectionId:'cred_x',evil:1}],
  // pre-save Test: wrong method, and a config missing a required field
  ['GET','/api/backups/destinations/test'],['POST','/api/backups/destinations/test',{type:'folder'}],['POST','/api/backups/destinations/test',{type:'s3',endpoint:'https://s3',bucket:'b',accessKeyId:'AK'}]]){
  assert.equal(allowed(m,p,b),false,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 // The projection drops any secret and the credentialId, and keeps only what the page shows.
 const raw={destinations:[{id:did,type:'folder',label:'Drive',config:{folder:'/Volumes/Drive',password:'nope'},credentialId:'cred_x',enabled:true,createdAt:'2026-11-27T00:00:00.000Z',status:{lastPushAt:null,lastOkAt:'2026-11-27T01:00:00.000Z',lastError:null,lastErrorAt:null,lastVerifiedAt:'2026-11-27T01:00:00.000Z',backups:2}}]};
 const proj=backupsResponse('/api/backups/destinations',200,raw);
 assert.equal(proj.destinations.length,1);
 const d=proj.destinations[0];
 assert.deepEqual(Object.keys(d).sort(),['config','createdAt','enabled','folder','id','label','status','sync','type']);
 assert.equal(d.folder,'/Volumes/Drive');assert.deepEqual(d.config,{folder:'/Volumes/Drive'});assert.equal(d.status.backups,2);
 assert.ok(!JSON.stringify(proj).includes('nope'));assert.ok(!JSON.stringify(proj).includes('cred_x'));assert.ok(!JSON.stringify(proj).includes('password'));
 // A remote place shows its non-secret settings; its secret fields are stripped even if present in config.
 const s3raw={destinations:[{id:did,type:'s3',label:'S3',config:{endpoint:'https://s3',region:'eu',bucket:'b',prefix:'g',accessKeyId:'AK',secretAccessKey:'LEAK'},credentialId:'cred_y',enabled:true,createdAt:'2026-11-27T00:00:00.000Z',status:{lastPushAt:null,lastOkAt:null,lastError:null,lastErrorAt:null,lastVerifiedAt:null,backups:0}}]};
 const s3d=backupsResponse('/api/backups/destinations',200,s3raw).destinations[0];
 assert.deepEqual(s3d.config,{endpoint:'https://s3',region:'eu',bucket:'b',prefix:'g',accessKeyId:'AK'});
 assert.ok(!JSON.stringify(s3d).includes('LEAK')&&!JSON.stringify(s3d).includes('secretAccessKey')&&!JSON.stringify(s3d).includes('cred_y'));
 assert.deepEqual(backupsResponse(`/api/backups/destinations/${did}/test`,200,{ok:true,extra:1}),{ok:true});
 assert.deepEqual(backupsResponse('/api/backups/destinations/test',200,{ok:true,secret:'x'}),{ok:true});
 assert.deepEqual(backupsResponse(`/api/backups/destinations/${did}`,200,{deleted:true}),{deleted:true});
});
test('place cards: the folder name is the basename, and one status chip reflects the place’s state',()=>{
 assert.equal(base('/Users/x/GirruBackups/backups'),'backups');assert.equal(base('/Volumes/My Drive/Girru/'),'Girru');
 const st=o=>({lastPushAt:null,lastOkAt:null,lastError:null,lastErrorAt:null,lastVerifiedAt:null,backups:0,...o});
 assert.deepEqual(placeChip(st({lastVerifiedAt:'2026-11-27T01:00:00.000Z',lastOkAt:'2026-11-27T01:00:00.000Z'})),{label:'✓ Checked',kind:'ok'});
 assert.deepEqual(placeChip(st({})),{label:'Not sent',kind:'warn'});
 assert.deepEqual(placeChip(st({lastError:'unreachable',lastVerifiedAt:'2026-11-27T01:00:00.000Z'})),{label:'Problem',kind:'err'}); // an error wins over a past check
});
test('Settings › Backups: an owner place, plain words for when and what kind',()=>{
 const fake=role=>({getSnapshot:()=>({phase:'authenticated',user:{role}}),subscribe:()=>()=>{},request:async()=>{throw Error('no requests during render');}});
 for(const role of ['owner','user']){const html=renderToStaticMarkup(React.createElement(AppSettings,{signedIn:true,preference:'light',onTheme(){},onAccount(){},client:fake(role),initialTab:'backups',onOpenApps(){},onOpenTool(){}}));const nav=html.split('</nav>')[0];
  if(role==='owner'){assert.match(nav,/>Backups</);assert.match(html,/Loading backups/);}else{assert.doesNotMatch(nav,/>Backups</);assert.doesNotMatch(html,/Loading backups/);}}
 assert.match(renderToStaticMarkup(React.createElement(SettingsBackups,{client:fake('owner')})),/Loading backups/);
 const now=new Date('2026-10-29T18:40:00');
 assert.match(backupWhen('2026-10-29T03:00:00',now),/^Today /);assert.match(backupWhen('2026-10-28T03:00:00',now),/^Yesterday /);assert.doesNotMatch(backupWhen('2026-10-19T03:00:00',now),/Today|Yesterday/);
 assert.match(nextWhen('2026-10-30T03:00:00',now),/^tomorrow /);assert.equal(nextWhen('2026-10-29T03:00:00',now),'now');
 const base={id,checked:true,size:1,parts:{data:true,audit:true,keys:true},keepUntil:null};
 assert.equal(backupKind({...base,kind:'daily',at:'2026-10-29T03:00:00'},now),'automatic');assert.equal(backupKind({...base,kind:'daily',at:'2026-10-11T03:00:00'},now),'Sunday');
 assert.equal(backupKind({...base,kind:'before-update',at:'2026-10-29T18:25:00'},now),'before an update');assert.equal(backupKind({...base,kind:'manual',at:'2026-10-29T18:25:00'},now),'by you');
});
test('ssh-hosts: the SFTP step may read the owner’s servers, names only, no secrets',()=>{
 assert.ok(allowedBackups('GET','/api/backups/ssh-hosts'));assert.ok(allowed('GET','/api/backups/ssh-hosts'));assert.ok(allowedRequest('GET','/api/backups/ssh-hosts'));
 assert.equal(allowed('POST','/api/backups/ssh-hosts',{}),false);assert.equal(allowedRequest('GET','/api/backups/ssh-hosts',{}),false); // GET takes no body
 const raw={hosts:[{alias:'nas',host:'nas.local',port:22,login:'girru',keyName:'id_ed25519',secret:'nope',extra:1},{alias:'x',host:null,port:null,login:null,keyName:null}]};
 const proj=backupsResponse('/api/backups/ssh-hosts',200,raw);
 assert.equal(proj.hosts.length,2);
 assert.deepEqual(Object.keys(proj.hosts[0]).sort(),['alias','host','keyName','login','port']);
 assert.equal(proj.hosts[0].keyName,'id_ed25519');assert.equal(proj.hosts[1].keyName,null);
 assert.ok(!JSON.stringify(proj).includes('nope')&&!JSON.stringify(proj).includes('extra'));
});
test('cloud connect: start/poll/cancel pass the gate, and no token or URL is ever in a response',()=>{
 const fid='0123456789abcdef0123456789abcdef';
 for(const [m,p,b] of [['POST','/api/backups/cloud/connect',{provider:'dropbox',appKey:'abc123'}],['POST','/api/backups/cloud/connect',{provider:'gdrive',appKey:'1234-abc.apps.googleusercontent.com',appSecret:'GOCSPX-abc'}],['POST','/api/backups/cloud/connect',{provider:'onedrive',appKey:'11111111-2222-3333-4444-555555555555'}],['GET',`/api/backups/cloud/connect/${fid}`],['POST',`/api/backups/cloud/connect/${fid}/cancel`]]){
  assert.ok(allowedBackups(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['POST','/api/backups/cloud/connect',{}],['POST','/api/backups/cloud/connect',{provider:'dropbox'}],['POST','/api/backups/cloud/connect',{provider:'dropbox',appKey:'x',evil:1}],['POST','/api/backups/cloud/connect',{provider:'gdrive',appKey:'x',appSecret:''}],['POST','/api/backups/cloud/connect',{provider:'onedrive',appKey:''}],
  ['GET','/api/backups/cloud/connect/not-a-flow'],['GET',`/api/backups/cloud/connect/${fid}`,{}],['PUT',`/api/backups/cloud/connect/${fid}`],['POST',`/api/backups/cloud/connect/${fid}/cancel`,{x:1}]]){
  assert.equal(allowed(m,p,b),false,`bridge ${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 // start → a flow id only; poll(connected) → an opaque connection reference + account, never a token; error → a message; cancel → a flag.
 assert.deepEqual(backupsResponse('/api/backups/cloud/connect',200,{flowId:fid,secret:'nope'}),{flowId:fid});
 assert.deepEqual(backupsResponse('/api/backups/cloud/connect',200,{flowId:'bad'}),{flowId:''});
 const connected=backupsResponse(`/api/backups/cloud/connect/${fid}`,200,{status:'connected',connectionId:'cred_11111111-2222-3333-4444-555555555555',account:'me@dropbox.test',refresh_token:'LEAK',access_token:'LEAK2'});
 assert.deepEqual(connected,{status:'connected',connectionId:'cred_11111111-2222-3333-4444-555555555555',account:'me@dropbox.test'});
 assert.ok(!JSON.stringify(connected).includes('LEAK'));
 assert.deepEqual(backupsResponse(`/api/backups/cloud/connect/${fid}`,200,{status:'connected',connectionId:'not-a-cred'}),{status:'connected',connectionId:'',account:null});
 assert.deepEqual(backupsResponse(`/api/backups/cloud/connect/${fid}`,200,{status:'waiting',connectionId:'cred_11111111-2222-3333-4444-555555555555'}),{status:'waiting'});
 // device-code (OneDrive) waiting: the short code + verification URL pass through; anything else (a stray token) is stripped, and a non-https URL is dropped.
 assert.deepEqual(backupsResponse(`/api/backups/cloud/connect/${fid}`,200,{status:'waiting',userCode:'H7QK-29MX',verificationUri:'https://microsoft.com/devicelogin',access_token:'LEAK'}),{status:'waiting',userCode:'H7QK-29MX',verificationUri:'https://microsoft.com/devicelogin'});
 assert.deepEqual(backupsResponse(`/api/backups/cloud/connect/${fid}`,200,{status:'waiting',userCode:'H7QK-29MX',verificationUri:'javascript:alert(1)'}),{status:'waiting',userCode:'H7QK-29MX'});
 assert.deepEqual(backupsResponse(`/api/backups/cloud/connect/${fid}`,200,{status:'error',error:'Couldn’t connect'}),{status:'error',error:'Couldn’t connect'});
 assert.deepEqual(backupsResponse(`/api/backups/cloud/connect/${fid}/cancel`,200,{cancelled:true,extra:1}),{cancelled:true});
 // a Dropbox place shows its account only; the connection reference and any token are stripped.
 const dbxraw={destinations:[{id:'11111111-2222-3333-4444-555555555555',type:'dropbox',label:'Dropbox',config:{account:'me@dropbox.test',refresh_token:'LEAK'},credentialId:'cred_z',enabled:true,createdAt:'2026-11-28T00:00:00.000Z',status:{lastPushAt:null,lastOkAt:null,lastError:null,lastErrorAt:null,lastVerifiedAt:null,backups:0}}]};
 const dbx=backupsResponse('/api/backups/destinations',200,dbxraw).destinations[0];
 assert.deepEqual(dbx.config,{account:'me@dropbox.test'});
 assert.ok(!JSON.stringify(dbx).includes('LEAK')&&!JSON.stringify(dbx).includes('cred_z'));
 // a Google Drive place likewise shows its account only; the internal folder id and any token are stripped.
 const gdraw={destinations:[{id:'22222222-3333-4444-5555-666666666666',type:'gdrive',label:'Drive',config:{account:'me@gmail.test',driveFolderId:'id-9',refresh_token:'LEAK'},credentialId:'cred_q',enabled:true,createdAt:'2026-11-28T00:00:00.000Z',status:{lastPushAt:null,lastOkAt:null,lastError:null,lastErrorAt:null,lastVerifiedAt:null,backups:0}}]};
 const gd=backupsResponse('/api/backups/destinations',200,gdraw).destinations[0];
 assert.deepEqual(gd.config,{account:'me@gmail.test'});
 assert.ok(!JSON.stringify(gd).includes('LEAK')&&!JSON.stringify(gd).includes('id-9')&&!JSON.stringify(gd).includes('cred_q'));
 // a OneDrive place likewise shows its account only; any token is stripped.
 const odraw={destinations:[{id:'33333333-4444-5555-6666-777777777777',type:'onedrive',label:'OneDrive',config:{account:'me@onedrive.test',refresh_token:'LEAK'},credentialId:'cred_o',enabled:true,createdAt:'2026-11-29T00:00:00.000Z',status:{lastPushAt:null,lastOkAt:null,lastError:null,lastErrorAt:null,lastVerifiedAt:null,backups:0}}]};
 const od=backupsResponse('/api/backups/destinations',200,odraw).destinations[0];
 assert.deepEqual(od.config,{account:'me@onedrive.test'});
 assert.ok(!JSON.stringify(od).includes('LEAK')&&!JSON.stringify(od).includes('cred_o'));
});
test('recovery code (QSL-01 Q5, RC1–RC5): the page’s own requests pass both gates; an agent’s ask and bad bodies do not',()=>{
 const {RecoveryRow,MakeCodeSheet,RestoreWithCodeSheet}=require('../src/BackupRecovery.tsx');
 for(const [m,p,b] of [['GET','/api/backups/recovery-code'],['POST','/api/backups/recovery-code'],['POST',`/api/backups/${id}/restore-with-code`,{code:'abcd-efgh'}],['POST','/api/backups/bring/find',{folder:'/Volumes/USB/Girru Backups'}],['POST','/api/backups/bring',{folder:'/Volumes/USB/Girru Backups',id}]]){
  assert.ok(allowedBackups(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['POST','/api/backups/recovery-code/ask'],['POST','/api/backups/recovery-code',{code:'x'}],['DELETE','/api/backups/recovery-code'],['POST',`/api/backups/${id}/restore-with-code`],['POST',`/api/backups/${id}/restore-with-code`,{code:''}],['POST',`/api/backups/${id}/restore-with-code`,{code:'x'.repeat(101)}],['POST',`/api/backups/${id}/restore-with-code`,{code:'x',extra:1}],['POST','/api/backups/bring/find',{}],['POST','/api/backups/bring',{folder:'/x',id:'../x'}],['GET','/api/backups/bring/find']]){
  assert.equal(allowed(m,p,b),false,`${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 // Only what the page shows passes back.
 const code='ABCD-EFGH-JKMN-PQRS-TVWX-YZ01';
 assert.deepEqual(backupsResponse('/api/backups/recovery-code',200,{code,createdAt:'2026-12-10T09:00:00.000Z',wrapped:'secret'}),{code,createdAt:'2026-12-10T09:00:00.000Z'});
 assert.deepEqual(backupsResponse('/api/backups/recovery-code',200,{code:'not a code'}).code,'');
 assert.deepEqual(backupsResponse('/api/backups/recovery-code',200,{hasCode:true,createdAt:'2026-12-10T09:00:00.000Z',current:true,waitUntil:null,asked:false,bekKid:'bek-x'}),{hasCode:true,createdAt:'2026-12-10T09:00:00.000Z',current:true,waitUntil:null,asked:false});
 assert.deepEqual(backupsResponse('/api/backups/bring/find',200,{folder:'/v',backups:[{id,kind:'daily',at:'2026-10-29T01:00:00.000Z',madeOn:'Mac Studio',usable:true,dir:'/secret'},{id:'../x'}]}),{folder:'/v',backups:[{id,kind:'daily',at:'2026-10-29T01:00:00.000Z',madeOn:'Mac Studio',usable:true}]});
 const one=backupsResponse('/api/backups/bring',200,{backup:{id,kind:'daily',at:'2026-10-29T01:00:00.000Z',checked:true,size:1,parts:{},keepUntil:null,madeOn:'Mac Studio',needsCode:true,sealed:true}}).backup;
 assert.equal(one.madeOn,'Mac Studio');assert.equal(one.needsCode,true);assert.equal(one.sealed,true);
 assert.deepEqual(backupsResponse(`/api/backups/${id}/restore-with-code`,200,{restarting:true,undoId:'20261029-184000-before-restore'}),{restarting:true,undoId:'20261029-184000-before-restore'});
 // The row: made / not made; the sheets draw their words without a code before one is made.
 const made=renderToStaticMarkup(React.createElement(RecoveryRow,{status:{hasCode:true,createdAt:'2026-12-10T09:00:00.000Z',current:true,waitUntil:null,asked:false},onMake(){},onLost(){}}));
 assert.match(made,/Recovery code/);assert.match(made,/You need it to bring your backups to a new computer/);assert.match(made,/Make a new code…/);assert.match(made,/Lost your code\?/);
 const none=renderToStaticMarkup(React.createElement(RecoveryRow,{status:{hasCode:false,createdAt:null,current:false,waitUntil:null,asked:false},onMake(){},onLost(){}}));
 assert.match(none,/Not made yet/);assert.match(none,/class="primary"[^>]*>Make a code…/);
 assert.ok(typeof MakeCodeSheet==='function'&&typeof RestoreWithCodeSheet==='function');
});
