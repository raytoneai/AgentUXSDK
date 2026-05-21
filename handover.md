# Agent UX SDK Handover

This handover is intentionally short. Version history and milestone details live in [Changelog.md](./Changelog.md).

## Current UI/UX Workbench Handoff

The latest work focused on `examples/openrouter-webui/uiux-test.html`. The goal is to turn the left side from a debug form into a reusable Agent chat surface while keeping the right side as SDK observability.

Completed in the current branch:

- `examples/openrouter-webui/src/uiux-test.ts`
  - renders assistant text with UI-only visual smoothing for simple streaming text;
  - renders public reasoning as a collapsible card;
  - renders tool calls as lifecycle cards with status dots, args/result detail blocks, progress, and approval emphasis;
  - renders code segments with a lightweight chrome bar;
  - changes canonical event rows from inert buttons to expandable event details with full JSON.
  - turns the left side into a normal chat surface with a bounded composer, user bubbles, assistant bubbles, and user-facing error bubbles;
  - keeps high-value debug data in the right panel through Run context, Events, State, ViewModel, and Transport;
  - treats OpenRouter alias resolution such as `model` -> `model-YYYYMMDD` as a resolved model rather than a mismatch.
- `examples/openrouter-webui/src/app.css`
  - adds product-system visual tokens inspired by the uploaded example package: navy, gold, paper/canvas/surface, semantic status colors;
  - adds restrained interaction motion: button press feedback, status pulse, thinking shimmer, caret blink, reduced-motion fallback;
  - removes the previous infinite stream-chip scan animation.
  - removes overlay error behavior so errors never cover the chat transcript or composer.
- `examples/openrouter-webui/server/agentux-stream.ts`
  - maps common OpenRouter failures such as rate limits to short user-facing messages while preserving raw provider details for debug panels.
- Docs now record the UI direction in `docs/05_RENDERING_UX_POLICY.md`, `docs/09_DESIGN_DECISIONS.md`, and `examples/openrouter-webui/README.md`.

Important boundary: no SDK protocol, runtime, reducer, adapter, transport, or render-core data structures were changed. The current implementation is example UI/rendering only.

Verification run after the UI/doc updates:

```sh
cd examples/openrouter-webui
npm run typecheck
npm run test
```

Both passed. The example test suite reported 36 passing tests.

Latest user feedback addressed:

- The current `uiux-test.html` left side should be a normal chat UI, not a debug form.
- Errors should display as normal chat errors on the left, not as overlays and not as raw provider JSON.
- The right side should remain SDK observability and feature preview: Run context, Events, State, ViewModel, Transport, pipeline, endpoint details.

Recommended next implementation steps:

1. Preserve the data boundary.
   - Do not add protocol fields for purely visual concerns.
   - Do not change runtime state shape for composer layout.
   - Keep visual smoothing as UI-layer behavior unless changing `@agent-ux/runtime` is explicitly requested.
2. Continue improving right-side observability density.
   - Keep grouped high-frequency events by type/count by default.
   - Keep raw events available behind expansion.
   - Do not let the event list visually compete with the chat output.
3. Add targeted browser regression coverage for the error path.
   - A provider 429 should render a user-facing error bubble in the chat transcript.
   - Raw provider JSON should remain visible only in the right-side debug panes.
   - The composer should remain visible and usable after an error.

Design rules to keep:

- High-frequency UI must be quiet. No continuous scan/glow animations.
- Use motion for feedback and spatial continuity only: press feedback, collapsible cards, caret, subtle status pulse.
- Reasoning defaults to public status/summary only. Never show raw chain-of-thought in the normal chat surface.
- Tool calls should be readable by end users first and expandable for developers second.
- The optional UI should be good enough to ship as a starter SDK UI while remaining editable for typography, icons, and copy.

## Clear-Start Status

Use this section first after clearing context.

Current completion framing:

- `v0.1 kernel`: complete. The protocol, SSE transport, runtime, render-core headless projection, provider normalization, and React/Vue/Svelte wrapper proofs form a coherent SDK kernel.
- `publish-shape RC`: complete. The eleven real SDK packages have dist builds, public package metadata, package-level README/LICENSE files, repository metadata shape, locked release invariants, publish docs, and pack/publish dry-runs.
- `actual npm release`: not complete. Packages have not been published; do not publish without human npm access/legal approval, a public source repository URL, and a final release decision.
- `production-ready SDK`: not complete. More provider examples, observability, broader renderer surface, and ecosystem compatibility policy still need decisions and implementation.

Execution priority after M27:

1. Done: fix repository metadata to the real GitHub repository and keep public repository visibility as an actual-publish gate.
2. Done: decide the ecosystem compatibility policy before release. The `0.1.x` policy is ESM-only, lockstep public package releases, and exact internal dependency pins.
3. Done: remove the historical LangChain adapter placeholder so it stops looking like an active roadmap signal.
4. Done: implement the finalized reasoning/CoT policy plan below. This landed before M28 release hardening because it changes protocol semantics and safety boundaries.
5. Done: implement the pause + assessment protocol plan below. This landed before M28 release hardening because it changes run-status semantics (paused/resumable runs) and adds an assessment payload shape that downstream events depend on.
6. Done: build `examples/agent-run-inspector` as SDK dogfood before M28. The inspector consumes the canonical runtime/render-core surface directly and stresses fixtures/live streams before AG-UI bridge design pulls the SDK toward another protocol's shape.
7. Done: build `examples/ag-ui-bridge` as an example-local compatibility spike after the inspector validated AgentUX's own canonical surface.
8. Done: upgrade `examples/agent-run-inspector` into an offline frontend playground with scenario-first fixtures, grouped selection, single-event injection, artifact actions, and browser-smoked rendered coverage.
9. Next: implement M28 release hardening. CI preflight exists; provenance/signing, publish automation, per-package changelog policy, and pre-1.0 semver/deprecation policy are still open.
10. Then implement a second request-owning adapter, preferably OpenAI first, to prove `ReasoningRequestPolicy` outside the OpenRouter example before extracting any reusable reference server/harness.
11. Add a live smoke matrix for real provider paths.
12. Add production observability hooks for structured errors, metrics, and tracing.
13. Decide the artifact/UI schema strategy: stay with P0 `markdown`/`card`/`form`, or intentionally move toward an A2UI/OpenUI-compatible subset.
14. Polish the existing OpenRouter WebUI and React demos rather than starting a new demo.

Reasoning / CoT final plan after AG-UI comparison, LM Studio probing, and Claude Code review:

