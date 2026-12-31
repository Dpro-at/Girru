/**
 * Life in a painted room of a live wallpaper (GenVR's place_picture as "room"). The picture stays as it was painted; what
 * lives in it is added here: the hour and the weather behind its window, ropes to the places the owner chose, small homes,
 * people who walk, climb, sit and work there, and paper balls that one of them brings to the basket.
 *
 * Room metres: a to the right, h up from the floor, b towards the viewer, the middle of the floor at 0.
 */
const WIDE=5.2,HIGH=2.9,DEEP=3.8,EYE=4.4,TALL=WIDE*9/16;
/** How large the people are, against a person; the height of the seat in their sitting pose. */
const SMALL=.3,SEAT=.45,BODY=1.7;
const near=(a,b,t)=>a+(b-a)*t,turn=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),some=list=>list[Math.floor(Math.random()*list.length)],between=(a,b)=>a+Math.random()*(b-a);
const far3=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]),mid3=(p,q,t)=>[near(p[0],q[0],t),near(p[1],q[1],t),near(p[2],q[2],t)];

/** The place in the room that a point of the picture shows, `depth` metres behind the open side. */
export function pointInRoom([u,v],depth){
 const side=Math.abs(u-.5)*WIDE;if(side>1e-6)depth=Math.min(depth,((WIDE/2-.06)/side-1)*EYE);
 depth=clamp(depth,0,DEEP-.04);const far=(EYE+depth)/EYE;
 return [(u-.5)*WIDE*far,clamp(HIGH/2-(v-.5)*TALL*far,0,HIGH-.1),DEEP/2-depth];
}
/** Free floor all the way: inside the walls, a hand's width beside every drawing that stands there. */
export function freeFloor(things,x1,z1,x2,z2){
 for(let i=0;i<=12;i++){
  const a=near(x1,x2,i/12),b=near(z1,z2,i/12);if(Math.abs(a)>WIDE/2-.45||b<-DEEP/2+.35||b>DEEP/2-.15)return false;
  for(const t of things)if(Math.abs(a-t.a)<t.w+.08&&Math.abs(b-t.b)<.16)return false;
 }
 return true;
}
/** A way over the free floor, straight or around one corner; null when there is none. */
export function wayOver(things,from,to){
 if(freeFloor(things,...from,...to))return [to];
 let best=null,length=Infinity;
 for(let i=0;i<160;i++){const p=[between(-WIDE/2+.45,WIDE/2-.45),between(-DEEP/2+.35,DEEP/2-.15)],l=Math.hypot(p[0]-from[0],p[1]-from[1])+Math.hypot(p[0]-to[0],p[1]-to[1]);if(l<length&&freeFloor(things,...from,...p)&&freeFloor(things,...p,...to)){best=p;length=l;}}
 return best&&[best,to];
}
/** The picture behind the window for an hour; a missing one is replaced by the nearest that was painted. */
export function viewFor(views,time){
 const order={day:['day','sunset','night'],sunset:['sunset','day','night'],night:['night','sunset','day']}[time];
 return (order??[]).map(hour=>views.find(v=>v.hour===hour)).find(Boolean)??views[0]??null;
}
const hourOf=name=>/\bday\b/i.test(name)?'day':/\b(sunset|evening|dusk)\b/i.test(name)?'sunset':/\bnight\b/i.test(name)?'night':null;

