# QSL — shared crypto layer (internal)

Status: in use for the signed Store index, keychain-sealed secrets (on from the
start for new desktop profiles), encrypted backups with a recovery code and gq1 secrets at rest (off
by default). Device links and the
remaining stored secrets move onto it later, one at a time, with migrations.

Built only on Node's own `crypto` (Node 24, OpenSSL 3.5+). No other library.

| File | What it does |
|---|---|
| `algorithms.ts` | Closed list of algorithm ids, `QslError`, strict encoding helpers, canonical JSON |
| `envelope.ts` | `gq1:` encrypted records (AES-256-GCM). Purpose, context, key id and algorithm are bound as additional data; random 96-bit nonces with a per-key seal limit; no plaintext fallback |
| `hkdf.ts` | Sub-keys with HKDF-SHA256, info `girru-qsl/v1/<purpose>` |
| `kem.ts` | Hybrid key encapsulation X25519 + ML-KEM-768 (FIPS 203); X25519 + ML-KEM-1024 (category 5) for team keys |
| `signatures.ts` | Composite signatures Ed25519 or P-256 + ML-DSA-65 (FIPS 204), and Ed25519 + ML-DSA-87 (category 5) for team keys; both parts must verify |
| `password.ts` | Argon2id password keys (RFC 9106) with a refused-below minimum |
| `store-signature.ts` | Signed Store index: `index.sig.json` covers index.json + setups.json, with key id, sequence number and expiry; refuses tampering, rollback, expiry and unsigned-after-signed |
| `at-rest.ts` | Stored secrets (saved credentials, Settings API keys, and the encrypted columns of tool approvals, phones and the phone identity, team results, task contracts, task runs and step results via `rowPlace(table, column, id)`) as gq1 bound to their place (purpose + id/provider), key derived from ENCRYPTION_KEY. Every profile writes gq1. At start `migrateAtRest()` (`services/at-rest-reseal.ts`) moves older values once; when nothing failed it writes `<data>/at-rest-gq1.json`, and from then on older values in a known place are refused. The rollback `resealAtRest('legacy')` removes that file first |
| `phone/protocol/e2e.ts` (suite g2) | Computer↔computer sessions with a hybrid key agreement (ECDH P-256 + ML-KEM-768) and a per-peer downgrade lock (`devices/transport.ts`). Opened by every computer, no switch; always answered; a peer that never spoke g2 (an older Girru) gets g1 for a while. Phones stay on g1. See `packages/relay/PROTOCOL.md` |
| `devices/group-signature.ts` | Group documents (membership snapshots, account membership, witness requests and answers) get an ML-DSA-65 signature next to P-256 for every key (older keys get a seed at the next start); both must verify; pinned at setup (own keys when unlocked, the group key from the owner invitation's `authorityPq` fingerprint after the check code), else on first use; once pinned, P-256-only is refused (`<data>/devices/group-signatures.json`). See `packages/relay/PROTOCOL.md` |
| `memory/encryption/envelope.ts` (memory) | Memory values, wrapped member data keys and recovery records (memory encryption, off unless `GIRRU_MEMORY_ENCRYPTION=on`) are sealed as gq1 with an HKDF-SHA256 subkey per seal (random 16-byte salt carried in the key id `m1.<salt>`, info `girru-qsl/v1/memory.<purpose>.v1`); owner, member, record, field and key id are the gq1 context. The older JSON envelope is still opened, read only. Benchmark: `test/bench/memory-envelope.bench.mjs` |
| `vault/` (Vault, VAULT-01) | The owner's secrets manager. The Vault key is wrapped by an Argon2id key from the passphrase, by the recovery code and (Touch ID) by a quick key kept with the desktop keychain. Each item has its own key; details and secret are separate gq1 records bound to `[vaultId, itemId, kind]`, so a changed, swapped or moved item fails. Shares (`gvs1:`) use a hybrid KEM (X25519 + ML-KEM-768) to the receiver's Vault address (`gva1:`), an HKDF share key and a composite ML-DSA-65 + Ed25519 signature; versions are checked, so a replay is refused. Agents go through `vault/gate.ts` |
| `file-seal.ts` | Files of any size encrypted in 1 MiB AES-256-GCM chunks (`GQF1`); each chunk is bound to the file's label, its index and the end, so changed, reordered, cut or moved files fail. Used for backups (`services/backups.ts`, recovery code in `services/backup-recovery.ts`) |
| `signing-key-file.ts` | The owner's offline signing key, encrypted with a passphrase (Argon2id + gq1) |
| `trust-roots.ts` | Public keys pinned in Girru; empty = Store signatures not checked yet |
| `self-test.ts` | Round trip of every primitive; run by the Security status page (`../status.ts`) at first read, once a day and on Check now |
| `node-pq.ts` | Typed access to Node's ML-KEM, ML-DSA and Argon2 functions |

Rules every caller follows:

- The reader names the algorithms it accepts; anything else fails (`unknown_alg`, `downgrade`).
- Every failure throws `QslError` with a code; messages never contain keys or plaintext.
- Record a key's seal count if it must survive restarts, and rotate to a new key id before the limit.

Signing tools for the owner: `scripts/store-signing.ts` (Store index) and `scripts/update-signing.ts` (app update sums, a separate key; the app's checker is `packages/desktop/src/update-signature.cjs`), each keygen / sign / verify.

Tests: `test/qsl-core.test.mjs`, `test/qsl-store-signature.test.mjs`, `test/qsl-secrets-keychain.test.mjs`, `test/qsl-backup-recovery.test.mjs`, `test/qsl-at-rest.test.mjs`, `test/qsl-at-rest-rows.test.mjs`, `test/qsl-link-g2.test.mjs`, `test/qsl-vault.test.mjs`, `test/qsl-vault-routes.test.mjs`, `test/qsl-vault-import.test.mjs`, `test/security-status.test.mjs`, including known-answer tests against NIST ACVP
vectors for ML-KEM-768 and ML-DSA-65 (`test/fixtures/qsl`).
