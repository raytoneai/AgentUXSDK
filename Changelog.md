# Changelog

This project is still pre-release. Until package versions are cut, milestone names are used as release markers.

## Unreleased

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
