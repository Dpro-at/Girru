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
| `kem.ts` | Hybrid key encapsulation X25519 + ML-KEM-768 (FIPS 203) |
| `signatures.ts` | Composite signatures Ed25519 or P-256 + ML-DSA-65 (FIPS 204); both parts must verify |
| `password.ts` | Argon2id password keys (RFC 9106) with a refused-below minimum |
| `store-signature.ts` | Signed Store index: `index.sig.json` covers index.json + setups.json, with key id, sequence number and expiry; refuses tampering, rollback, expiry and unsigned-after-signed |
| `at-rest.ts` | Stored secrets (saved credentials, Settings API keys, and the encrypted columns of tool approvals, phones and the phone identity, team results, task contracts, task runs and step results via `rowPlace(table, column, id)`) as gq1 bound to their place (purpose + id/provider), key derived from ENCRYPTION_KEY. Reading accepts both formats; writing gq1 and the background re-seal (`services/at-rest-reseal.ts`, with a rollback to the older format) only when `GIRRU_AT_REST_GQ1=on` |
| `phone/protocol/e2e.ts` (suite g2) | Computer↔computer sessions with a hybrid key agreement (ECDH P-256 + ML-KEM-768) and a per-peer downgrade lock (`devices/transport.ts`). Opened by profiles made with g2 on (`config/profile-defaults.ts`, new profiles) or with `GIRRU_LINK_G2=on`; `=off` keeps g1; always answered; a peer that never spoke g2 gets g1 for a while. Phones stay on g1. See `packages/relay/PROTOCOL.md` |
| `devices/group-signature.ts` | Group documents (membership snapshots, account membership, witness requests and answers) get an ML-DSA-65 signature next to P-256 when the key has a seed (keys made from Q6b on); both must verify; per P-256 key, once dual-signed, P-256-only is refused (`<data>/devices/group-signatures.json`). See `packages/relay/PROTOCOL.md` |
| `file-seal.ts` | Files of any size encrypted in 1 MiB AES-256-GCM chunks (`GQF1`); each chunk is bound to the file's label, its index and the end, so changed, reordered, cut or moved files fail. Used for backups (`services/backups.ts`, recovery code in `services/backup-recovery.ts`) |
| `signing-key-file.ts` | The owner's offline signing key, encrypted with a passphrase (Argon2id + gq1) |
| `trust-roots.ts` | Public keys pinned in Girru; empty = Store signatures not checked yet |
| `self-test.ts` | Round trip of every primitive, for a start-up check |
| `node-pq.ts` | Typed access to Node's ML-KEM, ML-DSA and Argon2 functions |

Rules every caller follows:

- The reader names the algorithms it accepts; anything else fails (`unknown_alg`, `downgrade`).
- Every failure throws `QslError` with a code; messages never contain keys or plaintext.
- Record a key's seal count if it must survive restarts, and rotate to a new key id before the limit.

Signing tools for the owner: `scripts/store-signing.ts` (Store index) and `scripts/update-signing.ts` (app update sums, a separate key; the app's checker is `packages/desktop/src/update-signature.cjs`), each keygen / sign / verify.

Tests: `test/qsl-core.test.mjs`, `test/qsl-store-signature.test.mjs`, `test/qsl-secrets-keychain.test.mjs`, `test/qsl-backup-recovery.test.mjs`, `test/qsl-at-rest.test.mjs`, `test/qsl-at-rest-rows.test.mjs`, `test/qsl-link-g2.test.mjs`, including known-answer tests against NIST ACVP
vectors for ML-KEM-768 and ML-DSA-65 (`test/fixtures/qsl`).
