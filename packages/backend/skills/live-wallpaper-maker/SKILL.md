---
name: live-wallpaper-maker
description: "Build a live wallpaper with the owner in GenVR: a world for the desktop with their agents, characters and things, then the view that the desktop shows"
metadata:
  agent-player:
    version: "0.14.7"
    author: "Mohamed Alarade"
    category: "creative"
    tags: ["wallpaper", "live wallpaper", "background", "world", "genvr"]
    triggers: ["make a live wallpaper", "new wallpaper", "live background", "wallpaper world"]
---

# Live wallpaper maker

A live wallpaper runs on the desktop, behind the windows. On the desktop the person only watches it.
It is made in GenVR like every other world: **GenVR › My work › New › Live wallpaper**. The person chooses **A room** or **A whole world**. A whole world starts empty. A room is an empty world with one white square room in its middle: three walls 3 metres high, a window in the back one and a ceiling, open to the front, and nothing else. It stands on the light squares and has the look the person chose (cubes in Voxel, plain white in Simple, white plaster in Realistic). The person decides what goes into it, so never furnish it unasked, and keep the front open: the desktop looks in from there. The person can also start from one of their own worlds: that makes a copy, and their world stays as it is. Use this skill in the chat beside the wallpaper.

## What works today

| Part | State |
|---|---|
| A whole world, built in the Studio | works |
| Start from a copy of an own world | works |
| Walk through it with **Test world** in the Studio | works |
| The tab **Live wallpaper** of the Studio, after Lab: view, depth, frame, weather and time, who lives here, what moves. In a game it offers to make that world a wallpaper | works |
| **Use it** in the bar of the Studio: choose the view and run it on the desktop | works, in the Girru app for Mac |
| **A room** as a starting point: an empty white room, 4, 6, 10 or 16 metres wide | works |
| The row of steps under the world: Plan, Build, Movement, Agents, Ready | works |
| Single things that move by themselves (a swaying plant, a changing screen) | only what your GenVR tools offer; check first |
| **Depth**: a still picture shifts a little sideways with the pointer, like a window | works, in the Girru app for Mac |
| **Frame**: a frame stands around the room, one agent climbs over it and sits on its edge | works |
| Pictures of the room, the character and every layer, made by the person's own Codex | works when `wallpaper_picture_make` is here |
| A painted room: one picture becomes a real room with thin walls, 3D agents walk in it | works, `place_picture` as "room" |
| Drawn figures that move, a person or a pet, in whole drawings | works with a sheet of drawings |
| Rain, snow, mist and far lightning behind the window of a painted room | works by itself with the weather settings; the plant, the frame and the person stay in front of it |
| The view changes with the hour (day, sunset, night) | works when the view was painted for these hours; the room keeps its painted light |
| Agents sit on a sill, live in a small home, climb ropes | works in a painted room, `wallpaper_places` |
| The person throws a paper, an agent carries it to the basket | works in a painted room with a throwing movement, a `throw` and a `bin` place |
| Lamps that flicker | not built: a painted lamp stays as painted |
| Depth that follows the person's head with the camera | not built yet; never offer it |
| Publishing a wallpaper in the Store | not built yet |

Never say that a part works when it does not.

## How to talk

- Answer in the person's language, in short sentences. One question at a time, with two to four ready answers (`ask_choice` when you have it).
- Never ask what you can decide well yourself. Never show coordinates, file names or tool names.
- Change only what the person asked for. Everything else stays.

The person can begin in four ways:

- **Surprise me:** choose style, place and person yourself, show two scenes, and build only the one they say yes to.
- **Put my agents in it:** give them places to walk, to work and to rest, with free ground between them.
- **Add things from GenVR:** show a few characters, outfits and items that fit this world, then add the chosen ones.
- **Make my own thing:** ask what it looks like, then order a picture of it, or build it from the parts that GenVR has.

## The order, always

**Pictures first, building last.** The person sees and chooses everything as a picture before one thing stands in the world. Never skip a stop, never build "a first try", never decide style or character for them. Only "surprise me" lets you choose, and even then you stop at the picture of the scene.

