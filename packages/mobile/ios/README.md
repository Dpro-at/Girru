# Girru for iPhone

The iOS shell of the Girru phone app. It is a small native app (SwiftUI and
UIKit, iOS 17+) that shows the same screens as Girru on your computer, plus the
parts only a phone can do: pairing by QR code, the app lock, keys in the
Secure Enclave, and push notifications you can approve from the lock screen.

**Status: unverified until built.** This code has not yet been built in Xcode
or run on an iPhone. The pure-Swift core (protocol, pairing, lock rules) is
built and checked on a Mac with the Command Line Tools, and it talks to the
computer's reference code (see "Checks" below). Everything that needs UIKit,
the camera or the iOS SDK is checked only by careful review until the first
Xcode build.

Only Apple frameworks are used: no CocoaPods, no Swift packages from outside
this folder.

## How it works

- **App lock, always on.** Every launch, and every return after a short time in
  the background, asks for Face ID or Touch ID, with the phone passcode as
  fallback. The owner can shorten the re-lock time (immediately, 15 s, 30 s,
  1 min) but there is no way to turn the lock off. A phone without a passcode
  cannot open Girru. The app is covered in the app switcher.
- **Pairing.** Scan the QR code from Settings › Phone on the computer, pick
  how long the pairing lasts without use (30, 60, 90 or 120 days, or never
  expires, shown with a warning) and send. The computer answers with a signed
  check challenge; only then does the phone show the 6-digit code. Check that
  both screens show the same code, then click Approve on the computer. The QR
  code renews on the computer every 2 minutes: if it runs out before the
  computer answered, the phone asks you to scan the new one. Scan once, stay paired: each
  use starts the time again, and the app never asks to scan while the pairing
  is valid. The computer is the final authority; if it refuses this phone
  (expired or removed), the app shows the pairing screen with a short reason.
- **Keys.** The phone's identity key is a P-256 key created inside the Secure
  Enclave: it cannot be copied off the phone and signs only while the app is
  unlocked. The same key also does the ECDH that unwraps the notification key
  in the welcome (the protocol binds it to the identity key), so there is no
  second key. Sensitive actions ask for Face ID again before the key signs.
- **Your computer's screens.** A web view shows the computer's own screens.
  They load only from `girru-app://computer/`, a scheme the app answers itself
  by fetching each file through the authenticated end-to-end session. The web
  view never loads core-ui over `http` or `https`, so nobody else on the
  network can serve a page into the app. Links to other sites open in Safari.
  Only the page's own built files (`assets/*.js|css|gif` and the notices) are
  kept on the phone, per computer build, so the chat page opens at once after
  the first time; `index.html` is asked for on every open and names the build.
  Chats, tasks, files and names are never kept: every `/api/` request goes to
  the computer. Forgetting the phone, an ended pairing or a fresh install
  deletes the kept files.
- **Opening screen.** Until the page has loaded, the app shows the Girru mark
  instead of a white page: "Connecting to …", "No internet connection" (a bar
  at the top, and the page opens by itself when the iPhone is back online), or
  "… is not answering" after 12 seconds with Try again. If the internet goes
  while the page is open, a bar says so and the screen stays.
- **Notifications.** The computer sends sealed, signed notices. A Notification
  Service Extension opens them on the phone and shows the real text; Apple and
  the relay see only a sealed blob. Anything that does not verify is shown as
  a neutral line. Approvals have Deny / Approve buttons; both need the phone
  unlocked, open Girru, and are signed behind the app lock.
- **Approval buttons trust only verified notices.** The extension records the
  approval id and its kind (normal or sensitive) from each notice that
  verified, in the Keychain. When a button is pressed, the app acts only on an
  id found in that record (each id once, for at most 24 hours), and takes
  "sensitive" from the record, never from the notification's own fields,
  which a forged push could set. Before signing, the app asks the computer
  over the session whether the approval is still waiting. The signed command
  carries the approval id, and the computer must check it is pending and was
  sent to this phone.
- **A new computer from the phone.** When a new computer of the owner's
  account waits for a Yes, the computer sends a `computer.join` notice and the
  card sits at the top of Approvals. The sheet shows the computer, how it
  signed in, when, its check code (for a computer that joined) and three
  numbers. Allow stays off until the owner picks the number the new computer
  shows, then asks Face ID and signs `computer.decide` with that number and
  the shown key; a wrong number stops the computer. Not me removes it.
  The notice has no lock-screen buttons. Lock-screen push is not built yet.
- **Full view before approve.** When the Approvals preview was cut short
  (`truncated` or `fullViewRequired`), the app fetches `approval.detail`, shows
  the full parameters (secrets masked by the computer) and signs Approve with
  that view's `paramsHash`. If the computer cannot give a full view
  (`full_view_unavailable`, `too_large`, `full_view_required`) the app tells
  the owner to approve on the computer.

The protocol is described in `packages/relay/PROTOCOL.md` (suite g1: ECDSA
P-256, ECDH P-256, HKDF-SHA-256, AES-256-GCM).

## Folder layout

