-- Migration 225: this computer's standing in its account after the sign-in there ended (COMPUTERS-PAGE-01)
--
-- dpro_account_standing  one row per local owner. state: 'ask' (the account was not asked yet), 'removed', 'refused' or 'ended'.
--                        Bound to one registration (computer ID and key): with any other registration it says nothing.
--                        No secret is kept. A new sign-in to the account deletes the row.
-- Date: 2027-01-01

CREATE TABLE IF NOT EXISTS dpro_account_standing (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_public_key TEXT NOT NULL,
  state TEXT NOT NULL,
  state_at INTEGER,
  ended_at INTEGER NOT NULL
);
