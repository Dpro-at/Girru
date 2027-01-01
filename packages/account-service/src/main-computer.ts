/**
 * The main computer: the one of the owner's computers that receives what friends send.
 * For the owner's own work all computers are equal. It never changes by itself: with one confirmed
 * computer that one is kept as main, with several the owner is asked, and a removed one is asked about again.
 */
import type {AccountStore} from './store.js';
import type {AccountRow, DeviceRow} from './contracts.js';

export type MainState = 'set' | 'ask' | 'gone';
export interface MainComputer {state: MainState; deviceId: string | null; changedAt: number | null}

/** Computers their owner confirmed; one that only signed in with Google may never receive friends' things. */
export function confirmedComputers(store: AccountStore, accountId: string): DeviceRow[] {
  const first = store.one<{id: string}>("SELECT d.id FROM accounts a JOIN devices d ON d.id=a.bootstrap_device_id AND d.account_id=a.id WHERE a.id=? AND d.status='approved'", accountId)?.id;
  return store.all<DeviceRow>("SELECT * FROM devices WHERE account_id=? AND status='approved' ORDER BY registered_at,id LIMIT 64", accountId)
    .filter(d => d.approved_via !== 'google' || d.id === first);
}

/** Runs inside a transaction: the only confirmed computer is kept as main, so a second one never moves it. */
export function mainComputer(store: AccountStore, accountId: string, now: number): MainComputer {
  const account = store.one<AccountRow>('SELECT * FROM accounts WHERE id=?', accountId);
  const computers = confirmedComputers(store, accountId);
  const kept = account?.main_device_id ?? '';
  if (kept) {
    const there = computers.some(d => d.id === kept);
    return {state: there ? 'set' : 'gone', deviceId: there ? kept : null, changedAt: account!.main_changed_at || null};
  }
  if (computers.length !== 1) return {state: 'ask', deviceId: null, changedAt: null};
  keepMain(store, accountId, computers[0].id, now);
  return {state: 'set', deviceId: computers[0].id, changedAt: now};
}

export function keepMain(store: AccountStore, accountId: string, deviceId: string, now: number) {
  store.run('UPDATE accounts SET main_device_id=?,main_changed_at=? WHERE id=?', deviceId, now, accountId);
}
