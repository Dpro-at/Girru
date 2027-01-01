/**
 * Shows a GenVR world without the Studio (/live-wallpapers/<id>/index.html): on the desktop, and full size in My work.
 * Only watching; its options stand after the #. The view was chosen in the Studio.
 */
import {createRuntime} from '/genvr/dist/runtime.js';
import {studioAgentLook,planPicture} from '/genvr/dist/index.js';
import {livingRoom} from '/genvr/painted-room.js';

const box=document.getElementById('world'),FULL=Math.PI*2,WIDE=16/9,still=matchMedia('(prefers-reduced-motion: reduce)');
let assets=new Map(),world=null,run=null,options=readOptions(),walkers=[],me=null,stopWeather=()=>{};
const eye={x:0,y:3,z:0,yaw:0,pitch:0};

function readOptions(){try{const v=JSON.parse(decodeURIComponent(location.hash.slice(1)));return v&&typeof v==='object'?v:{};}catch{return {};}}
const ground=(x,z)=>{const y=run.terrainHeightAt(x,z);return Number.isFinite(y)?y:0;};
/** Where a person at the height `level` stands: in a room of cubes on its floor, not on its roof. */
const stand=(x,z,level)=>{const y=run.standHeightAt?.(x,z,level);return Number.isFinite(y)?y:ground(x,z);};
const near=(a,b,t)=>a+(b-a)*t,turn=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;

/** The view the world was used with; a new world looks at its start from a few steps away. */
function setView(view){
 let p=view?.position,t=view?.target;
 if(!p||!t){const [x,,z]=world.world.spawn?.position??[0,0,0],g=ground(x,z);p=[x,Math.max(ground(x,z+14),g)+4.5,z+14];t=[x,g+2,z];}
 eye.x=p[0];eye.y=p[1];eye.z=p[2];const dx=t[0]-p[0],dy=t[1]-p[1],dz=t[2]-p[2];
 eye.yaw=Math.atan2(dx,dz);eye.pitch=Math.atan2(dy,Math.hypot(dx,dz));
}
const target=(distance=12)=>[eye.x+Math.sin(eye.yaw)*Math.cos(eye.pitch)*distance,eye.y+Math.sin(eye.pitch)*distance,eye.z+Math.cos(eye.yaw)*Math.cos(eye.pitch)*distance];

/**
 * Depth and Frame, only while the picture stands still. Depth: the pointer moves the eye sideways and the lens shifts
 * against it, so the picture stays a window: its edge never moves. Only a sideways shift, because the upscaler of the
 * realistic look builds the lens again in every frame and keeps no other one. The owner can ask for less motion.
 * Frame: a frame of real parts stands in the world and one agent climbs over it and sits on its edge.
 */
