require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const {allowedFooter,footerPrefs,footerResponse,footerChangeOk,DEFAULT_FOOTER}=require('../src/footer-contract.js');
const {allowed}=require('../scripts/application-server.cjs'),{allowedRequest}=require('../src/session.ts');
test('footer route: only known sections pass, Settings can never be hidden',()=>{
 for(const gate of [allowedFooter.bind(null),(m,p,b)=>allowedRequest(m,p,b),(m,p,b)=>allowed(m,p,b)]){
  assert.ok(gate('GET','/api/me/footer',undefined));assert.ok(gate('PUT','/api/me/footer',{hidden:['board']}));
  for(const bad of [{hidden:['settings']},{order:['chat','chat']},{},{iconsOnly:1},{other:true}])assert.equal(!!gate('PUT','/api/me/footer',bad),false,JSON.stringify(bad));
 }
 assert.deepEqual(footerPrefs({order:['apps','nope']}).order.slice(0,3),['store','marketing','computers'],'SA6: an older Apps place becomes the Store; Computers follows the Store');assert.ok(!footerPrefs({order:['apps','store']}).order.includes('apps'));assert.equal(footerPrefs({order:['apps','store']}).order.filter(x=>x==='store').length,1);assert.equal(!!allowedFooter('PUT','/api/me/footer',{order:['apps']}),false,'Apps is no footer section any more');
 for(const saved of [null,{order:['store','chat']},{order:['chat','orbit','store']}]){const {order,hidden}=footerPrefs(saved);assert.equal(order[order.indexOf('orbit')-1],'inbox','Inbox comes in beside Orbit');assert.ok(!hidden.includes('inbox'));}
 assert.deepEqual(footerPrefs(null).hidden,DEFAULT_FOOTER.hidden);
 assert.equal(!!allowedFooter('PUT','/api/me/footer',{hidden:['mcp']}),false);assert.ok(!DEFAULT_FOOTER.hidden.includes('library'));
 // An older saved footer: Library comes in after Agents, shown; MCP connections (now in Settings) drop out.
 const older=footerPrefs({order:['board','chat','agents','mcp'],hidden:['mcp']});assert.deepEqual(older.order.slice(0,5),['board','runs','chat','agents','library']);assert.ok(DEFAULT_FOOTER.hidden.includes('runs'),'FOOTER-FULL-01: Runs lives in Board and ⋯ More');assert.deepEqual(older.hidden,['runs','reports','vault','approvals','computers','marketing','trading','security'],'an older footer moves the moved sections into ⋯ More once');
 assert.deepEqual(footerPrefs({hidden:[],layout:2}).hidden,[],'a footer saved in the new layout keeps every pinned section');assert.equal(footerChangeOk({layout:1}),false);
 assert.deepEqual(Object.keys(footerResponse(200,{footer:{hidden:[]},secret:'x'})),['footer']);
});
test('FOOTER-FULL-01: the usual footer shows six sections, Approvals while something waits, the current one and Settings',()=>{const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),{ShellFooter}=require('../src/ShellFooter.tsx'),{FooterController}=require('../src/footer-prefs.ts');
 const c=new FooterController({request:async()=>({status:200,body:{footer:footerPrefs(null)}})}),e=(current=false,badge)=>({available:true,current,run(){},badge});
 const entries={chat:e(),agents:e(),library:e(),board:e(),runs:e(),reports:e(),memory:e(),vault:e(),approvals:e(false,'3'),store:e(),inbox:e(),orbit:e(),computers:e(false),marketing:e(),trading:e(),'content-planner':{available:false,current:false,run(){}},security:e(),genvr:e(),terminal:e(),code:e(),browser:{available:false,current:false,run(){}},skills:e(true),personalities:e(),specialties:e()};
 const html=renderToStaticMarkup(React.createElement(ShellFooter,{controller:c,entries,status:null,settingsCurrent:false,onSettings(){},onCustomize(){}}));
 for(const s of ['Chat','Agents','Library','Board','Memory','Approvals','App Store','Skills','Settings'])assert.match(html,new RegExp('>'+s+'<'));
 for(const s of ['Runs','Reports','Vault','Computers','Security','Apps','GenVR','Terminal','Personalities','MCP connections'])assert.doesNotMatch(html,new RegExp('>'+s+'<'));
 assert.match(html,/aria-label="More"/);
});
test('a hidden place lights its section instead of joining the footer',()=>{const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),{ShellFooter}=require('../src/ShellFooter.tsx'),{FooterController}=require('../src/footer-prefs.ts');
 const c=new FooterController({request:async()=>({status:200,body:{footer:footerPrefs(null)}})}),e=(current=false,parent)=>({available:true,current,run(){},parent});
 const entries={chat:e(),agents:e(),library:e(),board:e(),runs:e(),reports:e(),memory:e(),vault:e(),approvals:e(),store:e(),inbox:e(),orbit:e(),computers:e(false),marketing:e(false,'store'),trading:e(false,'store'),'content-planner':e(false,'store'),security:e(false,'store'),genvr:e(false,'store'),terminal:e(false,'store'),code:e(false,'store'),browser:{available:false,current:false,run(){}},skills:e(false,'library'),personalities:e(true,'library'),specialties:e(false,'library')};
 const html=renderToStaticMarkup(React.createElement(ShellFooter,{controller:c,entries,status:null,settingsCurrent:false,onSettings(){},onCustomize(){}}));
 assert.doesNotMatch(html,/>Personalities</);assert.match(html,/aria-current="page"[^>]*>(?:<svg[\s\S]*?<\/svg>)?<span>Library</);assert.doesNotMatch(html,/aria-current="page"[^>]*>(?:<svg[\s\S]*?<\/svg>)?<span>Agents</);
});
test('hiding a section never shifts the others’ ⌘ numbers (board SH3)',async()=>{const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),{ShellFooter}=require('../src/ShellFooter.tsx'),{FooterController}=require('../src/footer-prefs.ts');
 const c=new FooterController({request:async()=>({status:200,body:{footer:footerPrefs({hidden:[...DEFAULT_FOOTER.hidden,'board']})}})});await c.load();
 const e=()=>({available:true,current:false,run(){}}),entries=Object.fromEntries(DEFAULT_FOOTER.order.map(id=>[id,e()]));
 const html=renderToStaticMarkup(React.createElement(ShellFooter,{controller:c,entries,status:null,settingsCurrent:false,onSettings(){},onCustomize(){}}));
 assert.doesNotMatch(html,/>Board</);assert.match(html,new RegExp(`title="Memory \\(⌘${DEFAULT_FOOTER.order.indexOf('memory')+1}\\)"[^>]*>(?:<svg[\\s\\S]*?</svg>)?<span>Memory<`));
});

