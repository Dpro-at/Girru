/**
 * What this computer knows about its place in the account after the sign-in there ended.
 * A session refusal does not say whether the owner removed this computer, so the question is kept until the
 * account answers it. Only the account's own answer ever says "removed": no answer, an older service or an
 * unknown registration stays "signed out". Local work, chats and memory are not touched by any of this.
 */
import {q} from '../repositories/sql-steps.js';
import type {Standing} from './protocol.js';

export type StandingState = 'ask' | 'removed' | 'refused' | 'ended';
export interface StandingRow {user_id: string; origin: string; account_id: string; device_id: string; device_public_key: string; state: StandingState; state_at: number | null; ended_at: number}
/** The session that ended. Without a family the question is about the registration this computer is linked with now. */
export interface EndedSession {origin: string; accountId: string; deviceId: string; familyId?: string}

/** Keep the question, but only for the registration and session this computer is still linked with: a newer sign-in wins. */
export async function keepQuestion(userId: string, end: EndedSession, now = Date.now()): Promise<void> {
  await q.run(`INSERT INTO dpro_account_standing(user_id,origin,account_id,device_id,device_public_key,state,state_at,ended_at)
    SELECT user_id,origin,account_id,device_id,device_public_key,'ask',NULL,? FROM dpro_local_principals
    WHERE user_id=? AND origin=? AND account_id=? AND device_id=? AND (?='' OR approved_family_id=?)
    ON CONFLICT(user_id) DO UPDATE SET origin=excluded.origin,account_id=excluded.account_id,device_id=excluded.device_id,
      device_public_key=excluded.device_public_key,state=excluded.state,state_at=excluded.state_at,ended_at=excluded.ended_at`,
    now, userId, end.origin, end.accountId, end.deviceId, end.familyId ?? '', end.familyId ?? '');
}

/** The row of the registration this computer is linked with now; a row of an earlier or restored one counts as none. */
export async function readStandingRow(userId: string): Promise<StandingRow | null> {
  const row = await q.one<any>(`SELECT s.* FROM dpro_account_standing s JOIN dpro_local_principals p
    ON p.user_id=s.user_id AND p.origin=s.origin AND p.account_id=s.account_id AND p.device_id=s.device_id AND p.device_public_key=s.device_public_key
    WHERE s.user_id=?`, userId);
  return row ? {...row, state_at: row.state_at === null ? null : Number(row.state_at), ended_at: Number(row.ended_at)} : null;
}

/** Write the answer to exactly the question that was asked; a newer sign-in or a newer question makes it late, and it is dropped. */
export async function keepAnswer(asked: StandingRow, answer: Standing): Promise<void> {
  const state: StandingState = answer.standing === 'removed' || answer.standing === 'refused' ? answer.standing : 'ended';
  await q.run("UPDATE dpro_account_standing SET state=?,state_at=? WHERE user_id=? AND state='ask' AND device_id=? AND device_public_key=? AND ended_at=?",
    state, state === 'ended' ? null : answer.at, asked.user_id, asked.device_id, asked.device_public_key, asked.ended_at);
}