const TALL=2.2,SHIFT=.06,BARS=['girru-frame-left','girru-frame-right','girru-frame-top','girru-frame-sill','girru-frame-step'];
let aim=0,lean=0,framed=null,plane=null,nearest=null;
const deep=()=>options.view==='still'&&options.depth==='pointer'&&!still.matches,wantsFrame=()=>options.view==='still'&&options.frame===true&&!painted;
/** Where the pointer is on this screen, from -1 (left) to 1 (right). Girru sends it; the page itself reads no pointer. */
const point=v=>{aim=Number.isFinite(v)?Math.max(-1,Math.min(1,v)):0;return document.visibilityState==='visible';};
window.girruPointer=point;
function axes(){
 const s=Math.sin(eye.yaw),c=Math.cos(eye.yaw),v=Math.sin(eye.pitch),h=Math.cos(eye.pitch);
 return {ahead:[s*h,v,c*h],right:[-c,0,s],up:[-s*v,h,-c*v]};
}
const from=(a,x,y,z)=>[0,1,2].map(i=>[eye.x,eye.y,eye.z][i]+a.right[i]*x+a.up[i]*y+a.ahead[i]*z);
/** The turn that stands a part straight in front of the eye. */
function facing({right:r,up:u,ahead:f}){
 const m=[r[0],u[0],-f[0],r[1],u[1],-f[1],r[2],u[2],-f[2]],t=m[0]+m[4]+m[8];
 if(t>0){const s=Math.sqrt(t+1)*2;return [(m[7]-m[5])/s,(m[2]-m[6])/s,(m[3]-m[1])/s,s/4];}
 if(m[0]>m[4]&&m[0]>m[8]){const s=Math.sqrt(1+m[0]-m[4]-m[8])*2;return [s/4,(m[1]+m[3])/s,(m[2]+m[6])/s,(m[7]-m[5])/s];}
 if(m[4]>m[8]){const s=Math.sqrt(1+m[4]-m[0]-m[8])*2;return [(m[1]+m[3])/s,s/4,(m[5]+m[7])/s,(m[2]-m[6])/s];}
 const s=Math.sqrt(1+m[8]-m[0]-m[4])*2;return [(m[2]+m[6])/s,(m[5]+m[7])/s,s/4,(m[3]-m[1])/s];
}
/**
 * The window stands just before the first thing of the view, so nothing of the world is cut away and near and far move
 * against each other. Things and walls count with their size; the ground does not, only a wall of cubes does.
 */