| Folder | What is in it |
|---|---|
| `Sources/GirruCore` | Pure Swift, no UIKit: suite g1 crypto behind the `PairingCrypto` protocol, session handshake and envelopes, signed commands with counter, QR payload parser, pairing request / check challenge / check code / welcome and the phone-side pairing rules, session messages (reply, run, run.end) and approval full view, pairing lifetime, push notices, replay window, lock policy, web bridge and navigation rules. Built by both app targets and by `Package.swift`. |
| `App` | App entry, app delegate (push token, notification buttons), root view, app model, colors, Info.plist, entitlements, privacy manifest. |
| `Lock` | The app lock and the unlock screen (board P2), the app-switcher cover. |
| `Pairing` | Pairing screen (board P1), QR camera, typed-code sheet, pairing flow. |
| `Web` | The web host (`WKWebView`), the `girru-app://` scheme handler, the JavaScript bridge, the "Not paired yet" page. |
| `Push` | Push registration and the Approve / Deny notification categories. |
| `Storage` | Keychain wrapper, Secure Enclave identity, pairing store. |
| `NotificationService` | The Notification Service Extension target. |
| `Tests/CoreChecks` | Checks for `GirruCore`, runnable without Xcode. |
| `Tests/interop` | Runs a real handshake against the computer's reference code. |

## Generate the project

The Xcode project is generated from `project.yml` with
[XcodeGen](https://github.com/yonaskolb/XcodeGen) and is not committed. This
keeps the project readable and reviewable as text. XcodeGen is a build-time
tool only; nothing from it ends up in the app.

On a Mac with Xcode 15 or later:

```sh
cd packages/mobile/ios
xcodegen generate          # writes Girru.xcodeproj
open Girru.xcodeproj
```

### The demo

"Try the demo" on the pairing screen opens the same Chat, Approvals, Board, Agents
and terminal pages on a made-up company, without a computer and without a network.
Its files come from the core-ui build and are not committed. Make them **before**
`xcodegen generate`, also for every store build; an app built without them has no
demo button:

```sh
(cd packages/core-ui && npm run build -- --candidate --live-entry)
node packages/mobile/demo/prepare.mjs     # writes packages/mobile/ios/DemoPage
```

How it works and how to change the sample company: [`../demo/README.md`](../demo/README.md).

Without XcodeGen: create an iOS App project named Girru in Xcode, add the
folders above to it, add a Notification Service Extension target named
GirruNotificationService with the files listed under that target in
`project.yml`, and copy the build settings from `project.yml` (Info.plist and
entitlements paths, bundle ids, `GIRRU_KEYCHAIN_GROUP`).

Then in Xcode › Signing & Capabilities pick your team for both targets (never
commit the team id). Push Notifications and Keychain Sharing are already in the
entitlements files.

## Build and run

- Simulator: build and run the Girru scheme. The simulator has no Secure
  Enclave, so the app falls back to a software key kept in the Keychain behind
  user presence. Push notifications need a real iPhone.
- iPhone: pick the device and run. The first build asks for the team and
  creates the app ids.

## Checks (no Xcode needed)

```sh
cd packages/mobile/ios
swift run CoreChecks                       # all GirruCore checks
swiftc -typecheck Sources/GirruCore/*.swift Storage/*.swift   # quick type-check
```

`CoreChecks` is a plain executable because the Command Line Tools ship neither
XCTest nor the Swift Testing macros.

Interop with the computer's reference code (after `npm run build` in
`packages/relay`):

```sh
swift build --product CoreChecks
node Tests/interop/drive.mjs .build/debug/CoreChecks
```

It runs a full hs1 / hs2 handshake, sends a `g1.msg` envelope each way, and
has the computer's command gate accept a signed command from the Swift side
and refuse its replay.

## QR code payload

As in PROTOCOL.md "QR code":

```
girru://pair?v=1&cid=<computer device id>&ck=<computer public key>
            &pid=<pairing id>&ps=<pairing secret>&exp=<unix seconds>
            &relay=<wss://host/v1>&lan=<host:port>[,<host:port>…]&name=<computer name>
```

| Field | Meaning | Rule |
|---|---|---|
| `v` | protocol version | `1` |
| `cid` | computer device id | 43 characters base64url; must equal SHA-256 of `ck` |
| `ck` | computer identity public key | P-256 SPKI DER, base64url |
| `pid` | pairing id (relay mailbox) | `p_` + 43 characters base64url (32 bytes); the full text, `p_` included, is the HKDF salt of the pairing key |
| `ps` | pairing secret | 32 bytes, base64url |
| `exp` | expiry | at most 10 minutes ahead; the computer shows codes that run 2 minutes and renews them |
| `relay` | relay name | exactly `wss://<host>/v1` (TLS only, no user info, path or query); stored unchanged and compared byte for byte with the `relay` the relay names in its challenge; optional |
| `lan` | computer's local addresses | up to 4, private ranges or `.local` only; optional |
| `name` | computer name for display | up to 64 characters; optional |

At least one of `relay` and `lan` is required. Unknown fields are ignored,
repeated fields are refused.

