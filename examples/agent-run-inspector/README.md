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

- `fixtures/events/scenarios/reasoning-kinds.events.jsonl`
- `fixtures/events/scenarios/scoped-steps-assessment.events.jsonl`
- `fixtures/events/scenarios/tool-approval-lifecycle.events.jsonl`
- `fixtures/events/scenarios/message-stability-streaming.events.jsonl`
- `fixtures/events/scenarios/artifacts-action-correlation.events.jsonl`
- `fixtures/events/scenarios/awaiting-resume-heartbeat.events.jsonl`
- `fixtures/events/reasoning-policy.events.jsonl`
- `fixtures/events/pause-assessment.events.jsonl`
- `fixtures/events/runtime-mixed.events.jsonl`
- `fixtures/events/ui-artifact-form.events.jsonl`
- `fixtures/events/basic-text.events.jsonl`

The pasted stream accepts canonical JSONL or SSE text. The collapsed single-event inject panel appends one validated canonical JSON event to the current offline replay. The live SSE field is still available for manual checks, but the playground does not require a backend.

Verification:

```sh
npm test
```
