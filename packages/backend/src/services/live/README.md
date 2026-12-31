# GenVR Live and OBS

Local development only. Use a matching Studio build with the broadcast frame acknowledgement. An older pinned runtime cannot serve these looks. A normal browser preview does not control OBS.

## Owner controls

On the computer running Girru, enable the OBS WebSocket server and authentication in Tools → WebSocket Server Settings. Apply the change and use port 4455. Keep authentication enabled even on a private network. Unlock the Vault and enter the password only in Connect OBS. The host stores it as a sealed extra after successful authentication. Never paste it into chat.

Save the Live, choose existing window, camera and microphone inputs, and approve the displayed version. The canvas must match 1920 × 1080 or 1080 × 1920. A missing video source leaves the artwork visible. The microphone control targets an existing OBS input. Verify the audio mix in OBS. Changing a look in the editor is a preview until the owner applies the saved version again.

The six scenes are Starting, Live, Guest, Break, Ending and Privacy. Cover selects the opaque Privacy scene without window or camera. Microphone mute is separate. Only the owner can uncover, record, unmute, start or end the stream. Check the destination in OBS before confirming. A lost control connection does not stop output. Check OBS directly if the connection drops.

## Local integration

POST /api/genvr/obs accepts only the command union in control.ts from an authenticated local owner. No raw OBS commands are exposed. A start, end or removal requires a one-use confirmation bound to the intent, applied version and scene for 120 seconds. Cover needs none, runs beside any other action and outranks it: an action that began before it cannot bring the picture or a sound back. A start that failed is stopped only when OBS announced it as Girru's own; a stream the owner starts in OBS is never stopped by that. Output status follows OBS events and reconnect status. The Studio bridge offers status, approval requests, cover and explicit program scene requests. It does not expose credentials, confirmation IDs or device names.

Each application builds new scenes off air. The browser decodes the embedded background into a bitmap and waits for fonts and layout. Visible pages also wait for frame callbacks. Hidden sources acknowledge readiness without a compositor frame because Chromium can suspend both animation frames and HTML image decoding off air. A state request is insufficient. For an on-air replacement the host creates a disabled copy of the new browser input in the current owned scene, positions it outside the canvas and enables it. It checks showing status and two consecutive nonblank 32 × 18 PNG samples of that new artwork input only. These samples are processed in memory and never returned to the page or agent. The host checks the program identity again before switching. It removes the temporary item after the transition or on failure. Off-air scenes skip this extra step.

The host switches the current owned program only after every replacement is ready, retains the old sources during the transition and retires only owned scene UUIDs. A failed load leaves the current program untouched. The per-owner database book contains composition identifiers and geometry, never temporary addresses. Reapply after a host restart. The clock uses a common start time and recovers elapsed output time on reconnect.

To repeat the hidden Chromium regression, set LIVE_TEST_KITS to the matching Studio kits directory and run `node --import tsx --test test/live-hidden.test.mjs` from the backend with Chrome and playwright-core available.

The isolated rehearsal uses a pretend peer and test data. It cannot certify native capture, a real broadcast, a real Vault or the OBS compositor. Review those separately before release. Platform comments and alerts are examples in the editor only.