test('Marketing footer choice persists and an old order gets it after Store without changing hidden choices',()=>{const value=footerPrefs({order:['chat','store','computers'],hidden:['terminal']});assert.equal(value.order[value.order.indexOf('store')+1],'marketing');assert.ok(value.hidden.includes('marketing'),'FOOTER-FULL-01: Marketing lives in App Store › My apps and ⋯ More');assert.ok(!value.hidden.includes('chat'));assert.ok(footerChangeOk({hidden:['marketing']}));});

// FOOTER-FULL-01 (boards F2–F5): ⋯ More lists the moved sections with where they live now, Pin to the footer and ⌘K;
// a narrow footer folds its last sections into ⋯ (+N, listed first); the status light opens Status with the rows
// and turns amber when a row needs the owner.
test('FOOTER-FULL-01: More menu, folding into More, and the status light', async t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<!doctype html><html><body><div class="app-shell"></div></body></html>', { url: 'http://localhost/' });
  const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), RO: globalThis.ResizeObserver, MO: globalThis.MutationObserver };
  let width = 2000;
  class RO { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, ResizeObserver: RO, MutationObserver: dom.window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.ResizeObserver = RO;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  // The footer group is as wide as `width`; each section button takes 100px.
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.classList?.contains('statusbar-group') ? width : 0; } });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return this.classList?.contains('statusbar-group') ? this.querySelectorAll('[data-notice-place]').length * 100 : 0; } });
  const React = require('../node_modules/react');
  const { createRoot } = require('../node_modules/react-dom/client');
  const { ShellFooter } = require('../src/ShellFooter.tsx'), { FooterController } = require('../src/footer-prefs.ts'), { FooterStatusLight } = require('../src/FooterStatusLight.tsx');
  const c = new FooterController({ request: async () => ({ status: 200, body: { footer: footerPrefs(null) } }) });
  const runs = []; const e = (id, current = false, badge) => ({ available: true, current, run() { runs.push(id); }, badge });
  const entries = Object.fromEntries(['chat', 'agents', 'library', 'board', 'runs', 'reports', 'memory', 'vault', 'approvals', 'store', 'content-planner', 'inbox', 'orbit', 'computers', 'marketing', 'trading', 'security', 'genvr', 'terminal', 'code', 'browser', 'skills', 'personalities', 'specialties'].map(id => [id, e(id, id === 'chat')]));
  entries.marketing = { ...entries.marketing, available: false };
  let myApps = 0;
  let commands = 0;
  const host = document.querySelector('.app-shell'), root = createRoot(host);
  t.after(async () => { await React.act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, { window: saved.window, document: saved.document, HTMLElement: saved.HTMLElement, ResizeObserver: saved.RO, MutationObserver: saved.MO }); if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); });
  const light = React.createElement(FooterStatusLight, { connected: React.createElement('span', { className: 'status-item' }, 'Connected') }, React.createElement('button', { type: 'button', className: 'status-item', title: '3 computers need you' }, '3 computers', React.createElement('span', { className: 'dk-badge-pill' }, '1')));
  const render = () => React.act(async () => { root.render(React.createElement(ShellFooter, { controller: c, entries, status: null, light, settingsCurrent: false, onSettings() {}, onCustomize() {}, onCommands() { commands++; }, onMyApps() { myApps++; } })); });
  await render();
  const labels = () => [...host.querySelectorAll('[data-notice-place]')].map(b => b.getAttribute('aria-label'));
  assert.deepEqual(labels(), ['Chat', 'Agents', 'Library', 'Board', 'Memory', 'App Store', 'Content Planner', 'Inbox', 'Orbit'], 'an added Content Planner is in the footer with its full name');
  const more = host.querySelector('.footer-more');
  await React.act(async () => { more.click(); });
  const menu = () => [...host.querySelectorAll('.dk-menu[role="menu"] button')].map(b => b.textContent);
  assert.deepEqual(menu(), ['RunsIn Board', 'ReportsIn Board', 'VaultSettings › Security', 'Approvals⌘9', 'ComputersIn Settings', 'TradingApp Store › My apps', 'SecuritySettings › Security', 'GenVR', 'Terminal', 'Code', 'Browser', 'Skills', 'Personalities', 'Specialties', 'App Store › My apps', 'Pin to the footer…', 'All sections in Commands⌘K'], 'Marketing is left out while it is not installed');
  await React.act(async () => { [...host.querySelectorAll('.dk-menu[role="menu"] button')][0].click(); });
  assert.deepEqual(runs, ['runs']);
  await React.act(async () => { more.click(); });
  await React.act(async () => { [...host.querySelectorAll('.dk-menu[role="menu"] button')].at(-1).click(); });
  assert.equal(commands, 1, '⌘K line opens Commands');
  await React.act(async () => { more.click(); });
  await React.act(async () => { [...host.querySelectorAll('.dk-menu[role="menu"] button')].find(b => b.textContent === 'Pin to the footer…').click(); });
  await React.act(async () => {});
  assert.ok(menu().includes('Icons only') && menu().some(l => l.startsWith('Runs')), 'Pin to the footer opens the same choices as right-click');
  await React.act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  // Narrow: 420px fits four sections; the last ones fold into More (Chat, the current one, stays).
  width = 420; await React.act(async () => { dom.window.dispatchEvent(new dom.window.Event('resize')); });
  for (let i = 0; i < 5; i++) await React.act(async () => { dom.window.dispatchEvent(new dom.window.Event('resize')); });
  assert.deepEqual(labels(), ['Chat', 'Agents', 'Library', 'Board']);
  assert.equal(more.getAttribute('aria-label'), 'More (5 sections folded here)');
  assert.match(more.textContent, /\+5/);
  await React.act(async () => { more.click(); });
  assert.deepEqual(menu().slice(0, 5), ['Memory⌘7', 'App Store', 'Content Planner', 'Inbox', 'Orbit'], 'folded sections come first');
  await React.act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  // Status light: amber while a row needs the owner; opens Status with every row.
  const button = host.querySelector('.footer-light');
  assert.equal(button.dataset.tone, 'needs');
  assert.equal(button.getAttribute('title'), '3 computers need you');
  assert.equal(host.querySelector('.footer-light-panel').hidden, true);
  await React.act(async () => { button.click(); });
  assert.equal(host.querySelector('.footer-light-panel').hidden, false);
  assert.deepEqual([...host.querySelectorAll('.footer-light-panel > *')].map(x => x.textContent), ['Status', 'Connected', '3 computers1']);
});
