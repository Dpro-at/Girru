// The Girru password and the "open your work with your password" sheets must reach this computer's backend:
// every request they send has to pass both the page's allowlist and the desktop bridge's.
require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const {allowed}=require('../scripts/application-server.cjs');const {allowedRequest}=require('../src/session.ts');
const place='0f8fad5b-d9cb-469f-a165-70867728950e';
const sent=[
 ['/api/computers/account/password/set',{password:'a-long-password',confirmed:true}],
 ['/api/computers/account/password/unlock',{password:'a-long-password'}],
 ['/api/computers/account/password/recover',{recoveryKey:'KEY',password:'a-long-password'}],
 ['/api/computers/account/password/change',{password:'old-password',newPassword:'new-password'}],
 ['/api/computers/account/password/recovery-key',{password:'a-long-password'}],
 ['/api/backups/account-places/open',{password:'a-long-password'}],
 ['/api/backups/account-places/adopt',{placeId:place,password:'server-password'}],
 ['/api/backups/account-places/adopt',{placeId:place,privateKey:'KEY',passphrase:'p'}],
 ['/api/backups/account-places/adopt',{placeId:place}],
 ['/api/backups/online/unlock',{placeId:place,password:'a-long-password'}]];
test('every Girru password and open-your-work request passes both allowlists',()=>{for(const [path,body] of sent){assert.ok(allowedRequest('POST',path,body),'page blocks '+path);assert.ok(allowed('POST',path,body),'bridge blocks '+path);}});
test('unknown fields and other methods stay blocked',()=>{assert.equal(allowedRequest('POST','/api/computers/account/password/set',{password:'x',confirmed:true,extra:1}),false);
 assert.equal(allowedRequest('GET','/api/computers/account/password/set'),false);assert.equal(allowedRequest('POST','/api/backups/account-places/adopt',{placeId:'not-an-id'}),false);
 assert.equal(allowedRequest('POST','/api/backups/account-places/open',{password:'x',other:1}),false);});
