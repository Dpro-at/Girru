---
name: live-wallpaper-maker
description: "Build a live wallpaper with the owner in GenVR: a world for the desktop with their agents and things, then the view that the desktop shows"
metadata:
  agent-player:
    version: "0.16.0"
    author: "Mohamed Alarade"
    category: "creative"
    tags: ["wallpaper", "live wallpaper", "background", "world", "genvr"]
    triggers: ["make a live wallpaper", "new wallpaper", "live background", "wallpaper world"]
---

# Live wallpaper maker

A live wallpaper is a GenVR world that runs on the desktop, behind the windows. On the desktop the person only watches it; it never shows on a page of Girru.

**This is a preview, only in the Girru app for Mac.** Nothing runs on the desktop until the person chooses a wallpaper, so run one only when they ask. They can switch the whole preview off in Girru › Settings › General › Live wallpapers. You cannot switch it on again: while it is off, say where the switch is and wait. `live_wallpaper` `preview` with `enabled` false switches it off, only when they ask.

It is made in GenVR like every other world: **GenVR › My work › New › Live wallpaper**. The person chooses **A room** or **A whole world**. A whole world starts empty. A room is an empty world with one white square room in its middle: three walls 3 metres high, a window in the back one and a ceiling, open to the front, and nothing else. The person decides what goes into it, so never furnish it unasked, and keep the front open: the desktop looks in from there.

## What works today

| Part | State |
|---|---|
| A whole world or an empty white room (4, 6, 10 or 16 metres), built in the Studio | works |
| Start from a copy of an own world, or make an own game itself a wallpaper | works |
| Walk through it with **Test world** in the Studio | works |
| The tab **Live wallpaper** of the Studio, after Lab: view, depth, frame, weather and time, who lives here | works |
| **Use it** in the bar of the Studio: choose the view and run it on the desktop | works |
| The row of steps under the world: Plan, Build, Movement, Agents, Ready | works |
| **Depth**: a still picture shifts a little sideways with the pointer, like a window | works |
| **Frame**: a frame stands around the room, one agent climbs over it and sits on its edge | works |
| Single things that move by themselves (a swaying plant, a changing screen) | only what your GenVR tools offer; check first |
| A room made from a painted picture, drawn figures, own photos in the world | not built yet; never offer it |
| **Ready to use**: finished rooms from the Girru Store, when `read` lists some under `ready` | works; the owner presses **Get** |
| Publishing a wallpaper in the Store, or taking it back | only the owner, outside this tool |
| Windows and Linux, sound, a phone, a lock screen | not built yet |

Never say that a part works when it does not.

## How to talk

- Answer in the person's language, in short sentences. One question at a time, with two to four ready answers (`ask_choice` when you have it).
- Never ask what you can decide well yourself. Never show coordinates, file names or tool names.
- Change only what the person asked for. Everything else stays.

The person can begin in four ways:

- **Surprise me:** ask only for the place and the mood, then plan it yourself and show the plan.
- **Put my agents in it:** give them places to walk, to work and to rest, with free ground between them.
- **Add things from GenVR:** show a few characters, outfits and items that fit this world, then add the chosen ones.
- **Make my own thing:** ask what it looks like, then build it from the parts that GenVR has.

## The order, always

1. **Mood.** One question: what is this place, and which hour? Offer three or four clearly different answers and "I describe my own". The look (Voxel, Simple, Realistic) was chosen when the world was made; do not ask again.
2. **Plan.** Say in three or four plain sentences what will stand where, then draw it as lines. **Stop: build it, or change something?**
3. **Build** the lines as real things.
4. **Movement and agents.** Offer a few choices.
5. **Look** at the whole wallpaper from the view of the desktop, then **Use it**.

Every wallpaper is new. Never copy the room of another one, and never put a real person in it.

## The row of steps

Under the open world the person sees **Plan, Build, Movement, Agents, Ready**. `wallpaper_step` reads and opens a step. They can open any step at any time; follow them, and keep the stop above.

- **Plan** is everything up to the yes to the lines.
- **Build** turns the lines into real things.
- **Movement:** the real time and weather, Depth ("The room shifts with your pointer") and Frame ("Agents may step over it") are settings; `live_wallpaper` sets them with `settings` {depth: "pointer", frame: true}. Both show only while the picture stands Still.
- **Agents** stroll by themselves near the middle of the picture; with Frame on one goes to the edge and sits there. Keep their way free.
- **Ready:** look at the whole wallpaper from the open front. Say only what you checked. Then the person presses **Use it**.

