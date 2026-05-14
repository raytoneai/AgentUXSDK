# Agent UX SDK Handover

## Current State

M0 repo scaffold is complete.

M1 protocol package is complete.

M2 SSE transport package is complete.

M3 runtime package is complete.

M4 render-core package is complete.

M5 provider-neutral adapter core package is complete.

M6 first provider-specific OpenAI adapter is complete using mock/recorded chunks only.

Implemented:

- Root npm workspace with TypeScript and Vitest tooling.
- `pnpm-workspace.yaml` is present for future pnpm use and is aligned with npm workspace scope (`packages/*` only). This machine currently uses npm because `pnpm` is not installed.
- Fixture directories:
  - `fixtures/events/`
  - `fixtures/provider-chunks/`
  - `fixtures/sse/`
- Protocol package in `packages/protocol/`:
  - Agent UX event base types.
  - Union type for all MVP events.
  - Event constants and payload enums.
  - Event builders for every MVP event type.
  - Validator with base-field and event-payload checks.
  - JSON parse/stringify helpers.
  - Basic text fixture at `fixtures/events/basic-text.events.jsonl`.
  - Unit tests for event builders, validation, parse/stringify, and workspace smoke imports.
- SSE transport package in `packages/transport-sse/`:
  - `encodeSSEEvent` for canonical Agent UX JSON events using SSE `id: <seq>` and `event: agentux`.
  - `encodeSSEHeartbeat` for comment heartbeats.
  - `createAgentUXSSEWriter` for framework-neutral server-side sinks.
  - `AgentUXSSEDecoder` and `parseSSEStream` for stream parsing.
  - Parser, validation, and unknown-event transport errors.
  - `createAgentUXSSEResumeRequest` for `Last-Event-ID` and `afterSeq` resume metadata.
  - `createAgentUXAbortController` for separate cancel/abort callbacks, because SSE is one-way.
  - `AgentUXSSEClient` controller with last-seq dedupe, reconnect metadata, heartbeat handling, transport/model stall detection, and close on `run.finished`.
  - Transport stall precedence over model stall timers.
  - Connection subscriber notifications skip unchanged patches and raw partial chunks.
  - SSE fixture at `fixtures/sse/basic.sse`.
  - Unit tests for encoding, heartbeat, parsing, parse errors, validation errors, resume, abort callback, dedupe, fake-timer stalls, transport-vs-model stall precedence, connection notification noise, reconnect metadata, and close behavior.
- Runtime package in `packages/runtime/`:
  - Deterministic reducer for canonical Agent UX events.
  - Headless state for run status, messages/texts, reasoning, tools, artifacts, errors, structured state, state patches, ordering metadata, and `lastSeq`.
  - Runtime ordering with duplicate/old `seq` drops, missing gap records, and late-after-terminal records.
  - JSONL fixture parsing and event replay helpers.
  - Minimal headless store with `dispatch`, `dispatchMany`, `getState`, `subscribe`, `reset`, `replay`, `tick`, and `flush`.
  - Headless visual smoother primitives with injected/manual ticks; no DOM, timer, or frontend framework dependency. `flush()` drains all pending chunks.
  - Structured state updates via `state.snapshot`, RFC 7396-style merge patch, and minimal RFC 6902 JSON Patch. `custom` patches are recorded for application-owned reducers and not interpreted by the default reducer.
  - Optional `visibility` metadata is preserved on messages/texts, reasoning, tools, artifacts, steps, and errors so render-core can filter `developer`, `debug`, and `hidden` content from runtime state.
  - Reducer-owned policy is exposed as `AgentUXReducerPolicy` / `reducerPolicy`; `AgentUXRenderPolicy` is reserved for render-core.
  - Runtime mixed fixture at `fixtures/events/runtime-mixed.events.jsonl`, including snapshot, merge patch, and JSON patch replay.
  - Unit tests for deterministic replay, duplicate seq, gap surfacing, late terminal events, text routing, step state, heartbeat state, reasoning/tool/artifact/run error/run finished state, state patches, store notifications, JSONL parsing, smoother ticks, and smoother flush.
