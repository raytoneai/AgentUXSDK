# @agent-ux/diagnostics

```sh
npm install @agent-ux/diagnostics
```

```ts
import {
  inspectAgentUXEvents,
  parseAgentUXDiagnosticStream,
  stringifyAgentUXDiagnosticBundle,
} from "@agent-ux/diagnostics";

const events = parseAgentUXDiagnosticStream(streamText);
const bundle = inspectAgentUXEvents(events);
const debugText = stringifyAgentUXDiagnosticBundle(bundle);
```

## Package Boundary

`@agent-ux/diagnostics` consumes canonical Agent UX events and SDK state only. It does not depend on React, Vue, Svelte, provider SDKs, or raw provider streams.
