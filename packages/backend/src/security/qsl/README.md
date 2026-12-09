# QSL — shared crypto layer (internal)

Status: **internal foundation, not wired to any stored data or network path.**
Nothing in Girru uses it yet; later steps move secrets, backups, Store
signatures and device links onto it one at a time, with migrations.

Built only on Node's own `crypto` (Node 24, OpenSSL 3.5+). No other library.

| File | What it does |
|---|---|
| `algorithms.ts` | Closed list of algorithm ids, `QslError`, strict encoding helpers, canonical JSON |
| `envelope.ts` | `gq1:` encrypted records (AES-256-GCM). Purpose, context, key id and algorithm are bound as additional data; random 96-bit nonces with a per-key seal limit; no plaintext fallback |
| `hkdf.ts` | Sub-keys with HKDF-SHA256, info `girru-qsl/v1/<purpose>` |
| `kem.ts` | Hybrid key encapsulation X25519 + ML-KEM-768 (FIPS 203) |
| `signatures.ts` | Composite signatures Ed25519 or P-256 + ML-DSA-65 (FIPS 204); both parts must verify |
| `password.ts` | Argon2id password keys (RFC 9106) with a refused-below minimum |
| `self-test.ts` | Round trip of every primitive, for a start-up check |
| `node-pq.ts` | Typed access to Node's ML-KEM, ML-DSA and Argon2 functions |

Rules every caller follows:

- The reader names the algorithms it accepts; anything else fails (`unknown_alg`, `downgrade`).
- Every failure throws `QslError` with a code; messages never contain keys or plaintext.
- Record a key's seal count if it must survive restarts, and rotate to a new key id before the limit.

Tests: `test/qsl-core.test.mjs`, including known-answer tests against NIST ACVP
vectors for ML-KEM-768 and ML-DSA-65 (`test/fixtures/qsl`).
