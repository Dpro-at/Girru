'use strict';
// A16/A16c: a real language filter in Settings › Voice, and the GenVR Voice tab opens Settings › Voice for the owner.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const React=require('../node_modules/react');
const {renderToStaticMarkup}=require('../node_modules/react-dom/server');
const {baseLanguage,languageName,LanguageFilter}=require('../src/voice-ui.tsx');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

test('the base language ignores region and script',()=>{
 assert.equal(baseLanguage('ar-EG'),'ar');
 assert.equal(baseLanguage('zh_Hant'),'zh');
 assert.equal(baseLanguage(' EN '),'en');
 assert.equal(baseLanguage(undefined),'');
 assert.equal(languageName('all'),'All languages');
});

test('the filter starts on All languages and is not marked as narrowed',()=>{
 const html=renderToStaticMarkup(React.createElement(LanguageFilter,{voices:[{language:'ar'},{language:'ar-EG'},{language:'en'}],value:'all',onChange:()=>{}}));
 assert.match(html,/All languages/);
 assert.doesNotMatch(html,/data-on/);
 const narrowed=renderToStaticMarkup(React.createElement(LanguageFilter,{voices:[{language:'ar'}],value:'ar',onChange:()=>{}}));
 assert.match(narrowed,/Arabic/);
 assert.match(narrowed,/data-on/);
});

test('Settings › Voice filters every group by the chosen language and offers Show all languages',()=>{
 const src=read('src/VoiceSettings.tsx');
 assert.match(src,/<LanguageFilter voices=\{data\.voices\} value=\{lang\} onChange=\{setLang\}\/>/);
 assert.match(src,/lang==='all'\|\|baseLanguage\(v\.language\)===lang/);
 assert.match(src,/Show all languages/);
});

test('the GenVR Voice tab asks Girru for Settings › Voice, only for the owner',()=>{
 const host=read('scripts/genvr-host.js');
 const at=host.indexOf("options.voiceSettings=()=>send({operation:'open-voice-settings'})");
 assert.ok(at>0,'the host offers voiceSettings');
 assert.ok(host.indexOf('if(!ticket)return options;')<at,'only with the owner ticket');
 const page=read('src/GenVRPage.tsx');
 assert.match(page,/data\.operation==='open-voice-settings'\)\{if\(owner\)onVoiceSettingsRef\.current\?\.\(\)/);
 assert.match(read('src/SignedInShell.tsx'),/onVoiceSettings=\{\(\)=>\{requestNewVoice\(\);openSettings\('voice'\);\}\}/);
 assert.match(read('src/VoiceSettings.tsx'),/if\(newVoiceWanted\)\{newVoiceWanted=false;setSheet\('describe'\);\}/,'Settings › Voice opens New voice when asked');
});

test('choosing a language selects its first voice and scrolls the list to the top',()=>{
 const src=read('src/VoiceSettings.tsx');
 assert.match(src,/listRef\.current\?\.scrollTo\?\.\(\{top:0\}\)/);
 assert.match(src,/setSelected\(v=>first&&!visible\.some\(x=>x\.id===v\)\?first\.id:v\);\},\[lang,tab\]\)/);
});

test('choosing the reply language also shows only voices in that language',()=>{
 assert.match(read('src/VoiceSettings.tsx'),/automatic value=\{data\.language\}[^>]*onChange=\{l=>\{setLang\(l==='auto'\?'all':baseLanguage\(l\)\);/);
});

test('A16d: Settings › Voice shows the voices in three tabs, Mine · Ready · Examples', () => {
 const src=read('src/VoiceSettings.tsx');
 assert.match(src,/const VOICE_TABS=\['mine','ready','examples'\] as const/);
 assert.match(src,/TAB_ICON:Record<VoiceTab,UiIconName>=\{mine:'person',ready:'book',examples:'globe'\}/);
 // Ready = this engine's voices first, then other engines' voices
 assert.match(src,/ready:\[\.\.\.data\.voices\.filter\(v=>v\.authorization==='built-in'&&forEngine\(v\)&&match\(v\)\),\.\.\.data\.voices\.filter\(v=>v\.authorization==='built-in'&&!forEngine\(v\)&&match\(v\)\)\]/);
 assert.match(src,/role="radiogroup"/,'tabs are a radio group');
 assert.match(src,/title=\{`\$\{tabHint\[t\]\} · \$\{lists\[t\]\.length\}`\}/,'the count lives in the tooltip');
 assert.doesNotMatch(src,/\['1','2','3'\]\.includes\(e\.key\)/,'⌘1-9 belong to the footer sections');
 assert.match(src,/e\.key!=='ArrowRight'&&e\.key!=='ArrowLeft'/,'← → move between the tabs');
 assert.match(src,/onClick=\{\(\)=>setTab\(otherTab\)\}/,'an empty tab points to the tab that has matches');
 assert.doesNotMatch(src,/vs-fold/,'no fold-open groups any more');
 assert.match(src,/const setTab=\(t:VoiceTab\)=>\{lastTab=t;setTabState\(t\);\}/,'the last tab is remembered while the app is open');
 assert.doesNotMatch(src,/localStorage/,'no browser storage');
});
