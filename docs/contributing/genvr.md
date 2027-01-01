# GenVR contributions

World authoring and reusable SDK behaviour belong in [Dpro-at/genvr-world-sdk](https://github.com/Dpro-at/genvr-world-sdk). Girru-specific mounting, account/agent mapping, permissions, desktop lifecycle and packaging belong in Girru.

Read the SDK's current README and contribution instructions before editing. Do not create a parallel world engine in Girru. Distinguish the SDK's own capabilities from what the host currently exposes.

A cross-repository change should state the SDK revision, host contract, minimum compatible version, build/staging requirements and release order. Verify save/reopen/export, owner scoping, denied tools, lifecycle cleanup and packaged resources as applicable. MCP authoring tests alone do not prove an agent was granted tools or actually used them.

Film production, simulation and robotics descriptions must distinguish implemented features from roadmap work. See the [repository map](../ecosystem/repositories.md).

## My work and the create pages

GenVR opens on **My work**: every film, series and game of this computer in one list, newest first, with a filter, a search and one New menu. **Open a saved file** brings in a file saved from GenVR Studio.

- **Game** asks for a name, a look and a starting world. Size, 3D or 2D side view, extra moves and devices are under Customize the world.
- **Film** and **Series** ask for the video sizes (one or more), the quality and the look. Stories also ask how long each part may be.
- **Film** also asks for the length, up to 2 hours. A film longer than 10 minutes is planned in chapters. **Series** asks for the number of seasons, the episodes in each season and the length of an episode: up to 10 seasons, 200 episodes and 1 hour each.
- **How do you make it?** A film or series is made **in a 3D world** or **from pictures**. A new world starts empty, on flat ground, in a look (Simple, Realistic, Voxel) and size. **From my worlds** puts copies of one or more games in the film; the games stay as they are. In Filming the open world's name is at the top: its menu opens another world, makes a new one or adds copies. Every scene can have its own world. Agents use `genvr_spaces` `create` (`made_in`, `look`, `size`, `worlds`) and the live Studio tool `film_worlds`. This needs GenVR 0.3.0-preview.27 or later.
- **Who is in it?** Two numbers: main characters (3) and, in a 3D world, extras (20). Names and looks come next, in the Studio's Avatar tab. Animals and more extras are added in Items › People and Items › Animals. The numbers can change at any time, and 0 is fine.
- **Languages** come last in Film and Series, up to 15, the main one first. For each language choose a voice and captions, or captions only. Languages without a free voice, and without an installed voice engine that speaks them, start with captions; their voice comes from the characters. The languages are kept in Film settings and can change at any time. Agents pass `languages` to `genvr_spaces` `create`.
- **Voices and avatars are Girru's own.** GenVR lists the voices of Settings › Voice (cloned, designed, copied and the ready voices of installed engines) under the same names, and a film can be dubbed with any of them. **Change avatar** opens the same window as Settings › Avatar, with the same avatars and sets; worlds and films use the 3D ones.

An empty place, and every new film or series, starts on light squares instead of grass. Ground painted there keeps its own color.

## The company building

A company gets its own building by itself, from the agents and departments it has. There is a desk for every agent.

- **Setup:** one step after the team shows the finished building. The kind of rooms (Mixed, Cool, Cute, Scary, Nature, Around the world) and the shape can be changed there. One person gets an office and chooses only the rooms. The step is skipped when GenVR is not on the computer.
- **My work:** the building is the first card, with a picture of how it stands now. One click opens it. People who already use Girru get it the first time they open GenVR. An existing place is never replaced.
- **It grows:** a new agent takes a free desk in their department. When all desks are taken a room is added, then a floor. The Studio tells who moved in, with **Show**. Nothing disappears when an agent leaves, and the owner's own changes stay.
- **Changing it:** **World › Building** in the Studio, or the chat (`change_building`). Undo takes it back in one step.

No AI model is used. `GET /api/genvr/company` tells whether it stands, `POST` makes it once, and `GET /api/genvr/company/picture` gives its boxes for a picture. The place has at most 200 agents. This needs a GenVR runtime with `createCompany`.

## Live

**New › Live** makes the picture around a stream: 65 looks, each wide (16:9) and tall (9:16), in English or Arabic. A Live has the scenes Starting, Live, Guest, Break, Ending and Privacy, texts, platform names, and a backdrop, program, camera and guest picture from the look, a GenVR world, an avatar or an own picture. **Change look** keeps the texts and pictures, and **Save as my look** keeps an own one.

- **OBS.** Girru controls OBS Studio on the same computer through its WebSocket server (`127.0.0.1:4455`, with a password). The password is typed once and kept in the Vault, or until Girru closes when the Vault is locked. On Windows and Linux this is a preview.
- **What Girru adds.** Its own scenes, and sources for the screens, windows, camera and microphone the owner chose. It removes only those. The owner's other scenes and sources stay; sounds that OBS mixes into every scene are listed and can be switched.
- **On air.** Example comments and sample pictures never reach viewers. A chosen picture shows only where OBS has no real source. A changed look reaches viewers after **Show the new look**. Cover hides the picture and turns the sounds off, and only the owner uncovers.
- **The owner decides.** Going live, recording, opening the microphone and choosing devices are buttons for the owner. Girru does not read the stream key or the account set in OBS.
- **Agents** use the `live_*` operations of `studio_action` and the bundled `genvr-live-maker` skill. Anything a person can prepare on the page has an operation; the owner's buttons above do not.

Not included yet: comments, alerts and viewer counts from platforms. The Live editor itself is in English; the OBS window follows the language of Girru.

The server part is `packages/backend/src/services/live/` and `api/routes/genvr-obs.ts`, the page is `packages/core-ui/src/LiveObs.tsx`. Test with the pretend OBS in `packages/backend/test/live-obs.test.mjs` and `live-devices.test.mjs`, never with a public stream.

## Recordings

Girru keeps the recordings of a work as files in the `recordings` folder of that work (`packages/core-ui/scripts/genvr-recordings.cjs`), not in the browser storage, so a long film is limited only by the disk. The Studio reads and writes them through `/studio-library/film-list`, `film-get` and `film-put`. The film's plan and timeline stay in the Studio's own storage.

These pages need a GenVR runtime with `createWork`, first included in SDK 0.3.0-preview.27. With an older runtime a new work is refused instead of being saved incompletely. The page, the `genvr_spaces` tool and the API send the same choices. Game choices, sizes and looks come from the SDK; add new ones there first. Every choice on these pages has an icon from `ui-icons.tsx`; a test checks it.

## Film previews

On first launch or upgrade, Girru downloads the GenVR film covers in the background. The existing Downloads page shows progress under Pictures. Open GenVR → My work → New → Film to see the previews. If the picker was open during installation, reopen it to refresh the cards. The pack contains 59 WebP thumbnails for preview.26. Editable film examples are separate.

The Download Centre verifies the ZIP size and SHA-256 before extraction. The desktop bridge serves only known images from the active workspace and checks each digest against the packaged cover list. When replacing the pack, update the versioned URL, size, archive digest and per-image digests together. Use a new download ID for a new revision. Test a new workspace, an upgrade, pause, removal and offline reopening. A missing image falls back to the SDK's default card.

## Tool grants after a GenVR update

A GenVR update keeps the owner's choices for the bundled `genvr-local` tools: each agent keeps the tools it was given,
and tools set to ask first still ask. Tools that are new in the version, and tools that only read before and may change
something now, wait for the owner in Settings › MCP connections. This holds only for the recorded, hash-pinned launches
in `bundled-genvr.ts`; add the new entry fingerprint there with every pin change. Every other MCP server still loses its
grants when its launch changes.

## What GenVR tools may do without a question

Nobody should have to open Settings before an agent can build. By default the tools of the bundled `genvr-local` server:

- **read without asking** (`GENVR_READ_TOOLS`, plus every tool the package marks read-only);
- **build in the place that is open in the Studio without asking** (`GENVR_BUILD_TOOLS`), but only in the owner's own chat in
  Auto. Every change is a step that Undo takes back. The other chat modes, channels, tasks and hand-offs still ask;
- **ask for everything else**: publishing, sharing, accounts, voices, uploads, characters, films, recording, scripts, and
  creating or opening other worlds.

"Ask first" in Settings › MCP connections wins for any tool. Both lists are in `bundled-genvr.ts` and apply only to the exact
hash-pinned launch. Add a new tool there only after reading its code: a building tool must change nothing outside the open
place and must be undoable.
