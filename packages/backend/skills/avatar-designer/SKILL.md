---
name: avatar-designer
description: "Make an original talking avatar for an agent from a description or the owner's photo: a complete painted layer kit with mouth shapes, expressions, hand poses with in-between frames and a details file, checked and shown moving before the owner approves it"
metadata:
  agent-player:
    version: "0.9.1"
    author: "Mohamed Alarade"
    category: "creative"
    tags: ["avatars", "agents", "characters", "layers"]
    triggers: ["make an avatar", "design a character", "new avatar", "avatar from my photo", "make my agent a face"]
---

# Avatar designer

Use this when the owner asks in chat for a new look for an agent (or for themselves): from words, or from a photo they give.
The result is a 2D layer kit that Girru's player can blink, talk, change expression and (when the build has it) move the hands.
An avatar is only an appearance: never a new agent, account, permission, memory or personality change.

## Ground rules

- **Our own art only.** Never copy, trace or start from another project's characters, a famous character, a real brand or a celebrity. A photo is used only when the owner gives it, for themselves or with that person's consent.
- **Ask before anything leaves the computer.** Sending a photo or a prompt to an image service needs the owner's yes for that service. Paid generation needs the owner's yes first.
- **Discover before acting.** Check which image tools the active model or connected agents offer in this build, and what `workspace_avatar` can do (`status`, `gallery`). If no image tool is available, say so and stop; never claim to have generated something.
- **Nothing changes without the owner.** The kit is shown as a preview first. Putting it in use (`import_file` or `use_avatar`) needs `confirmed: true` after the owner says yes. The old avatar stays as a version for Undo. In a "Make your own…" chat (section 0) the owner opening that chat is the yes: apply with `avatar_design` there, and the owner's Undo notice brings the old one back.

## 0. In a "Make your own…" chat

The owner opens this chat from the avatar gallery (**Make your own…**) or an agent asks for it with `start_avatar_design`; it is an ordinary chat titled "Avatar for <agent>", with Codex already chosen. The app has already sent the first message: it asks for one full-body photo, shows the example picture and says the photo goes to Codex to draw.

- **Plain messages only.** No forms, cards, buttons or extra windows: short sentences and ordinary pictures. Show pictures only with `avatar_design` operation `show` (never image links or file paths in the text): the example photo `example:photo`, the styles `style:realistic`, `style:painted-3d` (our painted 3D look, like Mira), `style:cartoon`, `style:anime`, `style:pixel`, or a picture you saved in this chat's `show/` folder by its file name. Up to 8 pictures a message.
- **The photo is the OK.** A photo the owner sends in this chat may go to Codex to draw; nothing else is ever sent, and an agent never sends a photo on its own. If the photo is not a clear full-body picture, say what is missing in one sentence and ask again.
- **Then the style.** Show the five style pictures together and ask which one; the owner answers in words or describes their own style. (The style pictures are generic placeholders until approved samples replace them; never call them the result.)
- **Draw the kit** by the steps in sections 2–5 and the layer kit spec (full body, expressions, mouth shapes, eyes, hands), straight into this chat's `avatar/` folder as a Store kit: `avatar/avatar.json`, `avatar/cover.png`, `avatar/layers/` and `avatar/layers/expressions/`, named as section 5 says. Keep production pictures (contact sheets, checks) in `show/`.
- **Check alpha on light and dark** before applying: every layer alone and stacked, on a light and a dark backdrop (section 4). Save those check pictures in `show/` and show the important ones.
- **Apply, then show.** When the kit is complete and checked, call `avatar_design` operation `apply`. It is checked like a Store avatar (names, sizes, picture types, every face part) and used at once; the old avatar stays and the owner gets the usual Undo notice. A failed check names what to fix: fix it and apply again. Then show the result as pictures (head, half and full on light and dark).
- **Changes in words redraw only what changed.** "Shorter hair" redraws the hair layers, "a blue shirt" the body and arms; every other layer stays byte for byte. Apply again after the change.

## 1. Short brief (one question at a time)