function windowAt(){
 const a=axes(),t=Math.tan((world.view?.fov??60)*Math.PI/360);let first=Infinity;
 const see=(x,y,z,wide=0,deepness=wide)=>{
  const d=[x-eye.x,y-eye.y,z-eye.z],ahead=a.ahead.reduce((n,v,k)=>n+v*d[k],0),side=Math.abs(a.right.reduce((n,v,k)=>n+v*d[k],0));
  if(ahead>1&&side-wide<ahead*t*WIDE&&ahead-deepness<first)first=ahead-deepness;
 };
 for(const i of world.world.instances??[]){const p=i.transform?.position,s=i.transform?.scale??[1,1,1];if(!p||i.instanceId.startsWith('girru-frame-'))continue;
  // A thing that is not turned reaches exactly this far; a turned one at most its half diagonal.
  const r=i.transform.rotation??[0,0,0,1],round=Math.hypot(s[0],s[2])/2,far=v=>Math.abs(r[3])>.999?(Math.abs(v[0])*s[0]+Math.abs(v[2])*s[2])/2:round;
  see(p[0],p[1]+s[1]/2,p[2],far(a.right),far(a.ahead));}
 for(const w of world.world.walls??[])for(let i=1;i<(w.points?.length??0);i++){const [p,q]=[w.points[i-1],w.points[i]];for(let k=0;k<=8;k++){const x=near(p[0],q[0],k/8),z=near(p[1],q[1],k/8);see(x,ground(x,z)+(w.height??3)/2,z);}}
 // Cubes stand in the ground itself: the first place where it rises like a wall.
 const [bx,,bz]=from(a,0,0,2),floor=ground(bx,bz);
 for(const u of [-.8,-.4,0,.4,.8])for(let d=2,last=floor;d<Math.min(16,first);d+=.5){const [x,,z]=from(a,u*t*WIDE*d,0,d),g=ground(x,z);if(g-last>1.4){see(x,g,z);break;}last=g;}
 return Number.isFinite(first)?first:null;
}
function takeFrame(){if(!framed)return;for(const instanceId of BARS)run.applyCommand({type:'remove_item',params:{instanceId}});framed=null;}
/** The parts reach far over the edge of the screen; the lower one is a sill above the place of the Dock. */
function putFrame(cam){
 const half=Math.tan(cam.fov*Math.PI/360),shape=cam.aspect;if(framed&&Math.abs(framed.shape-shape)<.01&&Math.abs(framed.half-half)<.001)return;
 takeFrame();const first=windowAt(),far=Math.min(TALL/half,Math.max(1.35/half,(first??Infinity)-.25)),HALF=far*half,w=HALF*shape,a=axes(),turned=facing(a),left=-.89*w,low=-.55*HALF,high=.83*HALF;
 framed={shape,half,far,low,w,a};
 const [side,edge]=world.world.style?.base==='realistic'?['#161c30','#1f2947']:['#2b3558','#3a4672'];
 const bar=(instanceId,x1,x2,y1,y2,deepness,color,back=far)=>run.applyCommand({type:'place_item',params:{instanceId,itemId:'genvr.core.part.box',position:from(a,(x1+x2)/2,y1,back-deepness/2),rotation:turned,scale:[x2-x1,y2-y1,deepness],itemParams:{color},locked:true,anchored:true,floats:true}});
 const ok=[bar(BARS[0],left-w,left,low,2*HALF,.14,side),bar(BARS[1],-left,w-left,low,2*HALF,.14,side),bar(BARS[2],left,-left,high,2*HALF,.14,side),bar(BARS[3],-2*w,2*w,-2.2*HALF,low,.52,edge)];
 // Where the ground in front of the sill would show at the lower edge, the frame stands on a step.
 const [fx,fy,fz]=from(a,0,low,far-.8),rise=(ground(fx,fz)-fy)*a.up[1]+low+.03;
 if(rise>-HALF)ok.push(bar(BARS[4],-2*w,2*w,-2.2*HALF,Math.min(rise,low-.2),.65,edge,far-.5));
 if(ok.includes(false))console.warn('The frame is not complete.');
}
/** How far in front of the eye a place stands. */
const depthOf=(x,z)=>{const f=framed.a.ahead,l=Math.hypot(f[0],f[2])||1;return ((x-eye.x)*f[0]+(z-eye.z)*f[2])/l;};
const inside=(x,z)=>!framed||depthOf(x,z)>framed.far+.7;
/** The first agent goes to the edge now and then, sits there for a while and goes back in. When the ground is too far below, it stays there. */
function visitFrame(w,dt){
 const seat=from(framed.a,.42*framed.w,framed.low,framed.far-.34),door=from(framed.a,.42*framed.w,framed.low,framed.far+1),floor=stand(door[0],door[2],w.y),toward=eye.yaw+Math.PI-.12;
 const top=seat[1]-SEAT*(w.size??1),v=w.visit??={at:'in',left:4+Math.random()*4};
 const show=(x,y,z,yaw,clip)=>{w.x=x;w.z=z;w.yaw=yaw;run.upsertRemotePlayer(w.id,{name:w.name,x,y,z,yaw,clip,look:w.look,size:w.size??1});return true;};
 if(Math.abs(floor-seat[1])>1.3||still.matches){v.at='sit';v.left=Infinity;}
 if(v.at==='in'){v.left-=dt;if(v.left>0||w.to)return false;v.at='come';}
 if(v.at==='come'||v.at==='go'){
  const goal=door,dx=goal[0]-w.x,dz=goal[2]-w.z,d=Math.hypot(dx,dz),step=1.25*(w.size??1)*dt;
  if(v.at==='go'){v.at='in';v.left=40+Math.random()*60;w.wait=.2;return false;}
  if(d<=step){v.at='up';v.left=1.1;return show(goal[0],floor,goal[2],w.yaw,'Idle');}
  w.y=stand(w.x,w.z,w.y);return show(w.x+dx/d*step,w.y,w.z+dz/d*step,turn(w.yaw,Math.atan2(dx,dz),Math.min(1,dt*6)),'Walk');
 }
 if(v.at==='up'||v.at==='down'){
  v.left-=dt;const k=Math.max(0,Math.min(1,v.at==='up'?1-v.left/1.1:v.left/1.1)),y=near(floor,seat[1],Math.min(1,k*1.6)),yaw=v.at==='up'?toward:eye.yaw;
  if(v.left<=0){if(v.at==='up'){v.at='sit';v.left=35+Math.random()*50;}else v.at='go';}
  return show(near(door[0],seat[0],k),y,near(door[2],seat[2],k),turn(w.yaw,yaw,Math.min(1,dt*6)),'Walk');
 }
 v.left-=dt;if(v.left<=0){v.at='down';v.left=1.1;}
 return show(seat[0],top,seat[2],toward,'Sit');
}
/** The height of a seat in the sitting pose of every figure. */
const SEAT=.45;

