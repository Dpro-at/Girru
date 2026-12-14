-- TEAM-ACCESS-01: team invitations by link and team members. Metadata only: the link secret,
-- project names, the access list and every key stay on the owner's computers and the owner's server.
CREATE TABLE IF NOT EXISTS team_account_keys(account_id TEXT PRIMARY KEY REFERENCES accounts(id),public_key TEXT NOT NULL,fingerprint TEXT NOT NULL,set_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS team_invites(id TEXT PRIMARY KEY,owner_account TEXT NOT NULL REFERENCES accounts(id),claim_check TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('open','claimed','joined','closed','removed','left')),created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,member_account TEXT REFERENCES accounts(id),member_fingerprint TEXT,claimed_at INTEGER,joined_at INTEGER,ended_at INTEGER,handover TEXT,people_link TEXT);
CREATE INDEX IF NOT EXISTS team_invites_owner ON team_invites(owner_account,status);
CREATE INDEX IF NOT EXISTS team_invites_member ON team_invites(member_account,status);