When the owner starts from a photo, go straight to it (in a "Make your own…" chat follow section 0): ask for one full-body photo and describe a good one (standing, facing the camera, whole body from head to feet, arms a little apart from the body, plain background, even light, no hat or sunglasses). Show the approved example picture when the build has one. Then show the art styles as picture choices (realistic, painted 3D, cartoon, anime, pixel art, custom; only styles the active image tool can make well) and continue after the owner picks one. Each choice shows an original sample character in that style, a still picture and a short moving preview, so the owner sees how it looks and how it moves. Samples are generic characters, never the owner or another real person. A photo is never sent to an image service before the owner says yes to that service (in a "Make your own…" chat, sending the photo there is that yes).

Agree on: girl, boy or neutral; age range; art style (default: our painted 3D look); hair, skin and eye colours; clothes with **exact colour values** (for example suit `#202124`, shirt `#F6F6F6`); glasses or not.
From a clear full-body photo you may suggest build and stature in words (short/medium/tall; slender/medium/broad) and the owner can change it. Height and weight in numbers are only used when the owner gives them; never measure them from a photo.

## 2. Make it in fixed steps, each an edit of the approved master

Ask for one thing per prompt. Every later image is an **edit of the approved master**, never a new picture, with "change only <area>; keep every other pixel identical".

1. **Master:** the whole character, front view, standing, head to feet, neutral face, mouth closed, arms relaxed with a small gap from the body, transparent background, canvas 1024 × 2048 with the head and hair in the top third. Stop and show it; go on only after the owner likes it.
2. **Clean plates:** torso painted complete without arms (jacket side, shirt, edge); back hair continuing behind the head; the neck continuing up under the chin; face skin continuing up under the fringe.
3. **Mouth shapes by sound (visemes):** `rest`, `mbp` (lips pressed), `fv` (lower lip under the upper teeth), `o`, `u` (small round), `a` (open, jaw down), `e`, `i` (slightly wide, never a smile), `l` (L/T/D, tongue behind the teeth). Same lips, lip colour, corners and centre; only the opening and the jaw change. The widest shape shows no more teeth than a normal "ee". Talking must look like speech, not like opening and closing or laughing.
4. **Expressions:** smile, happy, laugh, thinking, surprised, shy, sad, worried, angry, wink. First the brows, lids and cheeks with the mouth closed; then the matching mouth.
5. **Hand poses with in-between frames:** rest, think (hand to chin or cheek), point, wave, explain (open palm). Each pose has at least five registered arm frames: rest (0 %), 25 %, 50 %, 75 %, final (100 %); add more where the elbow or hand turns fast. Each frame is an edit of the master; only the active arm and hand move; the sleeve starts at the shoulder seam; same sleeve colour as the body. Check the middle frames, not only the last one. The same rule applies to any later motion (nod, shrug): never a jump from start to end.
6. **Eyes:** open and closed for each eye.

Save every prompt, input and output beside the kit so it can be repeated.

## 3. Cut the layers (never erase, always feather)

- The face plate **keeps a neutral closed mouth**. Never erase a feature and paint over the hole.
- **Each mouth frame** = lips + an oval of its own shaded skin, about 1.3–1.5× the lip width. Alpha fades to 0 over about 15–20 px, and reaches 0 well before the frame's edge, so the corners taper to a point. All mouth frames share one box and one anchor (centre of the top lip).
- **Each expression** = a feathered patch (15–25 px) over brows, eyes and cheeks, cut from the edited picture so the skin matches; no rectangles. Its `_talk` version has the mouth area cleared so the speaking mouth sits on top.
- **Arms** overlap the shoulder by 10–20 px, hidden in a fold or seam, over a torso painted whole.
- Export from one master file and one colour profile: no colour fixes on single layers, straight alpha, the same canvas for every layer, transparent pixels filled with the nearest colour (no dark or white fringes), high quality so skin does not band.

## 4. Checks after every step (stop at the first failure and fix it)

- Show each new layer alone at 100 % and 200 %, on a light and a dark background: no box, no streaks, no hard or cut edge, no leftover old feature, no fringe.
- Stack it on the face: the join is invisible; skin and cloth colours equal the master.
- Mouths: flip through all frames quickly; the master stays registered; articulation changes, corners taper and teeth edges are smooth. Check that the quiet, rounded and consonant shapes read differently from a laugh.
- Body: the torso alone looks complete; the neck is one piece with no second chin; hands are adult size; each arm joins at the shoulder seam.
- Face position, eyes and mouth stay on the same pixels in every expression and pose.

## 4b. Draw for how it will move

The player animates the kit; the art must allow it.

