# Girru desktop app

Electron shell for Girru. One window, one instance.

- **This computer:** the app starts the Girru backend on the bundled
  Node runtime, on `127.0.0.1` with a random port and a fresh per-launch token
  that every request must carry. The UI bridge (`packages/core-ui/scripts/application-server.cjs`)
  runs inside the app on a second random loopback port and adds the token; the
  page never sees it. Before starting, a read-only check looks for an existing
  owner in known data folders or your saved workspace, and Girru picks the
  workspace by itself: the saved one, else the newest one with an owner (an
  earlier installation is found again after a reinstall). There is no welcome
  page: the window opens on **Sign in**, or on **Create your account** when no
  account exists yet; the two link to each other. A saved workspace that no
  longer opens never switches to another account silently, and unreadable data
  is never treated as new: the start page explains it and offers
  **Choose another workspace…** or **Start a new workspace** beside it.
  *File → Choose Workspace…* switches by hand.
- **An existing Girru:** *File → Connect to an Existing Girru…* opens a sheet in
  the window (no separate window) and opens another Girru after checking its
  setup endpoint, by its `https://` address (or `http://` on this computer, for
  example through an SSH tunnel). Nothing runs locally then. Its first owner
  pastes the private setup link printed by `girru setup` on that computer.
- **Sign-in only in the app:** opening the local Girru address in an ordinary
  web browser shows “Open Girru on this computer” instead of a sign-in form.
- **Quit** (menu, Cmd/Ctrl+Q or closing the window) stops the backend first:
  an IPC shutdown request, then a forced stop after 15 s. The backend also
  stops by itself when the app's IPC channel closes (crash, force quit).

The selected workspace path is saved in `desktop.json`'s sibling `workspace.json`.
Existing legacy `.data` workspaces retain their original working directory and
legacy store paths. No database or key is moved or merged. A fresh workspace
lives under `<userData>/workspaces/<id>`; older desktop data lives in the OS app-data folder (`~/Library/Application Support/Dpro/data`
on macOS); the redacted backend log in `…/Dpro/logs/backend.log`.

## Run from source

```sh
# once: a live core-ui candidate build (no dev quick-login)
(cd ../core-ui && node scripts/build.cjs --candidate --live-entry)
npm start
```

### Dev mode with live reload

```sh
npm run dev
```

Starts the app from source in a separate development profile (`~/.girru-dev-profile`, or `GIRRU_PROFILE_DIR`), never the installed app's data, and keeps it in step with your edits:

- **Screens** (`packages/core-ui/src`): served by a local Vite server through the app's own server; a saved file shows in the window in about two seconds. No UI build is needed.
- **Backend** (`packages/backend/src`): a saved file restarts the local engine; the window comes back on the same address, so you stay signed in.
- **Desktop and the app's UI server** (`packages/desktop/src`, `packages/core-ui/scripts`): a saved file starts the app again.

