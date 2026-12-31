import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PretendPeer,hiddenBrowser} from './live-peer.mjs';
import {makePages} from '../src/services/live/program.ts';
import {applyScenes} from '../src/services/live/scene-plan.ts';

test('off-air browser inputs load without animation frames and reject bad artwork',{skip:!process.env.LIVE_TEST_KITS,timeout:40000},async t=>{
 const browser=await createRequire(import.meta.url)('playwright-core').chromium.launch({channel:'chrome'});
 // Start the debugging session before creating off-air targets.
 await browser.newPage();
 const peer=new PretendPeer(),book=[],tabs=[],pages=[];
 t.after(async()=>{for(const p of pages)p.close();await browser.close()});
 peer.load=async url=>{
  const tab=await hiddenBrowser(browser,url);
  tabs.push(tab);
  for(let i=0;i<60&&!await tab.evaluate("!!document.querySelector('iframe')");i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(await tab.evaluate("window.framesSeen=0;requestAnimationFrame(()=>framesSeen++);document.visibilityState"),'hidden');
 };
 async function stage(kit,broken=false){
  const set=await makePages({name:'Test',kit,design:{mode:'wide',lang:'en'}},{camera:'lens'},file=>broken&&file.endsWith('.webp')?Buffer.from('bad'):readFileSync(join(process.env.LIVE_TEST_KITS,file)));
  pages.push(...set.values());
  if(broken)for(const page of set.values()){
   const wait=page.waitForLoad;
   page.waitForLoad=()=>wait(1400);
  }
  await applyScenes(peer,book,set,{camera:'lens'});
 }
 await stage('voxel');
 peer.current=book.find(e=>e.kind==='Live').sceneUuid;
 await stage('podcast');
 const live=peer.current;
 await assert.rejects(stage('coffee',true),/look_not_loading/);
 assert.equal(peer.current,live);
 assert.equal(peer.scenes.length,6);
 assert.equal(tabs.length,18);
 for(const tab of tabs)assert.equal(await tab.evaluate('framesSeen'),0);
});
