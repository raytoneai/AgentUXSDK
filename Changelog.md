# Changelog

This project is still pre-release. Until package versions are cut, milestone names are used as release markers.

## Unreleased

### Dogfood Roadmap

Changed:

- Updated the recommended post-kernel execution order to build `examples/agent-run-inspector` before AG-UI bridge work and before M28 release hardening. The inspector should validate AgentUX's canonical runtime/render-core surface with fixtures and live streams before protocol additions are considered.
- Documented the intended follow-up sequence: Agent Run Inspector, AG-UI bridge spike, research workflow console, then M28 release hardening.

### Pause + Assessment Protocol

Added:

- Added additive `run.awaiting_input` protocol event with `reason ∈ {"verification_failed", "max_iterations", "stuck", "external"}`, optional `message`, optional `assessment`, and optional `resume: { allowed, prompt? }` payload fields. Verification failure, max iterations, severe stuck patterns, external waits, and max-token cycles emit `run.awaiting_input` — never `run.error`.
- Added `AgentUXAssessment` schema (`outcome`, `summary`, `detail?`, `checks: [{ key, label, passed, required, detail? }]`) attached additively to `run.finished`, `run.awaiting_input`, and `step.finished`.
- Added `step.started.scope` discriminator (`loop_iteration` / `verification` / `compaction` / `custom`) with optional `index` and `parentStepId`, plus `render-core.groupTimelineByScope()`. No new `loop.*` event family.
- Added `heartbeat.payload.context` with token estimate, context window, and compaction telemetry instead of dedicated runtime observation events.
- Added `awaiting_input` to `AgentUXRunStatus` and the render-core view-model status. The reducer implicitly transitions `awaiting_input → running` on the next non-heartbeat event; no `run.resumed` event exists.
- Added `{ historical, active }` message split helpers in `@agent-ux/react`, `@agent-ux/vue`, and `@agent-ux/svelte`, keeping historical message references stable while the active streaming message updates.
- Added `fixtures/events/pause-assessment.events.jsonl` covering awaiting input reasons, required/optional assessment checks, scoped step nesting, and heartbeat context telemetry.

Kept out:

- Did not add `run.stalled` / `loop.iteration` / `loop.compaction` / `agent.stuck` / dedicated verification event families. Non-terminal observations use `step.finished.assessment.checks` with `required: false` failed checks as soft warnings.
- Did not add a protocol-level `run.resumed` event.
- `seq` + dedupe primitives stay untouched in this plan; remote transport, replay sinks, and devtools work track those changes separately.

Source:

- Comparison against the in-process ArtifactOS (iRuidong) harness `TaskEvent` model — five terminal signals via `decideTerminal`, `CompletionAssessment` with required/optional checks, and controller-level `agent.iteration` / `agent.compaction` / `agent.stuck` / `agent.narration` / `agent.verification.*` observability events.
- Codex review of the initial proposal corrected the event name (`run.awaiting_input` over `run.needs_decision`), pushed back on a new `loop.*` event family in favor of `step.scope`, and corrected the conflation of text smoothing with React history memoization.

Verified:

- `npm test -- packages/protocol/tests/events.test.ts packages/protocol/tests/validate.test.ts packages/runtime/tests/runtime.test.ts packages/render-core/tests/render-core.test.ts packages/react/tests/react-hooks.test.ts packages/vue/tests/vue-composables.test.ts packages/svelte/tests/svelte-stores.test.ts` passes with 105 tests.
- `npm run typecheck` passes.
- `npm run check` passes with 23 test files and 239 tests.

### Reasoning / CoT Policy Protocol Refinement

Added:

- Added additive `reasoning.delta` and `reasoning.private` protocol events with builders, validation coverage, and a `fixtures/events/reasoning-policy.events.jsonl` fixture.
- Added runtime support for streamed reasoning delta accumulation, `providerRaw` preservation, and private continuation state.
- Added render-core `thinking` display mode and `showProviderRaw` policy, keeping provider raw/debug reasoning hidden unless debug display and raw display are both explicitly enabled.
- Added adapter-core `ReasoningCapturePolicy` and `shouldCaptureProviderRawReasoning`.
- Added OpenAI-compatible Chat Completions chunk handling for LM Studio/vLLM-style `delta.reasoning_content`, gated behind explicit debug capture.

