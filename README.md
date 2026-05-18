# Agent UX SDK

Framework-neutral SDK primitives for streaming agent interfaces. The SDK normalizes provider streams into canonical Agent UX events, transports them over SSE, reduces them into deterministic headless state, and projects that state into UI-ready view models.

## Packages

- `@agent-ux/protocol`: event types, builders, parsing, and validation.
- `@agent-ux/transport-sse`: SSE encode/decode, heartbeat, resume, reconnect, and stall state helpers.
- `@agent-ux/runtime`: headless reducer, store, replay, dedupe, and smoothing.
- `@agent-ux/render-core`: framework-neutral view model and render policy.
- `@agent-ux/adapters-core`: provider adapter primitives.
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

## Quick Start

```ts
import { createRunStartedEvent, createTextDeltaEvent } from "@agent-ux/protocol";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import { createAgentUXViewModel } from "@agent-ux/render-core";

const runtime = createAgentUXRuntime();

runtime.dispatch(
  createRunStartedEvent(
    { id: "evt_1", runId: "run_1", seq: 1, ts: Date.now() },
    { title: "Demo run" },
  ),
);

runtime.dispatch(
  createTextDeltaEvent(
    { id: "evt_2", runId: "run_1", seq: 2, ts: Date.now() },
    { textId: "txt_1", delta: "Hello from Agent UX." },
  ),
);

const viewModel = createAgentUXViewModel(runtime.getState());
console.log(viewModel.timeline);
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

There is no LangChain/LangGraph adapter package in this SDK. LangChain/LangGraph are orchestration event-flow references only; they are not LLM providers and are not roadmap integration targets.
