# Agent Run Inspector

Dogfood app for inspecting canonical Agent UX event streams:

```txt
JSONL fixture, pasted stream, or live SSE URL
-> @agent-ux/runtime replay
-> @agent-ux/render-core view model
-> @agent-ux/react hooks and message split
-> inspector panels
```

Run it:

```sh
cd examples/agent-run-inspector
npm install
npm run dev
```

The bundled fixture list includes:

- `fixtures/events/reasoning-policy.events.jsonl`
- `fixtures/events/pause-assessment.events.jsonl`
- `fixtures/events/runtime-mixed.events.jsonl`
- `fixtures/events/ui-artifact-form.events.jsonl`
- `fixtures/events/basic-text.events.jsonl`

The live SSE field expects canonical Agent UX SSE frames. The pasted stream accepts canonical JSONL or SSE text.

Verification:

```sh
npm test
```