Changed:

- Documented the split between request/control, capture/serialization, display, and persistence/logging for reasoning.
- Deprecated new use of `reasoning.summary.kind = "raw"` and `kind = "encrypted"` in favor of `reasoning.delta kind="debug_raw"` and `reasoning.private`.

Fixed:

- Fixed private-only `reasoning.private` reducer records leaking their `reasoningId` through ordinary render-core view models. Runtime now tracks whether a reasoning record has any public signal before render-core emits a reasoning timeline item.

Kept out:

- Did not add a raw-specific `reasoning.raw.delta` event family.
- Did not expose provider raw thinking in normal UI, transcripts, persisted logs, or model-history replay by default.
- Did not implement the AG-UI bridge mapping yet.

Verified:

- `npm test -- packages/protocol/tests/validate.test.ts packages/protocol/tests/events.test.ts packages/runtime/tests/runtime.test.ts packages/render-core/tests/render-core.test.ts packages/adapters-core/tests/adapters-core.test.ts packages/adapters-openai/tests/adapters-openai.test.ts` passes with 102 tests.
- `npm run typecheck` passes.
- `npm run check` passes with 23 test files and 225 tests.

### Workspace Cleanup - Remove LangChain Placeholder

Changed:

- Removed the historical `@agent-ux/adapters-langchain` workspace, test alias, smoke import, release metadata checks, lockfile entries, and local workspace symlink.
- Updated release/package docs to state that no LangChain/LangGraph adapter package exists.
- Documented the final reasoning/CoT policy plan after AG-UI comparison, LM Studio probing, and Claude Code review: split request, capture, display, and persistence; keep raw provider thinking debug-gated; add `reasoning.delta` and `reasoning.private` protocol refinements.

### M27 - npm Release Metadata Blockers

Added:

- Added MIT license metadata and package-level `LICENSE` files for all eleven publishable SDK packages.
- Added repository metadata with package-specific `repository.directory` values for the publishable packages.
- Added package-level README files for npm package pages, each with install guidance and package boundary notes.
- Added `docs/10_NPM_RELEASE.md` documenting the publishable package set, metadata policy, preflight commands, and manual npm publish commands.
- Added release metadata coverage that verifies README `Usage` imports resolve to public package exports.

Changed:

- Expanded publishable package `files` lists to include `dist`, `README.md`, and `LICENSE`.
- Updated release metadata tests to lock license metadata, repository metadata, package README strategy, and publish docs.
- Updated package structure docs with the release metadata requirements.
- Fixed package README usage snippets for render-core and the OpenAI, Anthropic, Gemini, and adapter-core packages so the named imports match actual exports.
- Clarified that real npm publishing requires confirming the repository URL resolves to the intended public source repository and that publish order follows package dependencies.

Kept out:

- Did not publish packages to npm.
- Did not add provenance/signing, CI release automation, per-package changelog policy, or a pre-1.0 semver/deprecation policy.

Verified:

- `./node_modules/.bin/vitest run tests/package-release.test.ts` failed before implementation on missing release metadata/docs, then passed with 6 tests.
- `./node_modules/.bin/vitest run tests/package-release.test.ts` failed after adding README Usage import checks on the broken render-core snippet, then passed with 7 tests after fixing README imports.
- `npm run check` passes with 23 test files and 215 tests.
- `npm run pack:dry-run` packs all eleven publishable SDK packages with `README.md`, `LICENSE`, `dist/`, and `package.json`.
- `npm run publish:dry-run` reports dry-run publish success for all eleven publishable SDK packages.

### M26 - Headless Svelte Wrapper Proof

Added:

- Added `@agent-ux/svelte` as a stores-only Svelte wrapper over the canonical runtime and render-core view model.
- Exposed `createAgentUXRuntime`, `createAgentUXStateStore`, `createAgentUXViewModelStore`, and `createAgentUXReplayStore` without adding components, styling, SSE transport coupling, or provider adapter coupling.
- Added Svelte store tests for deterministic canonical event replay, readable render policy reprojection, external runtime replay, unsubscribe cleanup, and text/tool/error timeline projection.
- Added package-boundary coverage proving `@agent-ux/svelte` depends only on `@agent-ux/protocol`, `@agent-ux/runtime`, and `@agent-ux/render-core`, with Svelte kept as a peer dependency.