- Treat reasoning as a first-class protocol surface, but do not treat raw chain-of-thought as ordinary user content.
- Split four concerns: request/control, capture/serialization, display, and persistence/logging.
- Keep production defaults conservative: request/capture status or provider-public summary, preserve opaque continuation data only when needed, and display status by default.
- Distinguish provider-public summary, provider-sanctioned thinking, opaque continuation data, and provider raw/debug thinking. These are not the same product or safety surface.
- Allow local/debug products to opt into raw-ish provider fields such as LM Studio/vLLM `reasoning_content`, but mark them debug-only and exclude them from normal UI, transcripts, persisted logs, and model-history replay unless explicitly opted in.

Target policy shape:

```ts
type ReasoningRequestPolicy =
  | { mode: "off" }
  | { mode: "auto" }
  | { mode: "effort"; effort: "minimal" | "low" | "medium" | "high" | { provider: string; value: string } }
  | { mode: "budget"; budget: { maxReasoningTokens: number; reserveOutputTokens?: number } };

type ReasoningCapturePolicy = {
  request: "off" | "status" | "summary" | "thinking";
  includeProviderRaw?: boolean;
  includeOpaqueContinuation?: boolean;
  persist?: "none" | "session" | "transcript";
};

type ReasoningDisplayPolicy = {
  show: "hidden" | "status" | "summary" | "thinking" | "debug";
  showProviderRaw?: boolean;
};
```

Target canonical mapping:

- OpenAI: public `reasoning.summary` maps to safe summary; encrypted reasoning content maps to opaque continuation and is never rendered.
- Anthropic: provider-sanctioned thinking/summarized thinking maps to `thinking` or `summary` based on provider field semantics; signatures/redacted blocks map to opaque continuation.
- Gemini: thought summaries map to safe summary; thought signatures map to opaque continuation.
- LM Studio/vLLM/OpenAI-compatible local models: `reasoning_content` maps to provider raw/debug thinking only when `includeProviderRaw` is true.
- AG-UI bridge: map reasoning parts by semantic kind; never map raw provider thinking into safe summary.

Target additive protocol refinement:

- Keep `reasoning.status` and `reasoning.finished`.
- Keep `reasoning.summary` for final or snapshot safe summaries.
- Add a general `reasoning.delta` for streamed summary/thinking/debug text, tagged by `kind`.
- Add `reasoning.private` for encrypted/signature/redacted continuation data; render-core must never display it.
- Deprecate using `reasoning.summary.kind = "raw"` for new work; treat legacy `"raw"` as `"debug_raw"`. Deprecate using `kind = "encrypted"` in `reasoning.summary`; move new opaque data to `reasoning.private`.
- Do not add a raw-specific `reasoning.raw.delta` family. If raw-ish local model thinking must flow, use the general reasoning event shape with `kind = "debug_raw"` and `providerRaw = true`.

Implementation plan:

1. Protocol tests first: add fixtures for safe summary, provider-sanctioned thinking, opaque private continuation, LM Studio/vLLM `reasoning_content`, and interleaved reasoning/content/tool streams.
2. Extend protocol types and validators additively with `reasoning.delta`, `reasoning.private`, `kind = "thinking" | "debug_raw"`, `providerRaw`, and opaque continuation metadata.
3. Extend runtime state to preserve `kind`, `providerRaw`, and private continuation state separately from user-visible timeline text.
4. Extend render-core policy so `status`, `summary`, `thinking`, and `debug` have distinct behavior; provider raw is visible only when both capture and display explicitly opt in.
5. Update adapter-core policy types so request capability, capture policy, display policy, and persistence policy are separate.
6. Add LM Studio/vLLM-compatible normalization for `delta.reasoning_content` in an OpenAI-compatible adapter path, gated by `includeProviderRaw`.
7. Add AG-UI bridge mapping after canonical reasoning semantics are stable.

Non-negotiable invariants:

- `providerRaw: true` content is excluded from normal transcripts, durable logs, and message history sent back to models unless an explicit debug/admin persistence policy opts in.
- `reasoning.private` is never rendered and never exposed through ordinary view models.
- `display = "summary"` never shows `debug_raw`.
- UI display switches cannot make uncaptured raw thinking appear; capture is a server/adapter boundary decision.

Pause + Assessment plan after artifacts harness comparison and Codex review:

- Treat "agent paused, awaiting input" as a first-class run status, separate from `finished` and `error`. Verification failure, max iterations, severe stuck patterns, and external waits are pauses, not errors.
- Treat structured completion assessment (summary, detail, checks with required/optional flags) as a first-class payload shape, attachable additively to multiple terminal-shaped events.
- Treat agent loop iteration, verification, and compaction as scopes on existing `step.*` events, not as new event families. The SDK stays a protocol, not a harness vocabulary clone.
- Treat token estimate and compaction telemetry as `heartbeat.context` extensions, not as new runtime observation events.
- Treat React/Vue/Svelte historical-vs-active message separation as a wrapper concern. The SDK protocol stays unchanged; only wrapper helpers split history from the streaming active message so consumers can memo independently.

Target additive protocol refinement (all non-breaking):

- Add `run.awaiting_input` event:
  ```ts
  type RunAwaitingInputPayload = AgentUXPayloadWithMetadata & {
    reason: "verification_failed" | "max_iterations" | "stuck" | "external";
    message?: string;
    assessment?: AgentUXAssessment;
    resume?: { allowed: boolean; prompt?: string };
  };
  ```
- Add `AgentUXAssessment`:
  ```ts
  type AgentUXAssessment = {
    outcome: "success" | "needs_user_decision" | "incomplete" | "cancelled";
    summary: string;
    detail?: string;
    checks?: Array<{
      key: string;
      label: string;
      passed: boolean;
      required: boolean;
      detail?: string;
    }>;
  };
  ```
- Extend `RunFinishedPayload` with optional `assessment?: AgentUXAssessment`. Extend `StepFinishedPayload` with optional `assessment?: AgentUXAssessment`.
- Extend `StepStartedPayload` with optional `scope?: { kind: "loop_iteration" | "verification" | "compaction" | "custom"; index?: number; parentStepId?: string }`.
- Extend `HeartbeatPayload` with optional `context?: { tokenEstimate?: number; contextWindow?: number; lastCompactedAt?: number; lastCompactionRemovedTurns?: number }`.

Target runtime / render-core refinement:

- Extend `AgentUXRunStatus` with `awaiting_input`.
- Reducer rule: any non-heartbeat event arriving after `run.awaiting_input` flips status back to `running`. No explicit `run.resumed` event.
- Store the latest `assessment` on `AgentUXRunState`; store the latest `heartbeat.context` snapshot on `AgentUXRunState`.
- Render-core extends `AgentUXViewModelStatus` with `awaiting_input` and surfaces `assessment` on the view model.
- Render-core adds `groupTimelineByScope(timeline)` that returns scope-nested timelines using `step.scope.parentStepId`.

Target wrapper refinement (React first, Vue + Svelte parity follow):

