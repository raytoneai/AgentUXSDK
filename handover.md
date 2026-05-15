# Agent UX SDK Handover

This handover is intentionally short. Version history and milestone details live in [Changelog.md](./Changelog.md).

## Current State

The repo is complete through M11.

- M0-M6 established the core SDK packages, protocol, SSE transport, runtime, render-core, adapter core, and mock/recorded OpenAI adapter coverage.
- M7 added `examples/openrouter-webui` as the first real end-to-end OpenRouter test bench.
- M8a hardened terminal text lifecycle behavior for `run.error`.
- M8b added OpenRouter tool calling end-to-end in the example.
- P0 added upstream `AgentUXClientEvent` protocol types, minimal UI artifact schemas, client-event fixtures, and an OpenRouter example approval loop.
- M9 added a P0 UI artifact rendering proof in `examples/openrouter-webui`.
- M10 added P1 `capability.*` protocol code per `docs/11_CAPABILITY_PROTOCOL.md` §P1 Decisions.
- M11 added runtime capability state, render-core capability tray projection, and an OpenRouter WebUI capability demo.

Latest full verification:

```txt
npm run check
```

Result:

```txt
typecheck passed
13 test files passed
145 tests passed
```

## Implemented Surface

Core packages:

- `@agent-ux/protocol`: canonical downstream event types, upstream client event types, minimal UI artifact schemas, builders, parser, validator, fixtures.
- `@agent-ux/transport-sse`: SSE encode/decode, heartbeat, writer helpers, client helper.
- `@agent-ux/runtime`: reducer/state, replay, seq ordering, dedupe/gap tracking, visibility policy, state patches, smoother, run-scoped capability state.
- `@agent-ux/render-core`: headless view model, timeline derivation, visibility filtering, text/code segmentation, validated UI artifact data on artifact timeline items, capability tray projection.
- `@agent-ux/adapters-core`: provider-neutral normalized chunk contract, lifecycle synthesis, tool arg buffering, error normalization.
- `@agent-ux/adapters-openai`: mock/recorded Responses-style adapter coverage only.

Example:

- `examples/openrouter-webui` is vanilla TypeScript.
- Browser calls only local `/api/runs`.
- Server reads `OPENROUTER_API_KEY`; the key is ignored by Git and never sent to the browser.
- OpenRouter Chat Completions SSE is parsed locally, normalized through adapter-core, streamed as canonical SSE, dispatched into runtime, and rendered through render-core.
- A local `Demo UI artifact` path streams P0 `artifact.kind = "ui"` events without calling OpenRouter, then renders the schema through the same runtime/render-core path.
- A local `Demo capability` path streams P1 `capability.*` events without calling OpenRouter, renders the capability tray, and posts `capability.attach.requested`.
- Default model is `deepseek/deepseek-v4-flash`.

## OpenRouter WebUI Behavior

Normal run:

- Leave `Demo tool` unchecked.
- Expected path: OpenRouter text stream -> canonical text events -> assistant message.

Demo tool run:

- Check `Demo tool`.
- Expected path: OpenRouter `tool_calls` -> `tool.call.awaiting_approval` -> UI approval -> `tool.call.approval.submitted` POST -> local demo tool execution -> Tools panel.
- The main assistant message area may remain empty because M8b does not yet perform a second model call with the tool result.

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
```

Vite may choose the next free port if `5180` is already in use.

## Current Boundaries

Do not treat these as implemented yet:

- Full markdown rendering.
- EventSource/GET auto reconnect redesign.
- Second real provider adapter.
- npm package publishing.
- Production tool approval UI.
- Tool-result continuation back into a second model response.
- Full A2UI-style component tree schema beyond P0 `markdown` / `card` / `form`.

Do not move the OpenRouter example into a reusable package yet. It is intentionally example-local until more provider patterns exist.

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
- Tool-result continuation back into a second provider response.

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

The example-local tool registry idea still fits, but only as an example implementation detail after the P0 protocol shape is in place. The existing boundary that tool-result continuation is not implemented remains valid.

## Recommended Next Step

M12 should pick the next product behavior now that P1 capability state is visible end-to-end.

Recommended scope:

- Add a browser-level click test for the capability tray demo, or implement tool-result continuation into a second provider response.
- Keep the example-local capability attach handler local until another harness/provider proves the abstraction.
- Keep attach failure HTTP-only unless a new goal explicitly tackles multi-subscriber tray consistency.

Keep out of M12 unless explicitly chosen:

- Markdown renderer work.
- EventSource transport redesign.
- Anthropic/Gemini adapter work.
- Publishing/package build changes.
- Tool-result continuation into a second provider response.