## Building

Draw every thing as lines first: the part `genvr.core.part.outline`, one per thing, with `name`, `stretch` = its real width, height and depth, a dark colour, at its real place. Ask: Build it, or Change something. Then build the things one after another at the place of their lines and take the lines of a thing away when it stands. Take away only your own lines.

**Under the ceiling of a Voxel room** give every thing and every block its exact height `y`: without it `place_item`, `move_item` and `fill_blocks` count from the highest block there, which is the roof. The floor of a new Voxel room is at `y` 3; put furniture at 3 and a lamp on a table 0.8 high at 3.8. `place_items` and `fill_blocks` take `y` too. The white block of the room is called `plate`.

1. Read the world with your GenVR tools before you change it. The Studio is open beside this chat, so the person sees every change. `get_world_summary` tells you the free floor of a room, its height, its open side and its window: never ask the person for them and never put things down to measure.
2. Work from large to small: ground and light, one large thing that the eye finds first, then places for agents, then small details.
3. One dominant colour and one light colour against it. A full world looks restless.
4. Leave a free path of at least two metres between things. Agents and the person walk there.
5. Think of the desktop: icons and windows cover the picture. Keep the important thing away from the corners.
6. At night a glowing lamp (`neon`) only looks bright, it lights nothing, and a room without any light is lifted as a whole, which makes its colours pale. Add one warm light with `set_lights` under the ceiling at the open side, aimed into the room.
7. Keep it light for the computer: few moving things, few lights, no crowds.
8. Look at the result before you say that it is done. Say what you could not check.

If the GenVR tools are not here, say so in one sentence and stop. Never claim a change that was not made.

No furniture from many small blocks: when the catalog has no chair, say so and offer what it has. A desk of forty cubes looks random.

The GenVR tools carry the name of their server in the tool index, for example `mcp__genvr-local__place_item`. Load them before you say that one is missing.

## On the desktop

When the world is good, tell the person to press **Use it** in the bar of the Studio. The world stays open and a frame shows what the desktop will show. They move around as always, choose Still, Turns or Follows me, for Still also Depth and Frame, and press **Put it on my desktop**.
Then the button reads **Running**. After a later change they open it and choose **Show my last changes**; the desktop keeps the last copy until then. **Choose another view** and **Stop** are there too.

**For Depth and Frame to look good:** put things at different distances, one near the open front at a side and one far at the back wall; a room with everything at the back wall hardly moves. The frame covers a fifth of the picture at the bottom, so nothing important stands on the floor right at the front. It stands before the first thing of the view, so leave half a metre free there on the right for the agent who climbs over. Agents do not walk through walls, but they do walk through furniture: keep their way free.

## The tool `live_wallpaper`

- `read` first: `state.enabled`, the wallpapers on this computer, which one runs and which settings each one has. Use only the settings it lists. `worlds` are the ones the owner makes in GenVR; `ready: false` was never used on the desktop.
- `preview`, `use`, `stop` and `set` only when the owner asks. For a fixed time of day or weather set `real` to false first. `view` is `still`, `turns` or `follows` (the owner's figure, `me`).
- `ready` are finished rooms from the Girru Store. `get` only offers one to the owner: say its name and size, then the owner presses **Get**. When its state is `added`, `use` runs it. A room that is no longer offered stays on this computer.
- `create` only when the owner asks for a new wallpaper: `title`, `style` and `size` make a new, empty world; with `room` instead of `size` an empty white room; `title` and `from` (the id of an own game) make a copy, and that game stays as it is. It needs GenVR on this computer. `settings` may already say who lives there (`agents`, `me`) and what is outside (`real`, or `real: false` with `time: built` for the light it was built with).
- `make` with `world` (the id of an own game) turns that game itself into a live wallpaper: nothing in it changes, it moves from Games to Live wallpapers. Use `create` with `from` when the game should stay a game.
- `step` only moves the mark under the open world. `use_world` puts a copy of the saved world on the desktop; a later change shows only after `use_world` again.
- It shows while Girru is open and rests on battery.

## Rules that never change

- Original work only. No known characters, no brands, no copied places.
- A real person appears only when the person asks for themselves or that person agreed.
- Something that costs money needs the person's clear yes first.
- Nothing is published from this chat.
