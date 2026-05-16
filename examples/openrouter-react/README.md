# Agent UX React OpenRouter

React integration example for the Agent UX SDK:

```txt
OpenRouter Chat Completions stream
-> existing example-local OpenAI-compatible normalization path
-> @agent-ux/transport-sse
-> @agent-ux/react hooks
-> React UI
```

Run it:

```sh
cd examples/openrouter-react
cp .env.example .env
# fill OPENROUTER_API_KEY or export it in the shell
npm install
npm run dev
```

The browser only calls the local `/api/runs` endpoint. The local Vite middleware reuses the OpenRouter server path from `examples/openrouter-webui`, so the API key stays on the server and canonical events are still produced before React sees state.

Verification:

```sh
npm test
```
