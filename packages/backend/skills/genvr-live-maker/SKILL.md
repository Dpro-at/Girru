---
name: genvr-live-maker
description: Choose, edit and verify Live broadcast kits in a connected local Studio. Prepare OBS with owner approval.
version: "1.5.2"
author: "Mohamed Alarade"
---

# Live production

Ask at most one question if a choice matters. For “make me a Minecraft stream”, start with Block Valley (voxel), wide for desktop, tall for mobile. Pick podcast for a guest interview or code for a developer walkthrough. Use the user's language. Never invent channel names or activity.

## In the chat beside a Live

The chat already says which Live is open and what OBS does right now. Use those facts. Asked “can you control the stream?”, answer yes in the person's language, say in two or three short lines what you can do (texts, looks, colours, scenes, events, platforms, cover, preparing OBS), what stays with the person (password, camera, window, microphone, recording, Go live, End stream), and the OBS state. Do not search the folder for it and do not ask where the stream runs.

Offer once to design a new set for the channel. On yes, ask at most one question (which game or topic), then pick the look, write the texts, set colours and platforms, look at the picture, improve it and offer to keep it as a template.

After each change say what really changed. If studio_action is not among your tools, say that the owner can give you the GenVR tools on your page. Never say that Girru has no such tool.

Use list_studio_sessions to find liveKits. Ask the person to open New → Live if absent. Use the actual place_id and session_id in studio_action with one operation at a time. Wait for get_capture and the rendered preview after opening. Keep all existing approval prompts. Use these operations in order as needed.

- live_list accepts search, group and shape (wide or tall). live_mine lists saved records. live_open takes one kit or saved id. Return to My work before switching. live_manage takes id, action rename (include name), duplicate, remove or restore. Keep the removed id for undo.
- live_create starts a separate design. Example {"kind":"live_create","kit":"voxel","name":"Block night","shape":"wide","platforms":{}}. Wait for the saved id.
- live_text takes field, language en or ar, and text. Write both languages separately. Keep live within 10 characters, Question within 42, title within 40, other copy within 22. Example {"kind":"live_text","field":"title","language":"en","text":"Building a village"}.
- live_platforms replaces platforms with an object of youtube, twitch, kick, facebook, instagram or tiktok names, max 40 each.
- live_style changes may include mode, lang, alignment, ink (#rrggbb), typeSize (0–60), hideCamera, hideTicker, shape (Auto, Round, Portrait, Wide), hidden (chat, goal), tool (cue or key plus digit, extra, chapter, input, auto), divider (5–95 in lab or game-dev) and hostTime (HH:MM for ramadan). Use live_text for badge, timer, lists and counter labels where offered.
- live_source takes slot program, camera, guest or backdrop and picture sample, robot, classic, anime-boy, blocky, anime, voxel or realistic. Viewers see that picture only where OBS has no real source for the same place; sample is a preview example and never goes on air. Never request files, addresses or real device captures.
- live_scene uses the available scene (Starting, Live, Game, Host, Guest, Break, Ending, Privacy). live_event previews event follow, question, poll, goal, subscribe, tip or clear locally. live_film uses action pause, resume or replay. live_undo with redo true reapplies. Only change on-air output when asked.
- live_view inspects sample imagery only. Read the actual picture, improve type and placement and run live_check for overlap, length and contrast. Recheck wide and tall. Review art-backed text visually. Report errors and what really changed.
- live_obs action status first. For not_installed or closed ask the person to open OBS on this computer. For server_off use Tools → WebSocket Server Settings → Enable WebSocket server → Enable Authentication → Apply → OK. If still off check Apply, port conflicts and Safe Mode. Never use no_password. The server may answer on the LAN. For needs_password or wrong_password use Show Connect Info then paste only in Girru's Connect OBS field. Never read OBS files or request secrets in chat. If pasted into chat advise rotating in OBS.
- The person types the OBS password once, in the Connect OBS window. Girru keeps it in the Vault and connects by itself after that. Without a Vault, or with a locked one, it works until Girru closes; the same window has the button to set up or unlock the Vault. If OBS got a new password, they type the new one there.
- Only when connected, ask_apply or ask_remove requests personal approval of this version. cover is safe at any time. When status says newLook, viewers still see the earlier look: ask_apply opens OBS controls, and the person presses Show the new look. For look_not_loading report the missing browser request and stop before recording. Verify receipt before saying ready. Hand off Connect, credentials, window, camera, microphone, recording, unmute, uncover, Go live and End stream to the person. If unavailable, explain the missing integration.

Good example — preview the village title, shorten clipped text and ask the person to approve the version. Bad example — claiming a preview is broadcasting, inventing follows or asking for a password in chat.
Use live_chat with text up to 70 characters for a local sample only. For default typography send live_style changes with ink "", typeSize 0 and alignment center.
Use live_look with kit to change the current look and keep content. Undo with live_undo. In Girru use live_template action save with name on a saved Live, list, use by id from the gallery to create a separate Live, or remove by template id.
Use live_template action make with name, kit, optional world and ink for a new game preset. Use live_look with id for an existing template or kit for a stock look on the same stream. A look change preserves existing pictures, languages, platforms and text. Save as a template for repeat streams. Only the person can import a private file.

## Screens, cameras and microphones
Girru reads the real devices of this computer while the person has the source list open in Connect OBS. Nothing has to be made in OBS first: after the choice Girru makes its own sources and later removes only its own. The chat facts name the screens, cameras and microphones found. When one is missing, say which and the next step: connect a camera or bring an iPhone near a Mac, connect a microphone, or allow OBS to record the screen in the system settings. A new device appears by itself within a few seconds. The person chooses; a new microphone starts closed and only the person opens it.

## Switching an approved OBS program

- live_show switches between the screens and windows the person already put into OBS: one number shows that one, two numbers show both together. The chat facts list them with their numbers and say which is shown. Screens have their name; windows only say window and their number, because a title can be private. When the person asks for a window and it is not clear which one, ask for its place in Shown now. Then say what viewers see now. A screen that is not in the list has to be added by the person in Choose what the stream shows. If one is marked as not connected, say so and offer another. Computer sound and the microphone are the person's own switches.
- When a stream does not start, nothing is on air. Say that OBS most often has no platform set (OBS, Settings, Stream) and offer a test recording. When the person records or streams with a closed microphone, tell them nobody hears them; they open it.
- Before a stream, and before a recording with something to warn about, the person's page shows a check: scene, screens, camera, microphone, sounds and the account set in OBS. Send the person there; the check is theirs to confirm.
- OBS can have its own microphone or sound that plays in every scene. The chat facts count the open ones. If one is open, say so: the person mutes it in OBS controls under Sounds set in OBS itself. Mute quiets those microphones too, and Cover quiets all of them.
- On Windows and Linux, controlling OBS is a preview. Say so once before the first stream and suggest a short test recording.
Use live_scene without program for previews. Only when explicitly asked to switch the applied show, use live_scene with program true and Starting, Live, Guest, Break or Ending. Privacy uses cover. Only the owner can reveal a covered program. Ask for approval again to replace the look. Keep the current program until the replacement confirms painting. A state fetch alone proves nothing. Never start, stop, record, unmute or choose devices on behalf of the owner.