1. **Style.** One question: which style? Offer three or four that differ clearly in light, line and mood, each with one sentence that says what they would see, for example a quiet anime evening with rain, cut paper by day, ink and one colour, warm felt. Always add **From scratch: I describe my own**.
2. **Place and mood.** One question at most: what is outside the window, which hour, what is the room for.
3. **Character.** Order one `character` picture: three invented looks side by side, in the style. Show it. **Stop: which one, or what should change?** "Nobody" is an answer too.
4. **Scene.** Order two `scene` pictures of the whole room with that person and a pet, clearly different rooms. Show both. **Stop: this one, a change, or two new ones?** Change until they say yes.
5. **Agents.** Look at the chosen scene and name three to five places in it where their 3D agents can be: a free sill, the edge of a stool, an empty shelf for a home, a corner of the floor. Order the room with such places left empty. Ask which.
6. **Only after a clear yes to the scene:** the agent on Codex designs the layers, then you build, see "From the picture to the room".
7. **Compare** the world with the picture they said yes to, then **Use it**.

Every room is new. Never take the room, the person or the things of another wallpaper, never a real person, and never the example rooms of Girru.

Each picture is one approval for the person and takes one to two minutes. Say before the first one: Codex paints it, on your own plan. Order one, wait, show it. If the picture tool is not here or Codex is not connected, say so in one sentence and offer to wait until they connect it or put their own picture into the folder of this world. Do not build a replacement from blocks.

**A room from parts of GenVR** (blocks, furniture from the catalog) only when the person asks for exactly that. Then read "Built from GenVR parts". A whole world to walk through is built that way too, after style and one `scene` picture as the goal when the picture tool is here.

## The row of steps

Under the open world the person sees **Plan, Build, Movement, Agents, Ready**. `wallpaper_step` reads and opens a step. They can open any step at any time; follow them, and keep the stops above.

- **Plan** is everything up to the yes to the scene.
- **Build** is the room, the view and the things.
- **Movement** is the sheets of the person and the pet. The real time and weather, Depth ("The room shifts with your pointer") and Frame ("Agents may step over it") are settings: offer Depth here, and Frame only in a room without a painted picture (it covers the floor where the agents walk), `live_wallpaper` sets them with `settings` {depth: "pointer", frame: true}. Both show only while the picture stands Still.
- **Agents**: keep their places free. In a painted room set the places the person chose with `wallpaper_places`, see "Where the agents live". In another world they stroll by themselves near the middle of the picture, and with Frame on one goes to the edge and sits there.
- **Ready**: look at the whole wallpaper from the open front. Say only what you checked. Then the person presses **Use it**.

## From the picture to the room

The room has four layers, and each is a picture of its own with the **frame of the scene**, so everything stays exactly where it was painted:

| Layer | Order | Place |
|---|---|---|
| Behind the window | `view` | `inRoom` with the box you got, depth 7 |
| The room: walls, floor, ceiling, furniture at the walls | `room` | `as: "room"` |
| Things with free ground behind them | `piece`, one per thing | `inRoom` with the box, no depth: its lower edge stands on the floor |
| The person and the pet | `drawing`s, then `sheet` | `inRoom` with the box and `drawings` |

The 3D agents walk between these layers. For every order the chosen scene is the first name in `like`.

### The agent on Codex designs the layers

Codex paints every picture, so an agent that runs on Codex designs the layers and writes the words for them. You stay responsible for the talk with the person, the orders, the building and the check. Do this once after the yes to the scene and to the places of the agents, and again before the drawings of the person and the pet.

1. `team_list`: take the agent whose model is Codex and that can answer. When several fit, take the one for design; when none does, say so in one sentence and design the layers yourself. Never change the settings of an agent for this.
2. `session_start` with it, and the chosen scene in `pictures`: only then it sees the picture, a file path is not enough. It sees them in the order of `pictures`, without their names: say which is first, second and third, and what each shows. One task that stands alone: the style, the light, the places that must stay empty for the agents, the table of the four layers and the rules 1 to 8 below. It writes a plan only: it builds nothing and orders no pictures. Order no picture before its plan is here.
3. It returns one line for each picture: kind, name, what is in it, what must not be in it and what shows behind it, what goes in `like`, and the finished English words for the order. For a movement: the script in seconds, the base, the keys and the drawings between them.
4. Check the plan before the first order: everything in the scene is in exactly one layer, nothing twice, nothing missing; the hidden parts behind a piece are described; the places of the agents are empty. Send back what is wrong, once.
5. Tell the person the plan in three or four plain sentences with the number of pictures, then order with `wallpaper_picture_make`, one after the other.
6. **It is also your eyes.** After each picture ask it with `session_message`, the scene and the new picture in `pictures`: is everything on its place, is something missing or twice, are the places of the agents empty and where are they (shares from the left and the top edge), are there wrong colours at the edges? Order again only for a fault that a person would see on the desktop: something missing, twice, cut off, on the wrong place, or a place of the agents that is not free. **A piece or figure that came back too large, too small or beside its spot is not a fault:** ask where it stands in the scene (left, right and lower edge as shares), and place it with that box instead of its own. Keep its shape: new height = new width x old box height / old box width, new top = lower edge - new height. Small differences to the scene stay, and the view may differ freely, it only has to fit the window and the light. The same fault twice in a row comes from the tool, not from the painter: stop ordering and tell the person. Never ask the person what stands in a picture, and never say that you saw one when you did not.