/** Is there a wall between two places? A door lets people through. */
function wallBetween(x1,z1,x2,z2){
 for(const w of world.world.walls??[]){
  const points=w.closed&&w.points.length>2?[...w.points,w.points[0]]:w.points??[];
  for(let i=1;i<points.length;i++){
   const [ax,az]=points[i-1],bx=points[i][0]-ax,bz=points[i][1]-az,dx=x2-x1,dz=z2-z1,n=dx*bz-dz*bx;if(Math.abs(n)<1e-9)continue;
   const way=((ax-x1)*bz-(az-z1)*bx)/n,along=((ax-x1)*dz-(az-z1)*dx)/n;if(way<0||way>1||along<0||along>1)continue;
   const at=along*Math.hypot(bx,bz);if(!(w.openings??[]).some(o=>o.kind==='door'&&(o.segment??0)===i-1&&Math.abs(at-o.offset)<o.width/2))return true;
  }
 }
 return false;
}
/**
 * A painted room (GenVR's place_picture as "room"): its picture has its own light and its own hour, and the 3D people in it
 * are small, like figures that live on the furniture. What they do there is in genvr-painted-room.js.
 */
const ROOM={width:5.2,depth:3.8,eye:4.4};
let painted=null,home=null,lightning=0;
function findPainted(){
 const list=world.world.instances??[],room=list.filter(i=>i.itemId?.startsWith('local.picture.room.')).at(-1);if(!room)return null;
 const [x,y,z]=room.transform.position,s=room.transform.scale[0],yaw=2*Math.atan2(room.transform.rotation[1],room.transform.rotation[3]),c=Math.cos(yaw),n=Math.sin(yaw);
 const local=(a,b)=>[((a-x)*c-(b-z)*n)/s,((a-x)*n+(b-z)*c)/s],out=(a,b)=>[x+(a*c+b*n)*s,z+(b*c-a*n)*s];
 const things=list.filter(i=>i!==room&&i.itemId?.startsWith('local.picture.')&&i.transform.position[1]-y<.5*s).map(i=>{const [a,b]=local(i.transform.position[0],i.transform.position[2]);return {a,b,w:i.transform.scale[0]/2/s};}).filter(t=>Math.abs(t.b)<ROOM.depth/2+.2);
 return {scale:s,yaw,floor:y,local,out,things};
}
/** People stroll by themselves around the place the picture looks at: never in deep water, never up a steep slope. */
function placePeople(){
 painted??=findPainted();if(painted){void placeSmall();return;}
 for(const w of walkers)run.removeRemotePlayer(w.id);walkers=[];me=null;
 let far=11;while(far>4&&wallBetween(eye.x,eye.z,target(far)[0],target(far)[2]))far-=.5;
 const [cx,,cz]=target(far),[bx,,bz]=target(2),level=ground(bx,bz),sea=world.world.environment?.sea?.level??-Infinity;
 const add=(id,name,avatar,i)=>{
  const w={id,name,y:level,look:JSON.stringify(studioAgentLook(avatar)),cx,cz,x:cx+Math.sin(i*2.4)*(2+i%4),z:cz+Math.cos(i*2.4)*(2+i%4),yaw:i,wait:1+i%5,to:null};
  if(ground(w.x,w.z)<sea-.3)return null;if(!inside(w.x,w.z)||wallBetween(cx,cz,w.x,w.z)){w.x=cx+Math.sin(i*2.4)*.8;w.z=cz+Math.cos(i*2.4)*.8;}walkers.push(w);return w;
 };
 if(options.agents)(world.people??[]).slice(0,12).forEach((p,i)=>add('host-agent:'+p.id,p.name,Number.isInteger(p.avatar)&&p.avatar>=0&&p.avatar<8?p.avatar:i%8,i+1));
 if(options.me||options.view==='follows')me=add('girru-me','',2,0);
}
/** The small people are Girru's own dark characters (world.json names them); GenVR's figure stands in for a file that is not here. */
const characters=new Map();
function lookOf(p,avatar){
 const id=p?.character;if(typeof id!=='string'||!/^[a-z-]+\/c\d{1,2}$/.test(id))return Promise.resolve(JSON.stringify(studioAgentLook(avatar)));
 let look=characters.get(id);
 if(!look)characters.set(id,look=(async()=>{
  const [{localCharacter},r]=await Promise.all([import('/genvr/dist/local-character.js'),fetch('people/'+id+'.glb')]);if(!r.ok)throw Error('The character is not here.');
  return JSON.stringify((await localCharacter(new File([await r.blob()],id.split('/')[1]+'.glb',{type:'model/gltf-binary'}))).look);
 })().catch(e=>{console.warn('The character was not loaded.',e);return JSON.stringify(studioAgentLook(avatar));}));
 return look;
}
let placing=0;
async function placeSmall(){
 home??=livingRoom({run,world,room:painted,plan:planPicture,assets,calm:still.matches});
 walkers=home.walkers;const turn=++placing,agents=options.agents?(world.people??[]).slice(0,8):[],mine=options.me;
 // One after the other: turning a file into a person takes a moment, and the picture should not stand still for it.
 const list=[];for(const [i,p] of agents.entries())list.push({id:p.id,look:await lookOf(p,Number.isInteger(p.avatar)&&p.avatar>=0&&p.avatar<8?p.avatar:i%8)});
 const own=mine?await lookOf(world.me,2):null;if(turn!==placing)return;
 home.people(list,own);graphics();
}
function walk(dt){
 if(home){home.tick(dt);const f=Math.round(home.flash(dt)*50)/50;if(f!==lightning){lightning=f;box.style.filter=f?`brightness(${1+f})`:light;}return;}
 const sea=world.world.environment?.sea?.level??-Infinity;
 for(const w of walkers){
  if(framed&&w===walkers[0]&&w!==me&&visitFrame(w,dt))continue;
  const size=w.size??1;
  if(w.wait>0){w.wait-=dt;if(w.wait<=0){
   const a=Math.random()*FULL,r=2+Math.random()*7,x=w.cx+Math.sin(a)*r,z=w.cz+Math.cos(a)*r;
   // Look along the whole way before the first step.
   let ok=inside(x,z)&&!wallBetween(w.x,w.z,x,z),last=w.y;for(let i=1;i<=8&&ok;i++){const g=stand(near(w.x,x,i/8),near(w.z,z,i/8),last);ok=Math.abs(g-last)<.9&&g>=sea-.2;last=g;}
   if(ok)w.to={x,z};else w.wait=.6;
  }}
  if(w.to){const dx=w.to.x-w.x,dz=w.to.z-w.z,d=Math.hypot(dx,dz),step=1.25*size*dt;
   if(d<=step||d<.05*size){w.to=null;w.wait=3+Math.random()*9;}
   else{w.yaw=turn(w.yaw,Math.atan2(dx,dz),Math.min(1,dt*6));w.x+=dx/d*step;w.z+=dz/d*step;}}
  w.y=stand(w.x,w.z,w.y);
  run.upsertRemotePlayer(w.id,{name:w.name,x:w.x,y:w.y,z:w.z,yaw:w.yaw,clip:w.to?'Walk':'Idle',look:w.look,size});
 }
}
function camera(cam,dt){
 dt=Math.min(dt,.1);
 if(options.view==='turns'&&!still.matches)eye.yaw+=dt*FULL/360;
 else if(options.view==='follows'&&me){
  const x=me.x-Math.sin(me.yaw)*6.5,z=me.z-Math.cos(me.yaw)*6.5,k=Math.min(1,dt*.7);
  eye.x=near(eye.x,x,k);eye.z=near(eye.z,z,k);eye.y=near(eye.y,Math.max(ground(eye.x,eye.z),ground(me.x,me.z))+2.7,k);
  const dx=me.x-eye.x,dz=me.z-eye.z;eye.yaw=turn(eye.yaw,Math.atan2(dx,dz),Math.min(1,dt*2));eye.pitch=near(eye.pitch,Math.atan2(ground(me.x,me.z)+1.3-eye.y,Math.hypot(dx,dz)),Math.min(1,dt*2));
 }
 // The frame that was chosen is 16:9: a screen of another shape shows all of it and a little more around it.
 if(world.view?.fov){const fov=cam.aspect<WIDE?Math.atan(Math.tan(world.view.fov*Math.PI/360)*WIDE/cam.aspect)*360/Math.PI:world.view.fov;if(Math.abs(cam.fov-fov)>.01){cam.fov=fov;cam.updateProjectionMatrix();}}
 const had=!!framed;if(wantsFrame())putFrame(cam);else takeFrame();if(had!==!!framed)placePeople();
 walk(dt);
 // Nothing between the eye and the frame is drawn: the frame is the first thing of the picture.
 nearest??=cam.near;const near0=framed?Math.max(nearest,framed.far-1.1):nearest;
 const wish=deep()?aim:0;lean=Math.abs(wish-lean)<.0005?wish:near(lean,wish,Math.min(1,dt*5));
 const away=framed?framed.far:painted?ROOM.eye*painted.scale:plane??=Math.max(3,Math.min(12,windowAt()??6)),side=lean*SHIFT*2*away*Math.tan(cam.fov*Math.PI/360)*cam.aspect,film=side?-side/away*cam.getFilmWidth():0;
 if(cam.filmOffset!==film||cam.near!==near0){cam.filmOffset=film;cam.near=near0;cam.updateProjectionMatrix();}
 const {right}=axes();
 cam.position.set(eye.x,eye.y,eye.z);cam.lookAt(...target());cam.position.x+=right[0]*side;cam.position.z+=right[2]*side;
 return {cut:false,actorVisible:false,actorHidden:true};
}

