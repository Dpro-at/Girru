/** Why a Google sign-in did not reach the account, in the few words the screens have. */
export type SignInReason = 'unreachable' | 'attention' | 'cancelled' | 'refused';

/** The account was not reached, or it answered that it cannot answer now. */
const UNREACHABLE = new Set(['account_unreachable', 'account_rate_limited', 'account_service_starting', 'account_response_refused', 'account_response_bound',
  'account_metadata_restore_locked', 'account_store_closed', 'account_google_exchange_unavailable']);

export function signInReason(error: unknown): SignInReason {
  const code = error instanceof Error ? error.message : '';
  if (/^(account|device|google)_[a-z_]*cancelled$/.test(code)) return 'cancelled';
  if (UNREACHABLE.has(code)) return 'unreachable';
  if (/^(device_google_|google_|account_google_)/.test(code)) return 'refused';
  return 'attention';
}