- Add a wrapper helper that splits messages into `{ historical, active }`. Historical messages stay referentially stable while the active streaming message updates, so consumers can memo history independently of the active stream.

Implementation plan:

1. Protocol tests first: add fixtures for awaiting_input per reason value, assessment with passing/failing required checks, scoped step nesting (e.g. verification step nested inside a loop_iteration step), and heartbeat with context telemetry.
2. Extend protocol types, builders, and validators additively. Verify all existing fixtures still validate.
3. Extend runtime: `awaiting_input` status, implicit resume rule, assessment storage, context snapshot storage.
4. Extend render-core: view model status, assessment exposure, `groupTimelineByScope()` helper.
5. Add wrapper `{ historical, active }` message split helper in `@agent-ux/react`, then mirror in `@agent-ux/vue` and `@agent-ux/svelte`.
6. Document the convention: severe stuck, verification failure, max iterations, and max-tokens cycle emit `run.awaiting_input`, never `run.error`. Reserve `run.error` for transport, auth, policy, and provider failures.

Non-negotiable invariants:

- `run.awaiting_input` is non-terminal and resumable. `run.finished` and `run.error` remain the only terminal events.
- The reducer never invents `awaiting_input` status from `step.finished.assessment` alone — only an explicit `run.awaiting_input` event triggers the status transition.
- `step.finished.assessment.checks` entries with `required: false` and `passed: false` are soft warnings. They do not terminate the run, do not change run status, and do not require any wrapper-side action.
- No new event family for stuck / verification / compaction / nudge in this plan. Non-terminal observations are expressed through `step.*` + `assessment` + `heartbeat.context`.
- `seq` and dedupe primitives stay untouched in this plan. Remote transport, replay sinks, and devtools work track those changes separately.

Completed:

- The repo is complete through M27.
- Core SDK layers are implemented: protocol, SSE transport, runtime, render-core, adapters-core, OpenAI, Anthropic, and Gemini fixture-based adapters.
- The eleven real SDK packages are release-shaped for `0.1.0`: package exports point to `dist`, build emits ESM JavaScript plus declarations, public publish metadata is present, package-level README/LICENSE files exist, repository metadata points at package directories, publish docs exist, and pack/publish dry-runs target only the real SDK packages.
- `@agent-ux/transport-sse` now supports EventSource-compatible GET resume metadata, browser `message` payload ingestion, reconnect callbacks, gap buffering/recovery, transport-stall reconnect, and bounded reconnect attempts.
- `@agent-ux/react` proves a hooks-only React wrapper over runtime/render-core without adding components or coupling to transport/provider streams.
- `@agent-ux/vue` proves a composables-only Vue wrapper over runtime/render-core without adding components or coupling to transport/provider streams.
- `@agent-ux/svelte` proves a stores-only Svelte wrapper over runtime/render-core without adding components, CSS, SvelteKit APIs, or coupling to transport/provider streams.
- `examples/openrouter-webui` now maps OpenRouter Chat Completions reasoning fields into canonical `reasoning.*` events without leaking raw/encrypted reasoning, plumbs OpenRouter usage extras and provider finish metadata, defends empty `finish_reason=length` as `MODEL_OUTPUT_TRUNCATED`, and maps `finish_reason=content_filter` to a safe `MODEL_OUTPUT_FILTERED` policy error.
- `@agent-ux/adapters-core` now exposes `ReasoningRequestPolicy`, `ReasoningAdapterOptions`, structured `ReasoningCapability`, and capability-policy validation helpers; the OpenRouter example maps reasoning effort/budget/exclude request policy into the OpenRouter request body.
- `@agent-ux/protocol` now has additive `reasoning.delta` and `reasoning.private` events with validation, builders, fixtures, and tests. New raw-ish local provider thinking uses `reasoning.delta kind="debug_raw" providerRaw=true`; opaque continuation uses `reasoning.private`.
- `@agent-ux/protocol` now has additive `run.awaiting_input`, `AgentUXAssessment`, `step.started.scope`, and `heartbeat.context` telemetry with validation, builders, fixtures, and tests.
- `@agent-ux/runtime` now accumulates streamed reasoning deltas, preserves `summaryKind` and `providerRaw`, tracks whether a reasoning record has any public signal, and stores private continuation state separately from renderable timeline text.
- `@agent-ux/runtime` now treats `awaiting_input` as a non-terminal run status, resumes on the next non-heartbeat event, stores latest assessment state, preserves step assessment/scope, and keeps the latest heartbeat context snapshot.
- `@agent-ux/render-core` now distinguishes `status`, `summary`, `thinking`, and `debug` display modes. Provider raw/debug reasoning is hidden unless debug display and `showProviderRaw` are both explicitly enabled; records created only by `reasoning.private` are omitted entirely so ordinary view models do not leak the private `reasoningId`.
- `@agent-ux/render-core` now surfaces `awaiting_input`, run assessment, awaiting-input metadata, step timeline items, and `groupTimelineByScope()`.
- `@agent-ux/react`, `@agent-ux/vue`, and `@agent-ux/svelte` now expose `{ historical, active }` message split helpers that keep historical message references stable while the active streaming message updates.
- `examples/agent-run-inspector` now dogfoods fixture/pasted/live stream replay, scenario-first offline playground fixtures, grouped fixture selection, single-event injection, canonical event tables, runtime summaries, render-core timelines, scoped step trees, awaiting-input/assessment/heartbeat panels, state patch previews, reasoning privacy audit, React message splitting, tool approval guardrails, artifact action client events, and browser-smoked rendered scenario coverage.
- `examples/ag-ui-bridge` now proves an example-local AG-UI compatibility spike. It maps AG-UI text/tool/state/reasoning/encrypted/custom/activity surfaces into canonical AgentUX events, maps enough AgentUX events back to AG-UI-compatible events, maps `ACTIVITY_*` to `artifact.*` UI artifacts without protocol expansion, and keeps encrypted reasoning in `reasoning.private`.
- `@agent-ux/adapters-core` now separates request policy from capture policy and exposes `shouldCaptureProviderRawReasoning`.
- `@agent-ux/adapters-openai` now handles OpenAI-compatible Chat Completions chunks without a top-level event type and maps local LM Studio/vLLM-style `delta.reasoning_content` only behind explicit debug capture.
- `examples/openrouter-webui` and `examples/openrouter-react` expose minimal reasoning request controls for auto/off/effort/budget modes and excluding provider reasoning from responses.
- Sanitized live Anthropic Messages fixtures now cover text streaming, tool use, bad model, malformed request, and bad auth paths; the live bad-auth shape is covered by regression tests.
- Sanitized live Gemini GenerateContent fixtures now cover text streaming, function call, bad model, malformed request, and bad auth paths; regressions cover cumulative usage metadata, no-id function calls, Google status/reason error mapping, and invalid API key details.
- `examples/openrouter-webui` proves a real OpenRouter/OpenAI-compatible path plus local demo paths for tool approval, UI artifacts, and capabilities.
- `examples/openrouter-react` proves a React app path using `@agent-ux/react` over the same canonical OpenRouter/OpenAI-compatible stream; it catches React SDK DX gaps without changing protocol semantics.
- P0 upstream client events are implemented separately from downstream `AgentUXEvent`.
- P0 UI artifact schemas are implemented for `markdown`, `card`, and `form`.
- P1 `capability.*` protocol, runtime state, render-core tray projection, and WebUI demo are implemented.
- Browser-level E2E coverage exists for the OpenRouter demo tool continuation flow and capability attach flow.
- Post-M16 docs clarify that LangChain/LangGraph are orchestration and UI event-flow references only, not provider or adapter targets.

