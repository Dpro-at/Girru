/**
 * Shared g1/g2 sessions over the existing outbound connector and opt-in LAN listener.
 * QSL-01: every computer opens g2 sessions (hybrid ECDH + ML-KEM-768); on for every profile.
 * Once a peer has spoken g2, g1 from it is refused (kept in <data>/devices/link-suites.json), so
 * two computers that both run this version never use g1 with each other again.
 * g2 hellos are always answered. An older peer that never spoke g2 answers a g2 hello with a g1
 * hello (or not at all): this computer then opens g1 to it for a while and tries g2 again later.
 */
import fs from 'node:fs';
import path from 'node:path';
import {dataRoot} from '../config/data-root.js';
import {deviceIdOf} from '../phone/protocol/encoding.js';
import type {Actor} from '../repositories/actor.js';
import {RelayConnector,type RelayState} from '../phone/relay-connector.js';
import {LanListener} from '../phone/lan-listener.js';
import {ProtocolError,signCommand,CommandVerifier,startHandshake,answerHandshake,finishHandshake,startHandshakeG2,answerHandshakeG2,finishHandshakeG2,seal,open,peerKey,type Session,type PendingHandshake} from '../phone/protocol/e2e.js';
import {readEnvelope,canonical,fingerprint,type Envelope} from './contracts.js';
import type {ComputerMembership} from './membership.js';

