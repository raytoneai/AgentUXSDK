# Agent UX AG-UI Bridge Spike

This example is a compatibility spike, not a publishable package.

It maps current AG-UI event families into Agent UX canonical events and maps enough Agent UX events back into AG-UI-compatible events for client interoperability experiments.

The spike intentionally keeps AG-UI code out of core SDK packages:

- no `@ag-ui/core` dependency
- no new Agent UX protocol events
- `ACTIVITY_*` maps to `artifact.*` UI artifacts for now
- encrypted AG-UI reasoning maps only to `reasoning.private`
- visible AG-UI reasoning maps to `reasoning.delta kind="thinking"`, not `reasoning.summary`

Run:

```bash
npx vitest run examples/ag-ui-bridge/tests/ag-ui-bridge.test.ts
```
