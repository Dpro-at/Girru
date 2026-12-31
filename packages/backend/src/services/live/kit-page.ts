// Inputs are the bundled, digest-checked Studio files only. No filesystem paths from a design.
export interface KitPage {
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
export const program = `
const frame=document.querySelector('iframe');
const post=m=>frame.contentWindow.postMessage({channel:'live.v4',...m},'*');
let last='',busy=false;
async function update(){
 if(busy)return;
 busy=true;
 try{
  const response=await fetch('state',{signal:AbortSignal.timeout(1500)});
  if(!response.ok)return;
  const raw=await response.text();
  if(raw===last)return;
  const d=JSON.parse(raw);
  if(d.privacy){document.body.style.background='#111827';frame.style.visibility='hidden'}
  else{
   post({type:'design',value:{texts:{en:{title:d.title},ar:{title:d.title}},scene:'Live',hidden:['chat','goal'],shape:'Auto'}});
   document.body.style.background='transparent';frame.style.visibility='visible';
  }
  last=raw;
 }catch{}finally{busy=false}
}
addEventListener('message',async e=>{
 if(e.source!==frame.contentWindow||e.data?.channel!=='live.v4')return;
 if(e.data.type==='boot')post(await (await fetch('init')).json());
 if(e.data.type==='ready'){await update();setInterval(update,500)}
});
frame.src='frame.html';`;