Not completed:

- OpenRouter annotations, images, audio, logprobs, and native multimodal output fields are typed as provider fields but not mapped into canonical protocol families.
- Packaged OpenAI/Anthropic/Gemini adapters declare reasoning capabilities, but request-side `ReasoningRequestPolicy` mapping is only implemented in the OpenRouter example request owner.
- A publishable `@agent-ux/bridge-ag-ui` package is not implemented yet. Current AG-UI compatibility is an example-local spike only.
- Full markdown rendering.
- Anthropic/Gemini SDK usage or automated live provider smoke tests.
- Proven provider neutrality beyond OpenAI/OpenRouter, live-validated Anthropic Messages, and live-validated Gemini GenerateContent-shaped streams.
- Actual npm package publishing.
- Public repository URL confirmation. The intended repo is now `https://github.com/flamingtonForAI/agent-ux-sdk`, currently private and empty; make it publicly accessible or replace it with the final public source URL before publishing public npm packages.
- Release process hardening: provenance/signing, CI release automation, per-package changelog strategy, and pre-1.0 semver/deprecation policy.
- Ecosystem compatibility policy is documented for `0.1.x`: packages are ESM-only and internal dependencies are lockstep-pinned to exact versions such as `0.1.0`. Changing to caret ranges, independent versioning, or dual ESM/CJS is a later compatibility decision.
- Production tool approval UI.
- Reusable tool registry/runtime APIs.
- Production multi-tool-call continuation aggregation.
- Production observability: structured error reporting hooks, metrics hooks, and trace integration points.
- Full A2UI-style component tree schema beyond P0 `markdown` / `card` / `form`.

Recommended next `/goal`:

```txt
Implement M28 release hardening before actual npm publish.

Scope:
- Add npm provenance/signing policy and the CI/manual release path needed to execute it.
- Add publish automation that still keeps real publishing behind explicit human approval.
- Decide and document the per-package changelog strategy.
- Decide and document pre-1.0 semver/deprecation policy.
- Keep the eleven public package set unchanged unless release hardening reveals a concrete blocker.

Acceptance:
- `npm run check`, `npm run pack:dry-run`, and `npm run publish:dry-run` still pass.
- Release docs describe who can publish, what must be verified first, and how to recover or deprecate a bad pre-1.0 release.
- CI preflight and release metadata tests guard the chosen policy without publishing from ordinary PRs.
```

## Completed Milestones

- M0-M6 established the core SDK packages, protocol, SSE transport, runtime, render-core, adapter core, and mock/recorded OpenAI adapter coverage.
- M7 added `examples/openrouter-webui` as the first real end-to-end OpenRouter test bench.
- M8a hardened terminal text lifecycle behavior for `run.error`.
- M8b added OpenRouter tool calling end-to-end in the example.
- P0 added upstream `AgentUXClientEvent` protocol types, minimal UI artifact schemas, client-event fixtures, and an OpenRouter example approval loop.
- M9 added a P0 UI artifact rendering proof in `examples/openrouter-webui`.
- M10 added P1 `capability.*` protocol code per `docs/11_CAPABILITY_PROTOCOL.md` §P1 Decisions.
- M11 added runtime capability state, render-core capability tray projection, and an OpenRouter WebUI capability demo.
- M12 added example-local OpenRouter tool-result continuation after approved demo tool execution.
- M13 added browser-level E2E coverage for the OpenRouter WebUI demo tool continuation flow.
- M14 added browser-level E2E coverage for the OpenRouter WebUI capability tray attach flow.
- Post-M14 Chrome visual QA covered 20 OpenRouter WebUI paths and fixed user-wait stall handling, tool approval pending cleanup, local Stop status, and expanded event-log overflow.
- M15 added a fixture-only Anthropic Messages stream adapter, proving `@agent-ux/adapters-core` can normalize a second provider shape without an Anthropic API key, live network call, or Anthropic SDK dependency. The Anthropic and OpenAI adapters also normalize proxy-style error wrappers that omit a top-level event `type`.
- M16 added a fixture-only Gemini GenerateContent stream adapter for raw response chunks without a synthetic top-level event envelope, covering text streaming, full `functionCall.args` normalization, provider error normalization, usage metadata, stable seq generation, and unknown/private field filtering without a Gemini SDK dependency or UI example changes.
- Post-M16 documentation updated the project guidance so LangChain/LangGraph are treated only as orchestration event-flow references, not SDK integration targets.
- M17 added `@agent-ux/react` as a hooks-only React wrapper proof over canonical events, runtime state, and render-core view models, with tests for deterministic replay, external runtime replay, rerender behavior, unsubscribe cleanup, visibility policy, timeline projection, and package dependency boundaries.
- M18 added sanitized live Anthropic Messages fixtures for text streaming, tool use, bad model, malformed request, and bad auth paths, then fixed live invalid API key normalization so it reports `category = "auth"` and `code = "invalid_api_key"`.
- M19 added sanitized live Gemini GenerateContent fixtures for text streaming, function call, bad model, malformed request, and bad auth paths, then fixed cumulative-usage terminal detection, fallback tool call ids, broad rate-limit false positives, and invalid API key classification/code.
- M20 redesigned the SSE client reconnect path around browser EventSource/GET constraints, added headerless resume metadata, EventSource message ingestion, gap buffering/recovery from the last contiguous seq, transport-stall reconnect, and bounded reconnect attempts.
- M21 prepared the real SDK packages for a `0.1.0` npm release by adding dist builds, public package metadata, dist exports, release metadata tests, root README quick-start docs, and pack/publish dry-run scripts while keeping the LangChain placeholder private.
- M22 added `examples/openrouter-react`, a Vite + React app that consumes `@agent-ux/react`, reuses the existing OpenRouter/OpenAI-compatible canonical SSE server path, and has browser fixture coverage for React hook rendering of streamed canonical events.
- M23 added OpenRouter reasoning event mapping, OpenRouter usage/provider metadata field coverage, empty length-finish defense, reasoning request policy types and OpenRouter request mapping, structured adapter reasoning capability declarations, and render-core raw/encrypted reasoning display safeguards.
- M24 added `@agent-ux/vue` as a composables-only Vue wrapper proof over canonical events, runtime state, and render-core view models, with tests for deterministic replay, external runtime replay, reactive policy projection, unsubscribe cleanup, timeline projection, and package dependency boundaries.
- M25 added defensive OpenRouter `finish_reason=content_filter` terminal handling as `run.error code=MODEL_OUTPUT_FILTERED category=policy`, closes partial text before the terminal error, keeps safe provider metadata, and keeps provider raw filter details out of normal canonical/runtime/view-model state.
- M26 added `@agent-ux/svelte` as a stores-only Svelte wrapper proof over canonical events, runtime state, and render-core view models, with tests for deterministic replay, external runtime replay, readable policy projection, unsubscribe cleanup, timeline projection, and package dependency boundaries.
- M27 cleared npm release metadata shape blockers for the eleven publishable packages by adding MIT license metadata and package-level `LICENSE` files, repository metadata with package directories, package-level README files, release metadata tests, and `docs/10_NPM_RELEASE.md` publish docs without publishing packages. README usage snippets are now checked against public exports. The hardcoded GitHub repository URL still fails public resolution and must be replaced or confirmed before actual publishing.
- Post-M27 Pause + Assessment added resumable `run.awaiting_input`, `AgentUXAssessment`, scoped steps, heartbeat context telemetry, runtime implicit resume behavior, render-core assessment/scope projection, and React/Vue/Svelte historical-vs-active message split helpers.
- Anthropic live dogfood follow-up fixed a private-only `reasoning.private` leak: runtime now tracks public reasoning signals, and render-core omits records created only by private continuation data so ordinary view models do not expose the private `reasoningId`.

