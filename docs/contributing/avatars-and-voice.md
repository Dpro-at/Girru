# Avatars and voice

An avatar supplies visual identity; voice supplies speech. Neither changes personality, specialty or permissions.

Trace the active workspace component, backend audio/avatar service and desktop host together. Avatar routes include `packages/backend/src/api/routes/avatar.ts`; speech services include `packages/backend/src/services/audio-service.ts`. GenVR character authoring belongs in the [SDK contribution path](genvr.md), while Girru identity mapping and native permissions stay in the host.

Agent avatars use one library for 2D and 3D (`packages/backend/src/services/avatar-library.ts`, routes in `packages/backend/src/api/routes/agent-avatar.ts`, gallery in `packages/core-ui/src/AvatarSettings.tsx`). Items are 2D layer kits, 2D pictures, the owner's own uploads (stored as `own-<id>` folders) and 3D items: GLB/VRM models and GenVR bodies, which GenVR draws (`packages/core-ui/src/GenVRAvatar.tsx`). Each agent's avatar record also keeps the voice it speaks with (`action: "voice"`); without one, the Main Agent's voice is used. Every request body passes the same checks in `agent-avatar-contract.js`, `application-server.cjs` and `session.ts`, and agents reach the same actions through the MCP tool `workspace_avatar` with the same owner confirmation. “Pick at random” (`action: "use_random"`, `packages/backend/src/services/avatar-random.ts`) chooses from the gallery's usable items by side, gallery group or an avatar set already installed, and goes through the normal library-use path, so it is a new version with Undo.

On first launch, Girru downloads the 2D characters in the background alongside the memory helper. The footer percentage opens App Store → Downloads, where each transfer has its own progress bar. Interrupted transfers retry and can resume on restart. Pause, Stop and Forget are respected on later launches. Select **Resume** or **Download** to start again manually. After installation, **Preview characters** opens the local collections. Try a move or simulate speech without a microphone. Apply a character separately in Settings → Avatar → Choose or Change. Previewing never assigns an avatar.

The 2D gallery reads `GET /api/avatar-library` independently of the optional 3D catalogue. The owner-only `GET /api/avatar-library/:avatar/rig` accepts only `rin` and `maple` from the installed pack and returns an `images` map of 24 fixed base64 WebP parts. Keep the route and renderer allowlists in sync.

Inside GenVR there is no separate import: the avatar page's “Change avatar…” opens this same gallery (`choose-avatar` in `packages/core-ui/src/GenVRPage.tsx`), and its Upload button adds a GLB/VRM to the library (up to 250 MB) before GenVR uses it. GenVR converts a 3D upload once (`packages/core-ui/scripts/genvr-characters.cjs` keeps `genvr.glb` and `cover.webp` beside the upload) and keeps the file's real height. The portrait GenVR makes becomes the library card picture and, for an agent using that model, its face in Settings. Agents do the same through `workspace_avatar` (`add_to_library`, `use_avatar`) and, with a live Studio, GenVR's `user_avatar_library` (`list`, `assign`).

Document compatible formats, engine/platform requirements, asset provenance, local/cloud processing and costs. Use only recordings owned by the contributor or used with permission. Keep speech credentials and source recordings out of public fixtures unless deliberately licensed for that use.

Preserve explicit model/engine selection. Do not auto-download engines or models, request microphone/camera capture, or send media to a provider merely by opening a settings page. Test mute/leave/disable cleanup, late-response cancellation, safe file bounds and packaged resources. Actual OS permission and hardware acceptance are separate from synthetic audio tests.

Current capabilities depend on the source revision and release; do not infer availability from roadmap copy. See [testing](testing.md) and [core boundaries](core.md).

### Checking voice downloads

App Store → Downloads shows the system and processor used by the local engine, installed RAM and free space on the download volume. The owner-only `GET /api/downloads` reply includes `device` (platform, arch, cpu, ram and free) and per-item `platforms` and `needed`. Sizes are bytes. A null value means unavailable or inapplicable. Required space includes the remaining transfer, ZIP allowance where relevant and a 200 MiB margin. Each estimate is per download. Refresh after freeing space. Platform support does not guarantee that a model will fit in working memory.

Use Resume for interrupted voice model sets. Completed files are retained. Keep publisher redirects restricted to the exact HTTPS hosts in the catalogue and verify each file against the pinned revision.