/** Weather as drawings, like in an animated film: whole pictures of rain or snow that follow each other without a seam. */
const FALLS={rain:{columns:4,rows:2,fps:14,width:1024},storm:{columns:4,rows:2,fps:18,width:1024},snow:{columns:8,rows:4,fps:9,width:512},fog:{columns:4,rows:7,fps:4,width:640}};
const TINT={day:'#eef5fb',sunset:'#ecd2c8',night:'#8fb0d6'},MIST={day:'#e2e9ee',sunset:'#d3b0ab',night:'#52648a'};
/** The painted picture inside a picture item (its model holds it as the last block); of a moving one its first drawing. */
async function paintingOf(asset){
 const data=Uint8Array.from(atob(asset.files[0].data),c=>c.charCodeAt(0)),length=new DataView(data.buffer).getUint32(12,true),json=JSON.parse(new TextDecoder().decode(data.subarray(20,20+length))),at=json.bufferViews[json.images[0].bufferView];
 const image=await createImageBitmap(new Blob([data.subarray(28+length+(at.byteOffset??0),28+length+(at.byteOffset??0)+at.byteLength)],{type:json.images[0].mimeType})),grid=/"columns":(\d+),"rows":(\d+)/.exec(JSON.stringify(json));
 return {image,width:image.width/(+grid?.[1]||1),height:image.height/(+grid?.[2]||1)};
}
async function sheetOf(kind,hour,view){
 const f=FALLS[kind],w=f.width,h=Math.round(w*9/16),frames=f.columns*f.rows,canvas=document.createElement('canvas');canvas.width=w*f.columns;canvas.height=h*f.rows;const g=canvas.getContext('2d');
 let seed=7;const next=()=>(seed=(seed*16807)%2147483647)/2147483647,drops=Array.from({length:kind==='fog'?0:kind==='snow'?90:kind==='storm'?110:70},()=>({x:next(),y:next(),s:next()}));
 for(let n=0;n<frames;n++){
  g.save();g.beginPath();g.rect((n%f.columns)*w,Math.floor(n/f.columns)*h,w,h);g.clip();g.translate((n%f.columns)*w,Math.floor(n/f.columns)*h);g.strokeStyle=g.fillStyle=TINT[hour];const t=n/frames;
  if(kind==='fog'){
   // Pictures are cut hard and cannot be half clear, so the mist is painted onto a copy of the view itself.
   g.drawImage(view.image,0,0,view.width,view.height,0,0,w,h);const q=t*Math.PI*2,mist=(x,y,rx,ry,a)=>{g.save();g.translate(x,y);g.scale(rx,ry);const f=g.createRadialGradient(0,0,0,0,0,1);f.addColorStop(0,MIST[hour]+a);f.addColorStop(1,MIST[hour]+'00');g.fillStyle=f;g.fillRect(-1,-1,2,2);g.restore();};
   const f=g.createLinearGradient(0,0,0,h);f.addColorStop(0,MIST[hour]+'55');f.addColorStop(.45,MIST[hour]+'99');f.addColorStop(1,MIST[hour]+'d8');g.fillStyle=f;g.fillRect(0,0,w,h);
   for(let n=0;n<7;n++)mist(w*(n+.2)/6.4+Math.sin(q+n*2.1)*w*.06,h*(.34+(n*37%50)/100)+Math.cos(q+n)*h*.03,w*.3,h*.2,'80');
  }
  for(const d of drops){
   if(kind==='snow'){const y=((d.y+t)%1)*(h+20)-10,x=d.x*w+Math.sin((t+d.s)*Math.PI*2)*7;g.beginPath();g.arc(x,y,2.2+d.s*2.2,0,7);g.fill();}
   else{const long=30+d.s*34,lean=kind==='storm'?.42:.14,y=((d.y+t)%1)*(h+long*2)-long;for(const x of [d.x*w,d.x*w-w,d.x*w+w]){const at=x-(y-h/2)*lean;g.lineWidth=2.6+d.s*1.4;g.beginPath();g.moveTo(at,y);g.lineTo(at-long*lean,y+long);g.stroke();}}
  }
  g.restore();
 }
 const url=kind==='fog'?canvas.toDataURL('image/webp',.82):canvas.toDataURL('image/png');return {picture:url.slice(url.indexOf(',')+1),drawings:{columns:f.columns,rows:f.rows,fps:f.fps,rest:Array.from({length:frames},(_,i)=>i),plays:[]}};
}

/**
 * `room` is the painted room as the host found it (scale, yaw, floor, local, out, things). `plan` is GenVR's own planPicture.
 */