/** Height of the sun in degrees, good enough for day, evening and night. */
function sun(lat,lon,now=new Date()){
 const rad=Math.PI/180,d=now/86400000-10957.5,g=(357.529+.98560028*d)*rad,l=(280.459+.98564736*d+1.915*Math.sin(g)+.02*Math.sin(2*g))*rad,e=23.439*rad;
 const dec=Math.asin(Math.sin(e)*Math.sin(l)),ra=Math.atan2(Math.cos(e)*Math.sin(l),Math.cos(l)),h=(280.46061837+360.98564736629*d+lon)*rad-ra;
 return Math.asin(Math.sin(lat*rad)*Math.sin(dec)+Math.cos(lat*rad)*Math.cos(dec)*Math.cos(h))/rad;
}
/** GenVR's night is nearly black without lamps. A desktop picture needs moonlight, so the finished picture is lifted. */
const MOONLIGHT='brightness(2.9) saturate(.75)';
/** A room with its own lamps is bright enough: lifting it too would wash out its colours and drawings. */
const lamps=()=>(world.world.environment.lighting??[]).some(l=>l.enabled!==false);
let shownSky='',light='none',changing=false;
/**
 * The lift belongs to the picture it was made for. Set at once it lay over the last picture of the day for a moment, which
 * flashed white at nightfall; and a resting world kept the light of the old hour. So the new light is drawn first.
 */
