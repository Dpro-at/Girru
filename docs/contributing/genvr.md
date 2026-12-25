# GenVR contributions

World authoring and reusable SDK behaviour belong in [Dpro-at/genvr-world-sdk](https://github.com/Dpro-at/genvr-world-sdk). Girru-specific mounting, account/agent mapping, permissions, desktop lifecycle and packaging belong in Girru.

Read the SDK's current README and contribution instructions before editing. Do not create a parallel world engine in Girru. Distinguish the SDK's own capabilities from what the host currently exposes.

A cross-repository change should state the SDK revision, host contract, minimum compatible version, build/staging requirements and release order. Verify save/reopen/export, owner scoping, denied tools, lifecycle cleanup and packaged resources as applicable. MCP authoring tests alone do not prove an agent was granted tools or actually used them.

Film production, simulation and robotics descriptions must distinguish implemented features from roadmap work. See the [repository map](../ecosystem/repositories.md).

## My work and the create pages

GenVR opens on **My work**: every film, series and game of this computer in one list, newest first, with a filter, a search and one New menu. **Open a saved file** brings in a file saved from GenVR Studio.

- **Game** asks for a name, a look and a starting world. Size, 3D or 2D side view, extra moves and devices are under Customize the world.
- **Film** and **Series** ask for the video sizes (one or more), the quality and the look. Stories also ask how long each part may be.

These pages need a GenVR runtime with `createWork`, first included in SDK 0.3.0-preview.27. With an older runtime a new work is refused instead of being saved incompletely. The page, the `genvr_spaces` tool and the API send the same choices. Game choices, sizes and looks come from the SDK; add new ones there first. Every choice on these pages has an icon from `ui-icons.tsx`; a test checks it.

## Film previews

On first launch or upgrade, Girru downloads the GenVR film covers in the background. The existing Downloads page shows progress under Pictures. Open GenVR → My work → New → Film to see the previews. If the picker was open during installation, reopen it to refresh the cards. The pack contains 59 WebP thumbnails for preview.26. Editable film examples are separate.

The Download Centre verifies the ZIP size and SHA-256 before extraction. The desktop bridge serves only known images from the active workspace and checks each digest against the packaged cover list. When replacing the pack, update the versioned URL, size, archive digest and per-image digests together. Use a new download ID for a new revision. Test a new workspace, an upgrade, pause, removal and offline reopening. A missing image falls back to the SDK's default card.