Latest verification:

```txt
npm run check
```

Result:

```txt
build passed
typecheck passed
23 test files passed
239 tests passed
```

Latest release dry-runs remain from M27: `npm run pack:dry-run` and `npm run publish:dry-run` passed for the eleven publishable packages with README/LICENSE files.

Latest live OpenRouter smoke before M23:

```txt
examples/openrouter-react local /api/runs
real OPENROUTER_API_KEY from ignored env
9 canonical events
run.finished emitted
no run.error
assistant text: Agent UX live smoke ok
```

## Completed Surface

Core packages:

- `@agent-ux/protocol`: canonical downstream event types, upstream client event types, minimal UI artifact schemas, builders, parser, validator, fixtures, additive reasoning delta/private events, resumable awaiting-input events, assessment payloads, scoped steps, heartbeat context telemetry, reasoning summary kind, and extended usage metadata.
- `@agent-ux/transport-sse`: SSE encode/decode, heartbeat, writer helpers, client helper, EventSource-compatible GET resume metadata, browser message ingestion, seq gap buffering/recovery, transport/model stall detection, transport-stall reconnect, bounded reconnect attempts, and user-wait-aware model stall pausing for approval/capability attach states.
- `@agent-ux/runtime`: reducer/state, replay, seq ordering, dedupe/gap tracking, visibility policy, state patches, smoother, run-scoped capability state, streamed reasoning delta accumulation, private reasoning continuation state with public-signal tracking, awaiting-input resume behavior, assessments, scoped steps, and heartbeat context snapshots.
- `@agent-ux/render-core`: headless view model, timeline derivation, visibility filtering, text/code segmentation, validated UI artifact data on artifact timeline items, capability tray projection, awaiting-input/assessment projection, scoped step grouping, and reasoning display policy for status/summary/thinking/debug with provider raw gated behind `showProviderRaw` and private-only reasoning records omitted.
- `@agent-ux/adapters-core`: provider-neutral normalized chunk contract, lifecycle synthesis, tool arg buffering, error normalization, reasoning request policy types, reasoning capture policy helpers, and structured reasoning capability declarations.
- `@agent-ux/adapters-openai`: mock/recorded Responses-style adapter coverage, OpenAI-compatible proxy error wrapper normalization, and OpenAI-compatible Chat Completions `delta.reasoning_content` debug capture.
- `@agent-ux/adapters-anthropic`: Messages stream adapter coverage for text streaming, content block lifecycle, streamed `tool_use` input JSON, approval handoff, provider error normalization, Anthropic-compatible proxy error wrappers, live bad-auth normalization, usage metadata, and raw/private reasoning-like field filtering. Live fixtures are sanitized and replayed offline; no SDK or live network call is required by tests.
- `@agent-ux/adapters-gemini`: GenerateContent stream adapter coverage for raw response chunks, text streaming, full function-call arguments, approval handoff, provider error normalization, Gemini-compatible proxy error wrappers, live Google status/reason error mapping, cumulative usage metadata, stable seq generation, and unknown/private provider field filtering. Live fixtures are sanitized and replayed offline; no SDK or live network call is required by tests.
- `@agent-ux/react`: hooks-only React wrapper proof exposing `useAgentUXRuntime`, `useAgentUXViewModel`, `useAgentUXReplay`, and message split helpers; depends on protocol/runtime/render-core only and keeps React as a peer dependency.
- `@agent-ux/vue`: composables-only Vue wrapper proof exposing `useAgentUXRuntime`, `useAgentUXState`, `useAgentUXViewModel`, `useAgentUXReplay`, and message split helpers; depends on protocol/runtime/render-core only and keeps Vue as a peer dependency.
- `@agent-ux/svelte`: stores-only Svelte wrapper proof exposing `createAgentUXRuntime`, `createAgentUXStateStore`, `createAgentUXViewModelStore`, `createAgentUXReplayStore`, and message split helpers; depends on protocol/runtime/render-core only and keeps Svelte as a peer dependency.

Release surface:

- Publishable packages: `@agent-ux/protocol`, `@agent-ux/transport-sse`, `@agent-ux/runtime`, `@agent-ux/render-core`, `@agent-ux/adapters-core`, `@agent-ux/adapters-openai`, `@agent-ux/adapters-anthropic`, `@agent-ux/adapters-gemini`, `@agent-ux/react`, `@agent-ux/vue`, and `@agent-ux/svelte`.
- Non-release private workspaces: repo root and `examples/openrouter-webui`.
- `npm run build` emits ignored `dist/` artifacts for release packages.
- `npm run pack:dry-run` and `npm run publish:dry-run` target only the eleven publishable packages.
- Each publishable package has `license: "MIT"`, package-level `README.md` and `LICENSE`, `repository.directory`, and `files: ["dist", "README.md", "LICENSE"]`.
- The manual npm release process is documented in `docs/10_NPM_RELEASE.md`.
- `.github/workflows/release-preflight.yml` runs `npm run check`, `npm run pack:dry-run`, and `npm run publish:dry-run` on pull requests, pushes to `main`, and manual dispatch; it does not publish packages.
- Current release format is ESM-only. There is no CJS or dual-package build.
- Internal `@agent-ux/*` dependencies are exact-version lockstep pins, not caret ranges. The `0.1.x` compatibility policy says consumers should upgrade the eleven public packages together.
- There is no LangChain/LangGraph adapter workspace. Those frameworks remain orchestration event-flow references only, not provider adapter roadmap items.