- Render-core package in `packages/render-core/`:
  - `AgentUXRenderPolicy`, `defaultAgentUXRenderPolicy`, and `resolveAgentUXRenderPolicy`.
  - `createAgentUXViewModel(state, options)` deriving view model status, timeline, visible messages, active tools, errors, and connection from `AgentUXState`.
  - Deterministic timeline ordering for reasoning, tools, messages, artifacts, and errors by timestamp, item priority, then id.
  - User-safe visibility filtering: default shows only user/unspecified records; developer mode adds developer records; debug mode adds debug records; hidden records are never shown.
  - Reasoning policy for `show`, running open state, and finished collapse behavior. Default `status` mode shows label/status only; `summary` and `debug` modes can expose reasoning summaries.
  - Tool view model mapping for approval, running/progress, result summary/full result, error preview, safe args preview, and debug args.
  - Error policy that shows `userMessage` by default and only exposes developer/raw details when policy enables them.
  - `segmentAgentUXText` for lightweight fenced code segmentation without a markdown renderer.
  - Tests proving render-core consumes runtime headless state, not transport/provider streams.
- Adapter-core package in `packages/adapters-core/`:
  - Provider-neutral `AgentUXAdapter` interface, context, visibility policy, and capability declarations.
  - `AgentUXNormalizedAdapterChunk` contract for provider adapters to emit canonical event-shaped chunks without exposing provider streams to UI.
  - Input normalization for `AsyncIterable`, `Iterable`, `ReadableStream`, and single chunks.
  - Event factory with injected `now`, `idFactory`, `runId`, `threadId`, and monotonic `seq` generation.
  - Normalization from adapter chunks to canonical Agent UX events.
  - Synthetic `run.started` when provider chunks begin mid-stream.
  - Synthetic `text.started` before first text delta and `text.finished` before `run.finished`.
  - Default message IDs are separated by text visibility when adapters omit `messageId`, even if a caller-provided `idFactory` degenerates to a constant.
  - Tool args delta buffering with best-effort JSON parsing for `tool.call.running`; only `format: "json-fragment"` deltas enter the JSON buffer.
  - Safe provider error normalization to `run.error`.
  - Optional payload helper fields are omitted when undefined so generated events remain validator-safe.
  - Unknown and ignored normalized chunks do not crash or emit provider raw data. Unknown chunks are callback-only and respect `visibilityPolicy.unknownChunkVisibility`.
  - Mock provider chunk fixture at `fixtures/provider-chunks/adapter-core-mock.chunks.jsonl`.
  - Unit tests for adapter definition/capabilities, recorded mock chunk normalization, visibility-separated message IDs including constant `idFactory`, provider error normalization, optional helper payload fields, unknown chunk callback behavior, synthesis toggles, input shape normalization, and partial JSON tool args buffering.
- OpenAI adapter package in `packages/adapters-openai/`:
  - Provider-specific `openAIAdapter` and `openAIAdapterCapabilities`.
  - Narrow mock Responses stream chunk type; no OpenAI SDK import and no network calls.
  - Mapping from mock OpenAI Responses chunks to provider-neutral normalized adapter chunks.
  - Text delta normalization with stable `textId` and `messageId`.
  - Public reasoning summary/status normalization while raw reasoning text is ignored.
  - Function-call item normalization to `tool.call.started`.
  - Partial JSON function-call argument buffering and parsed `argsPreview` on `tool.call.awaiting_approval`; no fake tool execution result.
  - Usage mapping from OpenAI-style token counts to `run.finished.usage`.
  - Provider error normalization to safe `run.error` payloads.
  - Unknown chunks ignored through the adapter-core unknown path without emitting raw provider data.
  - Mock OpenAI chunk fixture at `fixtures/provider-chunks/openai-basic.chunks.jsonl`.
  - Unit tests for capabilities, recorded mock chunk normalization, stable seq, event validation, raw reasoning non-leakage, parsed tool args preview, usage, provider error normalization, and unknown chunk ignoring.

Review cleanup completed:

- Removed duplicate `Agent.md`; keep `AGENTS.md` as the single agent instruction file.
- Removed `examples/*` from `pnpm-workspace.yaml` until examples become real workspace packages.
- Deferred `tsconfig.base.json` DOM-lib split and package `exports` build-output changes; both are noted but not blocking M1 through M6.

Verified on 2026-05-13 after M6 OpenAI adapter Claude Code review follow-up:

```txt
npm run check
```

Results:

```txt
typecheck passed
9 test files passed
96 tests passed
```