Before the owner account exists, each reload gets a fresh setup code by itself. `GIRRU_DEV_UI_PORT` picks the live UI port (default 41522; the app's server uses the next port). Dev mode is never turned on in a packaged app.

From the repository root, `npm run girru:dev` does the same.

#### On a copy of your own data

```sh
npm run dev:real
```

Copies the installed Girru's data (macOS `~/Library/Application Support/Dpro`, Windows `%APPDATA%\Dpro`, Linux `~/.config/Dpro`, or `GIRRU_REAL_PROFILE`) into `~/.girru-dev-real` and runs dev mode on that copy, so you sign in with your own account and see your own agents and chats. The copy's saved workspace points at its own copied folder: the installed app's data is never opened or changed. Caches and the saved list of found workspaces are left out. The computer's own keys and its account connection (`device-custody`, `device-witness-metadata`) are left out too: they stay with the installed app, and the copy signs in to the account by itself when it needs it. A copy made before this change still holds the installed app's account connection; make a new copy with `--refresh`. Quit the installed Girru first, so its data is copied in one piece. The copy is made once and kept between runs; `npm run dev:real -- --refresh` copies your data again and replaces the old copy. From the repository root: `npm run girru:dev:real` (add `-- --refresh` to copy again). Only workspaces kept inside the installed app's folder can be copied this way.

## First run

Sign-in is the first step (**Account**) of *Set up Girru*. A new owner chooses **Continue with Google** or enters name, email and password. The current Terms of Use and Privacy Policy published at girru.dev are shown only for a new Girru account, and the backend checks the accepted version again before creating the owner. **Already have a Girru account? Sign in** adds this computer to an account used on another computer (Google). Who Girru is for and what the company does are asked in the next setup step. With email and password the Terms come first; **Cancel** returns without creating anything. With Google, Girru first asks Google who you are. When the account service recognizes the email as an existing Girru account, Girru signs in directly with no Terms page and offers the existing device setup when a compatible computer is available. When the email is new to Girru, or the service cannot check, the Terms open next: the account is created only after the reader reaches the end of both documents, checks the agreement box, and chooses **Agree and continue**. **Cancel** stops the Google sign-in and creates nothing. Girru reads the policy from girru.dev first. When the site cannot be reached (no internet, or a connection blocked or inspected by antivirus or a company proxy), it uses the approved copy that was pulled from girru.dev when the app was built, checked with the same rules. A site that answers with a missing, changed or unapproved policy still blocks account creation, and so does a bundled copy that fails the checks. The local engine trusts the certificates the computer trusts, as a browser does. A returning sign-in on a computer that is already set up never shows the Terms.

The local backend verifies the published version and content digest again before it creates a new account. After successful authentication it records the accepted version, digest, effective date, language, policy URLs, and acceptance time against the local user. This receipt contains no chat content, Google token, or IP address, and is deleted with the local user. It is not a central account-service receipt. Existing signed-in Google account linking is unchanged.

First run reviews discovered files, AI tools, the team, and optional phone pairing. To run a model on this computer, choose Ollama under **AI tools**, select a model, and use **Install** to start the command in the setup terminal. The second-computer path finishes at **AI tools** after choosing **Same as**. Approve the transfer on the source computer and apply it in **Computers**.

### Slow first start

The first start on a new computer can take a few minutes (Windows antivirus scans every file, and the database is set up for the first time). Girru waits while the engine keeps making progress and shows that the first start can take a few minutes. It stops a start only when the engine stays silent for two minutes or runs past fifteen minutes in total.

## Local app build

Use the repository's Node 24 toolchain and install from the desktop lockfile. The local `scripts/plist-compat` adapter exposes the patched plist parser to both CommonJS and default ESM imports used by the macOS packaging tools. Keep it with the package manifests when staging a clean install. Run `node --test test/build-dependencies.test.cjs` after packaging dependency updates.

```sh
npm run stage      # compiles the backend and copies Node, runtime modules, UI and the server/desktop language files into payload/
npm run stage:code # optional: bundles the Code editor (Nabu, ../../../nabu-code) into nabu-runtime/
npm run dist:mac   # DMG + ZIP in release/  (dist:win = NSIS, dist:linux = AppImage)
```

Every `dist:*` build first runs `scripts/check-bundle-inputs.cjs`. Code and GenVR are Store apps: core releases build without either runtime. Girru downloads a reviewed archive, checks its exact size and SHA-256, and unpacks it into its own app runtime folder. Removing GenVR removes its program files while keeping projects, worlds and account settings. A manual restart is required when the running host cannot restart automatically. Developer checkouts may still use `core-ui/scripts/prepare-genvr.cjs` for the pinned local SDK; it is not copied by `stage`. The input check refuses a partially staged optional runtime. `npm run stage:code` remains available for developer editor builds.

The payload compiles backend TypeScript to JavaScript at build time and preserves
its adjacent runtime assets. Packaged startup needs no TypeScript loader. Only
production packages listed in the backend lockfile are copied; TypeScript, tsx
and esbuild stay out of the payload, as do stale installed packages and native
prebuilds for other platforms. Staging requires an already installed TypeScript
compiler in the backend or core-ui development dependencies; it downloads nothing.
Installed runtime package paths and versions must match the lockfile; staging
refuses drift before replacing the previous payload. The bridge uses Node built-ins
only. Extension Node entries must be JavaScript; their frontend source files are
build inputs and are not executed by the backend. macOS builds
use ad-hoc signing only; they are not notarized. Windows builds are unsigned.

### First open after downloading

- **macOS:** Control-click Girru.app and choose **Open**, then confirm **Open** once.
  If macOS still blocks it, open **System Settings → Privacy & Security** and choose
  **Open Anyway** for Girru. This is the expected first-open warning for an app
  that has not been notarized; do not remove system protections globally.
- **Windows:** On SmartScreen, choose **More info → Run anyway** for the Girru
  installer only if it came from the official Girru release page.

### Updates

The installed app looks for a new published Girru release once a day and never
updates by itself. When one is ready, an **Update** button appears in the top bar.
Pressing it asks once, then Girru downloads the release file for this computer from
the official Girru releases on GitHub, checks it against the release's
`SHA256SUMS-<platform>.txt`, and makes a backup of your data first. Once the
owner's update key is pinned in `src/update-signature.cjs`, that sums file must
also match `SHA256SUMS.sig.json`, a statement signed with the update key (Ed25519
and ML-DSA-65, NIST FIPS 204, both must verify) for exactly this version; a
missing or changed signature, another version or an older statement than one
this computer already took is refused. The update key is not the Store key, is
kept offline by the owner and is used with
`packages/backend/scripts/update-signing.ts`; CI never signs.

- **macOS:** the new Girru.app replaces the running one and Girru starts again.
- **Windows:** Girru closes, the installer runs silently into the same folder and
  opens Girru again.
- **Linux, or a run from source:** the update page links to the release instead.

Release files are checked by checksum only; the builds are not code-signed (see above).

The installer does not report a fabricated percentage. When Girru launches, its
Starting window names the current checks (“Checking the installation files…”,
“Starting the local service…”, and “Looking for an existing workspace…”); the
window stays open while each real stage completes.

## Tests

```sh
npm test   # process lifecycle with a stand-in backend, settings, setup code
```


## Current release pipeline

Use the **Current Desktop Release** workflow in `.github/workflows/desktop-release.yml`. It builds the shared `core-ui`, backend and Electron shell for macOS Apple Silicon, macOS Intel, Windows x64 and Linux x64. Root Next.js sources and the Tauri bootstrap installer are retired. The legacy release workflows intentionally refuse to build.

The workflow uses Node 24.21.0 and package lockfiles, runs UI/import/desktop retention tests, prunes backend development dependencies, stages the bundled runtime and verifies its dependencies from outside the checkout. Test quick-login builds are refused independently of any private local account configuration. Installers have platform-specific SHA256 manifests. A normal manual run only uploads build artifacts; `publish_draft` creates a draft only after every platform passes. Public publication is a separate release review. macOS builds are ad-hoc signed but not notarized; Windows builds are unsigned.

Updates replace application binaries while retaining the selected workspace and operating-system profile. Never package a developer database, `.data`, `.env`, local account configuration or live keys. Do not migrate or merge existing workspaces as part of installation. Existing installations must retain their saved workspace selection; ambiguous discovery requires an explicit choice rather than creating another owner.

For packaging diagnostics, the workflow platform selector can verify one platform independently. Draft publication is allowed only with the default all-platform selection.

### Browser (inside the Girru window)

Browser pages open inside the Girru window. Each tab is a sandboxed `WebContentsView` that uses Girru's own Chromium (no Node, no preload, context isolation) and is placed over the Browser page's content area; no tab ever opens a window of its own, and links that ask for a new window open as a new tab. Chrome Web Store extensions are not supported. The page hides the view while a Girru menu or request covers it.

Your tabs share one sign-in store; each agent works in its own tab with its own sign-in store, and agent tabs can reach only public web addresses (never this computer or the private network, by name or after DNS). Camera, microphone, location and notification requests from any site ask the owner in Girru; agents cannot allow them. Downloads go to `Downloads/Girru`; agent downloads always ask the owner, and owner downloads ask unless turned off in Settings › Apps › Browser. The user agent sent to sites omits the Electron and Girru names.

`/api/browser/app` is handled by the local UI bridge after an authenticated-owner check. Its closed command schema does not accept executable paths, connection credentials, arbitrary scripts or agent identities. Agents use their tabs through a loopback-only broker (the backend receives only the fixed `DPRO_BROWSER_CONNECTION_FILE` location; each agent gets its own connection file and token), which drives the tab with Chromium's protocol on that tab only; Girru never opens a remote-debugging port. One agent acts in a tab at a time, and Take over pauses agents in that tab until the owner gives it back. `DPRO_BROWSER_PROFILE` can choose a dedicated browser data directory for local trials.

New owner tabs open Girru's start page: a search field (Google, DuckDuckGo, Bing or Brave, chosen in Settings › Apps › Browser) and shortcuts. Eight suggested shortcuts ship with their icons inside Girru; a site the owner adds keeps its own icon, fetched once with a separate session that has no sign-ins and reaches public addresses only. The bookmarks bar under the address field saves pages with the star (⌘D) into the bar, a folder or Other bookmarks; ⇧⌘B shows or hides it. Shortcuts and bookmarks are kept in the browser data directory (`start.json`, `bookmarks.json`). Agents may list them and change them only after the owner agrees.

The chat button (⌘J) opens Girru's chat beside the page. The page (title, address without its query, selected text and readable text, marked as untrusted website content) goes with a message only while This page is on; a chat started there shows as From Browser. Right-click inside a page offers Ask Girru, Add task, Save to memory, Watch this page, Add to start page and Inspect. Inspect (or ⌥⌘I) docks Chromium's developer tools under or beside the page inside the Girru window. Each agent tab keeps a History of what its agents did there (never typed text).

Settings › Apps › Browser › Agents and work keeps the owner's Browser rules for each Girru agent, whatever program it thinks with (`agent-rules.json` in the browser data directory): whether it may use Browser; its sign-ins (its own, shared with its department, or the owner's for listed sites only); which sites it may open (all public sites or only listed ones); whether the owner is asked before it sends a form, pays or buys, or posts (all on by default); and whether its own sign-ins are cleared when its tab closes. The broker enforces them for every request and action, and agents can read their own rules (`browser_rules`) but never change them. An agent's page links to its rules.