Example:

- `examples/openrouter-webui` is vanilla TypeScript.
- `examples/openrouter-react` is React + Vite and consumes `@agent-ux/react`; it does not import runtime or render-core selectors directly in the UI.
- Browser calls only local `/api/runs`.
- Server reads `OPENROUTER_API_KEY`; the key is ignored by Git and never sent to the browser. Reused examples can set `AGENT_UX_OPENROUTER_ENV_PATH` to point the shared server at their own `.env`.
- OpenRouter Chat Completions SSE is parsed locally, normalized through adapter-core, streamed as canonical SSE, dispatched into runtime, and rendered through render-core.
- OpenRouter Chat Completions reasoning fields are normalized to safe canonical `reasoning.*` lifecycle events; raw and encrypted provider reasoning details are never serialized into default user-visible state.
- OpenRouter `finish_reason=content_filter` terminates as `run.error code=MODEL_OUTPUT_FILTERED category=policy`; safe provider metadata (`name`, `model`, `finishReason`) is retained, while provider raw refusal/native filter details are not serialized into normal canonical/runtime/view-model state.
- The local demo tool approval path now sends the tool result back to OpenRouter and streams the final assistant answer.
- The example test suite drives the demo tool UI through browser-level approval and verifies the final continuation answer renders.
- The example test suite drives the capability tray UI through browser-level attach and verifies the final attached/detached state plus correlation metadata.
- Waiting on `Approve`, `Deny`, or `Attach` is treated as user-waiting state, not model stall.
- Local `Stop` is a UI abort and displays `cancelled`; it is not yet a production downstream cancel protocol.
- Expanded canonical event logs are constrained to panel width and scroll internally.
- A local `Demo UI artifact` path streams P0 `artifact.kind = "ui"` events without calling OpenRouter, then renders the schema through the same runtime/render-core path.
- A local `Demo capability` path streams P1 `capability.*` events without calling OpenRouter, renders the capability tray, and posts `capability.attach.requested`.
- Default model is `deepseek/deepseek-v4-flash`.

## OpenRouter WebUI Behavior

Normal run:

- Leave `Demo tool` unchecked.
- Expected path: OpenRouter text stream -> canonical text events -> assistant message.

Demo tool run:

- Check `Demo tool`.
- Expected path: OpenRouter `tool_calls` -> `tool.call.awaiting_approval` -> UI approval -> `tool.call.approval.submitted` POST -> local demo tool execution -> correlated tool events -> second OpenRouter Chat Completions request -> final assistant message.
- The continuation path is intentionally example-local and single-tool-call only. Production multi-tool continuation needs to collect every tool result before sending the follow-up request.

Tool-call events covered:

```txt
tool.call.started
tool.call.args.delta
tool.call.awaiting_approval
tool.call.running
tool.call.result
tool.call.error
tool.call.finished
```

Demo UI artifact run:

- Check `Demo UI artifact`.
- Expected path: local demo artifact events -> runtime artifact state -> render-core artifact timeline item -> vanilla TypeScript renderer.
- The rendered form posts `artifact.action.submitted` to `/api/client-events`.
- This path intentionally does not call OpenRouter, so it works without exercising provider behavior.

UI artifact schemas rendered:

```txt
markdown
card
form
```

Demo capability run:

- Check `Demo capability`.
- Expected path: local demo capability events -> runtime capability state -> render-core capability tray -> vanilla TypeScript side panel.
- The suggested GitHub capability posts `capability.attach.requested` to `/api/client-events`.
- The example accepts the attach synchronously, emits a `capability.attached` event with `metadata.correlationId`, detaches the filesystem capability as `unavailable`, and finishes the run.
- This path intentionally does not call OpenRouter, so it works without exercising provider behavior.

## Useful Commands

Full repo check:

```sh
npm run check
```

OpenRouter example tests:

```sh
./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts
./node_modules/.bin/vitest run examples/openrouter-react/tests/openrouter-react.test.ts
```

Render-core artifact tests:

```sh
./node_modules/.bin/vitest run packages/render-core/tests/render-core.test.ts
```

Adapter-core terminal text tests:

```sh
./node_modules/.bin/vitest run packages/adapters-core/tests/adapters-core.test.ts tests/run-error-closes-open-text.test.ts
```

Run the local WebUI:

```sh
npm --prefix examples/openrouter-webui run dev -- --port 5180
npm --prefix examples/openrouter-react run dev -- --port 5181
```

Vite may choose the next free port if `5180` is already in use.

## Not Completed / Boundaries

Do not treat these as implemented:

- Full markdown rendering.
- Anthropic or Gemini SDK usage. Anthropic and Gemini live fixtures are sanitized and replayed offline; automated tests do not make live network calls.
- A real Anthropic or Gemini UI example. The React example uses OpenRouter/OpenAI-compatible streaming to validate React SDK DX because `@agent-ux/react` consumes runtime/render-core state, not provider-native streams.
- Proven provider neutrality beyond OpenAI/OpenRouter, live-validated Anthropic Messages, and live-validated Gemini GenerateContent-shaped streams.
- npm package publishing. Current state is `v0.1 kernel + publish-shape RC`, not an actual npm release.
- Per-package changelog strategy, provenance/signing, and CI release automation.
- Dual ESM/CJS build. Release packages are ESM-only.
- Written pre-1.0 semver/deprecation policy.
- Production observability hooks for structured errors, metrics, or tracing.
- Production tool approval UI.
- Reusable tool registry/runtime APIs.
- Production multi-tool-call continuation aggregation.
- Full A2UI-style component tree schema beyond P0 `markdown` / `card` / `form`.
- LangChain/LangGraph integration is not a roadmap item. Treat them only as optional orchestration/UI event-flow references when auditing canonical events. Do not implement `adapters-langchain`, `langchain.*` protocol events, or LangChain/LangGraph runtime coupling.

Do not move the OpenRouter example into a reusable package yet. It is intentionally example-local until more provider patterns exist.

Browser E2E tests currently skip when no Chromium-compatible executable or Node global `WebSocket` is available. CI should make that environment explicit before treating browser coverage as mandatory signal.

## P0 Protocol Addendum