Dependency scope check:

```txt
rg -i '"(react|vue|svelte|next|vercel|openai)' package.json packages/*/package.json
```

No matches. Core packages have no frontend framework dependency, and `@agent-ux/adapters-openai` does not import the OpenAI SDK.

Render-core boundary check:

```txt
rg '(@agent-ux/transport-sse|@agent-ux/adapters|react|vue|svelte|next)' packages/render-core/src packages/render-core/package.json
```

No matches. `@agent-ux/render-core` depends only on `@agent-ux/protocol` and `@agent-ux/runtime`.

Adapter-core boundary check:

```txt
rg '(@agent-ux/(runtime|render-core|transport-sse|adapters-openai|adapters-anthropic|adapters-gemini|adapters-langchain)|from "react"|from "vue"|from "svelte"|from "next")' packages/adapters-core/src packages/adapters-core/package.json packages/adapters-core/tests
```

No matches. `@agent-ux/adapters-core` depends only on `@agent-ux/protocol`.

M2 scope check:

```txt
rg '"@agent-ux/(runtime|render-core|adapters|adapters-core|adapters-openai|adapters-anthropic|adapters-gemini|adapters-langchain)"|from "@agent-ux/(runtime|render-core|adapters|adapters-core|adapters-openai|adapters-anthropic|adapters-gemini|adapters-langchain)"' packages/transport-sse
```

No matches. `@agent-ux/transport-sse` depends only on `@agent-ux/protocol`.

OpenAI adapter boundary check:

```txt
rg 'from "(openai|react|vue|svelte|next)|@agent-ux/(runtime|render-core|transport-sse|adapters-anthropic|adapters-gemini|adapters-langchain)' packages/adapters-openai/src packages/adapters-openai/tests packages/adapters-openai/package.json
```

No matches. `@agent-ux/adapters-openai` depends only on `@agent-ux/protocol` and `@agent-ux/adapters-core`.

## Claude Code Review Scope

There is no Git repository or commit SHA in this directory, so use goal/file-based review baselines.

Latest reviewed baseline:

- Baseline name: M2 plus Claude Code review follow-up.
- Baseline date: 2026-05-12.
- Baseline verification: `npm run typecheck` passed; `npm test` passed with 5 test files and 56 tests.
- Baseline reviewed area: `@agent-ux/transport-sse` plus its SSE fixture and tests.

Latest M3 Claude Code review follow-up completed:

- Fixed `runtime.flush()` so it drains all pending smoother chunks, not just one `maxChunkChars` chunk.
- Added and tested default reducer support for `state.patch` merge patches and JSON patches. `custom` patches remain recorded-only by design.
- Added coverage for `step.started`, `step.finished`, `heartbeat`, `state.patch`, and full smoother flush.
- Added comments clarifying late-after-terminal `lastSeq`, validation boundary behavior, `activeRunId`, smoother `updatedAt`, custom patch handling, and tool-start ordering assumptions.
- Verification after follow-up: `npm run typecheck` passed; `npm test` passed with 6 test files and 69 tests.

Latest M4 implementation completed:

- Implemented `@agent-ux/render-core`.
- Added runtime visibility propagation because render-core cannot safely filter event visibility after runtime has discarded it.
- Verification after M4: `npm run typecheck` passed; `npm test` passed with 7 test files and 77 tests.

Latest M4 Claude Code review follow-up completed:

- Renamed runtime policy API from `AgentUXRenderPolicy` / `renderPolicy` to `AgentUXReducerPolicy` / `reducerPolicy` so render-core owns the public `AgentUXRenderPolicy` name.
- Removed render-core's dead `stalled` status branch; runtime `AgentUXConnectionState.status` only supports `"active"` today, so render-core no longer casts around that type.
- Fixed reasoning policy semantics: default/status mode does not expose summary text; summary/debug modes expose summary text.
- Added tests for the policy rename, reasoning mode behavior, and no stalled synthesis without runtime support.
- Updated `docs/03_CLIENT_RUNTIME.md` for `AgentUXReducerPolicy`.
- Verification after follow-up: `npm run typecheck` passed; `npm test` passed with 7 test files and 80 tests.

Latest M5 implementation completed:

- Implemented provider-neutral `@agent-ux/adapters-core`.
- Added normalized adapter chunk contract and adapter interface/capabilities.
- Added input normalization, event factory, synthetic run/text lifecycle handling, tool args buffering, safe provider error normalization, and unknown/ignored chunk handling.
- Added mock provider chunk fixture and adapter-core tests.
- Verification after M5: `npm run check` passed; `npm test` passed with 8 test files and 87 tests.

Latest M5 Claude Code review follow-up completed:

- Fixed tool args buffering so only `tool.call.args.delta` payloads with `format: "json-fragment"` are parsed and used for `tool.call.running.args`; `format: "text"` remains pass-through text.
- Simplified fallback default message IDs to `msg_${visibility}` and made caller-provided `idFactory` output visibility-suffixed so degenerate factories cannot collapse user/debug/default message IDs together.
- Added tests for constant `idFactory`, text-format tool args, `onUnknownChunk`, `visibilityPolicy.unknownChunkVisibility`, disabled `synthesizeRunStarted`, and disabled `finishOpenTextOnRunFinished`.
- Verification after follow-up: `npm run check` passed with 8 test files and 91 tests.

Latest M6 OpenAI adapter implementation completed:

- Implemented `@agent-ux/adapters-openai` using mock/recorded Responses-style chunks only.
- Added `fixtures/provider-chunks/openai-basic.chunks.jsonl`.
- Added tests for OpenAI capabilities, text normalization, reasoning summary/status, raw reasoning non-leakage, function-call args buffering, stable tool IDs, usage mapping, provider error normalization, seq monotonicity, event validation, and unknown chunk ignoring.
- Verification after M6: `npm run check` passed with 9 test files and 95 tests.

Latest M6 Claude Code review follow-up completed:

- Fixed OpenAI item ID derivation so existing provider IDs are used directly instead of becoming double-prefixed IDs like `msg_msg_1` or `rsn_rsn_1`; fallback IDs remain prefixed.
- Split OpenAI stream typing into known chunk records and unknown stream records so known chunk switch cases narrow without repeated `as Extract<...>` casts.
- Fixed empty reasoning summary deltas so `reasoning.status` is emitted only once per reasoning item.
- Added coverage for empty reasoning summary delta handling.
- Verification after follow-up: `npm run check` passed with 9 test files and 96 tests.

Recommended immediate Claude Code review scope:

- Review the M6 OpenAI adapter Claude Code review follow-up delta.
- Primary files:
  - `packages/adapters-openai/src/index.ts`
  - `packages/adapters-openai/tests/adapters-openai.test.ts`
  - `fixtures/provider-chunks/openai-basic.chunks.jsonl`
  - `handover.md`
- Review focus:
  - Mock OpenAI Responses chunk mapping stays provider-specific and does not change canonical protocol types.
  - Provider item IDs are not double-prefixed, while fallback IDs stay stable and prefixed.
  - Known OpenAI chunks remain discriminated and unknown chunks continue through the ignored/unknown path.
  - Empty reasoning summary deltas do not emit repeated `reasoning.status` events.
  - Raw reasoning text and unknown raw chunks are not emitted into canonical Agent UX events.
  - Function-call argument deltas keep a stable `toolCallId` and parsed `argsPreview` without faking tool execution.
  - Usage and provider errors are normalized into validator-safe canonical events.
  - No OpenAI SDK, network call, UI framework, transport, runtime, render-core, Anthropic/Gemini/LangChain, or real provider coupling was introduced.

## Important Context

This directory is not currently a Git repository.

The root path may appear with different casing:

```txt
/Users/rickyhuo/projects/AgentUXSDK
/Users/rickyhuo/projects/agentUXsdk
```

Treat them as the same working directory on this machine.

`@agent-ux/protocol`, `@agent-ux/transport-sse`, `@agent-ux/runtime`, `@agent-ux/render-core`, `@agent-ux/adapters-core`, and the mock/recorded-chunk `@agent-ux/adapters-openai` adapter have business logic now. Anthropic, Gemini, LangChain real provider adapters, UI wrappers, and examples have not been implemented yet.

Core packages must not add React, Vue, Svelte, Next, or Vercel runtime dependencies.

## Completed Goal

M6: implement the first provider-specific adapter, `@agent-ux/adapters-openai`, using mock/recorded chunks only.

Completion evidence:

- Public `openAIAdapter`, `openAIAdapterCapabilities`, and `toOpenAINormalizedAdapterChunks` are exported; the mock OpenAI chunk shape remains internal/test-driven rather than a committed public provider SDK type.
- `fixtures/provider-chunks/openai-basic.chunks.jsonl` records mock OpenAI Responses-style chunks.
- Text chunks normalize to `text.started`, `text.delta`, `text.finished` through adapter-core lifecycle synthesis; provider `item_id` values are used directly when present instead of double-prefixed.
- Function-call chunks normalize to stable `tool.call.started`, `tool.call.args.delta`, and `tool.call.awaiting_approval` with parsed `argsPreview`.
- The adapter does not emit fake tool execution result events.
- Reasoning summary/status is emitted once per reasoning item, including empty-delta starts, while raw reasoning text is ignored and does not leak into canonical events.
- Known OpenAI chunk types use discriminated union narrowing; unknown provider chunks remain isolated from the known switch.
- OpenAI-style usage maps to `run.finished.usage`.
- Provider errors normalize to safe `run.error` payloads.
- Unknown provider chunks do not crash or emit raw data.
- Output seq values are monotonic from `startingSeq`, and all emitted events validate.
- `@agent-ux/adapters-openai` depends only on `@agent-ux/protocol` and `@agent-ux/adapters-core`.
- No OpenAI SDK, real provider API call, UI framework, transport, runtime, render-core, or other provider adapter dependency was introduced.
- Required verification commands passed.

## Completed Goal M7

M7: build `examples/openrouter-webui` as the first end-to-end SDK test bench.

This is an example app only. Do not modify `@agent-ux/*` core packages unless a missing public API blocks the example.

Read only:

- `AGENTS.md`
- `docs/02_SSE_TRANSPORT.md`
- `docs/03_CLIENT_RUNTIME.md`
- `docs/04_MODEL_ADAPTERS.md`
- `docs/05_RENDERING_UX_POLICY.md`
- `docs/06_TESTING_FIXTURES.md`

Goal:

- Build `examples/openrouter-webui/` as a minimal local WebUI for testing the SDK end to end.
- It must use OpenRouter Chat Completions, not OpenAI Responses API.
- API key must stay server-side via `OPENROUTER_API_KEY`; browser must never call OpenRouter directly.
- Default model must be an OpenRouter free-variant model. Use `meta-llama/llama-3.2-3b-instruct:free` in `.env.example`, because OpenRouter official docs show free access by appending `:free` and use this ID as their free-variant example. Add a README note that users can switch to a paid model.
- Keep the frontend vanilla TypeScript. Do not add React, Vue, Svelte, Next, or Vercel.

Required shape:

```txt
examples/openrouter-webui/
  package.json
  .env.example
  README.md
  index.html
  server/
    index.ts
    openrouter.ts
    agentux-stream.ts
  src/
    main.ts
    app.css
  tests/
```

Transport and run flow:

- Prefer one `POST /api/runs` that returns `text/event-stream` directly. This avoids the POST-then-GET event window.
- Still support end-to-end resume semantics:
  - accept `Last-Event-ID` or `afterSeq`
  - keep a small in-memory run replay buffer keyed by `runId`
  - replay events with `seq > afterSeq`
  - document that the buffer is development-only and non-persistent
- Send heartbeat comments through `encodeSSEHeartbeat` / `createAgentUXSSEWriter`.
- Use canonical SSE events through `@agent-ux/transport-sse`; do not hand-roll SSE event JSON formatting.

Adapter strategy:

- Do not reuse `@agent-ux/adapters-openai`; it targets OpenAI Responses-style chunks.
- Do not create `packages/adapters-openrouter`.
- In the example server, write a minimal OpenRouter Chat Completions stream producer that converts OpenRouter/OpenAI-compatible chat stream chunks into `AgentUXNormalizedAdapterChunk` and feeds `normalizeAgentUXAdapterChunks`.
- This example must exercise the M5 adapter-core normalized chunk contract against a real provider-shaped stream.
- First version emits only:
  - `run.started`
  - `text.started`
  - `text.delta`
  - `text.finished`
  - `run.finished`
  - `run.error`
  - heartbeat comments