The pairing request `g1.preq` (with its `sig`), the check challenge
`g1.pchal`, the check code, the welcome `g1.pwel` (with the wrapped
notification key) and the notice `g1.ntf` follow PROTOCOL.md byte for byte;
`Tests/CoreChecks/ReferenceVectors.swift` holds envelopes made by the
computer's reference code, and the checks open them. From iOS 26 the session
handshake is suite g2 (ECDH P-256 joined with CryptoKit ML-KEM-768, PROTOCOL.md
"Suite g2"); iOS 17 to 25 keep g1. `ReferenceVectorsG2.swift` (made by
`packages/mobile/tools/g2-vectors.mjs`) holds a g2 hello, the computer's answer
and a sealed message; the checks rebuild the hello byte for byte and open the
message. The phone may send
"never expires" only as "no wish" (the request allows 30, 60, 90 or 120); the
computer's welcome sets the final lifetime.

Phone-side rules (`PairingProgress`): the sealed request is made once and
resent unchanged, so the computer answers it with the same challenge; no code
is shown before a valid challenge for this phone; a different second
challenge ends the pairing; a welcome is refused until the code was shown;
until the challenge arrives a passed `exp` ends the attempt.

## Web bridge

core-ui calls `window.webkit.messageHandlers.girru.postMessage({...})`, which
returns a Promise. Only the main frame of `girru-app://computer` may call it;
the bundled "Not paired yet" page and any `http`, `https` or other origin are
refused. While the app is locked, only `lock.state` is answered; every other
message is refused with `locked`. Locking the app also closes an open scanner,
whose request then ends with `locked`. Only these messages are accepted (extra
fields are refused):

| Message | Reply |
|---|---|
| `{type: "lock.state"}` | `{locked, relockDelay}` |
| `{type: "auth.request", reason}` | `{ok}`, after a fresh Face ID / passcode check |
| `{type: "qr.scan"}` | `{text}` or `{cancelled: true}` |
| `{type: "push.permission", request?: true}` | `{status}`: `granted`, `denied` or `not-asked` |

`window.girruShell = {platform: "ios", bridge: 1, language: "system"}` is set
before the page loads, so core-ui can choose the phone layout. `language` is
this phone's choice in Settings › Account and general › Language (`system` or a
code from `locales/`); a change reloads the page. Appearance (System, Light,
Dark) is set on the app's windows, and the page follows it through
`prefers-color-scheme`; on the phone the page ignores the computer's own theme
and language.

## Device test checklist

Run on a real iPhone, with Girru on the computer on the same network and
through the relay:

1. **Lock.** Fresh install opens on the lock screen; Face ID unlocks; cancel
   keeps it locked; passcode works after a failed Face ID; with no passcode on
   the phone the app says so and does not open.
2. **Re-lock.** Background for less than the delay: no prompt. Longer: prompt.
   Set "immediately": prompt every time. The app switcher shows the cover,
   never content.
3. **Pair.** Scan the QR code, pick 30 days, send; the code appears only
   after the computer answers, and matches on both screens; approve on the
   computer; the computer's screens load. This is also the first real check
   that the Secure Enclave key can do the welcome's key agreement (else the
   app says it cannot finish pairing with its secure key). Wait more than 2
   minutes on the lifetime screen before sending: the app asks to scan the
   new code. Kill and reopen:
   still paired, no scan. Reboot the phone: still paired.
4. **Expiry.** On the computer, set the lifetime short or expire the phone: the
   app shows the pairing screen with the reason.
5. **Navigation.** A link to another site opens Safari; the app stays on the
   computer's pages.
6. **Push approve.** Lock the phone, trigger an approval on the computer: the
   lock screen shows the real text; Approve asks to unlock, opens Girru, and
   the computer records the approval. A sensitive approval asks Face ID again.
   A notice not signed by the computer shows only the neutral line, and its
   buttons (if a forged push has any) do nothing. An approval with long
   parameters opens the full view first; Approve there is what signs.
7. **Bridge while locked.** With the app locked, core-ui gets `locked` for
   everything but `lock.state`; a scanner open when the app locks closes.
8. **Revoke.** Remove the phone on the computer: the next use shows the pairing
   screen; old commands are refused.
9. **Keys.** Delete and reinstall the app: pairing is gone and must be done
   again.

## What is not done yet

- The connection to the computer (local network, direct, relay) comes with the
  computer connector task. Until then `PairingTransport`, `ComputerLink` and
  `CoreUISource` (behind the `girru-app://` scheme handler) are stubs that say
  plainly that the phone cannot reach the computer yet. The scheme handler is
  the only path for core-ui; there is no `http` fallback.
- Session messages (`reply`, `run`, `run.end` with `slow_link`, and
  `internal_error` shown as a plain failure) are read in `GirruCore`; the chat
  screens that use them come with the connector.
- "Type the code instead" checks the code's form only; PROTOCOL.md has no
  typed-code exchange yet.
- App icon: the Girru mark on white, same as the desktop icon (`App/Assets.xcassets/AppIcon.appiconset`, one 1024 px image, no transparency).