Programs on this computer such as Playwright (`connectOverCDP`) or Playwright MCP (`--cdp-endpoint`) can use Browser through a loopback Chrome DevTools Protocol relay whose address carries a random token (Settings › Apps › Browser › Programs on this computer: on by default, Copy address). It is not a debugging port: a program sees only the tabs it opened, with their own sign-ins and public addresses only, never the owner's tabs or Girru's window; inside a page only page-level protocol commands pass, and Girru never opens files on this computer for it. The owner can take its tabs over or turn the door off.

### Agent Connect channels

Channels use the existing Agent Connect package as a separate Store app. The core includes the web channel and a small configuration/security host, with no Agent Connect, Telegram, WhatsApp or Graph provider dependencies in its production payload. Settings › Channels opens the Store when the app is missing. The Store uses pinned npm archives and no install scripts; optional Python providers still need their own explicit setup. Removal stops channels while retaining settings, credentials, delivery history and provider state. Re-adding keeps channel choices and does not switch disabled channels on.

### Optional Call Center, Trading and Browser

The core payload omits Twilio and Puppeteer. Call Center installs its reviewed provider program from the Store; it preserves old phone data through the existing backup-first namespace migration. Trading installs its existing practice renderer while the trusted paper proof and ledger host remain in Girru. Browser is a separate Store app: until it is added, the Browser page and its settings are hidden (the in-window Browser above is the planned single engine; the older Puppeteer engine is still what the Store item installs until it is replaced). All three use owner-controlled activation in My apps and require a restart when indicated. Removal retains data and permissions and retires active hosts.

