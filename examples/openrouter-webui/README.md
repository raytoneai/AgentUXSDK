# Agent UX OpenRouter WebUI

Minimal local test bench for the Agent UX SDK end-to-end stream path:

```txt
OpenRouter Chat Completions stream
-> example-local normalized adapter chunks
-> @agent-ux/adapters-core canonical events
-> @agent-ux/transport-sse
-> @agent-ux/runtime
-> @agent-ux/render-core view model
-> vanilla TypeScript UI
```

Run it:

```sh
cd examples/openrouter-webui
cp .env.example .env
# fill OPENROUTER_API_KEY
npm install
npm run dev
```

Open the URL printed by Vite. The default model is `deepseek/deepseek-v4-flash`. You can switch `OPENROUTER_MODEL` or the UI model field to another OpenRouter model.

`OPENROUTER_API_KEY` is read only by the local server middleware. Browser code never calls OpenRouter directly and never receives the key.

The workbench is available at `/` as the default reusable Agent chat surface for the SDK: the left side is the primary user-facing chat test UI, while the right side stays focused on canonical event, runtime state, render view model, transport, endpoint, and pipeline inspection. It can run against OpenRouter or a local LM Studio OpenAI-compatible endpoint, defaulting to `http://127.0.0.1:1234/v1/chat/completions`.

The workbench UI intentionally keeps SDK data boundaries intact. Reasoning cards, tool call cards, code block chrome, event expansion, visual smoothing, and motion tokens are derived from render-core/runtime state in the example UI layer. They do not add protocol fields or change reducer state shape.

Current UI direction:

- Left side should feel like a common AI chat interface: fixed header, independently scrollable messages, and a bounded bottom composer.
- The composer should autosize only up to a small maximum height and then scroll internally.
- Submitting a prompt should move it into a user message bubble and clear the input.
- Reasoning/tool/artifact/error should render as reusable timeline primitives suitable for a starter SDK UI.
- Errors on the left are normal chat items with user-facing copy. Raw provider errors and developer details belong on the right, never as a floating overlay over the chat.
- Right-side observability remains available for SDK debugging and event replay inspection.
- `Run context` summarizes the latest prompt, requested model, provider-resolved model, run id, retained event count, and seq so a user or coding agent can quickly explain what happened.
- OpenRouter model aliases may resolve to dated provider model ids, such as `deepseek/deepseek-v4-flash` -> `deepseek/deepseek-v4-flash-YYYYMMDD`. LM Studio's `local-model` alias may resolve to the loaded local model id. The workbench treats those as resolved models, not mismatches.

Enable `Demo tool` in the UI to send a forced tool call. OpenRouter requests use a named function `tool_choice` object, while LM Studio/OpenAI-compatible requests use `tool_choice: "required"`. The local adapter maps the provider `tool_calls` stream into canonical `tool.call.*` events and stops at `tool.call.awaiting_approval` for OpenRouter. The Tools panel can then send `tool.call.approval.submitted` to the local `/api/client-events` endpoint; the server executes the built-in demo lookup tool, publishes correlated `tool.call.running/result/finished` events, sends the result back to OpenRouter, and streams the final assistant answer before finishing the run. If a model rejects `tool_choice`, switch to a model with tool-call support.

Enable `Demo UI artifact` to stream a local P0 `artifact.kind = "ui"` form artifact without calling OpenRouter. The main timeline renders the form through runtime and render-core, and submitting it posts an `artifact.action.submitted` client event to `/api/client-events`.

Enable `Demo capability` to stream local P1 `capability.*` events without calling OpenRouter. The side panel renders the capability tray through runtime and render-core, and accepting the suggested GitHub capability posts `capability.attach.requested` to `/api/client-events`.

Resume support is development-only: the server keeps a small in-memory replay buffer keyed by `runId`, accepts `Last-Event-ID` or `afterSeq`, and replays canonical events with `seq > afterSeq`. The buffer is not persistent and is cleared when the dev server restarts.

Optional OpenRouter attribution headers can be set with `OPENROUTER_HTTP_REFERER` and `OPENROUTER_APP_TITLE`.

Verification:

```sh
npm test
```

The test suite includes a browser-level demo tool continuation regression. It launches a Chromium-compatible browser from common local paths; set `AGENT_UX_E2E_BROWSER` to the browser executable if Chrome or Chromium is installed elsewhere. The browser regression is skipped when no Chromium-compatible executable or Node global `WebSocket` is available.

From the repo root, `npm run check` also includes the example smoke tests.