type Path='relay'|'direct';
type Route={key:string;path:Path;send:(peer:string,env:string)=>boolean};
type Direct={url:string;binding:string;openedAt:number;connector:RelayConnector};
const DIRECT_GRACE_MS=350;
const DIRECT_ACK_MS=600;
const HANDSHAKE_MS=700;
/** QSL-01 Q6: open g2 sessions: on for new profiles, =on/=off overrides. */
/** Every computer of this version opens g2 (no switch since Mohamed, 2026-12-10). */
export const linkG2On=()=>true;
/** How long a peer that answered g2 with g1 (or not at all) is spoken to in g1 before g2 is tried again. */
const G1_ONLY_MS=10*60_000;
const G2_TRIES=3;
const suitesFile=()=>path.join(dataRoot(),'devices','link-suites.json');
/** Peers that have spoken g2 with this computer: g1 from them is a downgrade and refused. */
export function readG2Peers():Set<string>{try{const v=JSON.parse(fs.readFileSync(suitesFile(),'utf8'));return new Set(Array.isArray(v?.g2)?v.g2.filter((x:unknown)=>typeof x==='string'&&x.length<=128):[]);}catch{return new Set();}}
function writeG2Peers(peers:Set<string>){const f=suitesFile();peers=new Set([...readG2Peers(),...peers]);fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700});const tmp=`${f}.${process.pid}.tmp`;fs.writeFileSync(tmp,JSON.stringify({g2:[...peers].sort()}),{mode:0o600});fs.renameSync(tmp,f);}
export class ComputerTransport {
 readonly connector:RelayConnector;
 private direct=new Map<string,Direct>();
 private listener:LanListener|null=null;
 private listenerPeers=new Map<string,{epoch:number;expires:number}>();
 private seenHellos=new Map<string,number>();
 private sessions=new Map<string,Session>();
 private probes=new Map<string,number>();
 private handshakes=new Map<string,{pending:PendingHandshake;at:number}>();
 private g2Peers=readG2Peers();
 private g1Only=new Map<string,number>();
 private g2Unanswered=new Map<string,number>();
 private opensG2(peer:string){const until=this.g1Only.get(peer);if(until!==undefined&&until<=Date.now())this.g1Only.delete(peer);return linkG2On()&&!this.g1Only.has(peer);}
 private olderPeer(peer:string){if(this.g2Peers.has(peer))return;this.g2Unanswered.delete(peer);if(this.g1Only.size>=256)this.g1Only.delete(this.g1Only.keys().next().value!);this.g1Only.set(peer,Date.now()+G1_ONLY_MS);}
 private spokeG2(peer:string){this.g1Only.delete(peer);this.g2Unanswered.delete(peer);this.markG2(peer);}
 private markG2(peer:string){if(!linkG2On()||this.g2Peers.has(peer))return;this.g2Peers.add(peer);try{writeG2Peers(this.g2Peers);}catch{/* kept in memory */}}
 private verifiers=new Map<string,CommandVerifier>();
 private deliveries=new Map<string,{peer:string;at:number;fallback:boolean}>();
 private lastPaths=new Map<string,Path>();
 private counts={direct:0,relay:0};
 private transmissions=new Map<string,Set<Path>>();
 pathsFor(eventId:string){return [...(this.transmissions.get(eventId)??[])];}
 private pendingApplications=new Map<string,{encoded:string;generation:number}>();
 private inbound:Promise<void>=Promise.resolve();
 private outbound:Promise<unknown>=Promise.resolve();private controlOutbound:Promise<unknown>=Promise.resolve();private signing:Promise<unknown>=Promise.resolve();private applicationInbound:Promise<unknown>=Promise.resolve();
 private error:string|null=null;
 private wanted=false;private generation=0;
 constructor(public membership:ComputerMembership,url:string,private receive:(e:Envelope)=>Promise<void>,private state?:(s:RelayState)=>void,private nextOuterCounter?:()=>Promise<number>){
  const endpoint=new URL(url);
  if(membership.authority.testOnly?(endpoint.protocol!=='ws:'||!['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname)):membership.authority.permitRelay?.(url)!==true)throw Error('computer_relay_not_approved');
  this.connector=new RelayConnector({identity:membership.identity,url,onFrame:f=>this.enqueue(f,this.relayRoute()),onState:s=>{if(s!=='connected')this.clearRoute('relay');this.state?.(s);}});
 }
 private controlPeers=new Map<string,string>();
 /** CP17: a linked person was removed: the relay stops letting that computer reach this one. */
 unpinControlPeer(device:string){if(this.controlPeers.delete(device))void this.refreshPeers().catch(()=>{this.error='computer_control_allow_refresh_failed';});}
 pinControlPeer(publicKey:string){const key=peerKey(publicKey),device=deviceIdOf(key);if(this.controlPeers.size>=64&&!this.controlPeers.has(device))throw Error('computer_control_capacity');this.controlPeers.set(device,publicKey);void this.refreshPeers().catch(()=>{this.error='computer_control_allow_refresh_failed';});return device;}
 private controlReceiver:((peer:string,body:Record<string,unknown>)=>Promise<void>)|null=null;
 onControl(receiver:(peer:string,body:Record<string,unknown>)=>Promise<void>){this.controlReceiver=receiver;}
 adoptMembership(membership:ComputerMembership,receive:(e:Envelope)=>Promise<void>){if(membership.identity.id!==this.membership.identity.id)throw Error('computer_transport_identity_changed');this.generation++;this.sessions.clear();this.handshakes.clear();this.verifiers.clear();this.probes.clear();this.pendingApplications.clear();this.membership=membership;this.receive=receive;}
 private signedSend(route:Route,peer:string,session:Session,text:string):Promise<boolean>{const generation=this.generation,key=route.key+'|'+peer,current=()=>this.wanted&&this.generation===generation&&this.sessions.get(key)===session;const work=this.signing.then(async()=>{if(!current())return false;const counter=await (this.nextOuterCounter?.()??this.membership.nextSequence());if(!current())return false;const signed=signCommand(this.membership.identity,peer,counter,text);return route.send(peer,seal(session,JSON.stringify(signed)));});this.signing=work.catch(()=>undefined);return work;}
 sendControl(peer:string,body:Record<string,unknown>):Promise<boolean>{const next=this.controlOutbound.then(async()=>{if(!this.controlPeers.has(peer))throw Error('computer_control_peer_not_pinned');const route=this.relayRoute(),key=route.key+'|'+peer;if(!this.sessions.has(key)){await this.connectOn(peer,route);return false;}const text=canonical({protocol:'girru-computer-control',version:1,body});if(Buffer.byteLength(text)>64000)throw Error('computer_control_bound');return this.signedSend(route,peer,this.sessions.get(key)!,text);});this.controlOutbound=next.catch(()=>undefined);return next;}
 setStateReceiver(receiver:(state:RelayState)=>void){this.state=receiver;}
 get lastError(){return this.error;}
 get statistics(){return {...this.counts};}
 path(peer:string):Path|'waiting'{const path=this.lastPaths.get(peer);if(path==='direct'&&!this.direct.get(peer)?.connector.isReady&&!this.listener?.isConnected(peer))return 'waiting';return path??'waiting';}
 /** This computer can reach its other computers now, over the relay or directly. */
 /** Try the relay again now (the owner pressed Try again). */
 nudge(){this.connector.nudge();}
 get linked(){return this.connector.isReady||this.hasDirectConnection();}
 hasDirectConnection(){return [...this.direct.values()].some(d=>d.connector.isReady)||[...this.listenerPeers.keys()].some(id=>this.listener?.isConnected(id));}
 private relayRoute():Route{return {key:'relay',path:'relay',send:(p,e)=>this.connector.send(p,e)};}
 private incomingRoute(peer:string):Route{return {key:'in:'+peer,path:'direct',send:(p,e)=>p===peer&&!!this.listener?.send(p,e)};}
 private outgoingRoute(peer:string,d:Direct):Route{return {key:'out:'+peer,path:'direct',send:(p,e)=>p===peer&&d.connector.send(p,e)};}
 private clearRoute(route:string){for(const key of this.sessions.keys())if(key.startsWith(route+'|')){this.sessions.delete(key);this.verifiers.delete(key);}for(const key of this.handshakes.keys())if(key.startsWith(route+'|'))this.handshakes.delete(key);}
 private enqueue(frame:Record<string,unknown>,route:Route){const generation=this.generation;this.inbound=this.inbound.then(()=>{if(!this.wanted||generation!==this.generation)return;return this.frame(frame,route);}).catch(error=>{this.error=/^computer_[a-z_]+$/.test(error?.message??'')?error.message:'computer_frame_refused';});}
 async pairingTick(){await this.refreshPeers();for(const p of this.membership.pendingJoinFrames())this.connector.sendPairing(p.pairingId,p.env);}
 async start(){const generation=this.generation;this.wanted=true;await this.refreshPeers();if(!this.wanted||generation!==this.generation)return;this.connector.want(true);}
 private async refreshPeers(){const peers=await this.membership.repo.peers(),allowed=peers.filter(p=>!p.revoked&&this.membership.authority.fresh(p.local_device_id,p.peer_id,Number(p.epoch)));this.listenerPeers.clear();for(const peer of allowed){const endpoint=await this.membership.direct(peer.peer_id);if(endpoint)this.listenerPeers.set(peer.peer_id,{epoch:Number(peer.epoch),expires:Number(endpoint.expires_at)});}this.connector.setAllow([...allowed.map(p=>p.peer_id),...this.membership.joiningHosts(),...this.controlPeers.keys()]);this.connector.setPairings(this.membership.pairingMailboxes());this.listener?.recheck();}
 /** Test-only explicit owner consent. There is no product setting or physical-interface argument. */
 async enableSyntheticDirect(actor:Actor){if(!this.membership.authority.testOnly)throw Error('synthetic_computer_test_only');return this.enableDirect(actor,{host:'127.0.0.1',port:0});}
 async enableDirect(actor:Actor,bind:{host:string;port:number}){await this.membership.assertOwner(actor);if(this.membership.authority.testOnly?(process.env.NODE_ENV!=='test'||bind.host!=='127.0.0.1'||bind.port!==0):this.membership.authority.permitListen?.(bind.host,bind.port)!==true)throw Error('computer_interface_not_approved');await this.membership.authority.assertReady?.();if(this.listener)return this.listener.address;await this.refreshPeers();const listener=new LanListener({host:bind.host,port:bind.port,selfId:this.membership.identity.id,admit:id=>{const record=this.listenerPeers.get(id);return !!record&&record.expires>Date.now()&&this.membership.authority.fresh(this.membership.identity.id,id,record.epoch);},onEnvelope:e=>{if(!e.via)this.enqueue({t:'msg',from:e.from,env:e.env},this.incomingRoute(e.from));},pingMs:1000});this.listener=listener;try{await listener.listen();return listener.address;}catch(error){this.listener=null;await listener.close();throw error;}}
 async stopDirect(){const listener=this.listener;this.listener=null;for(const [peer,d]of this.direct){d.connector.stop();this.clearRoute('out:'+peer);}this.direct.clear();for(const peer of this.listenerPeers.keys())this.clearRoute('in:'+peer);if(listener)await listener.close();}
 stop(){this.wanted=false;this.generation++;this.connector.stop();void this.stopDirect();this.sessions.clear();this.handshakes.clear();this.verifiers.clear();this.probes.clear();this.pendingApplications.clear();this.deliveries.clear();this.lastPaths.clear();}
 private async directRoute(peer:string):Promise<{route:Route|null;waiting:boolean}>{
  const endpoint=await this.membership.direct(peer),old=this.direct.get(peer);
  if(old&&(!endpoint||endpoint.binding_hash!==old.binding)){old.connector.stop();this.direct.delete(peer);this.clearRoute('out:'+peer);}
  if(endpoint&&!this.direct.has(peer)&&this.wanted){
   const d:Direct={url:endpoint.endpoint_url,binding:endpoint.binding_hash,openedAt:Date.now(),connector:null as unknown as RelayConnector};
   d.connector=new RelayConnector({identity:this.membership.identity,url:d.url,baseDelayMs:100,maxDelayMs:1000,readyTimeoutMs:400,onFrame:f=>this.enqueue(f,this.outgoingRoute(peer,d)),onState:s=>{if(s!=='connected')this.clearRoute('out:'+peer);}});
   this.direct.set(peer,d);d.connector.want(true);
  }
  const outbound=this.direct.get(peer);
  if(outbound?.connector.isReady)return {route:this.outgoingRoute(peer,outbound),waiting:false};
  if(this.listener?.isConnected(peer)&&this.listenerPeers.has(peer))return {route:this.incomingRoute(peer),waiting:false};
  return {route:null,waiting:!!outbound&&Date.now()-outbound.openedAt<DIRECT_GRACE_MS};
 }
 private async connectOn(peer:string,route:Route,probe=false,expectedGeneration=this.generation){if(!this.wanted||this.generation!==expectedGeneration)return;const key=route.key+'|'+peer,pending=this.handshakes.get(key);if(pending&&Date.now()-pending.at>=HANDSHAKE_MS){this.handshakes.delete(key);if(pending.pending.suite==='g2'&&!this.g2Peers.has(peer)){const n=(this.g2Unanswered.get(peer)??0)+1;if(n>=G2_TRIES)this.olderPeer(peer);else{if(this.g2Unanswered.size>=256)this.g2Unanswered.delete(this.g2Unanswered.keys().next().value!);this.g2Unanswered.set(peer,n);}}}if(this.handshakes.has(key)||this.sessions.has(key)&&!probe)return;if(probe){const at=performance.now();for(const [old,started]of this.probes)if(at-started>=120000)this.probes.delete(old);const prior=this.probes.get(key);if(prior!==undefined&&at-prior<HANDSHAKE_MS*2)return;if(!this.probes.has(key)&&this.probes.size>=256)return;this.probes.set(key,at);}const h=this.opensG2(peer)?startHandshakeG2(this.membership.identity,peer):startHandshake(this.membership.identity,peer);this.handshakes.set(key,{pending:h.pending,at:Date.now()});if(!route.send(peer,h.env))this.handshakes.delete(key);}
 async connect(peer:string){await this.membership.current(peer);const direct=await this.directRoute(peer);await this.connectOn(peer,direct.route??this.relayRoute());}
 acknowledge(peer:string,eventId:string){if(this.deliveries.get(eventId)?.peer===peer)this.deliveries.delete(eventId);}
 send(e:Envelope):Promise<boolean>{const next=this.outbound.then(()=>this.sendOne(e));this.outbound=next.catch(()=>undefined);return next;}
 private async sendOne(e:Envelope){
  const generation=this.generation;if(!this.wanted)return false;readEnvelope(e);const member=await this.membership.current(e.target);if(e.epoch!==Number(member.epoch)||e.workspace!==this.membership.workspace)throw Error('computer_membership_epoch_changed');await this.refreshPeers();if(e.sender!==this.membership.identity.id)throw Error('computer_wrong_sender');
  const direct=await this.directRoute(e.target);let delivery=this.deliveries.get(e.eventId);if(delivery&&Date.now()-delivery.at>=DIRECT_ACK_MS)delivery.fallback=true;
  // Keep probing the approved direct session while transient traffic uses the relay.
  let route=direct.route;const directAge=Date.now()-(this.direct.get(e.target)?.openedAt??Date.now());if(route&&!this.sessions.has(route.key+'|'+e.target)){await this.connectOn(e.target,route);if(directAge>=DIRECT_ACK_MS&&['presence','ack'].includes(e.kind))route=this.relayRoute();}
  if(delivery?.fallback||!route&&!direct.waiting)route=this.relayRoute();
  if(!route)return false;
  const key=route.key+'|'+e.target;
  if(!this.sessions.has(key)){
   await this.connectOn(e.target,route);
   // A ready socket with a refused or missing peer handshake cannot hold work indefinitely.
   if(route.path==='direct'&&e.kind!=='presence'&&e.kind!=='ack'){if(!delivery){delivery={peer:e.target,at:Date.now(),fallback:false};this.deliveries.set(e.eventId,delivery);}if(Date.now()-delivery.at>=DIRECT_ACK_MS){delivery.fallback=true;await this.connectOn(e.target,this.relayRoute());}}
   return false;
  }
  const text=canonical(e),session=this.sessions.get(key)!;
  const sent=await this.signedSend(route,e.target,session,text);
  if(!this.wanted||this.generation!==generation||this.sessions.get(key)!==session)return false;
  if(sent){this.lastPaths.set(e.target,route.path);this.counts[route.path]++;if(!this.transmissions.has(e.eventId)){if(this.transmissions.size>=64)this.transmissions.delete(this.transmissions.keys().next().value!);this.transmissions.set(e.eventId,new Set());}this.transmissions.get(e.eventId)!.add(route.path);if(route.path==='direct'&&e.kind!=='ack'&&e.kind!=='presence'&&!delivery)this.deliveries.set(e.eventId,{peer:e.target,at:Date.now(),fallback:false});}
  else{this.clearRoute(route.key);if(route.path==='direct'){this.deliveries.set(e.eventId,{peer:e.target,at:Date.now(),fallback:true});await this.connectOn(e.target,this.relayRoute());}}
  return sent;
 }
 private verifier(key:string,peer:ReturnType<typeof peerKey>){if(this.verifiers.has(key))return;const v=new CommandVerifier(this.membership.identity.id);v.addDevice(peer,{lifetimeDays:null});this.verifiers.set(key,v);}
 async frame(frame:Record<string,unknown>,route:Route=this.relayRoute()){
  const frameGeneration=this.generation;if(!this.wanted)return;
  if(frame.t==='drop'){this.clearRoute(route.key);return;}
  if(frame.t!=='msg'||typeof frame.from!=='string'||typeof frame.env!=='string')return;
  const from=frame.from;if(route.path==='relay'&&(typeof frame.via==='string'||frame.env.startsWith('g1.pchal.'))){const reply=await this.membership.pairingFrame(from,frame.env,typeof frame.via==='string'?frame.via:undefined);if(reply)this.connector.send(reply.to,reply.env);return;}if(route.path==='direct'&&route.key.split(':')[1]!==from)throw Error('computer_direct_peer_mismatch');
  if(route.path==='direct'){const endpoint=await this.membership.repo.direct(from),member=await this.membership.repo.peer(from);if(!endpoint||!member||member.revoked||endpoint.expires_at===null||Number(endpoint.expires_at)<=Date.now()||Number(endpoint.epoch)!==Number(member.epoch)||endpoint.public_key!==member.public_key)throw Error('computer_direct_consent_required');const {binding_hash,...record}=endpoint;if(fingerprint(record)!==binding_hash)throw Error('computer_direct_consent_required');}const pinned=route.path==='relay'?this.controlPeers.get(from):null,member=pinned?null:await this.membership.repo.peer(from),publicKey=peerKey(pinned??(!member?.revoked?member?.public_key:undefined)??'',from),env=frame.env,key=route.key+'|'+from;if(!this.wanted||this.generation!==frameGeneration)return;
  if(env.startsWith('g1.hs1.')&&this.g2Peers.has(from))throw Error('computer_downgrade_refused');
  if(env.startsWith('g1.hs1.')||env.startsWith('g2.hs1.')){const g2=env.startsWith('g2.');const seen=fingerprint([from,route.key,env.split('.')[2]]);for(const [id,at]of this.seenHellos)if(Date.now()-at>120000)this.seenHellos.delete(id);if(this.seenHellos.has(seen))return;const mine=this.handshakes.get(key),older=!g2&&mine?.pending.suite==='g2'&&!this.g2Peers.has(from);if(!older&&mine&&this.membership.identity.id<from)return;const h=g2?answerHandshakeG2(this.membership.identity,publicKey,env):answerHandshake(this.membership.identity,publicKey,env);if(older)this.olderPeer(from);this.handshakes.delete(key);if(g2)this.spokeG2(from);if(this.seenHellos.size>=1024)this.seenHellos.delete(this.seenHellos.keys().next().value!);this.seenHellos.set(seen,Date.now());this.sessions.set(key,h.session);this.verifier(key,publicKey);route.send(from,h.env);return;}
  if(env.startsWith('g1.hs2.')||env.startsWith('g2.hs2.')){const pending=this.handshakes.get(key);if(!pending)throw Error('computer_unsolicited_handshake');const g2=env.startsWith('g2.');if(g2!==(pending.pending.suite==='g2'))throw Error('computer_handshake_suite_mismatch');this.sessions.set(key,g2?finishHandshakeG2(pending.pending,publicKey,env):finishHandshake(pending.pending,publicKey,env));this.handshakes.delete(key);if(g2)this.spokeG2(from);this.verifier(key,publicKey);return;}
  const session=this.sessions.get(key);if(!session){await this.connectOn(from,route);return;}
  let plain:Buffer;try{plain=open(session,env);}catch(error){if(error instanceof ProtocolError&&error.reason==='wrong_session'){await this.connectOn(from,route,true,frameGeneration);throw error;}if(error instanceof ProtocolError&&error.reason==='replay')throw error;if(this.sessions.get(key)===session){this.sessions.delete(key);this.verifiers.delete(key);await this.connectOn(from,route);}throw error;}
  if(plain.byteLength>96000)throw Error('computer_envelope_too_large');const signed=JSON.parse(plain.toString('utf8'));if(!signed||typeof signed!=='object'||Object.keys(signed).some(k=>!['device','to','ctr','ts','nonce','body','sig'].includes(k)))throw Error('computer_signed_field');const checked=this.verifiers.get(key)?.verify(signed);if(!checked?.ok)throw Error('computer_signature_refused');const control=JSON.parse(checked.body);if(control?.protocol==='girru-computer-control'){if(control.version!==1||Object.keys(control).sort().join(',')!=='body,protocol,version'||!control.body||typeof control.body!=='object'||Array.isArray(control.body)||!this.controlReceiver)throw Error('computer_control_refused');const generation=this.generation;void Promise.resolve().then(()=>{if(!this.wanted||generation!==this.generation)throw Error('computer_transport_generation_changed');return this.controlReceiver!(from,control.body);}).catch(error=>{this.error=/^computer_[a-z_]+$/.test(error?.message??'')?error.message:'computer_control_refused';});return;}const e=readEnvelope(control);
  const executionMember=member??await this.membership.repo.peer(from);if(!executionMember||executionMember.revoked)throw Error('computer_unapproved_execution_peer');if(e.sender!==from||e.target!==this.membership.identity.id||e.workspace!==this.membership.workspace||e.epoch!==Number(executionMember.epoch))throw Error('computer_envelope_authority');
  if(!this.wanted||this.generation!==frameGeneration)return;this.lastPaths.set(from,route.path);const pendingKey=from+':'+e.eventId,encoded=canonical(e),prior=this.pendingApplications.get(pendingKey);if(prior){if(prior.encoded!==encoded)throw Error('computer_event_changed');return;}if(this.pendingApplications.size>=256)throw Error('computer_application_capacity');const generation=this.generation,receive=this.receive,pending={encoded,generation};this.pendingApplications.set(pendingKey,pending);this.applicationInbound=this.applicationInbound.then(()=>{if(!this.wanted||generation!==this.generation)throw Error('computer_transport_generation_changed');return receive(e);}).catch((error:unknown)=>{{const m=error instanceof Error?error.message:'';console.warn('computer_message_refused',String((e as any)?.kind??'').slice(0,20),/^[a-z0-9_]{1,80}$/.test(m)?m:'unknown');}if(generation===this.generation)this.error='computer_application_frame_refused';}).finally(()=>{if(this.pendingApplications.get(pendingKey)===pending)this.pendingApplications.delete(pendingKey);});
 }
}