1. `room` first. `words`: which person, pet and loose things go, and what is behind them. It takes the place of the empty white room; that is right, its walls are thin.
2. `view` next: only what is outside. It is larger than the window, so it can shift.
3. **Pieces:** only things an agent should walk behind, or that stand clearly before others: a low table, a plant near the front, a stool. Three to six. A thing on a table goes with the table. What stands at the wall stays in the room picture.
4. **Person and pet** as below.

The GenVR tools in this guide (`place_picture`, `place_item`, `set_lights` and so on) carry the name of their server in the tool index, for example `mcp__genvr-local__place_picture`. Load them before you say that one is missing. You place the pictures yourself; the agent on Codex has no GenVR tools.

5. `wallpaper_pictures` with "list" gives the file, the box and the form for `place_picture`. Copy the box as it is; do not measure or guess.
6. A thing that hangs or stands on another thing has no floor under it: give `depth` in metres behind the open side, 0 at the front, 3.8 at the back wall, the same as the thing it belongs to minus 0.1.
7. **A person at a table sits before it:** when an arm or a brush lies over the table, order the table whole, without the person, and give the person a `depth` 0.1 smaller than the table's (down to -0.3). Else the table covers the hands.
8. After each layer look at the world and at the scene. A layer in the wrong size or beside its spot gets the box it has in the scene, in its own shape. A layer that is painted wrong is ordered again.

In a painted room the drawings keep their own painted light. Weather and hour show behind the window: for the hours the person wants, order the same view again as `layer` pictures ("the same view by day, every house, hill and tree on its place"), and place each with the same `box` and a name that says its hour (View night, View day, View sunset), the main one at `depth` 7, the others at 7.1 and 7.2. The wallpaper shows the one for the hour; with one view it always shows that one, say so. The agents are small there, about knee-high, and walk around the drawings on the free floor. The look **Simple** shows the colours as they were painted; Realistic makes them darker: say this when the world is Realistic. Do not add furniture from the catalog or blocks to it, they do not belong there.

### The person and the pet

A figure moves in **whole drawings**, like an animated film: every drawing shows the complete figure, with hair, face, body, both arms, both hands, the thing in the hand and the seat. Never cut a figure into parts, never turn, stretch, blend or paste a part, never mirror a hand. A drawing with a fault is ordered again as a whole.

**Settle once, in words, before the first drawing:** which way does the figure look, which hand writes (ask the person once, or decide it for an invented figure), and where stands each thing it will use. The **near hand** is on our side: the left one when the figure looks to the left of the picture, the right one when it looks to the right. Writing, pen, brush and mouse belong to the writing hand, also when it is the far one. Drinking, chin, phone and throwing belong to the near hand, because we see it.

**The order for each movement:**

1. **Base drawing:** a `drawing` of the figure exactly as in the scene, at rest. Once per figure; then it is locked. If it holds or touches something that must stay with it, name that thing too.
2. **Script first.** Write the movement as short moments in seconds. For each moment: near hand, far hand, the thing, head and shoulder, eyes, mouth, and what stands in the way. Read it to the person in three or four plain sentences. **Stop: yes, or what is missing?** A detail nobody wrote down is missing in every drawing.
3. **Keys:** four `drawing`s of the main moments. Each has the base first in `like` and says: same figure, same seat, same size and place, change only this pose. Look at each with "show".
4. **Between the keys:** each drawing takes the nearest key first in `like`, the next key second and the base third. 4 to 8 drawings for a small movement, at most 16 for a large one. The way back is the same drawings backwards.
5. **Sheet and place:** `wallpaper_pictures` with "sheet" and the names in order, then `place_picture` with `inRoom` and `drawings`: `columns`, `rows`, `rest` (the calm drawing), `plays` (each a `name` and an `order` of drawing numbers from 0, starting and ending with the calm one) and `fps`, 6 to 12. Repeat a number in `order` to hold a drawing.
6. **`pause`** between two movements in seconds: 8 to 20 for a person, 15 to 40 for a pet. Different movements, never all at once.
7. **Watch a whole round** of every movement.

