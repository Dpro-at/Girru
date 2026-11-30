require('./load.cjs');
const {test}=require('node:test');const assert=require('node:assert/strict');const React=require('../node_modules/react');const {renderToStaticMarkup}=require('../node_modules/react-dom/server');
const {PublicShell}=require('../src/PublicShell.tsx');const {AuthBoundary}=require('../src/AuthBoundary.tsx');const {SessionClient}=require('../src/session.ts');const {AppSettings}=require('../src/AppSettings.tsx');
test('signed-out window is the Set up Girru window: no sidebar, no private children, no welcome page (SIGNIN-01)',()=>{
 let mounted=0;function Private(){mounted++;return React.createElement('div',null,'PRIVATE_HISTORY_SENTINEL')}
 const html=renderToStaticMarkup(React.createElement(PublicShell,{steps:true},React.createElement('p',null,'card')));
 assert.equal(mounted,0);assert.match(html,/aria-label="Set up Girru"/);assert.match(html,/aria-current="step"[^>]*>Account</);
 // CH11: nothing before sign-in but the one card — no sidebar, Settings, About, status bar or welcome page.
 assert.doesNotMatch(html,/class="sidebar"|Conversations|>Settings<|About Girru|class="statusbar"|Open settings|Welcome to Girru|PRIVATE_HISTORY_SENTINEL/);
 assert.equal((html.match(/<button/g)||[]).length,0);
 assert.doesNotMatch(renderToStaticMarkup(React.createElement(PublicShell,{},'x')),/setup-steps/,'returning sign-in has no setup steps');
});
test('live signed-out boundary renders the start card at once without private network requests',()=>{
 const requests=[];const client=new SessionClient({live:async request=>{requests.push(request);throw Error('No private requests expected')}});client.selectMode('live');
 const html=renderToStaticMarkup(React.createElement(AuthBoundary,{client},React.createElement('div',null,'FIXTURE_PRIVATE_SENTINEL')));
 assert.match(html,/Getting Girru ready/);assert.doesNotMatch(html,/FIXTURE_PRIVATE_SENTINEL|auth-password|Welcome to Girru/);assert.equal(requests.length,0);
});
test('public settings exposes appearance/about and a sign-in gate, never account details or unsupported updater',()=>{
 const html=renderToStaticMarkup(React.createElement(AppSettings,{signedIn:false,preference:'system',onTheme(){},onAccount(){}}));
 assert.match(html,/role="radiogroup" aria-label="Theme"/);assert.match(html,/aria-label="System"[^>]*checked=""|checked=""[^>]*aria-label="System"/);assert.match(html,/Settings sections/);assert.match(html,/>About and updates</);assert.match(html,/Sign in to see your account/);assert.match(html,/>Account<|>Models and replies</);assert.doesNotMatch(html,/>Saved keys<|>Scheduled tasks<|>Permissions<|>Share settings</);assert.doesNotMatch(html,/aria-label="Application information"/);const about=renderToStaticMarkup(React.createElement(AppSettings,{signedIn:false,preference:'system',onTheme(){},onAccount(){},aboutOnly:true}));assert.match(about,/Automatic updates are not available/);assert.doesNotMatch(html,/Google|password_hash|token|Check for Updates|Check now/);
});
