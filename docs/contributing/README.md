# Choose your contribution

Pick a task on the [Girru task board](https://github.com/orgs/Dpro-at/projects/3), or open an issue first for a new idea. Then use this map to find where the work goes. The work plan (task, branch, pull request, checks) is in [CONTRIBUTING.md](../../CONTRIBUTING.md#how-we-work).

Prefer a Store app for a new independent executable capability. Core changes are appropriate for shared contracts, security fixes and foundations that cannot be implemented safely through existing extension points. Skills describe work; they do not create tool permissions.

| Contribution | Start here | Where the work goes |
|---|---|---|
| Installable app or extension | [Store apps](store-apps.md), [Extensions](extensions.md) | Girru Store: `apps/<id>/` |
| MCP server listing | [Store apps](store-apps.md) | Girru Store: `mcp/<id>/` |
| Reusable written workflow (skill) | [Skills](skills.md) | Girru: `packages/backend/skills/<id>/`, then a Store listing in `skills/<id>/` |
| Job role and workflow mapping (specialty) | [Specialties](specialties.md) | Girru: specialty sources, then a Store listing in `specialties/<id>/` |
| Working style and traits (personality) | [Personalities](personalities.md) | Girru: personality library (no Store folder) |
| Tool or MCP client behaviour | [Tools and MCP](tools-and-mcp.md) | Girru: `packages/backend/src/tools/`, `packages/backend/src/mcp-client/` |
| Messaging connector | [Channels](channels.md) | Agent Connect, plus host adapter in Girru |
| 3D world authoring | [GenVR](genvr.md) | GenVR SDK, plus host integration in Girru |
| Languages and RTL | [Translations](translations.md) | Girru core text, or the app's own `i18n/` folder |
| Shared runtime, memory or UI | [Core](core.md) | Girru: `packages/backend/`, `packages/core-ui/`, `packages/desktop/` |
| Memory import, recall and learned experience | [Memory](memory.md) | Girru: `packages/backend/src/memory/` |
| Avatars, speech or voice resources | [Avatars and voice](avatars-and-voice.md) | Girru media services and native host |
| Shipped content revision | [Content updates](content-updates.md) | Girru: immutable source and update history |

Example: Video Editor is a specialty; shot planning is a skill; a rendering tool is executable capability; creativity is a personality trait. Tool grants are separate from all four.

Before editing, read [architecture boundaries](../architecture/overview.md), [workflow](agent-workflow.md) and [testing](testing.md). Package and repository links are in the [ecosystem map](../ecosystem/repositories.md).
