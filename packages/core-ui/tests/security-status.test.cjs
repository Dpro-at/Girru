require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {allowedSecurityStatus,securityStatusResponse,securityStatusRoute}=require('../src/security-status-contract.js');const {allowed}=require('../scripts/application-server.cjs');const {allowedRequest}=require('../src/session.ts');
const {SettingsStatus,statusNeedsOwner}=require('../src/SettingsStatus.tsx');
test('security status requests (QSL-01 Q11): only the page’s own two, read only, in both gates',()=>{
 for(const [m,p,b] of [['GET','/api/security/status'],['GET','/api/security/status?details=1'],['POST','/api/security/status/check'],['POST','/api/security/status/check?details=1']]){
  assert.ok(allowedSecurityStatus(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['PUT','/api/security/status',{}],['POST','/api/security/status',{}],['GET','/api/security/status?details=1&x=2'],['POST','/api/security/status/check',{fix:true}],['GET','/api/security/status/../../vault'],['DELETE','/api/security/status']]){
  assert.equal(allowedSecurityStatus(m,p,b),false,`${m} ${p}`);assert.equal(allowed(m,p,b),false,`bridge ${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 assert.ok(securityStatusRoute('/api/security/status?details=1'));assert.equal(securityStatusRoute('/api/security/statusx'),false);
});
test('security status answers: only plain rows pass back',()=>{
 const out=securityStatusResponse('/api/security/status',200,{summary:'needs_you',checkedAt:'2026-12-10T09:12:00.000Z',secret:'x',items:[{id:'keys',state:'protected',words:'Locked',key:'k'},{id:'x',state:'evil',words:'y'}]});
 assert.deepEqual(out,{summary:'needs_you',checkedAt:'2026-12-10T09:12:00.000Z',items:[{id:'keys',state:'protected',words:'Locked'}]});
 assert.deepEqual(securityStatusResponse('/api/security/status',403,{error:'No',code:'forbidden',stack:'s'}),{error:'No',code:'forbidden'});
 assert.equal(statusNeedsOwner({summary:'protected',checkedAt:null,items:[]}),false);assert.equal(statusNeedsOwner({summary:'failed',checkedAt:null,items:[]}),true);assert.equal(statusNeedsOwner(null),false);
});
test('Status page renders nothing until the status is read',()=>{
 const client={request:async()=>({status:0,body:{}}),getSnapshot:()=>({})};
 assert.equal(renderToStaticMarkup(React.createElement(SettingsStatus,{client})),'');
});