export function livingRoom({run,world,room,plan,assets,calm}){
 const {scale,yaw,floor,out,things}=room,cos=Math.cos(yaw/2),sin=Math.sin(yaw/2),places=[],papers=[],walkers=[];
 const spot=([a,h,b])=>{const [x,z]=out(a,b);return [x,floor+h*scale,z];};
 const put=(instanceId,shape,at,size,color,more={})=>run.applyCommand({type:'place_item',params:{instanceId,itemId:'genvr.core.part.'+shape,position:spot(at),rotation:more.rotation??[0,sin,0,cos],scale:size.map(n=>n*scale),itemParams:{color,...(more.glow?{material:'neon'}:{})},locked:true,anchored:true,floats:true}});
 const take=instanceId=>run.applyCommand({type:'remove_item',params:{instanceId}});

 // The hour and the weather behind the window.
 const instances=world.world.instances??[],views=instances.filter(i=>i.itemId?.startsWith('local.picture.')&&!i.itemId.startsWith('local.picture.room.')&&room.local(i.transform.position[0],i.transform.position[2])[1]<-DEEP/2-.3).sort((p,q)=>room.local(q.transform.position[0],q.transform.position[2])[1]-room.local(p.transform.position[0],p.transform.position[2])[1]).map(item=>({item,hour:hourOf(item.name??'')}));
 let shown=null,falling='',turnOf=0,strike=6,struck=-9,clock=0;
 for(const v of views.slice(1))take(v.item.instanceId);shown=views[0]??null;
 const again=({item})=>run.applyCommand({type:'place_item',params:{instanceId:item.instanceId,itemId:item.itemId,name:item.name,position:item.transform.position,rotation:item.transform.rotation,scale:item.transform.scale,floats:true}});
 async function outside(time,weather){
  const view=time?viewFor(views,time):views[0]??null;if(view&&view!==shown){again(view);if(shown)take(shown.item.instanceId);shown=view;}
  const kind=view&&FALLS[weather]?weather:'',hour=view?.hour??time??'night',key=kind&&kind+hour;if(key===falling)return;falling=key;const mine=++turnOf;take('girru-weather');if(!kind)return;
  try{
   const sheet=await sheetOf(kind,hour,kind==='fog'?await paintingOf(assets.get(view.item.itemId)):null);if(mine!==turnOf)return;
   const made=await plan({name:'Weather',as:'piece',width:1,...sheet},{world:{...world.world,instances:[]},assets:[],heightAt:()=>0,roofedFloors:()=>[]});if(mine!==turnOf)return;
   // Just behind the back wall, exactly before the view: seen from the painter's place it covers the same part.
   assets.set(made.asset.id,made.asset);const p=view.item.transform.position,q=view.item.transform.scale,eye=spot([0,HIGH/2,DEEP/2+EYE]),b=room.local(p[0],p[2])[1],k=(EYE+DEEP+.12)/(DEEP/2+EYE-b);
   run.applyCommand({type:'place_item',params:{instanceId:'girru-weather',itemId:made.asset.id,position:eye.map((n,i)=>n+(p[i]-n)*k),rotation:view.item.transform.rotation,scale:[q[0]*k,q[1]*k,1],locked:true,floats:true}});
  }catch(e){console.warn('The weather was not drawn.',e);}
 }
 /** Lightning, far away: a soft double light every 9 to 24 seconds, never a hard flicker. */
 function flash(dt){
  clock+=dt;if(!falling.startsWith('storm')||calm)return 0;if((strike-=dt)<0){struck=clock;strike=between(9,24);}
  const a=clock-struck;return a>=0&&a<1.6?Math.min(1,a/.09)*Math.exp(-a*3.2)*.16+.07*Math.exp(-(((a-.55)/.14)**2)):0;
 }

 // Places: each has room for one.
 let size=SMALL;for(const p of world.places??[])if(p.kind==='home'&&p.high){const [,,b]=pointInRoom(p.at,p.depth);size=Math.min(size,p.high*TALL*((DEEP/2+EYE-b)/EYE)*.94/BODY);}
 size=Math.max(.16,size);const unit=size/SMALL;let bin=null,hand=null;
 /** The free floor nearest to a place, where its rope ends. */
 function footOf([a,,b]){
  let best=null,d=Infinity;for(let x=-WIDE/2+.5;x<=WIDE/2-.5;x+=.1)for(let z=-DEEP/2+.4;z<=DEEP/2-.25;z+=.1){const l=Math.hypot(x-a,z-b);if(l<d&&freeFloor(things,x,z,x,z)){d=l;best=[x,0,z];}}
  return best;
 }
 function rope(id,top,foot){
  const p=spot(top),q=spot(foot),l=far3(p,q),d=[0,1,2].map(i=>(p[i]-q[i])/l),n=Math.hypot(d[2],d[0],1+d[1]),rotation=[d[2]/n,0,-d[0]/n,(1+d[1])/n];
  put(id,'cylinder',foot,[.022,l/scale,.022],'#b9824a',{rotation});for(let i=1,m=Math.floor(l/scale/.17);i<=m;i++){const at=mid3(foot,top,i/(m+.4));put(`${id}-${i}`,'ball',[at[0],at[1]-.02,at[2]],[.042,.042,.042],'#946237');}
 }
 function home(id,[a,h,b],color){
  const u=unit;put(id+'-rug','box',[a,h,b],[.42*u,.008,.24*u],color);put(id+'-stool','cylinder',[a-.05*u,h,b],[.1*u,SEAT*size-.012,.1*u],'#a8713f');
  put(id+'-desk','box',[a+.12*u,h+.2*u,b],[.13*u,.014,.22*u],'#9c6a3c');for(const z of [-.09,.09])put(`${id}-leg${z}`,'box',[a+.15*u,h,b+z*u],[.016,.2*u,.016],'#7d5230');
  put(id+'-screen','box',[a+.15*u,h+.214*u,b],[.01,.09*u,.14*u],'#ffe3a6',{glow:true});put(id+'-lamp','ball',[a-.18*u,h+.008,b-.07*u],[.06*u,.06*u,.06*u],'#ffc765',{glow:true});
 }
 (world.places??[]).forEach((p,i)=>{
  const at=pointInRoom(p.at,p.depth),id='girru-place-'+i;
  if(p.kind==='throw'){hand=at;return;}
  if(p.kind==='bin'){const foot=freeFloor(things,at[0],at[2],at[0],at[2])?at:footOf(at)??at;bin=[foot[0],0,foot[2]];put(id,'cylinder',bin,[.24,.26,.24],'#a86f3a');put(id+'-rim','cylinder',[bin[0],.255,bin[2]],[.26,.018,.26],'#d39a59');put(id+'-in','cylinder',[bin[0],.268,bin[2]],[.215,.008,.215],'#4a2c17');return;}
  const foot=footOf(at);if(!foot)return;const high=at[1]>.3,place={id,kind:p.kind,at,foot,high,owner:null,top:[at[0],at[1],Math.min(at[2]+(p.kind==='home'?.16*unit:.05),DEEP/2-.2)]};
  if(high)rope(id+'-rope',[place.top[0]+(p.kind==='home'?-.2*unit:.12),at[1]+.05,place.top[2]],foot);if(p.kind==='home')home(id,at,['#a5483f','#3f7d86','#c08a35','#6d5a94'][i%4]);places.push(place);
 });
 if(bin)things.push({a:bin[0],b:bin[2],w:.1});

 // Paper: the drawn person throws it, a small one brings it to the basket.
 let count=0;
 function thrown(){
  if(!hand||!bin||papers.length>=8||calm)return;let to=null;for(let i=0;i<40&&!to;i++){const p=[between(-1.9,1.9),between(-1,1.4)];if(freeFloor(things,...p,...p))to=[p[0],0,p[1]];}if(!to)return;
  const paper={id:'girru-paper-'+count++,at:[...hand],from:[...hand],to,t:0,time:1.05,up:.35,is:'air',owner:null};put(paper.id,'ball',paper.at,[.062,.052,.058],'#f5e9cc');papers.push(paper);
 }
 const drop=paper=>{take(paper.id);papers.splice(papers.indexOf(paper),1);};
 function fly(dt){
  for(const p of [...papers]){
   if(p.is==='air'){p.t+=dt/p.time;const t=Math.min(1,p.t);p.at=mid3(p.from,p.to,t);p.at[1]+=Math.sin(t*Math.PI)*p.up;if(t>=1){if(p.in){drop(p);continue;}if(p.up>.06){p.from=p.to;const x=p.to[0]+between(-.12,.12),z=p.to[2]+between(-.12,.12);if(freeFloor(things,x,z,x,z))p.to=[x,0,z];p.up*=.3;p.t=0;p.time=.32;}else{p.is='floor';p.lies=0;}}}
   else if(p.is==='floor'){p.lies+=dt;continue;}
   run.applyCommand({type:'transform_item',params:{instanceId:p.id,position:spot(p.at)}});
  }
 }
 globalThis.addEventListener?.('genvr-release',thrown);

 // People.
 const show=(w,clip)=>{const [x,y,z]=spot(w.at);w.x=x;w.y=y;w.z=z;run.upsertRemotePlayer(w.id,{name:'',x,y,z,yaw:yaw+w.face,clip,look:w.look,size:w.size});};
 const facing=(w,to,dt)=>{w.face=turn(w.face,Math.atan2(to[0]-w.at[0],to[1]-w.at[2]),Math.min(1,dt*7));};
 const lean=place=>(place.at[0]>0?-1:1)*1.9;
 function seat(w,place,dt=1){
  const [a,h,b]=place.at,s=SEAT*size;w.do??=place.kind==='home'?'work':place.kind;
  if(w.do==='sit'){w.at=[a,h-s,b+.02];w.face=turn(w.face,a>0?-.25:.25,Math.min(1,dt*5));return 'Sit';}
  if(w.do==='look'){w.at=[a,h,b];w.face=turn(w.face,Math.PI-.5,Math.min(1,dt*5));return 'Idle';}
  if(w.do==='work'){w.at=[a-.05*unit,h,b];w.face=turn(w.face,Math.PI/2-.25,Math.min(1,dt*5));return 'Type';}
  w.at=place.kind==='home'?[a-.08*unit,h+.008,b+.06*unit]:[a,h,b];w.face=turn(w.face,.3,Math.min(1,dt*5));return 'SitGround';
 }
 const go=(w,to)=>{const way=wayOver(things,[w.at[0],w.at[2]],to);if(way)w.way=way;return !!way;};
 function choose(w){
  const loose=bin&&papers.find(p=>p.is==='floor'&&!p.owner&&p.lies>(papers.length>2?2:14));
  if(loose&&go(w,[loose.at[0],loose.at[2]])){loose.owner=w;w.job={paper:loose,step:'to'};return true;}
  const away=walkers.filter(v=>v.job?.place).length,free=places.filter(p=>!p.owner&&p!==w.last);if(!free.length||away>=Math.max(1,Math.ceil(walkers.length*.7)))return false;
  const place=some(free);if(!go(w,[place.foot[0],place.foot[2]]))return false;place.owner=w;w.last=place;w.job={place,step:'to'};return true;
 }
 function act(w,dt){
  if(w.way?.length){
   const to=w.way[0],dx=to[0]-w.at[0],dz=to[1]-w.at[2],d=Math.hypot(dx,dz),step=1.25*size*dt;facing(w,to,dt);
   if(d<=step){w.at=[to[0],0,to[1]];w.way.shift();}else{w.at=[w.at[0]+dx/d*step,0,w.at[2]+dz/d*step];}
   return show(w,'Walk');
  }
  const job=w.job;
  if(job?.place){
   const p=job.place,rope=[p.top[0]+(p.kind==='home'?-.2*unit:.12),p.at[1],p.top[2]],long=far3(rope,p.foot);
   if(job.step==='to'){job.step=p.high?'up':'on';job.t=0;}
   if(job.step==='up'||job.step==='down'){
    job.t+=dt*.2*unit/long;const k=clamp(job.step==='up'?job.t:1-job.t,0,1),at=mid3(p.foot,rope,k),f=lean(p);w.face=turn(w.face,f,Math.min(1,dt*8));const o=.3*size*Math.min(1,k*long/.25);w.at=[at[0]-Math.sin(f)*o,at[1],at[2]-Math.cos(f)*o];
    if(job.t>=1){job.step=job.step==='up'?'on':'end';job.t=0;job.from=[...w.at];}return show(w,'Climb');
   }
   if(job.step==='on'||job.step==='off'){
    job.from??=[...w.at];job.t+=dt/.7;const k=clamp(job.t,0,1);if(job.step==='on'){seat(w,p,0);const goal=w.at;w.at=mid3(job.from,goal,k);}else {const f=lean(p);w.at=mid3(job.from,p.high?[rope[0]-Math.sin(f)*.3*size,rope[1],rope[2]-Math.cos(f)*.3*size]:p.foot,k);}
    if(k>=1){if(job.step==='on'){job.step='stay';job.left=p.kind==='home'?between(60,150):between(30,80);job.change=between(20,45);}else{job.step=p.high?'down':'end';job.t=0;}}return show(w,'Walk');
   }
   if(job.step==='stay'){
    const was=w.at,clip=seat(w,p,dt);w.at=mid3(was,w.at,Math.min(1,dt*5));job.left-=dt;if(p.kind==='home'&&(job.change-=dt)<0){w.do=w.do==='work'?'rest':'work';job.change=w.do==='work'?between(25,60):between(10,20);}
    if(job.left<0){job.step='off';job.t=0;job.from=[...w.at];}return show(w,clip);
   }
   w.at=[...p.foot];w.do=undefined;p.owner=null;w.job=null;w.wait=between(1,4);return show(w,'Idle');
  }
  if(job?.paper){
   const paper=job.paper;job.t=(job.t??0)+dt;
   if(job.step==='to'){job.step='pick';job.t=0;}
   if(job.step==='pick'){if(job.t>.7){const side=[[.24,0],[-.24,0],[0,.26],[0,-.26]].map(([a,b])=>[bin[0]+a,bin[2]+b]).find(p=>go(w,p));if(!side){paper.owner=null;paper.lies=0;w.job=null;w.wait=2;}else{paper.is='held';job.step='carry';job.t=0;}}return show(w,'SitGround');}
   if(job.step==='carry'){facing(w,[bin[0],bin[2]],dt);if(job.t>.4){paper.is='air';paper.from=[...paper.at];paper.to=[bin[0],.27,bin[2]];paper.in=true;paper.t=0;paper.time=.55;paper.up=.16;job.step='done';job.t=0;}return show(w,'Idle');}
   if(job.t>.9){w.job=null;w.wait=between(2,6);}return show(w,'Idle');
  }
  w.wait-=dt;if(w.wait<=0&&!choose(w)){
   w.wait=between(3,10);for(let i=0;i<8;i++){const a=Math.random()*Math.PI*2,r=between(.4,2),p=[w.at[0]+Math.sin(a)*r,w.at[2]+Math.cos(a)*r];if(freeFloor(things,w.at[0],w.at[2],...p)&&!walkers.some(v=>v!==w&&!v.job&&Math.hypot(v.at[0]-p[0],v.at[2]-p[1])<.35*unit)){w.way=[p];break;}}
  }
  show(w,'Idle');
 }
 function people(list,me){
  for(const w of walkers)run.removeRemotePlayer(w.id);walkers.length=0;for(const p of places)p.owner=null;for(const p of papers)p.owner=null;
  const homes=places.filter(p=>p.kind==='home'),seats=places.filter(p=>p.kind!=='home');
  const add=(id,look,i)=>{
   let at=[0,0,1];for(let k=0;k<80;k++){const a=between(-1.4,1.4),b=between(-1.5,1.6);if(freeFloor(things,a,b,a,b)&&!walkers.some(w=>Math.hypot(w.at[0]-a,w.at[2]-b)<.5)){at=[a,0,b];break;}}
   const w={id,look,size:size*scale,at,face:Math.random()*6,wait:between(1,8),job:null};
   // The picture lives from the first moment: homes are lived in, and one place more is taken.
   const place=i===null?null:homes.shift()??(i===list.length-1&&list.length>1?seats[0]:null);if(place){place.owner=w;w.last=place;w.job={place,step:'stay',left:between(20,70),change:between(10,30)};seat(w,place);}
   walkers.push(w);show(w,place?seat(w,place):'Idle');
  };
  list.slice(0,8).forEach((p,i)=>add('host-agent:'+p.id,p.look,i));if(me)add('girru-me',me,null);
 }
 function tick(dt){for(const w of walkers)act(w,dt);for(const w of walkers)if(w.job?.paper?.is==='held')w.job.paper.at=[w.at[0]+Math.sin(w.face)*.32*size,.95*size,w.at[2]+Math.cos(w.face)*.32*size];fly(dt);}
 return {walkers,places,papers,people,tick,outside,flash,thrown};
}
