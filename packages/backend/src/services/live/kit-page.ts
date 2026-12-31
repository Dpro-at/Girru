// Inputs are the bundled, digest-checked Studio files only. No filesystem paths from a design.
export interface KitPage {
 scene?:string;
 design?:Record<string,unknown>;
 html:string;
 script:string;
 manifest: {id:string};
 mode:'wide'|'tall';
 lang:'ar'|'en';
}
export const kitDocument = `<!doctype html><link rel="icon" href="data:,"><style>
html,body,iframe{border:0;margin:0;width:100%;height:100%;overflow:hidden;display:block}
body{background:#111827}iframe{visibility:hidden}
</style><iframe sandbox="allow-scripts" title="Program"></iframe><script src="program.js"></script>`;
export const drawBarrier = `// Off-air Chromium sources suspend animation frames, even after decoding.
function afterLayout(){
 return new Promise(resolve=>{
  let frame;
  function finish(){
   cancelAnimationFrame(frame);
   document.removeEventListener('visibilitychange',check);
   resolve();
  }
  function check(){if(document.hidden)finish()}
  if(document.hidden)return finish();
  document.addEventListener('visibilitychange',check);
  frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(finish)});
 });
}`;
export const program = `
${drawBarrier}
let initial;const frame=document.querySelector('iframe');
const post=m=>frame.contentWindow.postMessage({channel:'live.v4',...m},'*');
let last='',busy=false,paint=0,reported=false;
async function update(){
 if(busy)return;
 busy=true;
 try{
  const response=await fetch('state',{signal:AbortSignal.timeout(1500)});
  if(!response.ok)return;
  const raw=await response.text();
  if(raw===last)return;
  const d=JSON.parse(raw);
  post({type:'design',paint:++paint,value:{shape:'Auto',...initial.design,startedAt:d.startedAt,texts:initial.design?.texts||{en:{title:d.title},ar:{title:d.title}},scene:initial.scene||'Live',hidden:['chat','goal']}});
  if(d.privacy){document.body.style.background='#111827';frame.style.visibility=initial.scene==='Privacy'?'visible':'hidden'}
  else{document.body.style.background='transparent';frame.style.visibility='visible'}
  last=raw;
 }catch{}finally{busy=false}
}
addEventListener('message',async e=>{
 if(e.source!==frame.contentWindow||e.data?.channel!=='live.v4')return;
 if(e.data.type==='boot')post(initial=await (await fetch('init')).json());
 if(e.data.type==='painted'&&paint&&e.data.paint===paint&&!reported){
  await afterLayout();
  if(e.data.paint===paint)reported=(await fetch('painted',{headers:{'X-Live-Frame':'drawn'}})).ok;
 }
 if(e.data.type==='ready'){await update();setInterval(update,500)}
});
frame.src='frame.html';`;
