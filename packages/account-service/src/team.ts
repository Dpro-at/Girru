/**
 * Team (TEAM-ACCESS-01, boards ST2t): the owner invites a person with a one-person link; the person
 * signs in with their own account and claims it; the owner lets them in after picking the number both
 * computers work out. This service never sees the link secret (only a check of a value made from it),
 * never sees the number, the projects or any key: it keeps who invited whom, the state and dates, and
 * each account's public key so the owner's computer can lock project keys for the member.
 */
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import type {AccountStore} from './store.js';
import {exact,type AccountRow,type DeviceRow} from './contracts.js';
import {anchorDevice} from './people.js';

export const TEAM_OPERATIONS=['team.key','team.invite','team.invites','team.cancel','team.claim','team.state','team.confirm','team.remove','team.memberships','team.leave'] as const;
export type TeamOperation=typeof TEAM_OPERATIONS[number];
export const isTeamOperation=(op:string):op is TeamOperation=>(TEAM_OPERATIONS as readonly string[]).includes(op);
export const INVITE_LIFETIME_MS=3*24*3600_000;
const MAX_OPEN_INVITES=50,MAX_TEAM=1000,HANDOVER_MAX=24_000;
const ID=/^[a-f0-9-]{36}$/,HEX64=/^[a-f0-9]{64}$/,B64=/^[A-Za-z0-9_-]+$/;

interface InviteRow {id:string;owner_account:string;claim_check:string;status:string;created_at:number;expires_at:number;member_account:string|null;member_fingerprint:string|null;claimed_at:number|null;joined_at:number|null;ended_at:number|null;handover:string|null;people_link:string|null}
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
const same=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));

export class Team {
  constructor(private store:AccountStore,private now:()=>number,private profile:(accountId:string)=>{public_id:string}){}
  private confirmed(c:{account:AccountRow;device:DeviceRow}){if(c.device.approved_via==='google'&&c.device.id!==anchorDevice(this.store,c.account.id))throw Error('account_device_unconfirmed');}
  private invite(id:unknown){if(typeof id!=='string'||!ID.test(id))throw Error('account_input_invalid');return this.store.one<InviteRow>('SELECT * FROM team_invites WHERE id=?',id);}
  private mine(id:unknown,owner:string){const r=this.invite(id);if(!r||r.owner_account!==owner)throw Error('account_team_unavailable');return r;}
  private keyOf(accountId:string){return this.store.one<{public_key:string;fingerprint:string}>('SELECT public_key,fingerprint FROM team_account_keys WHERE account_id=?',accountId);}
  private publicId(accountId:string){return this.profile(accountId).public_id;}
  /** Links past their end close by themselves: open or claimed but not let in within 3 days. */
  private expire(){this.store.run("UPDATE team_invites SET status='closed',ended_at=?,handover=NULL WHERE status IN ('open','claimed') AND expires_at<=?",this.now(),this.now());}
  private ownerView(r:InviteRow){return {inviteId:r.id,state:r.status,createdAt:r.created_at,expiresAt:r.expires_at,claimedAt:r.claimed_at,joinedAt:r.joined_at,memberId:r.member_account?this.publicId(r.member_account):null,memberFingerprint:r.member_fingerprint,memberPublicKey:r.member_account?this.keyOf(r.member_account)?.public_key??null:null};}