- Drop OpenRouter `reasoning` / `reasoning_details` fields. Do not map them, do not include them in canonical events, and do not expose raw reasoning in UI or logs.
- Do not implement tool call, artifact, or real reasoning rendering yet. UI can show stub/empty areas for future tool/artifact support.

Server behavior:

- Missing `OPENROUTER_API_KEY` must emit a canonical `run.error` with `category: "auth"`, then close the stream.
- Invalid OpenRouter auth or provider errors must normalize to `run.error` with safe `userMessage`.
- Optional OpenRouter app attribution headers may be configured:
  - `HTTP-Referer`
  - `X-OpenRouter-Title`
- README must mention these headers are optional.

Frontend behavior:

- UI should include:
  - prompt input
  - model input defaulting to `.env.example` value
  - Run / Stop buttons
  - assistant message output
  - connection/status area
  - error area
  - collapsed raw canonical event debug panel
  - disabled or empty tool/artifact/reasoning sections labeled by state, not explanatory marketing copy
- Browser consumes the server SSE stream, dispatches events into `@agent-ux/runtime`, then renders only `@agent-ux/render-core` view model output.
- Renderer must not consume OpenRouter chunks or raw SSE records directly.

Testing:

- No real OpenRouter API calls in tests.
- Add a recorded/mock OpenRouter Chat Completions SSE fixture, e.g. `fixtures/provider-chunks/openrouter-basic.chunks.jsonl` or an example-local fixture if cleaner.
- Unit-level smoke tests must cover:
  - OpenRouter chat stream chunk producer -> normalized chunks -> canonical Agent UX events
  - canonical events validate
  - text stream emits expected lifecycle
  - `reasoning` / `reasoning_details` are dropped and not present in serialized events
  - missing API key emits `run.error` with `category: "auth"`
  - replay buffer / `Last-Event-ID` returns only events after the requested seq
- Decide test wiring before implementation:
  - either include example tests in root Vitest config explicitly
  - or give the example its own `npm test`
  - document the chosen command in README and handover

Acceptance:

- User can run it with only:

```txt
cd examples/openrouter-webui
cp .env.example .env
# fill OPENROUTER_API_KEY
npm install
npm run dev
```

- No core package dependencies on frontend frameworks or OpenRouter SDK.
- No OpenRouter API key in browser code.
- `npm run check` at the repo root still passes.
- Example test command passes.
- Update `handover.md` with implementation summary, commands, and Claude Code review scope after completion.

Implemented:

- Added `examples/openrouter-webui/` with the requested package shape:
  - `package.json`
  - `.env.example`
  - `README.md`
  - `index.html`
  - `server/index.ts`
  - `server/openrouter.ts`
  - `server/agentux-stream.ts`
  - `src/main.ts`
  - `src/app.css`
  - `tests/`
- Added `examples/openrouter-webui/vite.config.ts` so Vite can serve the vanilla TypeScript app and attach the local `/api/runs` server middleware without adding Express or another server framework.
- Added `examples/openrouter-webui/src/vite-env.d.ts` for CSS module side-effect import typing.
- Added example-local OpenRouter Chat Completions SSE fixture at `examples/openrouter-webui/tests/fixtures/openrouter-basic.sse`.
- Updated root `tsconfig.json` and `vitest.config.ts` so root `npm run check` covers `examples/**/*.ts` and `examples/*/tests/**/*.test.ts`.

M7 server behavior:

- `POST /api/runs` returns `text/event-stream` directly.
- Server accepts `Last-Event-ID`, query `afterSeq`, and body `afterSeq`.
- Server keeps a small in-memory replay buffer keyed by `runId` and replays events with `seq > afterSeq`.
- Heartbeats are sent through `createAgentUXSSEWriter().heartbeat()`, which uses canonical `encodeSSEHeartbeat`.
- Canonical events are sent through `createAgentUXSSEWriter().send()`, which uses `encodeSSEEvent`.
- Missing `OPENROUTER_API_KEY` emits canonical `run.error` with `category: "auth"` and closes the stream.
- Missing replay buffer emits canonical `run.error` with `category: "network"` and starts from `afterSeq + 1`.
- Optional OpenRouter attribution headers are supported through `OPENROUTER_HTTP_REFERER` and `OPENROUTER_APP_TITLE`.

M7 adapter strategy:

