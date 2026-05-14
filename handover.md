# Agent UX SDK Handover

This handover is intentionally short. Version history and milestone details live in [Changelog.md](./Changelog.md).

## Current State

The repo is complete through M8b.

- M0-M6 established the core SDK packages, protocol, SSE transport, runtime, render-core, adapter core, and mock/recorded OpenAI adapter coverage.
- M7 added `examples/openrouter-webui` as the first real end-to-end OpenRouter test bench.
- M8a hardened terminal text lifecycle behavior for `run.error`.
- M8b added OpenRouter tool calling end-to-end in the example.

Latest full verification:

```txt
npm run check
```

Result:

```txt
typecheck passed
11 test files passed
111 tests passed
```

## Implemented Surface

Core packages:

- `@agent-ux/protocol`: canonical event types, builders, parser, validator, fixtures.
- `@agent-ux/transport-sse`: SSE encode/decode, heartbeat, writer helpers, client helper.
- `@agent-ux/runtime`: reducer/state, replay, seq ordering, dedupe/gap tracking, visibility policy, state patches, smoother.
- `@agent-ux/render-core`: headless view model, timeline derivation, visibility filtering, text/code segmentation.
- `@agent-ux/adapters-core`: provider-neutral normalized chunk contract, lifecycle synthesis, tool arg buffering, error normalization.
- `@agent-ux/adapters-openai`: mock/recorded Responses-style adapter coverage only.

Example:

- `examples/openrouter-webui` is vanilla TypeScript.
- Browser calls only local `/api/runs`.
- Server reads `OPENROUTER_API_KEY`; the key is ignored by Git and never sent to the browser.
- OpenRouter Chat Completions SSE is parsed locally, normalized through adapter-core, streamed as canonical SSE, dispatched into runtime, and rendered through render-core.
- Default model is `deepseek/deepseek-v4-flash`.

## OpenRouter WebUI Behavior

Normal run:

- Leave `Demo tool` unchecked.
- Expected path: OpenRouter text stream -> canonical text events -> assistant message.

Demo tool run:

- Check `Demo tool`.
- Expected path: OpenRouter `tool_calls` -> canonical `tool.call.*` events -> local demo tool execution -> Tools panel.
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

## Useful Commands

Full repo check:

```sh
npm run check
```

OpenRouter example tests:

```sh
./node_modules/.bin/vitest run examples/openrouter-webui/tests/openrouter-webui.test.ts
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

Do not move the OpenRouter example into a reusable package yet. It is intentionally example-local until more provider patterns exist.

## Recommended Next Step

M8c should harden the tool contract rather than add a new provider.

Recommended scope:

- Add an explicit approval loop in the example: `tool.call.awaiting_approval` -> user approval -> tool execution -> `tool.call.result`.
- Consider a small example-local tool registry instead of name-based branching.
- Only extract helpers back into `@agent-ux/adapters-core` after the second provider or approval loop proves the abstraction.

Keep out of M8c unless explicitly chosen:

- Markdown renderer work.
- EventSource transport redesign.
- Anthropic/Gemini adapter work.
- Publishing/package build changes.