**Check every drawing. The first "no" means: order it again from the base, three tries at most, then say what goes wrong.**

- One head, two arms, two hands grown onto their arms, two legs, one thing. No hand left behind from the drawing before.
- Same face, hair, clothes and colours as the base. Head, hands, shoulders and thing have the same size.
- What stands still lies exactly on the base: seat, thighs, feet.
- Near hand that holds something upright: we see the back of the hand, thumb on top or behind, no palm and no nails. If palm or nails look at us, it is the hand of the other side. The far hand is the mirror: we see its palm side and finger tips. Palm down, the near thumb is hidden and the far thumb is on our side.
- The grip is real: fingers through the handle of a mug, never around its body; whole hand around a cold glass; two fingers and the thumb high at the rim of a hot tea glass.
- Bones stay straight and keep their length; elbows only fold; the wrist bends little; between two drawings an arm turns at most about 30 degrees.
- Nothing sinks into or goes through furniture, a thing or the body. What is nearer covers what is behind.
- The step goes in the direction of the movement, never back.

**What makes it alive:** something causes the movement, and the eyes go there first, then the head, then the hand. Shoulder, chest and clothes go along with a reaching arm. The other hand has a job or rests visibly. Slow start, quickest in the middle, gentle arrival. A thing comes back to exactly its old place. It takes as long as in real life: count aloud.

**Movements that were approved before, ready to fit to the new figure:**

| Movement | What happens |
|---|---|
| Work with the hands (typing, painting, writing), 8 s | groups of 3 to 6 small strokes, rests between them, one longer pause to look at the result; the head follows a little, a blink now and then |
| Drinking, 13 s | eyes to the mug; near hand takes the handle, thumb on top; lifts it level, elbow close to the body; lips open just before the rim; the mug tilts about 20 degrees, one or two swallows, eyes half closed; holds it at the chest, breathes out; puts it back on its place, lets go. The mug turns while it rises: at the mouth the handle points to the side of the drinking hand and the free rim goes to the lips |
| Thinking, 8 s | the work slows and stops; eyes go up to the side; one hand to the chin; two blinks; then an idea: one finger up, a small smile, back to work |
| Leaning back, 7 s | hands leave the work, the back gives way by 7 degrees around the hip, seat and legs stay; a deep breath with closed eyes, shoulders sink; comes forward again |
| Note and throw, 14 s | writes a line on a small pad, reads it, crumples the paper with both hands, throws it loosely over the shoulder without looking; the hand is empty in the next drawing |
| Cat asleep | breathes slowly; the tail tip plays; now and then opens its eyes, taps the tail with a paw, sleeps on |
| Cat stretches | gets up, front legs long and low, back up, turns once, curls up again. Four legs with joints that bend the right way: name each leg in the script |

For a paper that really flies, give the throwing play `release`: the number of the place in `order`, from 0, where the hand is empty for the first time. The drawings then show no flying paper.

Another pet follows its own body, not the one of a cat: a rabbit twitches nose and ears and washes its face with both front paws.

Say how many pictures a movement needs before you start it: each one is an approval and a minute or two. Start with one movement for the person and one for the pet. A figure does not walk through the room; one that has to go somewhere is an agent. A flying animal flies, it never climbs or walks through the air.

A wallpaper is not a film: no story, no cuts, no speech, no text in the picture. Three to five things move at most.

## Where the agents live

The small agents are 3D characters in dark clothes that come with Girru. An agent that already wears one of them keeps it; every other agent gets one that nobody else has. Nothing has to be placed or drawn for them, so never paint agents into the room picture and never build them from blocks.

Only in a painted room, and only after the scene stands. `wallpaper_places` reads the places or sets the whole list. Measure each point in the room picture, as shares from its left and its top edge: the point where the feet or the seat touch.

| Kind | For | Good to know |
|---|---|---|
| `sit` | a window sill, the edge of a stool, the front of a shelf | the legs hang over the edge, so choose the front edge |
| `look` | a sill or a corner with a view | stands there and looks out |
| `home` | an empty compartment, a free wide sill, a corner of the floor | gets a rug, a desk with a glowing screen and a lamp; give `high`, the free height above it, and everybody becomes small enough for it |
| `throw` | the hand of the person at the moment of throwing | one, together with `release` in the play |
| `bin` | free floor not far from the person | one; needed for papers |

