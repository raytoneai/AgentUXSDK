# Changelog

This project is still pre-release. Until package versions are cut, milestone names are used as release markers.

## Unreleased

### M11 - Capability Runtime, Render Tray, and WebUI Demo

Added:

- Added deterministic run-scoped capability state in `@agent-ux/runtime` for `capability.attached`, `capability.detached`, and `capability.suggested`.
- Added a render-core `capabilities` tray projection with attached/suggested/detached status, item counts, reasons, and visibility filtering.
- Hid UI-only `capability.detached.reason = "hidden"` entries from the render-core capability tray while retaining runtime state.
- Added a local `Demo capability` path to `examples/openrouter-webui` that streams capability events without calling OpenRouter.
- Rendered capability tray state in the vanilla TypeScript WebUI and wired suggested capability actions to `capability.attach.requested`.

Kept out:

- Did not add a reusable harness capability registry.
- Did not add a downstream `capability.attach.error` event.
- Did not implement multi-subscriber tray consistency for failed attach requests.
- Did not implement tool-result continuation into a second provider response.

Verified:

- `./node_modules/.bin/vitest run packages/runtime/tests/runtime.test.ts packages/render-core/tests/render-core.test.ts examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 44 tests.
- `npm run check` passes with 13 test files and 145 tests.

### M10 - P1 Capability Protocol Code

Added:

- Added downstream `capability.attached`, `capability.detached`, and `capability.suggested` event types to `@agent-ux/protocol`.
- Added `CapabilityAttachedPayload`, `CapabilityDetachedPayload`, `CapabilitySuggestedPayload`, `CapabilitySource`, and `CapabilityItem` descriptor types.
- Added upstream `capability.attach.requested` client event support and extended client-event targets with `{ kind: "capability"; id: string }`.
- Added optional `tool.call.started.payload.capabilityId?: string`.
- Added filesystem and GitHub capability fixtures based on the `docs/11_CAPABILITY_PROTOCOL.md` paper mappings.

Decisions:

- `capabilityId` is a single optional string, not an array.
- `CapabilityItem.schema` uses `AgentUXJSONSchemaSubset`; unsupported raw schema constructs such as `oneOf` are rejected unless a mapper degrades them first.
- Attach failure remains an upstream HTTP response in P1. No `capability.attach.error` downstream event was added.
- `capability.detached.reason = "hidden"` is UI-only; Agent/Harness deauthorization should use `revoked`, `unavailable`, `expired`, or `error`.

Kept out:

- Did not add runtime capability tray state in M10; it is implemented in M11.
- Did not add render-core capability view models in M10; they are implemented in M11.
- Did not add an example WebUI capability demo in M10; it is implemented in M11.

Verified:

- `./node_modules/.bin/vitest run packages/protocol/tests/events.test.ts packages/protocol/tests/client-events.test.ts packages/protocol/tests/validate.test.ts` passes with 53 tests.
- `npm run check` passes with 13 test files and 142 tests.

### M9 - P0 UI Artifact Rendering Proof

Added:

- Added a replay fixture for a `artifact.kind = "ui"` form artifact.
- Exposed validated P0 UI artifact data from `@agent-ux/render-core` artifact timeline items.
- Added a local `Demo UI artifact` path to `examples/openrouter-webui` that streams `artifact.created/delta/finished` without calling OpenRouter.
- Rendered P0 `markdown`, `card`, and `form` UI artifact schemas in the vanilla TypeScript WebUI.
- Wired rendered UI artifact actions and form submits to `artifact.action.submitted` client events.

Fixed:

- Routed `/api/client-events` and `/agent-ux/client-events` through the Vite middleware; they previously fell through to Vite's 404 handler in the browser.

Kept out:

- Did not implement `capability.*` protocol code in M9; it is implemented in M10.
- Did not add full markdown rendering or a full A2UI-style component tree.
- Did not implement tool-result continuation into a second provider response.

Verified:

- `./node_modules/.bin/vitest run packages/render-core/tests/render-core.test.ts` passes with 11 tests.
- `./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 16 tests.
- `npm run check` passes with 13 test files and 133 tests.

### P0 - Upstream Client Events and UI Artifact Schema

Added:

- Added separate `AgentUXClientEvent` protocol types, builders, parser/stringifier, and validation in `@agent-ux/protocol`.
- Added upstream client event types for `input.submit`, `input.value.changed`, `tool.call.approval.submitted`, and `artifact.action.submitted`.
- Added explicit client-event targets with `{ kind: "tool" | "artifact" | "run"; id: string }`.
- Added `(clientId, clientSeq)` idempotency semantics and `correlationId` propagation guidance.
- Added common downstream payload `metadata.correlationId` typing.
- Added P0 UI artifact schemas for `markdown`, `card`, and `form`, including action declarations and JSON Schema subset validation hints.
- Added fixtures for a tool approval client event and a form UI artifact.
- Added `/api/client-events` handling in the OpenRouter WebUI example.
- Changed the OpenRouter demo tool path to wait for an upstream approval client event before executing the local demo tool.
- Added minimal approval controls to the vanilla TypeScript WebUI.

