# Agent UX SDK

Provider-neutral runtime for building polished Agent chat UIs from messy model and tool streams.

Agent UX SDK turns provider-specific stream chunks into one canonical event protocol, replays those events safely, reduces them into deterministic headless state, and exposes UI-ready view models for React, Vue, Svelte, CLI, native, or custom renderers.

It is not a component library. It is the protocol and runtime layer underneath an Agent UI, so product teams can design their own experience without binding the UI to OpenAI, Anthropic, Gemini, OpenRouter, LangChain-style harnesses, SSE, React, or any one rendering stack.

![Agent UX Workbench showing reasoning summaries, deterministic runtime state, and canonical event inspection](docs/assets/agent-ux-workbench-reasoning.png)

## Why Agent UX

Agent interfaces fail when the UI consumes raw provider streams directly. Every provider names text deltas, reasoning, tool calls, partial JSON, errors, usage metadata, reconnects, and finish states differently. That makes the UI brittle and makes replay, debugging, stall handling, and provider switching expensive.

Agent UX gives the UI one stable contract:

- Normalize model/provider output into canonical `agent-ux` events.
- Transport, order, dedupe, replay, and resume events by `runId` and monotonic `seq`.
- Reduce the same event sequence into the same state every time.
- Render from headless view models, not provider streams.
- Show public reasoning status or summaries without exposing raw chain of thought.
- Debug the entire path from provider chunk to UI node.

![Agent UX SDK pipeline](docs/assets/agent-ux-pipeline.svg)

## What You Get

- `@agent-ux/protocol`: JSON-first event types, builders, parsing, and validation.
- `@agent-ux/transport-sse`: SSE encode/decode, heartbeat, reconnect, resume, and stall helpers.
- `@agent-ux/runtime`: deterministic reducer, headless state, replay, ordering, dedupe, and smoothing.
- `@agent-ux/render-core`: framework-neutral timeline, message, reasoning, tool, artifact, and error view models.
- `@agent-ux/diagnostics`: AI-readable replay inspection bundles for event/state/view-model debugging.
- `@agent-ux/provider-config`: provider catalog, model metadata, API key validation, test requests, and secret-safe settings helpers.
- `@agent-ux/adapters-core`: shared adapter contracts, lifecycle synthesis, tool argument buffering, and error normalization.
- `@agent-ux/adapters-openai`, `@agent-ux/adapters-anthropic`, `@agent-ux/adapters-gemini`: provider stream normalizers.
- `@agent-ux/react`, `@agent-ux/vue`, `@agent-ux/svelte`: thin framework adapters over runtime and render-core.

## Workbench

The main dogfood app is [examples/openrouter-webui](./examples/openrouter-webui). It is a local Agent chat surface with an observability panel:

- Left side: user-facing chat with streaming text, public reasoning, tool approvals, artifacts, errors, and smoothing.
- Right side: canonical events, provider raw chunks, adapter chunks, runtime state, render view model, transport status, and diagnostics.
- Fake mode: deterministic demo streams without any API key.
- Provider modes: OpenRouter plus OpenAI-compatible providers such as Kimi, DeepSeek, LM Studio, and custom endpoints.

![Agent UX Workbench tool approval and event inspection](docs/assets/agent-ux-workbench-tool-approval.png)

Run it locally:

```sh
cd examples/openrouter-webui
npm install
npm run dev
```

Open the Vite URL and use `Fake` mode to test the full SDK pipeline without provider credentials.

## Install

```sh
npm install @agent-ux/protocol @agent-ux/runtime @agent-ux/render-core @agent-ux/transport-sse
```

Add provider adapters only when needed:

```sh
npm install @agent-ux/adapters-openai
```

## Typical Chat Agent Path

On the server or agent harness side, normalize provider chunks before they reach the UI:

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

For offline replay, tests, or custom harnesses, dispatch canonical events directly:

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

## Core Event Contract

Every event is JSON-serializable and carries the fields needed for ordering, replay, and stable rendering:

```ts
type AgentUXEventBase = {
  protocol: "agent-ux";
  version: "0.1";
  id: string;
  runId: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  seq: number;
  type: string;
  ts: number;
  visibility?: "user" | "developer" | "debug" | "hidden";
  payload: Record<string, unknown>;
};
```

The first protocol version covers run lifecycle, steps, streaming text, public reasoning state, tool calls, tool approval, state snapshots and patches, artifacts, errors, and heartbeats.

## Diagnostics And Replay

Parse JSONL or SSE text into canonical events and inspect the replay bundle:

```ts
import { inspectAgentUXEvents, parseAgentUXDiagnosticStream } from "@agent-ux/diagnostics";

const events = parseAgentUXDiagnosticStream(jsonlOrSSEText);
const inspection = inspectAgentUXEvents(events, { runId: "run_1" });

console.log(inspection.findings);
```

The [examples/agent-run-inspector](./examples/agent-run-inspector) app can replay bundled fixtures, pasted streams, or live SSE URLs without a backend.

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