- Did not reuse `@agent-ux/adapters-openai`.
- Did not create `packages/adapters-openrouter`.
- `server/openrouter.ts` parses OpenRouter/OpenAI-compatible Chat Completions SSE chunks.
- `server/agentux-stream.ts` maps those provider-shaped chunks into `AgentUXNormalizedAdapterChunk` and feeds `normalizeAgentUXAdapterChunks`.
- First version emits only `run.started`, synthesized `text.started`, `text.delta`, synthesized `text.finished`, `run.finished`, `run.error`, and heartbeat comments.
- OpenRouter `reasoning` and `reasoning_details` are ignored and tested for non-leakage.
- Tool calls, artifacts, and real reasoning rendering are intentionally not implemented yet.

M7 frontend behavior:

- Vanilla TypeScript only.
- Browser calls only the local `/api/runs` endpoint.
- `OPENROUTER_API_KEY` is only read in `server/index.ts`.
- Client consumes the server SSE stream with `AgentUXSSEClient`, dispatches canonical events into `@agent-ux/runtime`, and renders only `@agent-ux/render-core` view model output.
- UI includes prompt input, model input defaulting to `deepseek/deepseek-v4-flash`, Run / Stop / Resume controls, assistant output, status area, error area, collapsed canonical event debug panel, and empty reasoning/tool/artifact state sections.

Verified on 2026-05-13 after M7:

```txt
npm --prefix examples/openrouter-webui test
```

Results:

```txt
1 test file passed
4 tests passed
```

```txt
npm --prefix examples/openrouter-webui run typecheck
```

Result: passed.

```txt
npm run check
```

Results:

```txt
typecheck passed
10 test files passed
100 tests passed
```

Boundary checks:

```txt
rg -i '"(react|vue|svelte|next|vercel|openai|@openrouter)' package.json packages/*/package.json examples/openrouter-webui/package.json
```

No matches. No frontend framework, OpenAI SDK, or OpenRouter SDK dependency was introduced.

```txt
rg -n 'from "@agent-ux/adapters-openai"|@agent-ux/adapters-openai|packages/adapters-openai' examples/openrouter-webui
```

No matches. The example does not reuse the OpenAI Responses adapter.

Local dev server smoke check:

```txt
npm --prefix examples/openrouter-webui run dev -- --port 5180
curl -sS http://127.0.0.1:5180/
curl -sS http://127.0.0.1:5180/src/main.ts
curl -sS -N -X POST http://127.0.0.1:5180/api/runs -H 'Content-Type: application/json' --data '{"prompt":"hello","model":"deepseek/deepseek-v4-flash"}'
curl -sS -N -X POST 'http://127.0.0.1:5180/api/runs?runId=missing-buffer&afterSeq=4' -H 'Content-Type: application/json' --data '{"runId":"missing-buffer"}'
```

Observed:

- Vite served the page and transformed `src/main.ts` / `src/app.css`.
- Missing API key path emitted heartbeat, `run.started`, and canonical `run.error category=auth`.
- Missing replay buffer path accepted `afterSeq=4` and emitted canonical events starting at `seq=5`.

Recommended immediate Claude Code review scope:

- Review M7 `examples/openrouter-webui`.
- Primary files:
  - `examples/openrouter-webui/server/openrouter.ts`
  - `examples/openrouter-webui/server/agentux-stream.ts`
  - `examples/openrouter-webui/server/index.ts`
  - `examples/openrouter-webui/src/main.ts`
  - `examples/openrouter-webui/tests/openrouter-webui.test.ts`
  - `examples/openrouter-webui/tests/fixtures/openrouter-basic.sse`
  - `examples/openrouter-webui/README.md`
  - `handover.md`
- Review focus:
  - Browser never receives `OPENROUTER_API_KEY` and never calls OpenRouter directly.
  - `/api/runs` uses one POST returning SSE directly.
  - Heartbeats and canonical events use `@agent-ux/transport-sse` helpers rather than hand-rolled SSE JSON formatting.
  - Resume semantics correctly honor `Last-Event-ID` / `afterSeq` and replay only `seq > afterSeq`.
  - OpenRouter Chat Completions chunks are mapped through the M5 normalized adapter contract, not through `@agent-ux/adapters-openai`.
  - `reasoning` / `reasoning_details` are dropped and not included in canonical events or UI.
  - Missing API key and provider failures normalize to safe `run.error` payloads.
  - Root `npm run check` includes the example tests and still passes.