P0 added an explicit upstream control plane and a minimal UI artifact contract.

Do not merge upstream events into the existing `AgentUXEvent` union. Existing downstream events are the replayable Agent -> UI timeline and keep `seq` as the run-local ordering key. User input and UI actions use a separate type family:

```ts
type AgentUXClientEvent = {
  protocol: "agent-ux";
  version: "0.1";
  id: string;
  clientId: string;
  clientSeq: number;
  type: string;
  ts: number;
  target: { kind: "tool" | "artifact" | "run" | "capability"; id: string };
  correlationId: string;
  payload: Record<string, unknown>;
};
```

Implemented client event types:

```txt
input.submit
input.value.changed
tool.call.approval.submitted
artifact.action.submitted
capability.attach.requested
```

Implemented decisions:

- Upstream types live in `@agent-ux/protocol` as `client-events.ts`, exported separately from downstream event types.
- MVP upstream transport in the example is single-event HTTP POST at `/api/client-events`. It is not in `@agent-ux/transport-sse`; SSE remains the default downstream transport.
- `(clientId, clientSeq)` is the idempotency key. Servers should dedupe repeated events within a bounded retry window.
- `correlationId` must be propagated into downstream effects. Add a common optional payload metadata convention, e.g. `metadata?: { correlationId?: string; [key: string]: unknown }`, to downstream payloads that can be causally triggered by a client event.
- `target` must stay explicit and typed. Approval targets a tool, form/action submit targets an artifact, plain input targets a run, and capability attach targets a capability.
- UI artifact schema starts small: `markdown`, `card`, and `form`. Do not implement a full A2UI component tree yet.
- `payloadSchema` is a JSON Schema subset hint for clients. Server validation remains authoritative.

Keep out of P0:

- MCP resource/prompt/sampling integration.
- Agent-to-agent or sub-agent events.
- Dedicated image/audio event families.
- Full markdown renderer work.
- Reusable tool registry/runtime APIs.

## P1 Capability Protocol Addendum

P1 `capability.*` protocol code is implemented in `@agent-ux/protocol`.

Downstream capability event types:

```txt
capability.attached
capability.detached
capability.suggested
```

Upstream capability client event:

```txt
capability.attach.requested
```

Implemented decisions from `docs/11_CAPABILITY_PROTOCOL.md`:

- `tool.call.started.payload.capabilityId` is a single optional string. Arrays are rejected.
- `CapabilityItem.schema` uses `AgentUXJSONSchemaSubset`. Raw schema constructs such as `oneOf`, `anyOf`, and `$ref` must be stripped or degraded by a mapper before entering the event log.
- Attach failure is expressed by the synchronous `capability.attach.requested` HTTP response. There is no `capability.attach.error` downstream event in P1.
- `capability.detached.reason = "hidden"` is UI-only. Use `revoked`, `unavailable`, `expired`, or `error` when the Agent/Harness must stop using a capability.

Fixtures now cover the paper-mapped MCP examples:

```txt
fixtures/events/capability-filesystem.events.jsonl
fixtures/events/capability-github.events.jsonl
fixtures/client-events/capability-attach-requested.json
```

## Conflict Check

There is one overlap with the old M8c recommendation: the approval loop should not be implemented as an example-only ad hoc protocol. Re-scope it as validation of P0:

```txt
tool.call.awaiting_approval
-> tool.call.approval.submitted client event
-> server-side tool execution
-> downstream tool.call.running/result/error/finished events carrying metadata.correlationId
```

The example-local tool registry and tool-result continuation still fit only as example implementation details after the P0 protocol shape is in place. Do not promote them into reusable runtime APIs until another harness/provider proves the abstraction.

## M23 Plan — OpenRouter Reasoning + Field Coverage

Status: M23 and the later M25 content-filter P2 item are implemented. This section is kept as design history and as a checklist for deferred P2 items only. For the next active goal, use the Inspector offline playground recommendation near the top of this file.

Codex consult session: `019e301c-b146-7b53-8369-b08ad119a0a6` (saved at `.context/codex-session-id`; resume with `/codex` if more questions come up).

### What was investigated

Probed 8 reasoning-capable OpenRouter models with a real API key (key gitignored under `**/.env`). Every model emits `delta.reasoning` (raw text) and/or `delta.reasoning_details[].type` in `{reasoning.text, reasoning.summary, reasoning.encrypted}`. Delta keyset is uniform across all 8: `{role, content, reasoning, reasoning_details}`. SDK currently consumes only `delta.content` and `delta.tool_calls` in `examples/openrouter-webui/server/agentux-stream.ts:87-142`.

Broader field probe across 8 scenarios (reasoning / refusal / web-search / tool / image-in / image-out / logprobs) found these uncovered fields:

```txt
delta.reasoning, delta.reasoning_details              — every thinking model
delta.annotations[type=url_citation]                  — :online web-search models
delta.images                                          — image-output models
delta.refusal, delta.audio                            — schema exists, not probed
choice.finish_reason="length" / "content_filter"      — implemented in M23/M25
choice.native_finish_reason, choice.logprobs          — debugging surface
chunk.provider / system_fingerprint / service_tier    — provider identity
usage.completion_tokens_details.reasoning_tokens      — protocol field exists, not plumbed
usage.prompt_tokens_details.cached_tokens             — no protocol field yet
usage.cost / cost_details                             — OpenRouter unique
usage.server_tool_use.web_search_requests             — OpenRouter unique
```

### Design decisions (settled)

Pick **merged proposal**: vendor-specific request policy with adapter capability declaration, plus display-safety defaults.

**Request layer (in `adapters-core`, NOT in `@agent-ux/protocol`)**:

```ts
type ReasoningRequestPolicy =
  | { mode: "off" }
  | { mode: "effort";
      effort: "minimal" | "low" | "medium" | "high" | { provider: string; value: string } }
  | { mode: "budget";
      budget: { maxReasoningTokens: number; reserveOutputTokens?: number } }
  | { mode: "auto" };

type ReasoningAdapterOptions = {
  reasoning?: ReasoningRequestPolicy;
  excludeReasoning?: boolean;  // orthogonal, not per-variant
};
```

**Adapter capability (in `adapters-core`)**:

```ts
type ReasoningCapability = {
  emits: "none" | "status" | "summary" | "raw" | "encrypted";
  control: "none" | "effort" | "budget" | "effort-and-budget";
};
```

`emits !== "none"` implies "this is a reasoning model" (DeepSeek = `{ emits: "raw", control: "none" }`).

**Display layer (extend existing render-core policy)**:

```ts
type ReasoningDisplayPolicy = "hidden" | "status" | "summary" | "debug";
```

Default: `display: "status"`. `kind: "raw"` payloads are hidden unless `display === "debug"`.

**Protocol changes (all additive, NOT breaking)**:

- `ReasoningSummaryPayload.kind?: "summary" | "raw" | "encrypted"` (decides whether render-core surfaces text or only status).
- `AgentUXUsage` adds: `cachedInputTokens?, cost?, currency?, webSearchRequests?`. Provider identity (`provider`, `system_fingerprint`, `service_tier`, `native_finish_reason`) goes under `run.finished.payload.metadata.provider`, NOT into usage.

**Error handling**:

- `MODEL_OUTPUT_TRUNCATED` = new `RunErrorPayload.code`, reuse existing `category: "model"`. Do NOT add a new `RunErrorCategory`. Emit only when `finish_reason === "length"` AND output is empty/near-empty. Partial-but-useful length finishes get `run.finished` with `metadata.truncated: true` instead.
- `MODEL_OUTPUT_FILTERED` = new code on `finish_reason === "content_filter"`, `category: "policy"`. Implemented in M25 with safe provider metadata only; provider raw refusal/native filter details are not serialized into normal canonical/runtime/view-model state.

**Lifecycle**: `reasoning.status` on start of any reasoning span; `reasoning.summary` only for `kind=summary` (provider-public summary) by default; `reasoning.finished` only if reasoning started. Encrypted-only models still get start→finished bracketing.

**Policy/capability mismatch**: throw before request. Silent downgrade is a debugging trap.

### Prioritized implementation

**P0 — single PR, all additive, ~370 LOC + ~150 LOC tests:**

| File | LOC | Change |
|---|---|---|
| `packages/protocol/src/events.ts` + `validate.ts` + tests | ~60 | Add `ReasoningSummaryPayload.kind?`; extend `AgentUXUsage` (`cachedInputTokens, cost, currency, webSearchRequests`). Verify old reasoning events still validate. |
| `examples/openrouter-webui/server/openrouter.ts` | ~40 | Type the missing fields (reasoning, reasoning_details, annotations, images, refusal, audio, logprobs, native_finish_reason, provider, system_fingerprint, service_tier, usage details, cost, cost_details, server_tool_use). |
| `examples/openrouter-webui/server/agentux-stream.ts` | ~120 | Consume `delta.reasoning` + `delta.reasoning_details`. Emit `reasoning.status` on start, `reasoning.summary` only for provider-summary details (not raw), `reasoning.finished` on terminal if started. Plumb `reasoning_tokens`, cached tokens, cost, provider metadata. `run.error MODEL_OUTPUT_TRUNCATED` only on `length` + empty output. |
| `examples/openrouter-webui/tests/openrouter-webui.test.ts` | ~150 | Fixtures: raw-only, summary, encrypted-only, length-finish, usage-details, interleaved-reasoning-and-text. Assert raw text never serializes into default user state. Assert `reasoningTokens` plumbed. Assert lifecycle bracketing. |

**P1 — second PR after P0 lands:**

| File | LOC | Change |
|---|---|---|
| `packages/adapters-core/src/index.ts` | ~80 | `ReasoningRequestPolicy` types + `ReasoningCapability` shape. Capability + unsupported-policy validation. Keep OUT of `@agent-ux/protocol`. |
| `examples/openrouter-webui/server/openrouter.ts` | ~80 | Request mapping: `effort` → `reasoning.effort`, `budget` → `reasoning.max_tokens`, `excludeReasoning` → OpenRouter exclude. Injected `fetchFn` test asserts request body. |
| `examples/openrouter-react/src/App.tsx` + webui | ~60 | Capability-aware controls: disabled / Fast-Balanced-Deep / token budget slider. No raw debug UI in regular example. |
| `packages/runtime` + `packages/render-core` | ~80 | Preserve `kind` in state. Hide `kind: "raw"` unless render policy is `"debug"`. Add `"status"` display mode (currently only `"hidden"` / `"summary"`). |

**P2 — defer until a second request-owning adapter exists:**

- `packages/adapters-openai / adapters-anthropic / adapters-gemini` request policy mapping (~80-150 LOC each). Only adapters that own requests, not pure stream normalizers.
- `finish_reason=content_filter` → `run.error category=policy code=MODEL_OUTPUT_FILTERED`. Implemented in M25; safe provider metadata is retained and provider raw refusal/native filter details stay out of normal canonical/runtime/view-model state.
- OpenRouter annotations / images / audio / logprobs — these are NOT reasoning. Do not balloon scope.

**Deferred entirely:**

- `reasoning.raw.delta` event family. Protocol commitment with privacy/renderer consequences. Defer until a clear product requirement for raw CoT inspection appears.
- `@agent-ux/policy` package. Too early. Revisit only when 2+ request-owning adapters share enough code.
- Logprobs, audio, image output protocol families.

### Landmines (must address in P0 fixtures/tests)

1. **Reasoning/content/tool deltas interleave.** Adapter needs independent lifecycle state for text, reasoning, and tools. Don't assume reasoning ends before content starts. Add an interleaved fixture.
2. **`reasoning_details[].type` values are provider-ish strings.** Normalize defensively; don't hard-code only the probed types.
3. **Existing fixtures assert hidden reasoning doesn't leak.** Behavior change will break them unless raw vs summary distinguished by `kind`.
4. **`display: "summary"` currently means provider-public summary.** Mapping raw CoT into `summary` would leak chain-of-thought in the React example immediately. The `kind` field is what prevents this.
5. **`finish_reason=length` with non-empty content is not always an error.** May be partial-but-useful. P0 emits `MODEL_OUTPUT_TRUNCATED` only for empty/near-empty. Non-empty length finishes emit `run.finished` with `metadata.truncated: true`.
6. **Usage may arrive in a final chunk with no `choices`.** Don't tie usage extraction to the choice loop.
7. **Cost fields may be float or string** depending on vendor/route. Loose validate, normalize to number only when safe.
8. **Request policy in `@agent-ux/protocol` is wrong coupling.** Protocol = wire-level event schema. Reasoning controls = invocation API. Keep them separate.

### Out of scope for M23

- Component library, styling, design system work.
- Provider SDK integration.
- Automated live provider smoke tests beyond what already exists.
- DeepSeek / Kimi / Qwen / LM Studio / generic OpenAI-compatible native adapter work.
- Harness extraction.
- Markdown renderer work.
- npm publishing changes.
- Reusable tool registry / runtime APIs.
- Vue wrapper proof (completed in M24). Svelte wrapper proof (completed in M26).

### Historical resume note

M23, M24, M25, M26, M27, the reasoning/CoT policy refinement, the Pause + Assessment protocol, the Agent Run Inspector, and the AG-UI bridge spike have been implemented and verified with `npm run check`. Do not resume by starting M23 P0 again; use the recommended Inspector offline playground goal at the top of this file unless a future task explicitly targets one of the deferred P2 items above.
