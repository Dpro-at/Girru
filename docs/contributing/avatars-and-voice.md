# Avatars and voice

An avatar supplies visual identity; voice supplies speech. Neither changes personality, specialty or permissions.

Trace the active workspace component, backend audio/avatar service and desktop host together. Avatar routes include `packages/backend/src/api/routes/avatar.ts`; speech services include `packages/backend/src/services/audio-service.ts`. GenVR character authoring belongs in the [SDK contribution path](genvr.md), while Girru identity mapping and native permissions stay in the host.

Agent avatars use one library for 2D and 3D (`packages/backend/src/services/avatar-library.ts`, routes in `packages/backend/src/api/routes/agent-avatar.ts`, gallery in `packages/core-ui/src/AvatarSettings.tsx`). Items are 2D layer kits, 2D pictures, the owner's own uploads (stored as `own-<id>` folders) and 3D items: GLB/VRM models and GenVR bodies, which GenVR draws (`packages/core-ui/src/GenVRAvatar.tsx`). Each agent's avatar record also keeps the voice it speaks with (`action: "voice"`); without one, the Main Agent's voice is used. Every request body passes the same checks in `agent-avatar-contract.js`, `application-server.cjs` and `session.ts`, and agents reach the same actions through the MCP tool `workspace_avatar` with the same owner confirmation. “Pick at random” (`action: "use_random"`, `packages/backend/src/services/avatar-random.ts`) chooses from the gallery's usable items by side, gallery group or an avatar set already installed, and goes through the normal library-use path, so it is a new version with Undo.

Document compatible formats, engine/platform requirements, asset provenance, local/cloud processing and costs. Use only recordings owned by the contributor or used with permission. Keep speech credentials and source recordings out of public fixtures unless deliberately licensed for that use.

Preserve explicit model/engine selection. Do not auto-download engines or models, request microphone/camera capture, or send media to a provider merely by opening a settings page. Test mute/leave/disable cleanup, late-response cancellation, safe file bounds and packaged resources. Actual OS permission and hardware acceptance are separate from synthetic audio tests.

Current capabilities depend on the source revision and release; do not infer availability from roadmap copy. See [testing](testing.md) and [core boundaries](core.md).
