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

Enable `Demo tool` in the UI to send a forced OpenRouter function tool call. The local adapter maps the provider `tool_calls` stream into canonical `tool.call.*` events and stops at `tool.call.awaiting_approval`. The Tools panel can then send `tool.call.approval.submitted` to the local `/api/client-events` endpoint; the server executes the built-in demo lookup tool, publishes correlated `tool.call.running/result/finished` events, and then finishes the run. If a model rejects `tool_choice`, switch to an OpenRouter model with tool-call support.

Enable `Demo UI artifact` to stream a local P0 `artifact.kind = "ui"` form artifact without calling OpenRouter. The main timeline renders the form through runtime and render-core, and submitting it posts an `artifact.action.submitted` client event to `/api/client-events`.

Enable `Demo capability` to stream local P1 `capability.*` events without calling OpenRouter. The side panel renders the capability tray through runtime and render-core, and accepting the suggested GitHub capability posts `capability.attach.requested` to `/api/client-events`.

Resume support is development-only: the server keeps a small in-memory replay buffer keyed by `runId`, accepts `Last-Event-ID` or `afterSeq`, and replays canonical events with `seq > afterSeq`. The buffer is not persistent and is cleared when the dev server restarts.

Optional OpenRouter attribution headers can be set with `OPENROUTER_HTTP_REFERER` and `OPENROUTER_APP_TITLE`.

Verification:

```sh
npm test
```

From the repo root, `npm run check` also includes the example smoke tests.
