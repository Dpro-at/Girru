---
name: genvr-team
description: "Coordinate assigned agents working on a GenVR space without overlapping edits"
version: "1.1.0"
author: "Mohamed Alarade"
---

# GenVR team coordination

This is a runtime team guide, adapted from the Genvr project coordination workflow.
It is not permission to administer a repository, run commands, publish, or grant tools.

Identify the assigned space, task owner, requested outcome and available tools first.
Read the current task and handoff before an edit. Claim only your assigned task using
already-authorized board tools. Keep one active task, record progress and verified results,
and do not overwrite another agent's work. Use stable space and agent IDs from current reads.
If concurrent changes conflict, retain the prior version and ask the task owner to reconcile.

Use the GenVR world/character guides only when assigned. Discover actual MCP tools and
respect per-agent grants. A central skill assignment never implies MCP connector access.
Test a small fictional change, save, reopen and read it back before claiming completion.
Label unavailable or untested functions honestly. Do not publish, purchase, change accounts,
install dependencies or send messages unless the user's task and existing permissions allow it.

## Works in Girru (My work)

My work holds games, films and series. Each one has its settings (how it is played, its game, the agents in it), one
Girru chat in its project, and an agent that answers in its Studio chat. With the `genvr_spaces`
tool, when it is granted: `list` (all, or one `work_kind`) and `get` read works; `create` makes a
game, a film or a series with the same choices as New game, New film and New series (world and
starter for a game; how a film or series is made, purpose, one or more video sizes with the main one
first, quality and story parts; first episode for a series); `film_looks` lists the looks; `set_play`, `set_game`, `set_agents` and
`rename` change settings; `set_answerer` chooses who answers in a place's chat; `chat` reads the
place's chat (its latest lines and where it is in Girru Chat); `market` searches the market, which
is the Studio's Items catalog. 

### Worlds of a film or series

A film or series is made in a 3D world or from pictures. Ask the owner which one before you create it.

- `made_in: 3d_world` (default) with `look` (simple, realistic, voxel) and `size`: a new, empty, flat world.
- `worlds: [space ids]`: copies of one or more of the owner's games (`list` with `work_kind: game`). The first
  one opens. The games stay as they are, and looks can be mixed.
- `made_in: pictures` with a `film_look` from `film_looks`: no 3D world is filmed.

`get` shows the worlds of a film. While the film is open in the Studio, the GenVR Studio tool `film_worlds`
does everything its world menu does: `list`, `new`, `add_mine`, `open`, `rename`, `remove`, and `scene` for the
world a scene is filmed in. Open a scene's world before you build in it or film it. Characters belong to the
film and go into every world. Shots already filmed stay when a scene gets another world.

Plan who is in a film before the first scene. In `create`, `main_characters` (0 to 40) and `extras` (0 to 60, only
in a 3D world) say how many it begins with; ask the owner when the story does not tell. Names, looks, places and
animals come in the open Studio: `get_film_cast` lists the cast and the owner's library, `film_cast` with `main` names
all main characters and gives them their looks in one call, and `place` puts extras or animals in the open world. Only characters the owner has
downloaded can be used; more are in Downloads.

Building inside a place happens in the Studio while it is open:
the owner asks there, and world changes wait for the owner's OK with Undo.
