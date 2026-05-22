# Agent UX SDK

Agent UX SDK helps teams build chat-style Agent interfaces without binding the UI to one LLM provider, agent harness, transport, or frontend framework.

Agents and LLM providers emit messy streams: text deltas, tool calls, reasoning signals, partial JSON, provider errors, reconnects, and model-specific metadata. Agent UX normalizes those streams into canonical UX events, transports and replays them, reduces them into deterministic headless state, and exposes UI-ready view models for React, Vue, Svelte, CLI, native, or custom renderers.

The core SDK is not a component library. It is a provider-neutral protocol, adapter layer, stream transport, deterministic runtime, headless state store, and render policy. UI wrappers are thin adapters over stable state, so product teams can design their own Agent chat UX instead of coupling components directly to provider streams.

```txt
Agent / LLM / Agent Harness
        ↓
Provider Adapter
        ↓
Canonical Agent UX Events
        ↓
Transport: SSE / WebSocket / HTTP NDJSON / replay
        ↓
Client Runtime
  - parse
  - validate
  - order
  - dedupe
  - replay
  - smooth
        ↓
Headless State Store
        ↓
Renderer Adapter
  - React
  - Vue
  - Svelte
  - CLI
  - Native
```

## Repo Map

This repository has two layers:

- SDK kernel: protocol, provider adapters, SSE transport, runtime, render-core, and thin framework wrappers.
- Dogfood examples: starter chat surfaces and inspectors for replaying event logs, checking UI/UX behavior, and debugging event/state/view-model mismatches.

The main workbench is [examples/openrouter-webui](./examples/openrouter-webui): a chat-style Agent UI with an observability side panel. The left side is the user-facing chat surface; the right side exposes canonical events, runtime state, render-core view models, provider metadata, transport status, and logs for analysis.

## Packages

- `@agent-ux/protocol`: event types, builders, parsing, and validation.
- `@agent-ux/transport-sse`: SSE encode/decode, heartbeat, resume, reconnect, and stall state helpers.
- `@agent-ux/runtime`: consumes canonical events and produces stable state for chat UIs, replay, dedupe, and smoothing.
- `@agent-ux/render-core`: projects runtime state into framework-neutral timeline, message, reasoning, tool, artifact, and error view models.
- `@agent-ux/diagnostics`: creates AI-readable replay inspection bundles from canonical events, runtime state, render-core view models, ordering metadata, and privacy findings.
- `@agent-ux/provider-config`: pre-run provider catalog, model metadata, API key validation, API test request, and secret-safe settings helpers.
- `@agent-ux/adapters-core`: shared provider adapter contracts, lifecycle synthesis, tool argument buffering, and error normalization.
- `@agent-ux/adapters-openai`, `@agent-ux/adapters-anthropic`, `@agent-ux/adapters-gemini`: provider stream normalizers.
- `@agent-ux/react`: hooks-only React wrapper over runtime and render-core.
- `@agent-ux/vue`: composables-only Vue wrapper over runtime and render-core.
- `@agent-ux/svelte`: stores-only Svelte wrapper over runtime and render-core.

## Install

```sh
npm install @agent-ux/protocol @agent-ux/runtime @agent-ux/render-core @agent-ux/transport-sse
```

Add a provider adapter only when you need one:

```sh
npm install @agent-ux/adapters-openai
```

## Typical Chat Agent Path

On the server or agent harness side, normalize provider chunks into Agent UX events before they reach the UI:

```ts
import { openAIAdapter } from "@agent-ux/adapters-openai";
import { encodeSSEEvent } from "@agent-ux/transport-sse";

for await (const event of openAIAdapter.toAgentUXEvents(providerStream, {
  runId: "run_1",
  threadId: "thread_1",
})) {
  response.write(encodeSSEEvent(event));
}
```

On the client side, consume canonical events through the runtime and render from view models:

```ts
import { createAgentUXRuntime } from "@agent-ux/runtime";
import { createAgentUXViewModel } from "@agent-ux/render-core";

const runtime = createAgentUXRuntime();

source.addEventListener("agentux", (message) => {
  runtime.dispatch(JSON.parse(message.data));
  renderChat(createAgentUXViewModel(runtime.getState()));
});
```

For offline replay, tests, or custom harnesses, you can also dispatch canonical events directly:

```ts
import { createRunStartedEvent, createTextDeltaEvent } from "@agent-ux/protocol";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import { createAgentUXViewModel } from "@agent-ux/render-core";

const runtime = createAgentUXRuntime();

runtime.dispatch(createRunStartedEvent(
  { id: "evt_1", runId: "run_1", seq: 1, ts: Date.now() },
  { title: "Replay run" },
));

runtime.dispatch(createTextDeltaEvent(
  { id: "evt_2", runId: "run_1", seq: 2, ts: Date.now() },
  { textId: "txt_1", delta: "Hello from Agent UX." },
));

const viewModel = createAgentUXViewModel(runtime.getState());
```

For AI-readable offline diagnostics, parse JSONL or SSE text into canonical events and inspect the replay bundle:

```ts
import { inspectAgentUXEvents, parseAgentUXDiagnosticStream } from "@agent-ux/diagnostics";

const events = parseAgentUXDiagnosticStream(jsonlOrSSEText);
const inspection = inspectAgentUXEvents(events, { runId: "run_1" });

console.log(inspection.findings);
```

## SSE Resume

For browser-native `EventSource`, use query resume metadata because custom headers are unavailable:

```ts
import { createAgentUXSSEEventSourceRequest } from "@agent-ux/transport-sse";

const request = createAgentUXSSEEventSourceRequest({
  url: "/api/runs",
  runId: "run_1",
  lastSeq: 42,
});

const source = new EventSource(request.url, {
  withCredentials: request.withCredentials,
});
```

For fetch-based or server-side clients, `createAgentUXSSEResumeRequest` also returns `Last-Event-ID`.

## Development

```sh
npm install
npm run check
npm run publish:dry-run
```

`npm run build` emits package `dist/` directories. They are ignored by git and are produced before checks and publish dry-runs.

Release metadata and the manual npm publish path are documented in [docs/10_NPM_RELEASE.md](./docs/10_NPM_RELEASE.md).