**Motion follows the art style.** Record the style's motion profile in `avatar.json` (`motion`), and draw the frames it needs:

| Style | `motion` | How it moves |
|---|---|---|
| Realistic | `realistic` | small, smooth moves; many in-between frames; small mouth openings |
| Painted 3D | `painted` | medium smoothness; five frames per hand pose |
| Cartoon | `cartoon` | bigger, quicker moves with a little overshoot; clear mouth shapes |
| Anime | `anime` | poses held still between quick changes; fewer mouth shapes (`rest`, `a`, `o`, `i`); a fast blink |
| Pixel art | `pixel` | stepped frames with no easing, about 8 frames a second, whole pixels only |

Custom styles pick the nearest profile. Every profile still keeps the rules below.
- **Blink squashes the eye** toward the lid line, it never fades. So the open eye, the closed lid and the iris are separate, per side, with the whites painted empty under the iris.
- **Gaze moves the iris** inside the eye and under the upper lid. Paint the iris whole and the lid edge clean; keep the eye opening wide enough for small moves.
- **Talking follows the sounds of the spoken text**, timed to the voice, with small openings and short eased steps between shapes. So every mouth shape shares one box and anchor, and the open shapes show how far the jaw drops.
- **Expressions fade in over about an eighth of a second.** Their patches must blend while half visible: soft edges, matching skin, no hard shapes.
- **The body does not move** (owner's choice: breathing stretched the neck). Only the eyes blink, the mouth talks and, when the kit has an iris, the eyes look around. The neck and collar still overlap so no gap shows.
- **Hair is still; the head does not sway** (owner's choice). Hair layers still need painted underlap so nothing shows through.
- **Hand poses play their frames** forward with easing (about 12–15 frames a second) and backward to return to rest, while the face keeps talking. Every frame keeps the shoulder at the same place.
- **Gestures follow the speech, then rest.** While talking, the agent makes a gesture on a stressed word or a new idea, holds it about 1–2 seconds, and goes back to rest; the next gesture comes after a pause of about 2–5 seconds, never on every sentence. Silence or listening means rest.
- **Two gestures close together pass through a ready pose, not rest.** Draw one shared `ready` arm (hand raised to the waist, palm in, elbow bent about 90°) and make every pose's 25 % frame close to it. When the next gesture is due within about 1.5 seconds, the hand goes target → ready → next target; otherwise it returns fully to rest. Never cross-fade two arms; switch frames on one arm only.

## 4c. Optional motion clip (image to video)

Optional. Use it only for a motion that drawn keys cannot make believable (a wave, a turn of the hand, a reach): a short clip gives finer, more natural motion than drawn frames. The owner never needs it to use an avatar. A kit never holds a video file: the clip ships as one animated picture (below). A gesture clip carries no speech; talking comes from one talking take (4d).

- **Ask first.** Name the video service, say what is sent (the approved master only, never the owner's original photo unless they agree to that too), the cost or credits for each clip, and how many clips. Go on only after the owner says yes. Without a connected image-to-video tool, skip this section and draw the keys (4b).
- **One light background, kept.** The master and every clip use the same plain light grey background, chosen at the start. Never cut the background out of a clip: cutting leaves seams, cut hands and light lines and costs quality. Girru shows the clip on its own background and paints the avatar card in that colour, so the still layers and the clip match.
- **One gesture per clip, from the approved master.** Send only the approved master, and only after the owner approved the service and the cost. Every clip uses the same image, framing, clothes, light and background; only the gesture words change. Fixed camera (no pan, zoom or cut), the whole body and the whole hand in frame, 3–5 seconds, silent, mouth closed. The motion starts and ends at rest: when the model takes a first and a last frame, give the same rest image for both ends.
- **Name the side without doubt.** Write it both ways: "the character's own right hand, on the viewer's left". In the first wave clip the prompt said only "the viewer's right" and the model raised the other arm; check the side before approving a clip.
- **Make one clip, check it, then the next;** reuse a good clip instead of generating again.
- **Never mix clip pixels with painted layers.** The whole figure comes from the clip while it plays; cutting one arm out of a clip and laying it on the painted body was tried and rejected (unreal, choppy, seams).
- **Pack it as `<pose>_clip` with `scripts/split_motion_clips.py`.** Needs Python 3, `ffmpeg` and `img2webp` (libwebp) on this computer; run `--help` first. It never removes the background. Steps: (1) watch the clip and write down where each gesture starts and ends at rest (a person checks these times; one source may hold several gestures with a rest hold between them, e.g. clap then OK); (2) work out one fixed crop from the master-to-clip placement (`--crop width:height:x:y` in source pixels) so the figure lands exactly where the still layers are, and use the same crop for every gesture of that source; (3) run `python3 scripts/split_motion_clips.py <source.mp4> <out-folder> clap:0:4.25 ok:4.25:8.08 --crop 595.5:1190.9:61.5:44.8` — it writes `<name>_clip.webp` per gesture: 12 frames a second, 640 × 1280, lossy quality 80, plays once, and stops when a file would reach 2.5 MB (then shorten or recompress, never cut the background). It refuses to overwrite a file. (4) Visual check before import: first and last frame at rest and matching the still layers (no jump), whole hands and fingers, no drift, same light backdrop; play it in Girru at half and full body. A generated video never matches the painted master exactly, so also export **`clip_rest`**: one still of the video's own rest frame (same crop and size). Every clip of the kit must start and end on exactly that image; clips from another source video must first be registered to it, or they jump at the start and the end. With `clip_rest` Girru shows it whenever the face is still, plays a clip when a gesture is asked for (a little faster than recorded, the rest hold kept) and returns to it with no jump; talking, expressions and the gestures the face makes by itself while talking use the painted layers, because the painted mouth fits only the painted face.
- **Check method (every clip).** (1) Contact sheet: side, finger count, sleeve, the body steady (drift 1–2 px). (2) Frame 1 laid over the kit's still layers: same place and size, no jump when the clip starts or ends. (3) Play it in Girru (test data copy) at full and half body, with the window in front — a hidden window slows animation. (4) Owner approves the played result before anything goes to the Store.
- **Record it.** Keep the service, prompt, input and the clip with the production files, and mark the kit `madeWithAI: true`.
- **Drawn keys instead.** Without a clip, gestures stay drawn arm frames (4b and §5); speeds live in code (`POSE_TIMING` in the avatar player: `inS` raise, `outS` return, and for a wave an optional hold loop of the last frames).

## 4d. Talking from one talking take

Use it when the kit's gestures are motion clips (4c): the talking face must then also come from video, or speech and gestures show two different faces. Painted mouths never go over a video face.

- **Ask first** (service, what is sent, credits), like 4c. One talking take, fixed camera, whole body in frame, arms at rest, no gestures, head steady, from the same rest image as the gesture clips and ending on it. Spoken lines cover every shape: pressed lips (m, b, p), lower lip under the teeth (f, v), l/t/d, round o/u, spread e/i, open a, a real pause with the lips closed. Ask for natural, restrained opening; a generator otherwise opens the jaw like shouting.
- **Check the face first.** Lay the first frame, a pause frame and the last frame side by side. A generator often changes the face while it talks (wider jaw, fuller beard, other eyes) and never returns. If it changed, the take is not usable as it is; say so before anything else.
- **One take only.** Rest, speech and pauses all come from that same take. Never paste its mouth or jaw onto a rest picture from another take, never mix in painted mouth layers, never swap a few still mouth pictures with hard cuts: all three were tried and the face visibly changed or jumped.
- **Build it with `scripts/talk_from_take.mjs`** (Node 20+ and ffmpeg; read its header). Give it the take, a small config (crop to the kit size, the pause frame, one example frame per shape, eye/nose box, mouth box, mouth centre line, opening cap, mouth patch area and nose box, jaw line) and the wanted shape for every output frame (from Girru's lip timing). It: (1) measures each frame's head position and mouth look against the pause frame; (2) picks one take frame per output frame so the mouth matches the wanted shape while playing consecutive frames, jumping only to a frame that looks like the next one; (3) makes the jaw open as far as the voice does, shows pressed lips only on frames with no gap between the lips, and caps the jaw opening (round o is free; spread e/i may show teeth up to a higher cap); the open and half examples are moderate openings, never the widest frame; (4) keeps the head, neck and body still (owner's choice): every picture is the pause frame except the mouth, lower cheeks and jaw of the picked frame, registered on the nose, from under the nose down to the pause frame's jaw line (`jaw` in the config, a person checks it on the pause frame) and inside its face outline; (5) optional `blink`: takes the eyes only from one clean blink of the same take (closed, closed, half, almost open; the brows stay the pause frame) and lays them on the still face every 2.5–5 seconds; (6) writes a half and full video with the voice and a report. It refuses to overwrite a folder. Jumps may land on any frame; the kit carries the full jump table so Girru's pick equals the tool's.
- **Pass marks** (report and eyes): lips closed when wanted at least 9 of 10, pressed lips (m, b, p) shown every time, open when wanted at least 9 of 10; no jaw past the cap outside round o; no head, body, shoulder, neck or collar movement (everything above the nose and below the jaw equals the pause frame in every frame); nose and moustache steady; the jaw line clean in the frames with the largest head move and the widest mouth; no change of face at the start and end of speech; checked in two languages at half and full body.
- **Girru plays it:** run the tool with `--kit <folder>` (needs cwebp too). It writes `talk_rest.webp` (the pause frame), `talk_mouths.webp` (one cell per usable take frame: the registered mouth patch with soft edges), `talk_eyes.webp` (the blink cells) and `talk.json` (the numbers the face picks cells with). Add the four to the kit's layers (a Store kit: `layers/talk.json` beside the pictures). Girru then shows the pause frame and lays the picked cell on it, planning the whole reply from its voice with the same pick as the tool, so the app plays exactly what the proof video shows. While it talks the kit makes no gestures of its own; an asked-for gesture waits for a pause in the voice (0.4 s, or the end of the reply), and the take and the clip cross-fade over 150 ms because they come from two videos. A talking take made from the clips' own rest frame needs no cross-fade.

## 5. Package for Girru

Name the files as the player expects (transparent PNG or WebP, one canvas):
`back_hair`, `legs`, `body`, `arm_left`, `arm_right`, `face`, `eyes_open`, `eyes_closed`, `brows`, `iris`, `mouth_closed`, `mouth_half`, `mouth_open`, `mouth_round`, `mouth_wide`, `mouth_mbp`, `mouth_fv`, `mouth_l`, `glasses`, `front_hair`, each expression (`smile` … `wink`) with its `<name>_talk` and its mouth at rest `<name>_mouth`, and `preview`.
A full-body kit uses the tall 1024 × 2048 canvas for every layer; the app crops it to head, half or full. `arm_left`/`arm_right` are the viewer's left and right, in the rest pose, over a torso painted whole; the body stays still.
Each hand pose ships as its own arm pair `<pose>_arm_left` / `<pose>_arm_right` (poses: `think`, `point`, `wave`, `explain`; `clap` and `ok` exist only as motion clips); a side that does not change may be left out and the rest arm is kept.
Mouth shapes are named `mouth_<shape>` (`mouth_rest`, `mouth_mbp`, `mouth_fv`, `mouth_o`, `mouth_u`, `mouth_a`, `mouth_e`, `mouth_i`, `mouth_l`). Girru plays them as `mouth_closed` (rest), `mouth_mbp`, `mouth_fv`, `mouth_l`, `mouth_half`, `mouth_open` (a), `mouth_round` (o, u) and `mouth_wide` (e, i); `mouth_rest`, `mouth_a`, `mouth_o`, `mouth_u`, `mouth_e` and `mouth_i` are read as those names. A kit without `mouth_mbp`, `mouth_fv` or `mouth_l` falls back to the closed or half mouth.
A gesture made from a motion clip ships as one file `layers/<pose>_clip.webp` (4c) instead of arm frames; the Girru Store does not accept it yet, so it stays in local and test kits until it does.
Hand-pose frames ship flat in `layers/` as `<pose>_arm_right_1` … `<pose>_arm_right_<n>` (and `<pose>_arm_left_<n>` when that arm moves), rest (1) to final (n), at most 24 per arm; five is the minimum, add more where the motion needs them. The Girru Store accepts only `layers/` and `layers/expressions/`; a production folder such as `poses/<pose>/` is renamed into these names when the kit is packed. Add a flat final-frame alias only when required by the target player. Cut each rest arm into upper arm, forearm and hand with overlapping joints and shoulder, elbow and wrist pivots.

**Every kit is complete or not finished.** It ships all layers, all its motions and one details file `avatar.json`:
- `schema`, `kind: "avatar"`, `type: "2d-layers"`, `name`, `gender`, `style`, `motion` (the style's motion profile), `framing`;
- `canvas: [width, height]` and `crops: { head, half, full }` as `[x, y, width, height]`;
- `layers`: every file in drawing order;
- `expressions`, `mouths` (the shape names) and `gestures` with their frame files in order, plus the shared `ready` arm (`ready_arm_<side>`);
- `anchors`: top-lip centre, and shoulder, elbow and wrist for each arm;
- `palette`: the exact colour values used;
- `prompts`: every prompt, input and output, in order;
- `checks`: which checks passed, on which backgrounds.
For the Girru Store, `avatar.json` carries only the Store's fields (schema, id, kind, type, name, summary, version, updated, maker, license, madeWithAI, gender, framing, style, canvas, crops, expressions); keep the other details above in the production copy beside the kit until the Store accepts them.
**Cover and head crop: one rule for every kit,** so faces in the gallery are the same size and in the same place:
- Build `cover.png` from the kit's own transparent layers stacked in drawing order (`legs`, `body`, `arm_left`, `arm_right`, `face`, `eyes_open`, `mouth_closed`), never from a picture with a backdrop. The cover stays transparent, so no light or dark box shows on either theme.
- Measure the face: the eye centre line (middle of the closed-eye layer's box) and the mouth centre line (middle of `mouth_closed`'s box), both on the full canvas. Let `d` be the distance between them, and let `cx` be the centre of the eyes across.
- Crop a square of side `5 × d` (a realistic face, whose head is smaller next to a painted one, uses `4.3 × d`). Put it centred on `cx`, with the midpoint between eyes and mouth at half its height. Keep it inside the canvas, then scale it to 240 × 240.
- Write the same square as `crops.head` in `avatar.json`, so the Head view and the cover match.
- Check: put every cover of the set side by side on the dark and the light background. The eyes and mouths must line up and the faces must look one size; hair may differ.

Mark staged reviews as incomplete, list all pending motions in `avatar.json`, and keep the kit out of activation until the required art and motions pass review. The mouth at rest may change with the expression; speaking uses the shared viseme bank.

## 6. Show it moving, then ask

Before anything is put in use, show the owner one review: every expression while talking, a spoken sentence with the mouth shapes, blink and wink, each hand pose moving through its frames while talking, head / half / full, on light and dark.
Say plainly what the current build cannot show yet. Then ask one question: use it, change something, or stop.
Only after a clear yes: `workspace_avatar` `import_file` (the kit folder, `confirmed: true`). Tell the owner they can undo it in Settings › Avatar. In a "Make your own…" chat use `avatar_design` `apply` instead (section 0).

## Afterwards

`show_expression` lets the agent show a feeling while it works or speaks, and `show_gesture` shows a hand pose for a few seconds (when the kit has it); use both sparingly, to match what it says. An animated 2D avatar (Shapes, Stick Figures, Rin, Maple) also has `show_motion` for one move; it moves by itself from the agent's work and mood, so pick a move only when it fits the moment. ASCII Souls drawings have no mouth: they answer with voice only, and a mouth is never added to them.

## Lessons (always read; always add)

Strict rule: every lesson found while making or fixing a character is added here, in the same task, as a general rule. Nothing learned stays only in a chat or a note.

- Five mouth shapes drawn separately look like five different mouths; derive every shape from one master mouth.
- Erasing the old mouth and pasting new lips leaves a smeared box and old corners; keep a neutral mouth on the face and cover it with feathered mouth frames.
- A mouth box that is too narrow chops the lip corners flat; leave room for the corners to taper and for alpha to reach 0.
- Expression overlays cut as rectangles show a tinted box; cut feathered shapes from an edit of the whole picture.
- A generated body can keep its own jaw under the approved face (a double chin); cut the body around the approved jawline and check the body alone.
- Removing an arm leaves a jagged or open torso side; paint the torso whole first.
- Each pose drawn on its own drifts in colour; give exact colour values in every prompt and never colour-correct one layer.
- A sleeve that starts inside the lapel looks broken; start every sleeve at the shoulder seam.
- A strong coloured rim on the hair reads as an outline on light backgrounds; keep rims subtle and check on light and dark.
- Side-to-side swaying looks restless to the owner; keep the head and body still apart from blinking, gaze and talking.

- Keep the lip-corner pixels and their narrow crease shadows inside a wider skin oval. Measure the nonzero alpha bounds of every mouth frame and leave a fully transparent margin on each side. Check the corners and the upper teeth at 200%; if the teeth stair-step, use antialiased resampling while preserving the lip contour.
- Compare each speaking mouth over the neutral face and over its expression. The opaque center of the skin oval must cover both original lip corners, and its feather must finish on unchanged skin. Ease the audio driver before choosing a frame and display one mouth at a time; blending two mouths creates doubled lips or teeth.
- Keep expression overlays out of the speaking mouth region. Check eyebrow and eyelid replacements at partial opacity for doubled features, and keep the blink visible while the expression is active.
- Inspect the isolated torso, then test each active arm over it on both backgrounds. Match the shoulder seam and material, keep all fingertips inside the animated bounds, and inspect frames at the extremes of the gesture, not only its rest frame.
- Preserve the visible character palette and cut line across the full sequence. Record the approved master, every edit prompt, fixed landmarks, and the light/dark checks so the next character can repeat the workflow.
- On a full-body preview, check the jaw and neck join plus hands and feet in the same still frame before inspecting motion. Test head, half and full crops from the same registered artwork. Label offline motion mockups separately from captures of the live player, and name missing motions or audio support in the review.
- After each generated image, inspect the opaque skin and clothing on solid light and dark backdrops, at 100% and 200%, before starting the next step. A checkerboard in a transparent area is a viewer aid; a grid, tint shift or hard boundary inside opaque pixels is an art defect to correct. If the owner supplies a screenshot, use only its isolated portrait crop in the authorized image tool.
- Read alpha values in the center of the face and suit when a backdrop appears to bleed through. The approved master’s solid regions must be fully opaque before deriving layers; keep partial alpha only at intended feathered boundaries.
- Check alpha inside the hand and sleeve in every moving key. Keep solid pixels fully opaque (alpha 255); restrict partial alpha to the antialiased silhouette and an intentional shoulder overlap over opaque cloth. Keep the shoulder feather out of skin even when the hand crosses the shoulder. Compare the same moving frames on light and dark backgrounds and check that only one active arm layer is drawn.
- After a photo is offered, ask which visual style the owner wants before generating the master. When the current build has approved sample images, show a compact chooser with realistic, painted 3D, cartoon, anime, pixel art and a custom option. Display only styles the active generator can demonstrate. Use generic approved samples first; photo-based variations need permission for the chosen image service.
- When an arm changes pose, solo the torso and trousers and check the rest-hand location for leftover fingertips. Replace the active arm atomically on the same side so the old and new hands cannot show together. Give the player consistent shoulder, elbow and wrist anchors for eased anatomical motion, and review both the motion extrema and the frames between them.
- Check eyelid motion in the middle of closing and opening. Squash the visible eye opening over one closed lid; each eye has its own control so a wink cannot close both eyes or leave a second pupil. Keep the talking mouth active through the entire motion.
- Talking driven only by loudness looks like the mouth opening and closing, or like laughing. Drive it by the sounds of the spoken text, keep openings small and never show a smile shape while speaking normally.
- A hand that jumps from rest to its pose looks cheap. Draw in-between frames for every motion and check the middle frames.
- A kit without its details file cannot be repeated or checked. Ship `avatar.json` with every kit.
- Frame 1 is the actual resting arm, not an already raised pose. Compare shoulder, elbow and wrist positions in all five stages, record the anchors, and reject a backward or discontinuous middle stage before export. Crop proofs must contain all extremities promised by that view.
- One motion for every art style looks wrong: a pixel character that glides or a realistic one that bounces. Choose the motion profile from the style and check the preview in that style.
- When useful, capture one short reference clip per action with a fixed camera, scale, lighting and full silhouette in frame. Mark the rest, approach, contact/hold and return, and select key poses by joint or eyelid position rather than equal time intervals. Use the same approved master and palette when converting references into art layers.
- At gesture extremes and between keys, check the hand against the cheek, neck and collar. One arm silhouette stays visible. Restrict its sleeve matte to the arm path; preserve intended hand overlap without pulling sleeve, backdrop or duplicate fingers across the face. Inspect frames just before and after a key switch as well as at playback speed.
- Match timing to natural movement: ease out of rest, move quicker in mid-path, slow before contact and return without lingering unnecessarily. For eyes, review open, partial closure, closed and reopen for each side; a blink must leave no ghost iris. Approve an isolated action before applying a new motion recipe to the rest of the kit.
- Large changes in elbow bend or hand angle can tear sleeve folds and clip fingers when interpolating whole-arm artwork. Author closer poses along the joint path, or use registered upper-arm, forearm and hand artwork with controlled overlap. Scrub approach and return with the arm isolated and again over the torso on both backgrounds. Check that the shoulder seam and cuff stay connected, fabric folds move with the elbow, and the complete intended hand contour stays inside the alpha bounds and crop. Replace failed intermediate frames before approving the motion.
- In-betweens made by bending a drawn key work only near that key: take each in-between from the nearest drawn key and bend it in a narrow band around the elbow and wrist; never stretch the whole arm, and never turn hard-cut pieces (they open cracks or leave spikes). A drawn key often carries a little chin, beard, shirt or lapel around the hand where it touches; remove those pixels before the hand moves, and take frames that pass over the face from a key whose hand has nothing behind it.
- A hand that drops all the way to rest between two quick gestures and rises again looks mechanical. Chain close gestures through the shared ready pose, hold each one briefly, and let long pauses return to rest.
- Measure elbow bend from the upper-arm and forearm anchors at every drawn key. If adjacent bends differ by more than about 45 degrees, add a closer drawn pose and list it in playback order. Validate each fingertip against the exported matte, and clip contact sheets to the source tile before registering artwork so pixels from neighboring studies cannot travel with the active hand.
- Match hand scale and cuff width between the penultimate key and the final hold; normalize the hand around its wrist while keeping its intended silhouette and direction. Register the shared waist-height ready pose to the same shoulder and check both directions of pose chaining. For new sound shapes, retain the shared lip anchor and alpha matte and review articulation at rest and against the adjacent talking shapes.
- Specify and inspect the hand path in screen coordinates before accepting a gesture atlas. Contact gestures must travel toward their target and reach it at the final key; request a separate directional study when a shared atlas mirrors the path or gestures away from the target. Preserve the same shoulder anchor when registering the corrected contact key.
- A generated talking video can change the face while it talks and never return (here: wider jaw, fuller beard, other eyes by the first pause). Compare first, pause and last frame before using any talking take.
- Pasting a video mouth or jaw onto a rest picture from another take, or onto painted layers, shows two faces; take rest, speech and pauses from one take.
- Switching between a few still mouth pictures looks like jumps; play consecutive frames of the take and jump only between look-alike frames.
- A mouth patch that stops at the chin leaves the jaw still; real speech moves the whole jaw, so the moving part includes the chin.
- A generated talking take opens the jaw too wide (it looked like barking); cap the opening and allow only the small round o past it.
- Shifting whole video frames to hold the head makes the whole body bob, and a talking take nods and tilts, so even a registered head moves too much; keep the whole picture as the pause frame and take only the mouth, lower cheeks and jaw from the talking frames, registered on the nose and kept inside the face outline (the outline and earlobes otherwise show a jagged edge or a ghost).
- A head-and-neck cut that reaches the collar or shoulders smears and moves the collar, and a neck taken from the talking frames looks like it dances (an open jaw makes the neck shorter and thicker); take only the head, cut along the jaw line, and keep the neck and collar from the pause frame.
- In lip timing, pressed lips (m, b, p) must show at once, never wait for a minimum hold after the previous shape, or "big" and "boxes" never close.
- Matching by overall look alone mixes pursed lips (o, w) with pressed lips (m, b, p), and an "open" example wider than the opening cap makes every a/ah show an almost closed mouth: the words then feel out of sync. Check pressed lips by the gap between the lips, pick moderate open examples under the cap, and drive the jaw opening by how far the voice opens it.
- A face kept still from one pause frame never blinks and looks dead. Take the blink from the same take: eyes only (below the brows), registered on brows, eyes and nose, closed → half → almost open → back to the pause eyes; a blink captured at 24 frames a second often has no closing frame, so start it closed.
- A shared crop size makes faces look different sizes in the gallery, because each master draws its head at its own scale and hair changes how big it looks; a cover cut from a picture with a backdrop shows a box on one theme. Size each cover from the face itself (eye-to-mouth distance) and build it from the transparent layers (section 5).