Trading renderer code is trusted same-origin application code, not an isolated third-party sandbox. Adding the app does not by itself grant paper execution authority. Browser Get installs only the program and pinned SDK archives, without downloading Chrome or importing browser profiles. A compatible cached browser or absolute operator `GIRRU_BROWSER_EXECUTABLE` is required.


## Application icons

Windows, macOS, and Linux use the rounded white Girru icon. The shared
interface uses the transparent mark in `packages/core-ui/src/girru-mark.png`.

The desktop master is `build/icon.png`, a 1024 × 1024 non-interlaced RGBA PNG
with unfiltered rows. From `packages/desktop`, run
`node scripts/make-icons.cjs` to regenerate the ICO and ICNS, then run
`node --test test/icons.test.cjs` to verify the assets.

## Uninstall

*Girru → Uninstall Girru…* (macOS), *File → Uninstall Girru…* (Windows, Linux) or *Settings → About → Uninstall Girru…* opens a three-step window: **Your data** (Keep my data — the default — or Delete my data from this computer, with *Make a backup now*), **Remove** (typing `DELETE` is required to delete) and **Done**. Only folders Girru made inside its own app-data folder are deleted; other workspace folders are listed and kept, and backups sent elsewhere stay there. On macOS the app goes to the Trash; on Windows the uninstaller runs after Girru closes. Uninstalling from Windows Settings asks the same question (No, keep the data, is the default) and never asks or deletes during an update.

## Report a problem

The flag at the end of the title bar, **Help › Report a Problem…** and **⌥⌘B** (Ctrl+Alt+B on Windows) open one sheet:

1. Connect GitHub once (GitHub's device sign-in; the sign-in is kept encrypted on this computer and can be disconnected in Settings › Account).
2. Write what happened. The page name, Girru version and system are always added; errors from the window and the last 10 minutes of the log are added unless switched off.
3. See exactly what is sent. Keys, tokens, passwords, emails, phone numbers, home folders and IP addresses are removed on this computer first.
4. Send. The report opens as an issue in the public reports list (numbered `R-<n>`, separate from the project's own issues) under the sender's GitHub name. Pictures can be added on GitHub afterwards.

At most five reports an hour are sent. Agents can only prepare a draft (MCP tool `problem_report`); the person always sends it. Builds without the reports app id show "Reports are not open yet".