function lift(next){light=next;changing=true;run.setPaused(false);}
function drawn(){if(!start.shown){start.shown=true;document.body.dataset.ready='';}if(!changing)return;changing=false;box.style.filter=light;if(options.rest===true)run.setPaused(true);}
function outside(time,weather){
 // The picture of a painted room keeps its hour; its people only need a soft light. The hour and the weather show behind its window.
 if(painted){void home?.outside(time,weather);time='sunset';weather='clear';}
 const key=time+weather;if(!run||key===shownSky)return;shownSky=key;lift(time==='night'&&!painted&&!lamps()?MOONLIGHT:'none');
 try{run.applyCommand({type:'set_sky',params:{preset:time,params:{}}});run.applyCommand({type:'set_weather',params:{preset:weather,params:{}}});}catch(e){console.warn('Weather was not changed.',e);}
}
let built=null;
function ownLight(){
 if(painted){void home?.outside(null,'clear');outside(null,'clear');return;}
 shownSky='';lift('none');
 try{run.applyCommand({type:'set_sky',params:built.sky});run.applyCommand({type:'set_weather',params:built.weather});}catch(e){console.warn('Light was not changed.',e);}
}
function followWeather(){
 stopWeather();stopWeather=()=>{};
 if(!options.real&&options.time==='built'){ownLight();return;}
 if(!options.real){outside(options.time??'day',options.weather??'clear');return;}
 const [city,,lat,lon]=Array.isArray(options.city)?options.city:[];if(!city)return;
 let sky='clear',timer;
 const look=async()=>{
  try{const r=await fetch(`/live-wallpapers/${location.pathname.split('/')[2]}/weather?city=${encodeURIComponent(city)}`);if(r.ok){const s=String((await r.json()).symbol);sky=/thunder/.test(s)?'storm':/snow|sleet/.test(s)?'snow':/rain/.test(s)?'rain':/fog/.test(s)?'fog':'clear';}}catch{/* without a connection the last weather stays */}
  const h=sun(lat,lon);outside(h>6?'day':h>-6?'sunset':'night',sky);
 };
 void look();timer=setInterval(look,5*60000);stopWeather=()=>clearInterval(timer);
}