Changed:

- Added `@agent-ux/svelte` to the build pipeline, release metadata checks, package aliases, README package list, smoke entrypoint coverage, and pack/publish dry-run workspace list.
- Added Svelte as a root dev dependency for tests and typechecking while keeping it out of core package dependencies.
- Updated package structure docs so React, Vue, and Svelte wrappers share the same runtime/render-core boundary.

Kept out:

- Did not add Svelte components, CSS, SvelteKit-specific APIs, SSE parsing, provider normalization, or example UI work.

Verified:

- `./node_modules/.bin/vitest run packages/svelte/tests/svelte-stores.test.ts packages/svelte/tests/package-boundaries.test.ts` failed before implementation because the Svelte package and dependency were missing, then passed with 6 tests after implementation.
- `./node_modules/.bin/vitest run packages/react/tests/package-boundaries.test.ts packages/vue/tests/package-boundaries.test.ts packages/svelte/tests/package-boundaries.test.ts packages/svelte/tests/svelte-stores.test.ts tests/smoke.test.ts tests/package-release.test.ts` passes with 14 tests.
- `npm run check` passes with 23 test files and 211 tests.
- `npm run pack:dry-run` includes `@agent-ux/svelte` and the existing publishable SDK packages.
- `npm run publish:dry-run` reports dry-run publish success for all eleven publishable SDK packages.

### M25 - OpenRouter Content Filter Terminal Handling

Added:

- Added `examples/openrouter-webui/tests/fixtures/openrouter-content-filter.sse` covering OpenRouter `finish_reason = "content_filter"` with partial text and provider-specific refusal/native finish details.
- Added regression coverage through the OpenRouter example canonical stream, runtime state, and render-core view model.

Fixed:

- OpenRouter `finish_reason = "content_filter"` now terminates as canonical `run.error` with `code = "MODEL_OUTPUT_FILTERED"` and `category = "policy"` instead of incorrectly emitting `run.finished`.
- Existing partial text is closed before the terminal error through the adapter-core terminal lifecycle.
- The terminal error keeps safe provider metadata (`name`, `model`, `finishReason`) and a developer message while excluding provider raw refusal/native filter details from canonical events, runtime state, and default render-core view model output.

Verified:

