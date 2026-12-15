# Girru relay

A small, stateless server that passes end-to-end encrypted messages between
Girru on your computer and the Girru phone app when the two cannot reach each
other directly. It is the last path the phone tries: local network first, then
a direct connection, then the relay.

The relay is open source so anyone can check what it does: **it passes sealed
envelopes and stores nothing.** The full protocol and threat model are in
[PROTOCOL.md](PROTOCOL.md).

## What it sees and keeps

- **Sees:** device ids and their public keys (to check who is connecting), the
  allow lists devices send, IP addresses, and the size and time of each
  envelope.
- **Keeps:** only an in-memory list of live connections. When a device
  disconnects, its entry is gone. When the process stops, everything is gone.
- **GIF search (optional):** the search word passes through to GIPHY and is
  forgotten; only a per-address count for the hourly budget stays in memory.
- **Never:** message content, files, private keys or session keys. No database,
  no files written, no message logs. Envelopes for a device that is offline are
  dropped and the sender is told; the computer keeps and resends.

The test `test/no-content-written.test.mjs` runs the relay in empty folders,
pushes marked messages through it and fails if any of them shows up on disk or
in its output.

## Run it locally

Needs Node.js 20 or newer. No extra packages: the relay uses only Node's
built-in modules.

```bash
cd packages/relay
npm run build
npm start                       # listens on 127.0.0.1:41540
```

Settings (environment variables):

| Variable | Default | Meaning |
|---|---|---|
| `GIRRU_RELAY_URL` | `ws://<host>:<port>/v1` | This relay's public name, as devices dial it (for example `wss://relay.example.org/v1`). Devices sign it in their hello, so it must match their configured address |
| `GIRRU_RELAY_HOST` | `127.0.0.1` | Interface to bind |
| `GIRRU_RELAY_PORT` | `41540` | Port (`0` = any free port) |
| `GIRRU_RELAY_MAX_ENVELOPE_BYTES` | `1048576` | Largest envelope |
| `GIRRU_RELAY_MESSAGES_PER_SECOND` | `50` | Steady message rate per connection |
| `GIRRU_RELAY_BYTES_PER_SECOND` | `4194304` | Steady byte rate per connection |
| `GIRRU_RELAY_MAX_CONNECTIONS` | `10000` | Live connections in total |
| `GIRRU_GIPHY_KEY` | (none) | Turns on the GIF search below. Never printed |
| `GIRRU_GIF_PER_HOUR` | `60` | GIF searches per client address per hour |
| `GIRRU_GIF_TOTAL_PER_HOUR` | `3000` | GIF searches per hour for the whole relay (protects the shared key) |
| `GIRRU_APNS_KEY_B64` | (none) | Turns on iPhone pushes: the Apple `.p8` key as base64 (the relay reads no files). Never printed |
| `GIRRU_APNS_KEY_ID`, `GIRRU_APNS_TEAM_ID` | (none) | The 10-character key id and team id from Apple |
| `GIRRU_APNS_TOPIC` | `dev.girru.app` | The app's bundle id |
| `GIRRU_FCM_SERVICE_ACCOUNT_B64` | (none) | Turns on Android pushes: the Firebase service account JSON as base64. Never printed |
| `GIRRU_RELAY_TRUST_PROXY` | (off) | `1` = take the client address from the last `X-Forwarded-For` entry, the one your proxy adds; set it only behind your own proxy |

`GET /health` answers `ok`. Devices connect with WebSocket at `/v1`.

### Push notifications

With the Apple and/or Firebase settings above, a computer can ask the relay to
wake a phone that is away (`{t:"push"}` in [PROTOCOL.md](PROTOCOL.md)). The
relay passes the phone's token and the sealed notice to Apple or Google and
forgets both; Apple and Google see only a neutral line and an encrypted blob.
Without the settings the relay answers `off` and phones get notices only while
Girru is open. Self-hosters need their own Apple and Firebase keys for their own
app build.

### GIF search

With `GIRRU_GIPHY_KEY` set, `GET /v1/gif/search?q=<word>` lets Girru apps find
GIFs for agent replies without shipping a key. The relay adds its key, always
asks GIPHY for rating `g`, and answers only `{ "data": [{ "id", "title", "rating" }] }`.
The search word is not logged or stored, and each client address has an hourly
budget. Without the key the path answers `404` and the apps reply without GIFs.

## Self-hosting

Step-by-step server setup (systemd service, Caddy or nginx, updates):
[deploy/DEPLOY.md](deploy/DEPLOY.md).

Companies and advanced users can run their own relay; our servers are then not
involved at all.

- Keep the relay bound to `127.0.0.1` and put a TLS reverse proxy in front of
  it (so devices connect with `wss://`). Forward WebSocket upgrades for `/v1`.
- Turn off access logs in the proxy, or keep them free of request bodies (the
  relay itself logs nothing).
- The relay holds no state, but both devices of a pair must reach the same
  relay process, so run one relay per name for now.
- Set `GIRRU_RELAY_URL` to the public `wss://` address and point Girru on
  the computer and the phone app to that same address.

## Tests

```bash
cd packages/relay
npm test          # node:test, everything on 127.0.0.1
npm run typecheck
```

## Package layout

| File | What it is |
|---|---|
| `src/relay.ts` | The relay: hello check, allow lists, pairing ids, forwarding, limits |
| `src/websocket.ts` | Minimal WebSocket server framing on Node built-ins |
| `src/main.ts` | Command-line entry point |
| `src/e2e.ts` | Device-side reference code: identity keys, session handshake, envelope seal/open, signed commands with replay rejection and pairing lifetime. Used by the computer; the phone apps match its bytes |
| `PROTOCOL.md` | Protocol and threat model |
| `deploy/` | Server deploy guide, systemd unit, Caddy and nginx examples |