function graphics(){run.setGraphics({quality:3,fpsCap:options.view==='turns'||options.view==='follows'||walkers.length||deep()?30:15});}
function apply(next){
 const before=options;options=next;
 if(before.agents!==next.agents||before.me!==next.me||before.view!==next.view){setView(world.view);plane=null;placePeople();}
 followWeather();graphics();run.setPaused(next.rest===true&&!changing);
}
async function start(){
 built=structuredClone({sky:world.world.environment.sky,weather:world.world.environment.weather});
 assets=new Map((world.assets??[]).map(a=>[a.id,a]));
 run=await createRuntime({container:box,world:world.world,terrainChunks:world.terrainChunks??[],editable:false,viewOnly:true,onFilmFrame:camera,
  onRendered:drawn,
  fetchPackage:async id=>{const a=assets.get(id);if(!a)throw Error('Local asset missing.');return {id,manifest:a.manifest,files:a.files.map(f=>({path:f.path,contentType:f.contentType,size:atob(f.data).length,url:`data:${f.contentType};base64,${f.data}`}))};}});
 try{run.setMadeMoves((world.madeMoves??[]).map(({id,motion,once,slot,replaces})=>({id,motion,once,slot,replaces})));}catch{/* a world without own moves */}
 run.setControlsEnabled(false);run.setAudioVolumes({effects:0,ambience:0});setView(world.view);placePeople();
 followWeather();graphics();run.setPaused(options.rest===true&&!changing);
}
addEventListener('hashchange',()=>{if(run)apply(readOptions());else options=readOptions();});
fetch('world.json').then(r=>{if(!r.ok)throw Error('The world is missing.');return r.json();}).then(w=>{world=w;return start();}).catch(e=>{console.error(e);document.body.dataset.failed='';});