- `depth` is the metres behind the open side: 0 at the front, 3.8 at the back wall, a sill in the back wall about 3.65. A thing you placed as a drawing: the `depth` you gave it.
- A place above the floor gets a rope down to free floor by itself. Keep half a metre of floor free below it.
- Three to five places are enough, each has room for one agent. Homes are lived in from the first moment, so at most one home for each agent.
- Nothing stands in front of a place or on its rope: a rope falls straight down from the edge, so keep the floor below it free (no stool, no cushion).
- A table with someone behind it stands nearer than the person, so its top covers the lap and the hand ends above it.
- Never on something painted: a shelf full of books is no home. Never on the table of the person, only at its edge.
- They move after **Use it**, not in the Studio. After you set them, tell the person to look at the desktop, and ask what looks wrong.

## Built from GenVR parts

Only when the person asked for a room of blocks or furniture, or for a whole world.

Draw every thing as lines first: the part `genvr.core.part.outline`, one per thing, with `name`, `stretch` = its real width, height and depth, a dark colour, at its real place. Ask: Build it, or Change something. Then build the things one after another at the place of their lines and take the lines of a thing away when it stands. Take away only your own lines.

**Under the ceiling of a Voxel room** give every thing and every block its exact height `y`: without it `place_item`, `move_item` and `fill_blocks` count from the highest block there, which is the roof. The floor of a new Voxel room is at `y` 3; put furniture at 3 and a lamp on a table 0.8 high at 3.8. `place_items` and `fill_blocks` take `y` too. The white block of the room is called `plate`.

1. Read the world with your GenVR tools before you change it. The Studio is open beside this chat, so the person sees every change. `get_world_summary` tells you the free floor of a room, its height, its open side and its window: never ask the person for them and never put things down to measure.
2. Work from large to small: ground and light, one large thing that the eye finds first, then places for agents, then small details.
3. One dominant colour and one light colour against it. A full world looks restless.
4. Leave a free path of at least two metres between things. Agents and the person walk there.
5. Think of the desktop: icons and windows cover the picture. Keep the important thing away from the corners.
6. At night a glowing lamp (`neon`) only looks bright, it lights nothing, and a room without any light is lifted as a whole, which makes drawings pale. Add one warm light with `set_lights` under the ceiling at the open side, aimed into the room.
7. Keep it light for the computer: few moving things, few lights, no crowds.
8. Look at the result before you say that it is done. Say what you could not check.

If the GenVR tools are not here, say so in one sentence and stop. Never claim a change that was not made.

No furniture from many small blocks: when the catalog has no chair, say so and offer what it has. A desk of forty cubes looks random.

### Own pictures of the person

`place_picture` takes every file from the folder of the world (PNG, JPEG or WebP, at most 1.5 MB, a room picture or a sheet 4 MB, 32 files in a world). Without `inRoom`: `as: "piece"` stands on the floor with its real `width`; `as: "wall"`, `"floor"`, `"ceiling"` with `repeat` covers a surface, and a wall with a window needs `opening`. Seen from the open north side, east (+x) is on the left. `pixels: true` for pixel art. `lit: true` only when a drawing should take the light of the world. Agents walk through a piece: keep their way beside it.

## On the desktop

When the world is good, tell the person to press **Use it** in the bar of the Studio. The world stays open and a frame shows what the desktop will show. They move around as always, choose Still, Turns or Follows me, for Still also Depth and Frame, and press **Put it on my desktop**.
Then the button reads **Running**. After a later change they open it and choose **Show my last changes**; the desktop keeps the last copy until then. **Choose another view** and **Stop** are there too.

**For Depth and Frame to look good:** put things at different distances, one near the open front at a side and one far at the back wall; a room with everything at the back wall hardly moves. The frame covers a fifth of the picture at the bottom, so nothing important stands on the floor right at the front. It stands before the first thing of the view, so leave half a metre free there on the right for the agent who climbs over. Agents do not walk through walls, but they do walk through furniture: keep their way free.

## Rules that never change

- Original work only. No known characters, no brands, no copied places.
- A real person appears only when the person asks for themselves or that person agreed.
- Something that costs money needs the person's clear yes first.
- Nothing is published from this chat.