  /** Runs inside the service's request transaction, after the caller's device is approved. */
  run(context:{account:AccountRow;device:DeviceRow},operation:TeamOperation,payload:any){
    const me=context.account.id;this.expire();
    switch(operation){
      /* The account's public key (made on the owner's computer; its private half is locked with the Girru password). */
      case 'team.key':{exact(payload,['publicKey']);this.confirmed(context);
        if(typeof payload.publicKey!=='string'||payload.publicKey.length<40||payload.publicKey.length>6000||!B64.test(payload.publicKey))throw Error('account_input_invalid');
        const old=this.keyOf(me);if(old&&old.public_key!==payload.publicKey)throw Error('account_team_key_exists');
        if(!old)this.store.run('INSERT INTO team_account_keys(account_id,public_key,fingerprint,set_at) VALUES(?,?,?,?)',me,payload.publicKey,sha(payload.publicKey),this.now());
        return {fingerprint:sha(payload.publicKey)};}
      /* A new one-person link. The owner's computer keeps the secret; this service keeps sha256(claim proof) only. */
      case 'team.invite':{exact(payload,['claimCheck']);this.confirmed(context);
        if(typeof payload.claimCheck!=='string'||!HEX64.test(payload.claimCheck))throw Error('account_input_invalid');
        const n=(sql:string,...p:unknown[])=>Number(this.store.one<any>(sql,...p)?.n);
        if(n("SELECT COUNT(*) n FROM team_invites WHERE owner_account=? AND status IN ('open','claimed')",me)>=MAX_OPEN_INVITES||n("SELECT COUNT(*) n FROM team_invites WHERE owner_account=? AND status='joined'",me)>=MAX_TEAM)throw Error('account_team_capacity');
        const id=randomUUID(),at=this.now();
        this.store.run("INSERT INTO team_invites(id,owner_account,claim_check,status,created_at,expires_at) VALUES(?,?,?,'open',?,?)",id,me,payload.claimCheck,at,at+INVITE_LIFETIME_MS);
        return {inviteId:id,expiresAt:at+INVITE_LIFETIME_MS};}
      case 'team.invites':{exact(payload,[]);this.confirmed(context);
        return {invites:this.store.all<InviteRow>("SELECT * FROM team_invites WHERE owner_account=? AND status IN ('open','claimed','joined') ORDER BY created_at DESC LIMIT 1100",me).map(r=>this.ownerView(r))};}
      case 'team.cancel':{exact(payload,['inviteId']);this.confirmed(context);const r=this.mine(payload.inviteId,me);
        if(r.status!=='open'&&r.status!=='claimed')throw Error('account_team_unavailable');
        this.store.run("UPDATE team_invites SET status='closed',ended_at=?,handover=NULL WHERE id=?",this.now(),r.id);return {closed:true};}
      /* The person who opened the link: the first account that proves the secret holds the invitation. */
      case 'team.claim':{exact(payload,['inviteId','claimProof']);this.confirmed(context);
        if(typeof payload.claimProof!=='string'||!HEX64.test(payload.claimProof))throw Error('account_input_invalid');
        const r=this.invite(payload.inviteId);
        if(!r||!same(sha(payload.claimProof),r.claim_check))throw Error('account_team_invite_unknown');
        if(r.owner_account===me)throw Error('account_team_own_invite');
        if(r.status==='closed'||r.status==='removed'||r.status==='left')throw Error('account_team_invite_ended');
        if(r.member_account&&r.member_account!==me)throw Error('account_team_invite_taken');
        const key=this.keyOf(me);if(!key)throw Error('account_team_key_missing');
        if(r.status==='open')this.store.run("UPDATE team_invites SET status='claimed',member_account=?,member_fingerprint=?,claimed_at=? WHERE id=?",me,key.fingerprint,this.now(),r.id);
        return {inviteId:r.id,state:r.status==='open'?'claimed':r.status,expiresAt:r.expires_at,ownerId:this.publicId(r.owner_account),ownerFingerprint:this.keyOf(r.owner_account)?.fingerprint??null};}
      /* The person polls; once let in, the sealed handover (made for their key on the owner's computer) is given once. */
      case 'team.state':{exact(payload,['inviteId']);this.confirmed(context);const r=this.invite(payload.inviteId);
        if(!r||r.member_account!==me)throw Error('account_team_unavailable');
        const handover=r.status==='joined'?r.handover:null;
        if(handover)this.store.run('UPDATE team_invites SET handover=NULL WHERE id=?',r.id);
        return {state:r.status,handover};}
      /* The owner picked the number: let in (with the handover sealed for the member) or close for good. */
      case 'team.confirm':{exact(payload,['inviteId','letIn','handover']);this.confirmed(context);const r=this.mine(payload.inviteId,me);
        if(r.status!=='claimed'||!r.member_account)throw Error('account_team_unavailable');
        if(payload.letIn!==true){if(payload.letIn!==false||payload.handover!==null)throw Error('account_input_invalid');this.store.run("UPDATE team_invites SET status='closed',ended_at=?,handover=NULL WHERE id=?",this.now(),r.id);return {state:'closed'};}
        if(typeof payload.handover!=='string'||payload.handover.length>HANDOVER_MAX||!B64.test(payload.handover))throw Error('account_input_invalid');
        this.store.run("UPDATE team_invites SET status='joined',joined_at=?,handover=?,people_link=? WHERE id=?",this.now(),payload.handover,this.linkPeople(me,r.member_account),r.id);
        const key=this.keyOf(r.member_account)!;
        return {state:'joined',memberId:this.publicId(r.member_account),memberPublicKey:key.public_key,memberFingerprint:key.fingerprint};}
      case 'team.remove':{exact(payload,['inviteId','confirmed']);this.confirmed(context);if(payload.confirmed!==true)throw Error('account_input_invalid');const r=this.mine(payload.inviteId,me);
        if(r.status!=='joined')throw Error('account_team_unavailable');
        this.end(r,'removed');return {state:'removed'};}
      /* The member's side: the teams this account is in, and the ones that ended (so its computers wipe them). */
      case 'team.memberships':{exact(payload,[]);this.confirmed(context);
        return {teams:this.store.all<InviteRow>("SELECT * FROM team_invites WHERE member_account=? AND status IN ('joined','removed','left') ORDER BY created_at DESC LIMIT 200",me).map(r=>({inviteId:r.id,state:r.status,ownerId:this.publicId(r.owner_account),ownerFingerprint:this.keyOf(r.owner_account)?.fingerprint??null,joinedAt:r.joined_at,endedAt:r.ended_at}))};}
      case 'team.leave':{exact(payload,['inviteId','confirmed']);this.confirmed(context);if(payload.confirmed!==true)throw Error('account_input_invalid');const r=this.invite(payload.inviteId);
        if(!r||r.member_account!==me||r.status!=='joined')throw Error('account_team_unavailable');
        this.end(r,'left');return {state:'left'};}
    }
  }
  /** Both are added to each other's People once let in (the only way tasks travel between accounts). Returns the link id
   *  when the team made it, so it goes again when the membership ends; a link they made themselves stays. A block stays. */
  private linkPeople(a:string,b:string):string|null{
    const rows=this.store.all<{id:string;status:string}>("SELECT id,status FROM people_links WHERE (from_account=? AND to_account=?) OR (from_account=? AND to_account=?)",a,b,b,a);
    if(rows.some(r=>r.status==='linked'||r.status==='blocked'))return null;
    for(const r of rows)this.store.run('DELETE FROM people_links WHERE id=?',r.id);
    const id=randomUUID();
    this.store.run("INSERT INTO people_links(id,from_account,to_account,status,code_seed,created_at,expires_at,linked_at) VALUES(?,?,?,'linked','',?,0,?)",id,a,b,this.now(),this.now());
    return id;
  }
  private end(r:InviteRow,state:'removed'|'left'){
    this.store.run('UPDATE team_invites SET status=?,ended_at=?,handover=NULL,people_link=NULL WHERE id=?',state,this.now(),r.id);
    if(r.people_link)this.store.run('DELETE FROM people_links WHERE id=?',r.people_link);
  }
  forget(accountId:string){this.store.run('DELETE FROM team_invites WHERE owner_account=? OR member_account=?',accountId,accountId);this.store.run('DELETE FROM team_account_keys WHERE account_id=?',accountId);}
}