- `./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts -t "content-filter"` fails before the fix and passes after it.
- `./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 29 tests.
- `npm run check` passes with 21 test files and 205 tests.

### M24 - Headless Vue Wrapper Proof

Added:

- Added `@agent-ux/vue` as a composables-only Vue wrapper over the canonical runtime and render-core view model.
- Exposed `useAgentUXRuntime`, `useAgentUXState`, `useAgentUXViewModel`, and `useAgentUXReplay` without adding components, styling, SSE transport coupling, or provider adapter coupling.
- Added Vue composable tests for deterministic canonical event replay, reactive render policy reprojection, external runtime replay, unsubscribe cleanup, and text/tool/error timeline projection.
- Added package-boundary coverage proving `@agent-ux/vue` depends only on `@agent-ux/protocol`, `@agent-ux/runtime`, and `@agent-ux/render-core`, with Vue kept as a peer dependency.

Changed:

- Added `@agent-ux/vue` to the build pipeline, release metadata checks, package aliases, README package list, and pack/publish dry-run workspace list.
- Added Vue as a root dev dependency for tests and typechecking while keeping it out of core package dependencies.

Kept out:

- Did not add Vue components, CSS, Nuxt-specific APIs, SSE parsing, provider normalization, or example UI work.
- Did not add a Svelte wrapper.

Verified:

- `./node_modules/.bin/vitest run packages/vue/tests/vue-composables.test.ts packages/vue/tests/package-boundaries.test.ts packages/react/tests/package-boundaries.test.ts tests/package-release.test.ts` passes with 11 tests.
- `npm run check` passes with 21 test files and 204 tests.
- `npm run pack:dry-run` includes `@agent-ux/vue` and the existing publishable SDK packages.
- `npm run publish:dry-run` reports dry-run publish success for all ten publishable SDK packages.

### M23 - OpenRouter Reasoning and Request Policy

Added:

- Added `ReasoningSummaryPayload.kind` so renderers can distinguish public summaries from raw or encrypted reasoning payloads.
- Added extended `AgentUXUsage` fields for cached input tokens, reasoning tokens, cost, currency, and web search request counts.
- Added structured reasoning capability declarations and request policy types in `@agent-ux/adapters-core`, with mismatch validation helpers.
- Added OpenRouter request mapping for reasoning effort, reasoning token budget, and `excludeReasoning`.
- Added minimal WebUI and React example controls for reasoning mode, token budget, and excluding provider reasoning from responses.
- Added OpenRouter fixture coverage for raw-only reasoning, provider-public summaries, encrypted reasoning details, usage extras, provider finish metadata, and request policy body mapping.

Changed:

- OpenRouter Chat Completions streams now emit canonical `reasoning.status`, provider-public `reasoning.summary`, and `reasoning.finished` events without serializing raw or encrypted reasoning details.
- Runtime preserves reasoning summary kind, and render-core hides raw/encrypted summaries unless debug policy is explicitly requested.
- Existing adapter capability declarations now include structured reasoning emission/control metadata.

Fixed:

- Plumbed OpenRouter `completion_tokens_details.reasoning_tokens`, `prompt_tokens_details.cached_tokens`, `cost`, `cost_details.currency`, and `server_tool_use.web_search_requests` into `run.finished.payload.usage`.
- Preserved OpenRouter provider identity, system fingerprint, service tier, finish reason, and native finish reason in `run.finished.payload.metadata.provider`.
- Treats `finish_reason = "length"` with empty output as `run.error` code `MODEL_OUTPUT_TRUNCATED`; non-empty length finishes now complete with `metadata.truncated = true`.

Kept out:

- Did not add raw chain-of-thought display to normal user or summary modes.
- Did not implement OpenRouter annotations, images, audio, logprobs, or `content_filter` terminal handling.
- Did not add request-policy mapping to packaged OpenAI, Anthropic, or Gemini adapters.
- Did not add reusable provider request orchestration or reusable UI components.

Verified:

- `npm run check` passes with 19 test files and 198 tests.

### M22 - React OpenRouter Example

Added:

- Added `examples/openrouter-react`, a Vite + React example that consumes `@agent-ux/react` hooks and streams canonical events through the existing OpenRouter/OpenAI-compatible server path.
- Added browser-level fixture coverage proving the React app sends a local `/api/runs` request, receives canonical SSE events, updates the React hook view model, renders the assistant answer, and logs ordered canonical events.
- Added an OpenRouter env-file override so examples that reuse the shared server path can read their own `.env` file without sending keys to browser code.

Changed:

- Added TSX to the repo typecheck surface and enabled the React JSX transform in the shared TypeScript config.

Kept out:

- Did not change core protocol semantics, runtime reducer behavior, render-core policy, provider adapter contracts, or the OpenRouter normalization path.
- Did not add reusable React components or move example-local OpenRouter server logic into a package.
- Did not add a real Anthropic or Gemini UI example.

Verified:

- `./node_modules/.bin/vitest run examples/openrouter-react/tests/openrouter-react.test.ts` passes with 3 tests.
- `./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts -t "loads OpenRouter env values from an override env file"` passes.
- `npm run typecheck` passes.
- `npm run check` passes with 19 test files and 188 tests.
- Real OpenRouter smoke through `examples/openrouter-react` local `/api/runs` passed with 9 canonical events, `run.finished`, no `run.error`, and streamed text `Agent UX live smoke ok`.

### M21 - Release Prep

Added:

- Added a package build pipeline that emits ESM JavaScript, declarations, declaration maps, and source maps into each release package `dist/` directory.
- Added root README quick-start docs covering packages, install, runtime/render-core usage, SSE resume, and development verification commands.
- Added release metadata tests for publishable package flags, `dist` exports, `0.1.0` internal dependency pins, and private non-release workspaces.
- Added explicit `pack:dry-run` and `publish:dry-run` scripts for the nine real SDK packages.

Changed:

- Set root and real SDK package versions to `0.1.0`.
- Removed `private: true` from real SDK packages and added public publish metadata, `main`, `types`, `files`, and `sideEffects` fields.
- Kept `@agent-ux/adapters-langchain`, the OpenRouter example, and the repo root private.
- Pointed public package exports at `dist/index.js` and `dist/index.d.ts` while keeping local tests/typecheck mapped to source.

Kept out:

- Did not publish packages to npm.
- Did not add licenses, repository metadata, CI release automation, provenance/signing, or package-level README files.
- Did not change protocol, runtime, render-core, provider adapter, React wrapper, or example behavior.

Verified:

- `npm run build` emits `dist/` for every release package.
- Node ESM imports all nine release package entrypoints from `dist`.
- `npm run pack:dry-run` packs only the nine release packages with `dist` and `package.json` contents.
- `npm run publish:dry-run` reports dry-run publish success for all nine release packages.
- `npm run check` passes with 18 test files and 184 tests.

### M20 - SSE EventSource Reconnect Recovery

Added:

- Added browser EventSource-compatible GET resume metadata via `createAgentUXSSEEventSourceRequest`, keeping resume state in query params instead of custom headers.
- Added `AgentUXSSEClient.consumeEventSourceMessage` so browser EventSource `message` payloads can enter the same parser/validation/client state path without raw SSE framing.
- Added optional client reconnect configuration and `onReconnect` callback support.
- Added connection `gap` state for out-of-order event detection and recovery.

Fixed:

- Buffered out-of-order events instead of advancing `lastSeq` past a missing canonical event.
- Reconnected from the last contiguous `seq` after a gap, then drained buffered events once the missing event arrived.
- Scheduled automatic reconnect after transport stalls and explicit connection errors.
- Stopped automatic reconnect after a configured maximum attempt count and surfaced a non-retryable connection error.

Kept out:

- Did not instantiate or depend on browser-native `EventSource` inside `@agent-ux/transport-sse`.
- Did not change the canonical event protocol, SSE server framing, runtime, render-core, provider adapters, or examples.
- Did not add WebSocket, NDJSON, or browser E2E coverage.

Verified:

- `./node_modules/.bin/vitest run packages/transport-sse/tests/sse.test.ts` passes with 24 tests.
- `npm run check` passes with 17 test files and 181 tests.

### M19 - Live Gemini Validation Fixtures

Added:

- Added sanitized live Gemini GenerateContent fixtures for text streaming, function call, bad model, malformed request, and bad auth paths.
- Added live-fixture regression coverage for cumulative usage metadata, no-id function calls, missing-model classification, and invalid API key details.

Fixed:

- Delayed `run.finished` until a candidate `finishReason` appears, instead of treating every cumulative `usageMetadata` chunk as terminal.
- Kept same-name Gemini function calls distinct when the provider omits `functionCall.id` by including candidate and part indexes in fallback tool call ids.
- Replaced broad Gemini error substring matching with canonical Google status/reason mapping so `GenerateContent` no longer false-positives as quota/rate-limit.
- Classified `details[].reason = "API_KEY_INVALID"` as auth and preserved `API_KEY_INVALID` as the error code.

Kept out:

- Did not widen the adapter input contract to consume raw HTTP response envelopes.
- Did not retain `thoughtSignature`, add Gemini SDK usage, add live network tests, or expand the metadata surface for `serviceTier`, `promptTokensDetails`, `responseId`, or `modelVersion`.

Verified:

- `./node_modules/.bin/vitest run packages/adapters-gemini/tests/adapters-gemini.test.ts` passes with 9 tests.
- `npm run check` passes with 17 test files and 176 tests.

### M18 - Live Anthropic Validation Fixtures

Added:

- Added sanitized live Anthropic Messages fixtures for text streaming, tool use, bad model, malformed request, and bad auth paths.
- Added live bad-auth regression coverage using the recorded HTTP response body shape.

Fixed:

- Classified Anthropic invalid API key string errors as `auth` instead of `model`.
- Preserved a specific `invalid_api_key` error code instead of falling back to `ADAPTER_ERROR`.

Kept out:

- Did not widen the adapter input contract to consume raw HTTP response envelopes.
- Did not add SDK usage, live network tests, cache token reporting, service tier metadata, `stop_details`, `caller`, or request ID metadata.

Verified:

- `./node_modules/.bin/vitest run packages/adapters-anthropic/tests/adapters-anthropic.test.ts` passes with 7 tests.
- `npm run check` passes with 17 test files and 172 tests.

### M17 - Headless React Wrapper Proof

Added:

- Added `@agent-ux/react` as a hooks-only React wrapper over the canonical runtime and render-core view model.
- Exposed `useAgentUXRuntime`, `useAgentUXViewModel`, and `useAgentUXReplay` without adding components, styling, SSE transport coupling, or provider adapter coupling.
- Added React hook tests for deterministic canonical event replay, rerender behavior, external runtime replay, unsubscribe cleanup, visibility policy reprojection, and text/tool/error timeline projection.
- Added package-boundary tests proving `@agent-ux/react` depends only on `@agent-ux/protocol`, `@agent-ux/runtime`, and `@agent-ux/render-core`, with React kept as a peer dependency.

Kept out:

- Did not add a component library or styling system.
- Did not add SSE transport, provider adapter, live provider, markdown renderer, Vue, or Svelte integration.
- Did not add React, DOM, Next, Vercel, Vue, or Svelte dependencies to core packages.

Verified:

- `./node_modules/.bin/vitest run packages/react/tests/react-hooks.test.ts packages/react/tests/package-boundaries.test.ts` passes with 6 tests.
- `npm run typecheck` passes.
- `npm run check` passes with 17 test files and 170 tests.

### M16 - Fixture-Only Gemini Adapter

Added:

- Added `@agent-ux/adapters-gemini` as a fixture-only Gemini GenerateContent stream adapter built on `@agent-ux/adapters-core`.
- Added recorded-style Gemini provider chunk fixtures for raw GenerateContent response chunks and provider error wrappers, without a synthetic top-level event envelope.
- Covered text streaming, full `functionCall.args` normalization, `tool.call.awaiting_approval`, provider error normalization, Gemini-compatible proxy error wrappers, usage metadata, stable seq generation, and unknown/private provider field filtering.

Kept out:

- Automated tests do not require a Gemini API key.
- Automated tests do not make live network calls.
- Did not add the Gemini SDK or any provider runtime dependency.
- Did not change UI examples.

Verified:

- Manually probed the Gemini REST API with a temporary user-provided key to confirm `gemini-2.5-flash` raw stream chunks have no top-level `type` and function calls return complete `functionCall.args`.
- `./node_modules/.bin/vitest run packages/adapters-gemini/tests/adapters-gemini.test.ts` passes with 5 tests.
- `npm run typecheck` passes.
- `npm run check` passes with 15 test files and 164 tests.

### M15 - Fixture-Only Anthropic Adapter

Added:

- Added `@agent-ux/adapters-anthropic` as a fixture-only Anthropic Messages stream adapter built on `@agent-ux/adapters-core`.
- Added recorded-style Anthropic provider chunk fixtures for a Messages stream happy path and provider error path.
- Covered text streaming, content block start/stop lifecycle, streamed `tool_use` `input_json_delta` aggregation, `tool.call.awaiting_approval`, provider error normalization, Anthropic-compatible proxy error wrappers, usage metadata, and stable seq generation.
- Filtered raw/private Anthropic `thinking_delta`, `signature_delta`, and thinking block fields so they are not emitted as user-visible Agent UX output.
- Hardened `@agent-ux/adapters-openai` so OpenAI-compatible proxy error wrappers without a top-level event `type` normalize into safe `run.error` events instead of being silently ignored.

Kept out:

- Did not use an Anthropic API key.
- Did not make a live network call.
- Did not add the Anthropic SDK or any provider runtime dependency.

Verified:

- `./node_modules/.bin/vitest run packages/adapters-anthropic/tests/adapters-anthropic.test.ts` passes with 5 tests.
- `./node_modules/.bin/vitest run packages/adapters-openai/tests/adapters-openai.test.ts` passes with 6 tests.
- `npm run check` passes with 14 test files and 159 tests.

### Post-M14 - Chrome Visual QA Fixes

Fixed:

- Paused SSE model-stall detection while the latest business event is explicitly waiting for user action via `tool.call.awaiting_approval` or `capability.suggested`.
- Cleared stale transport errors when new business events arrive after a user-wait state.
- Released pending tool approval UI state after successful `/api/client-events` submission.
- Displayed local `Stop` aborts as `cancelled` instead of leaving the WebUI run status visually stuck on `running`.
- Constrained the OpenRouter WebUI side panel and canonical event log so expanded JSON does not create horizontal page overflow.

Verified:

- Chrome visual QA covered 20 OpenRouter WebUI paths, including capability attach waits, tool approval waits, approval continuation, Stop/Resume, and expanded canonical event logs.
- `npm run check` passes with 13 test files and 153 tests.

### M14 - Browser E2E Coverage for Capability Tray Attach

Added:

- Added an example-local browser E2E regression in `examples/openrouter-webui` that starts the Vite demo, checks `Demo capability`, submits a run, waits for the suggested GitHub capability, clicks `Attach`, and asserts the rendered tray finishes with GitHub attached and Filesystem detached.
- Kept the capability browser flow local-only: the demo capability path does not call OpenRouter, and the regression fails if the server attempts an OpenRouter Chat Completions request.
- Asserted the browser `/api/client-events` exchange accepts `capability.attach.requested` and that the emitted `capability.attached`, `capability.detached`, and `run.finished` events carry the request `metadata.correlationId`.

Kept out:

- Did not change capability runtime APIs.
- Did not add real MCP or GitHub integration.
- Did not extract reusable capability attach transport or browser test utilities.
- Did not redesign the capability tray UI.

Verified:

- `npm test -- examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 22 tests.
- `npm run check` passes with 13 test files and 150 tests.