Latest M7 Claude Code review follow-up completed:

- Fixed replay buffer truncation behavior so resume requests older than the retained event window no longer silently replay from the first retained event. `hasReplayBufferMiss(events, afterSeq)` detects `afterSeq < firstRetainedSeq - 1`; `attachSubscriber` now emits a canonical `RUN_REPLAY_BUFFER_MISS` `run.error` from `afterSeq + 1` and closes that subscriber.
- Fixed upstream OpenRouter streaming lifetime. Each real provider run now owns an `AbortController`, passes its `signal` to `streamOpenRouterChatCompletions`, and aborts when the last SSE subscriber disconnects before terminal completion. `closeSession` also clears and aborts the controller.
- Added tests for truncated replay buffer detection and upstream abort on client disconnect.

Verified after M7 follow-up:

```txt
npm --prefix examples/openrouter-webui test
```

Results:

```txt
1 test file passed
6 tests passed
```

```txt
npm --prefix examples/openrouter-webui run typecheck
```

Result: passed.

```txt
npm run check
```

Results:

```txt
typecheck passed
10 test files passed
102 tests passed
```

## Completed Goal M8a

M8a: tighten the existing SDK contract before adding new provider/tool/artifact surface area.

Boundary decision:

- Markdown rendering belongs in example renderer adapters or future framework renderer packages, not in `@agent-ux/protocol`, `@agent-ux/runtime`, or `@agent-ux/render-core` core.
- OpenRouter tool calling, real reasoning display, artifact generation, and visual smoother wiring are example/provider-adapter follow-ups, not SDK core blockers.
- Package build output / npm distribution is release engineering, not protocol/runtime functionality.

Scope:

- Fix `@agent-ux/adapters-core` so terminal `run.error` closes open synthesized text, symmetric with existing `run.finished` behavior.
- Add adapter-core regression coverage for provider error after text deltas: expected canonical order is `run.started`, `text.started`, `text.delta`, `text.finished`, `run.error`.
- Verify runtime/render-core no longer leave the message as `streaming` after a mid-text provider error.
- Fix `examples/openrouter-webui/src/main.ts` reader hygiene with `try/finally` and `reader.releaseLock()`.
- Update tests and run root verification.

Known already resolved before M8a:

- M7 replay buffer truncation no longer silently loses data; stale resumes emit `RUN_REPLAY_BUFFER_MISS`.
- M7 OpenRouter upstream fetch now receives an `AbortSignal` and aborts when the last SSE subscriber disconnects before terminal completion.

Do not include in M8a:

- Full markdown rendering.
- OpenRouter tool calling.
- EventSource/GET auto reconnect redesign.
- New provider adapters.
- npm package publishing changes.

Implemented:

- Updated `@agent-ux/adapters-core` so terminal `run.error` also closes open synthesized text before emitting the error, matching the existing `run.finished` behavior.
- Added `finishOpenTextOnRunTerminal` as the clearer option name while keeping `finishOpenTextOnRunFinished` as a backwards-compatible fallback.
- Added adapter-core coverage for mid-text provider error normalization:
  - `run.started`
  - `text.started`
  - `text.delta`
  - `text.finished`
  - `run.error`
- Added root integration coverage proving runtime/render-core no longer show the partial message as `streaming` after a mid-text `run.error`.
- Updated `examples/openrouter-webui/src/main.ts` to wrap `response.body.getReader()` consumption in `try/finally` and call `reader.releaseLock()`.

Verified after M8a:

```txt
npm --prefix examples/openrouter-webui test
```

Results:

```txt
1 test file passed
6 tests passed
```

```txt
npm --prefix examples/openrouter-webui run typecheck
```

Result: passed.

```txt
npx vitest run packages/adapters-core/tests/adapters-core.test.ts tests/m8a-terminal-text.test.ts
```

Results:

```txt
2 test files passed
13 tests passed
```

```txt
npm run check
```

Results:

```txt
typecheck passed
11 test files passed
104 tests passed
```

Recommended next goal:

M8b should choose exactly one value expansion path:

- OpenRouter tool calling end-to-end in `examples/openrouter-webui`, or
- a second real provider adapter with recorded/mock chunks.

Do not mix M8b with markdown rendering, EventSource reconnect redesign, or package publishing.
