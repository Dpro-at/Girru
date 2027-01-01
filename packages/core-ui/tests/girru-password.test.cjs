// ACCOUNT-ONLINE-01: the Girru password sheets (FR2a, NC1 · 3): required, no Skip, one main button, the recovery key shown once.
require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server');
const G=require('../src/PasswordGate.tsx'),client={request:async()=>({status:200,body:{}})};
const html=(C,props)=>renderToStaticMarkup(React.createElement(C,{client,...props}));
test('Protect your account: two password fields, one main button, no Skip or Cancel',()=>{const h=html(G.SetPassword,{onSet:()=>{}});
 assert.match(h,/Protect your account/);assert.equal((h.match(/type="password"/g)||[]).length,2);assert.equal((h.match(/class="primary"/g)||[]).length,1);assert.doesNotMatch(h,/Skip|Cancel|Later/);assert.match(h,/At least 10 characters/);});
test('the recovery key is shown with Copy, Save as a file and I saved it',()=>{const key='ABCD-'.repeat(12)+'ABCD';const h=html(G.RecoveryKeyShown,{recoveryKey:key,onDone:()=>{}});
 assert.ok(h.includes(key));assert.match(h,/>Copy</);assert.match(h,/>Save as a file…</);assert.match(h,/>I saved it</);});
test('Open your work here: the password, and the recovery key as the other way',()=>{const h=html(G.OpenWithPassword,{});
 assert.match(h,/Open your work here/);assert.equal((h.match(/type="password"/g)||[]).length,1);assert.match(h,/Use my recovery key/);assert.doesNotMatch(h,/Skip|Cancel/);});
test('the password never goes anywhere but this computer’s own backend',()=>{const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/PasswordGate.tsx'),'utf8');
 assert.match(src,/'\/api\/computers\/account\/password'/);assert.doesNotMatch(src,/https?:\/\//);assert.doesNotMatch(src,/localStorage|sessionStorage|console\./);});
test('Settings › Account: change the password (current, new twice, a way to the recovery key) and a new recovery key with the password',async()=>{
 const n=()=>{};const h=html(G.ChangePassword,{onClose:n,onForgot:n,onDone:n});
 assert.match(h,/Change the Girru password/);assert.equal((h.match(/type="password"/g)||[]).length,3);assert.equal((h.match(/class="primary"/g)||[]).length,1);assert.match(h,/Forgot it\? Use your recovery key/);assert.match(h,/recovery key keep working/);
 const k=html(G.NewRecoveryKey,{onClose:n,onKey:n});assert.match(k,/New recovery key/);assert.equal((k.match(/type="password"/g)||[]).length,1);assert.match(k,/old one stops working/);
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/PasswordGate.tsx'),'utf8');assert.match(src,/root \+ '\/change', \{ password: current, newPassword: password \}/);assert.match(src,/root \+ '\/recovery-key', \{ password \}/);});
test('a new password shows its strength and whether the two match; Make one for me makes a strong one here and Copy copies it',()=>{
 assert.equal(G.passwordStrength(''),null);assert.equal(G.passwordStrength('short1'),'weak');assert.equal(G.passwordStrength('aaaaaaaaaaaa'),'weak');
 assert.equal(G.passwordStrength('river-lamp-92'),'fair');assert.equal(G.passwordStrength('Correct-Horse-Battery-9'),'strong');
 const made=new Set(Array.from({length:20},()=>G.makePassword()));assert.equal(made.size,20,'never the same');
 for(const p of made){assert.match(p,/^([A-Za-z2-9]{4}-){5}[A-Za-z2-9]{4}$/);assert.doesNotMatch(p,/[O0Il1]/);assert.equal(G.passwordStrength(p),'strong');}
 const h=html(G.SetPassword,{onSet:()=>{}});assert.match(h,/Make one for me/);assert.match(h,/aria-label="Copy"/);assert.match(h,/aria-label="Show"/);
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/PasswordGate.tsx'),'utf8');assert.match(src,/crypto\.getRandomValues/,'made on this computer');const en=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../../locales/en/girru-password.json'),'utf8'));assert.equal(en.match,'They match');assert.equal(en.strengthStrong,'Strong');});
test('Computers page: one row says which password step keeps the computers apart, and nothing for one computer',()=>{
 const d=(id,proven,label=id)=>({id,label,status:'approved',proven}),st=(needed,devices,more={})=>({connected:true,password:{set:needed!=='set',needed},view:{deviceId:'me',deviceStatus:'approved',devices},...more});
 assert.equal(G.passwordStep(null),null);assert.equal(G.passwordStep(st('set',[d('me',true)])),null,'one computer alone needs nothing');
 assert.equal(G.passwordStep(st('set',[d('me',true),d('b',false)])),'choose');assert.equal(G.passwordStep(st('set',[d('me',false),d('b',true)])),'choose-elsewhere');
 assert.equal(G.passwordStep(st('unlock',[d('me',false),d('b',true)])),'enter');assert.equal(G.passwordStep(st(null,[d('me',true),d('b',false)])),'waits');
 assert.equal(G.passwordStep(st(null,[d('me',true),d('b',true)])),null);assert.equal(G.passwordStep(st(null,[d('me',true),d('b',undefined)])),null,'an older service says nothing about it');
 assert.equal(G.passwordStep(st('unlock',[d('me',false),d('b',true)],{connected:false})),null);
 const row=s=>html(G.PasswordRow,{status:s});assert.match(row(st('unlock',[d('me',false),d('b',true)])),/Enter password…/);
 const waits=row(st(null,[d('me',true),d('b',false,'Studio Mac')]));assert.match(waits,/Studio Mac is not connected yet/);assert.doesNotMatch(waits,/<button/);});