### M13 - Browser E2E Coverage for OpenRouter Tool Continuation

Added:

- Added an example-local browser E2E regression in `examples/openrouter-webui` that starts the Vite demo, drives the UI through `Demo tool` run submission, clicks the rendered `Approve` button, and asserts the final assistant answer renders after the second OpenRouter continuation fixture.
- Kept the browser test fixture-backed: the first OpenRouter request returns the recorded tool-call stream, the continuation request returns the recorded final assistant stream, and no real provider call is made.
- Skips the browser regression when a Chromium-compatible executable or Node global `WebSocket` is unavailable, with `AGENT_UX_E2E_BROWSER` available for non-standard browser paths.

Verified:

- `npm test -- examples/openrouter-webui/tests/openrouter-webui.test.ts` passes with 21 tests.
- `npm run check` passes with 13 test files and 149 tests.

### M12 - Tool Result Continuation in OpenRouter WebUI

Added:

- Added example-local tool-result continuation in `examples/openrouter-webui`: after `tool.call.approval.submitted`, the server executes the local demo tool, emits correlated `tool.call.running/result/finished`, sends the tool result back to OpenRouter, and streams the final assistant text before `run.finished`.
- Extended the example OpenRouter request type to support assistant `tool_calls` messages and `role = "tool"` result messages.
- Added a recorded continuation fixture for the second OpenRouter Chat Completions response.
- Added regression coverage for event order, contiguous `seq`, approval `correlationId` propagation, continuation request shape, duplicate approval dedupe, and final rendered assistant text.

Fixed:

- Preserved raw tool argument text in the continuation request even when streamed tool args do not parse into `argsPreview`.
- Added a defensive continuation error path that emits a correlated `run.error` before closing the stream if unexpected example-local continuation code throws.

Kept out:

- Did not extract reusable tool registry, tool runtime, or provider continuation APIs.
- Did not implement production multi-tool-call aggregation; the OpenRouter WebUI demo documents its single-tool continuation limitation.
- Did not change capability protocol, runtime, or render-core behavior.

Verified:

- `npm test` in `examples/openrouter-webui` passes with 19 tests.
- `npm run typecheck` in `examples/openrouter-webui` passes.
- `npm run check` passes with 13 test files and 147 tests.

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