Verified:

- `./node_modules/.bin/vitest run packages/protocol/tests/client-events.test.ts packages/protocol/tests/ui-artifacts.test.ts` passes with 16 tests.
- `./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 14 tests.
- `npm run check` passes with 13 test files and 130 tests.

### M8b - OpenRouter Tool Calling End-to-End

Added:

- Added optional demo tool support to `examples/openrouter-webui`.
- Added OpenRouter request-body support for `tools` and forced `tool_choice`.
- Parsed OpenRouter Chat Completions `tool_calls` stream chunks into canonical `tool.call.*` events.
- Added a local demo tool executor for `lookup_agent_ux_note`.
- Added a `Demo tool` checkbox to the vanilla TypeScript WebUI.
- Updated the Tools side panel to show tool status and preview text.
- Added `examples/openrouter-webui/tests/fixtures/openrouter-tool-call.sse`.
- Added tests for producer, canonical SSE/runtime/render-core, outbound OpenRouter request body, and server middleware flag propagation.

Fixed:

- Added `tool.call.error` and `tool.call.finished` with `status: "error"` when the demo tool executor fails.
- Added coverage for non-executed tool calls ending in `tool.call.awaiting_approval` with parsed `argsPreview`.
- Reused `parseBufferedToolCallArgs` from `@agent-ux/adapters-core` for example tool arg parsing.

Verified:

- `./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 12 tests.
- `npm --prefix examples/openrouter-webui run typecheck` passes.
- `npm run check` passes with 11 test files and 111 tests.

### M8a - Terminal Text Lifecycle Hardening

Fixed:

- Updated `@agent-ux/adapters-core` so terminal `run.error` closes synthesized open text, matching the existing `run.finished` behavior.
- Added `finishOpenTextOnRunTerminal` as the clearer option name.
- Kept `finishOpenTextOnRunFinished` as a deprecated backwards-compatible alias.
- Added coverage for multiple open text ids being closed before terminal `run.error`.
- Added cross-package integration coverage proving runtime/render-core no longer leave a partial message as streaming after mid-text `run.error`.
- Renamed the root integration test to `tests/run-error-closes-open-text.test.ts`.
- Wrapped OpenRouter WebUI response reader consumption in `try/finally` and `reader.releaseLock()`.

Verified:

- `./node_modules/.bin/vitest run packages/adapters-core/tests/adapters-core.test.ts tests/run-error-closes-open-text.test.ts` passes.
- `npm run check` passes.

### M7 Follow-Up - OpenRouter Runtime Safety

Fixed:

- Added replay buffer miss detection so stale resumes no longer silently lose data.
- Emits `RUN_REPLAY_BUFFER_MISS` as a canonical retryable `run.error` when `afterSeq` is older than the retained buffer.
- Added a session-level `AbortController` and aborts upstream OpenRouter streaming when the last SSE subscriber disconnects before terminal completion.
- Added tests for truncated replay buffer detection and upstream abort on disconnect.

## 0.0.0 - Initial SDK MVP

Added:

- Created the package workspace for `@agent-ux/protocol`, `@agent-ux/transport-sse`, `@agent-ux/runtime`, `@agent-ux/render-core`, `@agent-ux/adapters-core`, and adapter stubs.
- Implemented JSON-first canonical Agent UX event types, builders, parser, validator, and fixtures.
- Implemented SSE encode/decode, heartbeat, writer helpers, replay parsing, and `AgentUXSSEClient`.
- Implemented deterministic runtime state, replay, seq dedupe/gap handling, terminal late-event handling, visibility policy, state patch handling, and visual smoothing helpers.
- Implemented `render-core` view model derivation, timeline ordering, visibility filtering, and code-fence segmentation.
- Implemented provider-neutral adapter core with normalized chunk contract, run/text lifecycle synthesis, tool arg buffering, usage mapping, unknown chunk handling, and safe error normalization.
- Implemented mock/recorded-chunk `@agent-ux/adapters-openai` coverage for text streaming, reasoning summary, tool call argument deltas, usage, unknown chunks, and safe error normalization.
- Added `examples/openrouter-webui` as the first end-to-end SDK test bench:
  - Browser calls only local `/api/runs`.
  - Server reads `OPENROUTER_API_KEY`.
  - Local OpenRouter Chat Completions SSE parser maps provider chunks into normalized adapter chunks.
  - Canonical events are streamed through `@agent-ux/transport-sse`.
  - Browser dispatches canonical events through `@agent-ux/runtime` and renders `@agent-ux/render-core` view model output.

Security and boundary notes:

- Browser code does not call OpenRouter directly.
- Browser code never receives `OPENROUTER_API_KEY`.
- The OpenRouter example does not depend on React, Vue, Svelte, OpenAI SDK, or OpenRouter SDK.
- Hidden provider reasoning fields are ignored and tested for non-leakage.
