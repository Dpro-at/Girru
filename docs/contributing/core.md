# Core contributions

Core owns shared identity, agent execution, memory boundaries, tasks, grants, approvals and common UI/native contracts. Prefer extensions for independent domain capabilities.

Read [architecture](../architecture/overview.md) and the [backend agent boundary](../../packages/backend/src/agent/README.md), then inspect the existing service/controller and its API, browser/native bridge and MCP consumers. Do not fix only one entry point when the contract is shared.

Agent orchestration lives under `packages/backend/src/agent/`: `public.ts` is the supported execution boundary, `context/` assembles authorized context, and `execution/` owns turn strategies. Reuse the existing `memory/`, `tools/` and repository services. Clients submit intent and render results; client-side previews cannot decide grants or route execution independently.

Model providers are listed once. `packages/backend/src/llm/provider-registry.ts` holds each provider's name, model-id shape, key host and whether it runs on this computer; the screens use `packages/core-ui/src/provider-list.js` (names and ids) and `providers.tsx` (marks and words). Add or change a provider there, never in a page or a route: `packages/backend/test/provider-registry.test.mjs` fails when the lists differ or a file keeps its own. A provider the list does not know is treated as online and paid, never as local or free. Runners, sign-in and key storage stay in their own files.

Keep migrations forward-compatible, preserve owner scoping and bound filesystem/network/native operations. Use separate fixture data and a separate desktop profile. Never silently activate a feature on the owner's real data.

For desktop changes verify trusted IPC origins/frames, packaging resources and platform-specific behaviour. For UI changes cover empty/loading/error/reconnect states and keyboard/RTL layouts. Describe what was actually tested, and what still needs provider, device or platform acceptance.

See [testing](testing.md) and the [shared workflow](agent-workflow.md).


### Sandbox working directory

The native sandbox executor is off by default. If an operator enables host execution with `SANDBOX_ALLOW_HOST_EXEC=true`, it uses the server-selected working directory. Requests that need a custom working directory require an initialized Docker sandbox.
