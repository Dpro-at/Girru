require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {allowedVault,vaultResponse,vaultRoute}=require('../src/vault-contract.js');const {allowed}=require('../scripts/application-server.cjs');const {allowedRequest}=require('../src/session.ts');
const {VaultSection,makePassword,kindLabel,VAULT_KINDS}=require('../src/VaultSection.tsx');const {SettingsVault}=require('../src/SettingsVault.tsx');
const id='A'.repeat(22),ask='b'.repeat(16),person='c'.repeat(12);
test('vault requests: only the page’s own, in both gates; the MCP route never from the page',()=>{
 for(const [m,p,b] of [['GET','/api/vault'],['POST','/api/vault/setup',{passphrase:'four words go here',touchId:true}],['POST','/api/vault/unlock',{passphrase:'x'}],['POST','/api/vault/unlock',{quickKey:'ab'}],['POST','/api/vault/lock'],['GET','/api/vault/items'],
  ['POST','/api/vault/items',{name:'n',kind:'login',fields:{site:'https://a.example'},secret:{password:'p'},note:''}],['PUT',`/api/vault/items/${id}`,{name:'n'}],['POST',`/api/vault/items/${id}/trash`,{trashed:true}],['DELETE',`/api/vault/items/${id}`],
  ['POST',`/api/vault/items/${id}/copy`,{field:'password'}],['POST',`/api/vault/items/${id}/show`,{passphrase:'x'}],['PUT',`/api/vault/items/${id}/agents`,{agentId:'mind',mode:null}],['GET',`/api/vault/items/${id}/uses`],['POST',`/api/vault/items/${id}/check`],
  ['POST',`/api/vault/asks/${ask}`,{answer:'once'}],['PUT','/api/vault/settings',{lockMinutes:5,lockOnSleep:true}],['POST','/api/vault/touch-id',{on:false}],['POST','/api/vault/passphrase',{old:'a',new:'b'}],['POST','/api/vault/recovery-code'],
  ['GET','/api/vault/people'],['POST','/api/vault/people',{address:'gva1:x',name:'Mac',kind:'computer'}],['DELETE',`/api/vault/people/${person}`],['POST',`/api/vault/items/${id}/share`,{people:[person],canSee:false}],['POST',`/api/vault/items/${id}/share/stop`,{person:'Mac'}],
  ['POST','/api/vault/receive',{file:'gvs1:x'}],['POST',`/api/vault/items/${id}/keep`,{keep:true}],['GET','/api/vault/import'],['POST','/api/vault/import',{sources:['settings:claude'],keepAgents:true}],['GET','/api/vault/agents'],['POST','/api/vault/delete',{confirmation:'DELETE'}]]){
  assert.ok(allowedVault(m,p,b),`${m} ${p}`);assert.ok(allowed(m,p,b),`bridge ${m} ${p}`);assert.ok(allowedRequest(m,p,b),`client ${m} ${p}`);
 }
 for(const [m,p,b] of [['POST','/api/vault/mcp',{operation:'list'}],['POST','/api/vault/setup',{passphrase:'x',extra:1}],['GET','/api/vault/items',{x:1}],['PUT',`/api/vault/items/../../x`,{name:'n'}],['POST',`/api/vault/items/${id}/copy`,{field:5}],
  ['PUT','/api/vault/settings',{lockMinutes:'5'}],['POST','/api/vault/unlock',{passphrase:1}],['GET','/api/vault/secret'],['POST',`/api/vault/items/${id}/share`,{people:'all'}],['POST','/api/vault/items',{name:'n',kind:'login',fields:{site:5}}]]){
  assert.equal(allowedVault(m,p,b),false,`${m} ${p}`);assert.equal(allowed(m,p,b),false,`bridge ${m} ${p}`);assert.equal(allowedRequest(m,p,b),false,`client ${m} ${p}`);
 }
 assert.ok(vaultRoute('/api/vault/x'));assert.equal(vaultRoute('/api/vaultx'),false);assert.equal(vaultRoute('/api/vault/mcp'),false);
});
test('vault answers: only the keys the page shows pass back',()=>{
 assert.deepEqual(vaultResponse('/api/vault',200,{exists:true,unlocked:false,lockMinutes:5,secretThing:'x'}),{exists:true,unlocked:false,lockMinutes:5});
 assert.deepEqual(vaultResponse('/api/vault/items',200,{items:[],vaultKey:'x'}),{items:[]});
 assert.deepEqual(vaultResponse(`/api/vault/items/${id}/copy`,200,{value:'v',other:1}),{value:'v'});
 assert.deepEqual(vaultResponse('/api/vault/unlock',423,{error:'Locked',code:'locked',stack:'x'}),{error:'Locked',code:'locked'});
 assert.deepEqual(vaultResponse('/api/vault/unlock',429,{error:'Wait',code:'wait',until:'2026-12-10T10:00:00.000Z'}),{error:'Wait',code:'wait',until:'2026-12-10T10:00:00.000Z'});
});
test('vault screens render; a strong made password',()=>{
 const client={request:async()=>({status:0,body:{}}),getSnapshot:()=>({})};
 assert.match(renderToStaticMarkup(React.createElement(VaultSection,{client,active:true,onOpenSettings(){}})),/Opening the Vault/);
 assert.match(renderToStaticMarkup(React.createElement(SettingsVault,{client})),/Opening the Vault/);
 const p=makePassword();assert.equal(p.length,20);assert.notEqual(p,makePassword());
 assert.deepEqual(VAULT_KINDS.map(kindLabel),['Login','AI key','Card','SSH key','Database','Note','Token']);
});
