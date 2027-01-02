// The account refuses a session while a page asks to connect again: whoever drops the client first, work received here stops.
import test from 'node:test';import assert from 'node:assert/strict';
process.env.NODE_ENV='test';
const {DproAccountRuntime}=await import('../src/accounts/runtime.ts'),{DproAccountClient}=await import('../src/accounts/client.ts');
const settle=()=>new Promise(r=>setImmediate(r));
function client(release){
  const channel={request:async op=>{if(op==='account-session-load'){await release;return null;}return null;}},c=Object.assign(Object.create(DproAccountClient.prototype),{channel,origin:'https://accounts.example.test/identity/v1',ended:false,onEnd:null,credentials:{familyId:'f',accountId:'a',deviceId:'d'},latest:null,invalidateView(){},close(){}});
  return c;
}
function runtime(c){
  const stops=[],r=Object.assign(Object.create(DproAccountRuntime.prototype),{client:c,ownerId:null,signingOut:false,generation:1,lastView:{},owner:async()=>({}),stopCoordination:async(_freeze,ended)=>{stops.push(ended);},required(){throw Error('stop_here');}});
  return {r,stops};
}
for(const code of ['account_session_revoked','account_session_expired','account_session_replay','account_principal_binding_changed','account_registry_rollback'])
  test(`a page that reconnects right after ${code} also ends received work`,async()=>{
    let go;const c=client(new Promise(r=>{go=r;})),{r,stops}=runtime(c),told=[];c.onEnd=(end,ask)=>told.push([end.deviceId,ask]);
    const clearing=c.clear(code);
    assert.equal(c.familyId,null);assert.equal(c.ended,true,'known before anything is awaited');
    await assert.rejects(()=>r.resumeOnce({kind:'user',userId:'u',role:'owner'}),/stop_here/);
    assert.deepEqual(stops,[true]);assert.equal(r.client,null);
    go();await clearing;await settle();
    assert.deepEqual(told,[['d',['account_session_revoked','account_session_expired'].includes(code)]]);
  });
test('the owner signing out is not an end by the account',async()=>{const c=client(Promise.resolve());c.onEnd=()=>assert.fail('not told');await c.clear();assert.equal(c.ended,false);});
