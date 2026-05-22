# Agent UX Diagnostics Bundle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Promote the existing debug/inspection logic into a framework-neutral SDK diagnostics surface that humans can scan and AI agents can read as one structured JSON object.

**Architecture:** Add a new `@agent-ux/diagnostics` package that consumes canonical events, runtime replay, render-core policies, and optional SSE text parsing. Keep provider raw capture out of the canonical protocol by default; diagnostics should inspect canonical streams and explicitly mark privacy/debug findings. Then migrate `examples/agent-run-inspector` and `examples/openrouter-webui` to reuse the package instead of duplicating inspection logic.

**Tech Stack:** TypeScript ESM monorepo, Vitest, `@agent-ux/protocol`, `@agent-ux/runtime`, `@agent-ux/render-core`, `@agent-ux/transport-sse`.

---

## Subagent Split

Run this as two waves.

Wave 1 has one blocking worker:

- **Subagent A: diagnostics core package**
  - Owns only `packages/diagnostics/**`, `scripts/build-packages.mjs`, `vitest.config.ts`, `package.json`, and `tests/package-release.test.ts`.
  - Goal: create the SDK package and tests.

Wave 2 can run in parallel after Subagent A lands:

- **Subagent B: agent-run-inspector migration**
  - Owns only `examples/agent-run-inspector/**`.
  - Goal: delete local inspection duplication and import `@agent-ux/diagnostics`.

- **Subagent C: openrouter-webui diagnostics endpoint**
  - Owns only `examples/openrouter-webui/**`.
  - Goal: expose one-click/fetchable inspection JSON for active runs.

- **Subagent D: docs and release surface**
  - Owns only `README.md`, `docs/08_PACKAGE_STRUCTURE.md`, `docs/10_NPM_RELEASE.md`, and package README text if Subagent A does not complete it.
  - Goal: document debug API and prevent future confusion between example-only debug and SDK diagnostics.

Workers are not alone in the codebase. Do not revert edits made by other workers. If another worker has already changed a shared package list, extend it rather than replacing it.

## Task 1: Create `@agent-ux/diagnostics`

**Files:**
- Create: `packages/diagnostics/package.json`
- Create: `packages/diagnostics/src/index.ts`
- Create: `packages/diagnostics/tests/diagnostics.test.ts`
- Create: `packages/diagnostics/README.md`
- Create: `packages/diagnostics/LICENSE`
- Modify: `scripts/build-packages.mjs`
- Modify: `vitest.config.ts`
- Modify: `package.json`
- Modify: `tests/package-release.test.ts`

- [x] **Step 1: Add the package metadata**

Create `packages/diagnostics/package.json`:

```json
{
  "name": "@agent-ux/diagnostics",
  "version": "0.1.0",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "default": "./dist/index.js"
    }
  },
  "dependencies": {
    "@agent-ux/protocol": "0.1.0",
    "@agent-ux/render-core": "0.1.0",
    "@agent-ux/runtime": "0.1.0",
    "@agent-ux/transport-sse": "0.1.0"
  },
  "description": "Framework-neutral Agent UX diagnostics, replay inspection, and AI-readable debug bundle helpers.",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "files": [
    "dist",
    "README.md",
    "LICENSE"
  ],
  "sideEffects": false,
  "publishConfig": {
    "access": "public"
  },
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/flamingtonForAI/agent-ux-sdk.git",
    "directory": "packages/diagnostics"
  }
}
```

Copy the existing MIT package license pattern into `packages/diagnostics/LICENSE`.

- [x] **Step 2: Write the failing diagnostics tests**

Create `packages/diagnostics/tests/diagnostics.test.ts` with tests that lock the new API shape:

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { agentUXEventBuilders, type AgentUXEventBuilderMeta } from "@agent-ux/protocol";

import {
  filterAgentUXDiagnosticEventRows,
  inspectAgentUXEvents,
  parseAgentUXDiagnosticStream,
  stringifyAgentUXDiagnosticBundle,
} from "../src/index";

const reasoningFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/scenarios/reasoning-kinds.events.jsonl", import.meta.url),
);

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_diag_${seq}`,
  runId: "run_diag",
  seq,
  ts: 1760000200000 + seq,
  ...overrides,
});

describe("@agent-ux/diagnostics", () => {
  it("parses JSONL and returns an AI-readable inspection bundle", () => {
    const events = parseAgentUXDiagnosticStream(readFileSync(reasoningFixturePath, "utf8"));
    const inspection = inspectAgentUXEvents(events, {
      runId: "scenario_reasoning_kinds",
    });

    expect(inspection.schemaVersion).toBe("0.1");
    expect(inspection.runSummary).toMatchObject({
      runId: "scenario_reasoning_kinds",
      lastSeq: expect.any(Number),
      reasoningCount: expect.any(Number),
    });
    expect(inspection.debugViewModel.timeline.some((item) => item.kind === "reasoning")).toBe(true);
    expect(inspection.privacyAudit.privateContinuationCount).toBeGreaterThan(0);
    expect(inspection.privacyAudit.leaked).toBe(false);
    expect(stringifyAgentUXDiagnosticBundle(inspection)).toContain("\"runSummary\"");
  });

  it("parses SSE text and filters diagnostic event rows", () => {
    const first = agentUXEventBuilders.runStarted(meta(1), { title: "SSE" });
    const second = agentUXEventBuilders.runFinished(meta(2, { visibility: "developer" }), {});
    const stream = [
      `id: 1\nevent: agentux\ndata: ${JSON.stringify(first)}\n`,
      `id: 2\nevent: agentux\ndata: ${JSON.stringify(second)}\n`,
    ].join("\n");

    const inspection = inspectAgentUXEvents(parseAgentUXDiagnosticStream(stream));

    expect(inspection.eventRows.map((row) => row.seq)).toEqual([1, 2]);
    expect(filterAgentUXDiagnosticEventRows(inspection.eventRows, { visibility: "developer" }))
      .toEqual([expect.objectContaining({ seq: 2 })]);
  });

  it("turns ordering, late events, approval gaps, and raw errors into findings", () => {
    const events = [
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.toolCallStarted(meta(3), {
        toolCallId: "tool_missing_corr",
        name: "shell.exec",
      }),
      agentUXEventBuilders.toolCallAwaitingApproval(meta(4), {
        toolCallId: "tool_missing_corr",
        prompt: "Run command?",
      }),
      agentUXEventBuilders.runError(meta(5), {
        code: "MODEL_ERROR",
        category: "model",
        retryable: false,
        userMessage: "Model failed.",
        developerMessage: "Provider leaked details.",
        raw: { provider: "test", secret: "diagnostic only" },
      }),
      agentUXEventBuilders.textDelta(meta(6, { messageId: "msg_late" }), {
        textId: "txt_late",
        delta: "late",
      }),
    ];

    const inspection = inspectAgentUXEvents(events, {
      policy: {
        error: { showDeveloperMessage: true, showRawError: true },
        tool: { showArgs: "debug" },
        visibility: { show: "debug" },
      },
    });

    expect(inspection.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "sequence_gap", severity: "warning" }),
      expect.objectContaining({ code: "tool_approval_missing_correlation", severity: "error" }),
      expect.objectContaining({ code: "late_event_after_terminal", severity: "warning" }),
      expect.objectContaining({ code: "raw_error_visible_in_debug_model", severity: "info" }),
    ]));
  });
});
```

Run: `npm test -- packages/diagnostics/tests/diagnostics.test.ts`

Expected: FAIL because `packages/diagnostics/src/index.ts` does not exist.

- [x] **Step 3: Implement the diagnostics package**

Create `packages/diagnostics/src/index.ts` with these exported names and framework-neutral logic:

```ts
import type {
  AgentUXEvent,
  AgentUXEventType,
  AgentUXVisibility,
} from "@agent-ux/protocol";
import {
  parseAgentUXEventJSONL,
  replayAgentUXEvents,
  type AgentUXReasoningState,
  type AgentUXRunState,
  type AgentUXState,
  type AgentUXStatePatchRecord,
} from "@agent-ux/runtime";
import {
  createAgentUXViewModel,
  groupTimelineByScope,
  type AgentUXRenderPolicyInput,
  type AgentUXScopedTimelineNode,
  type AgentUXTimelineItem,
  type AgentUXViewModel,
} from "@agent-ux/render-core";
import { parseSSEStream } from "@agent-ux/transport-sse";

export type AgentUXDiagnosticSeverity = "info" | "warning" | "error";

export type AgentUXDiagnosticFinding = {
  code:
    | "sequence_gap"
    | "duplicate_or_old_event"
    | "late_event_after_terminal"
    | "tool_approval_missing_correlation"
    | "tool_unfinished"
    | "privacy_leak"
    | "raw_error_visible_in_debug_model";
  severity: AgentUXDiagnosticSeverity;
  message: string;
  runId?: string;
  seq?: number;
  target?: { kind: "run" | "tool" | "reasoning" | "event"; id: string };
};

export type AgentUXDiagnosticEventRow = {
  id: string;
  runId: string;
  seq: number;
  type: AgentUXEventType;
  ts: number;
  visibility?: AgentUXVisibility;
  payloadSummary: string;
};

export type AgentUXDiagnosticEventFilter = {
  type?: AgentUXEventType | "all";
  visibility?: AgentUXVisibility | "default" | "all";
};

export type AgentUXDiagnosticRunSummary = {
  runId?: string;
  title?: string;
  status: AgentUXRunState["status"] | "idle";
  lastSeq: number;
  messageCount: number;
  stepCount: number;
  reasoningCount: number;
  toolCount: number;
  artifactCount: number;
  errorCount: number;
  patchCount: number;
  heartbeatContext?: AgentUXRunState["heartbeatContext"];
  ordering: AgentUXRunState["ordering"];
};

export type AgentUXDiagnosticStatePreview = {
  current?: unknown;
  patches: AgentUXStatePatchRecord[];
};

export type AgentUXReasoningPrivacyAudit = {
  privateContinuationCount: number;
  privateOnlyReasoningIds: string[];
  leakedPrivateOnlyIds: string[];
  leakedPrivateValues: string[];
  leaked: boolean;
};

export type AgentUXMessageSplit<TMessage extends { streaming: boolean }> = {
  historical: TMessage[];
  active?: TMessage;
};

export type AgentUXDiagnosticBundle = {
  schemaVersion: "0.1";
  state: AgentUXState;
  viewModel: AgentUXViewModel;
  debugViewModel: AgentUXViewModel;
  eventRows: AgentUXDiagnosticEventRow[];
  runSummary: AgentUXDiagnosticRunSummary;
  timeline: AgentUXTimelineItem[];
  scopedTimeline: AgentUXScopedTimelineNode[];
  statePreview: AgentUXDiagnosticStatePreview;
  privacyAudit: AgentUXReasoningPrivacyAudit;
  messageSplit: AgentUXMessageSplit<AgentUXViewModel["visibleMessages"][number]>;
  findings: AgentUXDiagnosticFinding[];
};

export type InspectAgentUXEventsOptions = {
  runId?: string;
  policy?: AgentUXRenderPolicyInput;
};

export function parseAgentUXDiagnosticStream(input: string): AgentUXEvent[] {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [];
  }

  if (looksLikeSSE(trimmed)) {
    const records = parseSSEStream(input);
    const errors = records.filter((record) => record.kind === "error");
    if (errors.length > 0) {
      throw errors[0]?.error ?? new Error("Invalid Agent UX SSE stream.");
    }
    return records.flatMap((record) => record.kind === "event" ? [record.event] : []);
  }

  return parseAgentUXEventJSONL(input);
}

export function inspectAgentUXEvents(
  events: readonly AgentUXEvent[],
  options: InspectAgentUXEventsOptions = {},
): AgentUXDiagnosticBundle {
  const state = replayAgentUXEvents([...events]);
  const viewModel = createAgentUXViewModel(state, {
    runId: options.runId,
    policy: options.policy,
  });
  const debugViewModel = createAgentUXViewModel(state, {
    runId: options.runId,
    policy: {
      reasoning: { show: "debug", showProviderRaw: true },
      tool: { showArgs: "debug", showResult: "full" },
      error: { showDeveloperMessage: true, showRawError: true },
      visibility: { show: "debug" },
    },
  });
  const run = selectRun(state, options.runId ?? viewModel.runId);
  const activeViewModel = viewModel.runId ? viewModel : debugViewModel;
  const timeline = activeViewModel.timeline;
  const privacyAudit = auditReasoningPrivacy(run, [viewModel, debugViewModel]);
  const runSummary = summarizeRun(run);

  return {
    schemaVersion: "0.1",
    state,
    viewModel,
    debugViewModel,
    eventRows: events.map(toEventRow),
    runSummary,
    timeline,
    scopedTimeline: groupTimelineByScope(timeline),
    statePreview: {
      current: run?.state,
      patches: run?.statePatches ?? [],
    },
    privacyAudit,
    messageSplit: splitAgentUXMessages(activeViewModel.visibleMessages),
    findings: buildDiagnosticFindings(run, debugViewModel, privacyAudit),
  };
}

export function filterAgentUXDiagnosticEventRows(
  rows: readonly AgentUXDiagnosticEventRow[],
  filter: AgentUXDiagnosticEventFilter,
): AgentUXDiagnosticEventRow[] {
  return rows.filter((row) => {
    const typeMatches = !filter.type || filter.type === "all" || row.type === filter.type;
    const visibilityMatches = !filter.visibility ||
      filter.visibility === "all" ||
      (filter.visibility === "default"
        ? row.visibility === undefined
        : row.visibility === filter.visibility);
    return typeMatches && visibilityMatches;
  });
}

export function stringifyAgentUXDiagnosticBundle(bundle: AgentUXDiagnosticBundle): string {
  return `${stableStringify(bundle)}\n`;
}
```

Continue the same file with small private helpers: `looksLikeSSE`, `selectRun`, `summarizeRun`, `toEventRow`, `summarizePayload`, `auditReasoningPrivacy`, `isPrivateOnlyReasoning`, `buildDiagnosticFindings`, `splitAgentUXMessages`, `stableStringify`, and `sortValue`.

`buildDiagnosticFindings` must produce:

```ts
function buildDiagnosticFindings(
  run: AgentUXRunState | undefined,
  debugViewModel: AgentUXViewModel,
  audit: AgentUXReasoningPrivacyAudit,
): AgentUXDiagnosticFinding[] {
  if (!run) {
    return [];
  }

  const findings: AgentUXDiagnosticFinding[] = [];

  for (const gap of run.ordering.gaps) {
    findings.push({
      code: "sequence_gap",
      severity: "warning",
      message: `Missing event sequence ${gap.expectedSeq} before received sequence ${gap.receivedSeq}.`,
      runId: run.runId,
      seq: gap.receivedSeq,
      target: { kind: "run", id: run.runId },
    });
  }

  for (const dropped of run.ordering.droppedEvents) {
    findings.push({
      code: "duplicate_or_old_event",
      severity: "info",
      message: `Dropped duplicate or old ${dropped.type} event at seq ${dropped.seq}.`,
      runId: run.runId,
      seq: dropped.seq,
      target: { kind: "event", id: `${run.runId}:${dropped.seq}` },
    });
  }

  for (const late of run.ordering.lateEvents) {
    findings.push({
      code: "late_event_after_terminal",
      severity: "warning",
      message: `Ignored late ${late.type} event after run was already ${late.terminalStatus}.`,
      runId: run.runId,
      seq: late.seq,
      target: { kind: "event", id: `${run.runId}:${late.seq}` },
    });
  }

  for (const tool of Object.values(run.tools)) {
    if (tool.status === "awaiting_approval" && !tool.approvalCorrelationId) {
      findings.push({
        code: "tool_approval_missing_correlation",
        severity: "error",
        message: `Tool ${tool.toolCallId} is awaiting approval but has no correlationId for a client response.`,
        runId: run.runId,
        target: { kind: "tool", id: tool.toolCallId },
      });
    }

    if (["created", "args_streaming", "running"].includes(tool.status) && isTerminalRunStatus(run.status)) {
      findings.push({
        code: "tool_unfinished",
        severity: "warning",
        message: `Tool ${tool.toolCallId} stayed ${tool.status} after run reached ${run.status}.`,
        runId: run.runId,
        target: { kind: "tool", id: tool.toolCallId },
      });
    }
  }

  if (audit.leaked) {
    findings.push({
      code: "privacy_leak",
      severity: "error",
      message: "Private reasoning continuation data leaked into a render view model.",
      runId: run.runId,
      target: { kind: "run", id: run.runId },
    });
  }

  if (debugViewModel.errors.some((error) => error.raw !== undefined)) {
    findings.push({
      code: "raw_error_visible_in_debug_model",
      severity: "info",
      message: "Debug view model includes raw error payloads; keep this out of normal UI and durable user transcripts.",
      runId: run.runId,
      target: { kind: "run", id: run.runId },
    });
  }

  return findings;
}
```

Add:

```ts
function isTerminalRunStatus(status: AgentUXRunState["status"]): boolean {
  return status === "finished" || status === "error";
}
```

Do not import React, Vue, Svelte, Vite, or browser DOM types.

- [x] **Step 4: Add release/build wiring**

Modify `vitest.config.ts` by adding:

```ts
"@agent-ux/diagnostics": new URL("./packages/diagnostics/src/index.ts", import.meta.url)
  .pathname,
```

Modify `scripts/build-packages.mjs` by adding `"packages/diagnostics"` after `"packages/render-core"`.

Modify root `package.json` scripts by adding the diagnostics workspace to both `pack:dry-run` and `publish:dry-run`:

```txt
--workspace @agent-ux/diagnostics
```

Modify `tests/package-release.test.ts`:

```ts
"packages/diagnostics/package.json",
```

in `publishablePackageFiles`, and:

```ts
"@agent-ux/diagnostics",
```

in `internalPackageNames`.

- [x] **Step 5: Add package README**

Create `packages/diagnostics/README.md`:

```md
# @agent-ux/diagnostics

Framework-neutral diagnostics helpers for Agent UX event streams.

## Install

```sh
npm install @agent-ux/diagnostics
```

## Usage

```ts
import {
  inspectAgentUXEvents,
  parseAgentUXDiagnosticStream,
  stringifyAgentUXDiagnosticBundle,
} from "@agent-ux/diagnostics";

const events = parseAgentUXDiagnosticStream(jsonlOrSSEText);
const inspection = inspectAgentUXEvents(events, {
  runId: "run_1",
});

console.log(stringifyAgentUXDiagnosticBundle(inspection));
```

## Package Boundary

This package consumes canonical Agent UX events and SDK state only. It does not depend on React, Vue, Svelte, provider SDKs, or raw provider streams.
```

- [x] **Step 6: Verify Task 1**

Run:

```sh
npm test -- packages/diagnostics/tests/diagnostics.test.ts tests/package-release.test.ts
npm run typecheck
npm run build
```

Expected: all commands pass.

## Task 2: Migrate `agent-run-inspector` to SDK diagnostics

**Files:**
- Modify: `examples/agent-run-inspector/package.json`
- Modify: `examples/agent-run-inspector/src/inspector.ts`
- Modify: `examples/agent-run-inspector/src/App.tsx`
- Modify: `examples/agent-run-inspector/tests/agent-run-inspector.test.ts`

- [x] **Step 1: Add the example dependency**

Modify `examples/agent-run-inspector/package.json` dependencies:

```json
"@agent-ux/diagnostics": "file:../../packages/diagnostics"
```

- [x] **Step 2: Replace local inspector implementation with re-exports**

Replace `examples/agent-run-inspector/src/inspector.ts` with:

```ts
export {
  filterAgentUXDiagnosticEventRows as filterEventRows,
  inspectAgentUXEvents,
  parseAgentUXDiagnosticStream as parseInspectorEventStream,
  type AgentUXDiagnosticEventFilter as InspectorEventFilter,
  type AgentUXDiagnosticEventRow as InspectorEventRow,
  type AgentUXDiagnosticRunSummary as InspectorRunSummary,
  type AgentUXDiagnosticStatePreview as InspectorStatePreview,
  type AgentUXDiagnosticBundle as AgentRunInspection,
  type AgentUXReasoningPrivacyAudit as InspectorReasoningPrivacyAudit,
} from "@agent-ux/diagnostics";
```

- [x] **Step 3: Update UI rendering for typed findings**

In `examples/agent-run-inspector/src/App.tsx`, update the findings list:

```tsx
{inspection.findings.map((finding) => (
  <li key={`${finding.code}:${finding.seq ?? finding.target?.id ?? finding.message}`}>
    <strong>{finding.severity}</strong> {finding.code}: {finding.message}
  </li>
))}
```

Keep existing panels for summary, state preview, privacy audit, canonical events, and message split.

- [x] **Step 4: Update tests for real findings**

In `examples/agent-run-inspector/tests/agent-run-inspector.test.ts`, replace assertions that expect string findings with typed finding assertions:

```ts
expect(reasoningInspection.findings).not.toContainEqual(
  expect.objectContaining({ code: "privacy_leak" }),
);
expect(reasoningInspection.privacyAudit.leaked).toBe(false);
```

For tool approval fixture tests, add:

```ts
expect(toolInspection.findings).toContainEqual(
  expect.objectContaining({
    code: "tool_approval_missing_correlation",
    severity: "error",
    target: { kind: "tool", id: "tool_missing_corr" },
  }),
);
```

- [x] **Step 5: Verify Task 2**

Run:

```sh
npm test -- packages/diagnostics/tests/diagnostics.test.ts examples/agent-run-inspector/tests/agent-run-inspector.test.ts
```

Expected: all tests pass.

## Task 3: Add workbench inspection JSON endpoint

**Files:**
- Modify: `examples/openrouter-webui/package.json`
- Modify: `examples/openrouter-webui/server/index.ts`
- Modify: `examples/openrouter-webui/src/main.ts`
- Modify: `examples/openrouter-webui/index.html`
- Modify: `examples/openrouter-webui/tests/openrouter-webui.test.ts`

- [x] **Step 1: Add the example dependency**

Modify `examples/openrouter-webui/package.json` dependencies:

```json
"@agent-ux/diagnostics": "file:../../packages/diagnostics"
```

- [x] **Step 2: Add server endpoint tests first**

In `examples/openrouter-webui/tests/openrouter-webui.test.ts`, add a server-level test near existing API tests:

```ts
it("returns an inspection bundle for a completed fake run", async () => {
  const server = await startOpenRouterExampleServer();
  try {
    const runResponse = await fetch(`${server.url}api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "fake",
        prompt: "inspect this run",
        fakePreset: "text-only",
        speedMultiplier: 100,
      }),
    });
    expect(runResponse.ok).toBe(true);
    const run = await runResponse.json() as { runId: string };

    await waitForAsync(async () => {
      const response = await fetch(`${server.url}api/runs/${encodeURIComponent(run.runId)}/inspection`);
      if (!response.ok) return false;
      const inspection = await response.json() as { runSummary?: { status?: string } };
      return inspection.runSummary?.status === "finished";
    }, 5_000, "Timed out waiting for inspection endpoint.");

    const inspectionResponse = await fetch(`${server.url}api/runs/${encodeURIComponent(run.runId)}/inspection`);
    expect(inspectionResponse.ok).toBe(true);
    const inspection = await inspectionResponse.json() as {
      schemaVersion: string;
      runSummary: { runId: string; lastSeq: number };
      findings: Array<{ code: string; severity: string; message: string }>;
    };

    expect(inspection.schemaVersion).toBe("0.1");
    expect(inspection.runSummary.runId).toBe(run.runId);
    expect(inspection.runSummary.lastSeq).toBeGreaterThan(0);
    expect(Array.isArray(inspection.findings)).toBe(true);
  } finally {
    await server.close();
  }
});
```

Run:

```sh
npm test -- examples/openrouter-webui/tests/openrouter-webui.test.ts -t "inspection bundle"
```

Expected: FAIL with HTTP 404.

- [x] **Step 3: Implement `GET /api/runs/:runId/inspection`**

In `examples/openrouter-webui/server/index.ts`, import:

```ts
import { inspectAgentUXEvents } from "@agent-ux/diagnostics";
```

Add route handling before the existing `/api/runs/:runId/debug` route or next to it:

```ts
const inspectionMatch = /^\/api\/runs\/([^/]+)\/inspection$/.exec(url.pathname);
if (inspectionMatch) {
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end("Method Not Allowed");
    return true;
  }
  const runId = inspectionMatch[1] ?? "";
  const session = sessions.get(runId);
  if (!session) {
    sendJSON(res, 404, {
      error: {
        code: "run_not_found",
        message: `Run ${runId} was not found in the in-memory workbench session buffer.`,
      },
    });
    return true;
  }
  sendJSON(res, 200, inspectAgentUXEvents(session.events, {
    runId,
    policy: {
      reasoning: { show: "thinking" },
      tool: { showArgs: "debug", showResult: "full" },
      error: { showDeveloperMessage: true, showRawError: false },
      visibility: { show: "debug" },
    },
  }));
  return true;
}
```

- [x] **Step 4: Add a debug tab for the inspection bundle**

In `examples/openrouter-webui/index.html`, add a tab button:

```html
<button type="button" data-debug-tab="inspection" aria-pressed="false">Inspection</button>
```

Add a panel:

```html
<section id="inspection-panel" class="debug-pane" data-panel="inspection" hidden>
  <div class="event-controls">
    <button id="inspection-refresh-btn" type="button" class="event-ctrl-btn">Refresh</button>
  </div>
  <pre id="inspection-log"></pre>
</section>
```

In `examples/openrouter-webui/src/main.ts`, add nodes:

```ts
const inspectionLog = byId<HTMLElement>("inspection-log");
const inspectionRefreshBtn = byId<HTMLButtonElement>("inspection-refresh-btn");
```

Add listener:

```ts
inspectionRefreshBtn.addEventListener("click", () => {
  void refreshInspectionBundle();
});
```

Add function:

```ts
async function refreshInspectionBundle(): Promise<void> {
  if (!currentRunId) {
    inspectionLog.textContent = stableJSONStringify({
      error: "No active run.",
    });
    return;
  }

  const response = await fetch(`/api/runs/${encodeURIComponent(currentRunId)}/inspection`);
  if (!response.ok) {
    inspectionLog.textContent = stableJSONStringify({
      error: `Inspection endpoint returned HTTP ${response.status}.`,
    });
    return;
  }
  inspectionLog.textContent = stableJSONStringify(await response.json());
}
```

Call `void refreshInspectionBundle()` after a run reaches terminal state, in the same area where debug traces are fetched.

- [x] **Step 5: Verify Task 3**

Run:

```sh
npm test -- examples/openrouter-webui/tests/openrouter-webui.test.ts -t "inspection bundle"
npm test -- examples/openrouter-webui/tests/openrouter-webui.test.ts
```

Expected: server-level inspection test passes. If browser E2E tests still time out, capture exact failing test names and do not hide the failure.

## Task 4: Documentation and release polish

**Files:**
- Modify: `README.md`
- Modify: `docs/08_PACKAGE_STRUCTURE.md`
- Modify: `docs/10_NPM_RELEASE.md`
- Modify: `docs/07_IMPLEMENTATION_PLAN.md`

- [x] **Step 1: Document the diagnostics package in root README**

Add `@agent-ux/diagnostics` to the package list:

```md
- `@agent-ux/diagnostics`: creates AI-readable replay inspection bundles from canonical events, runtime state, render-core view models, ordering metadata, and privacy findings.
```

Add a short usage snippet near offline replay:

```ts
import { inspectAgentUXEvents, parseAgentUXDiagnosticStream } from "@agent-ux/diagnostics";

const events = parseAgentUXDiagnosticStream(jsonlOrSSEText);
const inspection = inspectAgentUXEvents(events, { runId: "run_1" });

console.log(inspection.findings);
```

- [x] **Step 2: Update package structure docs**

In `docs/08_PACKAGE_STRUCTURE.md`, add:

```md
### `@agent-ux/diagnostics`

负责：

- JSONL/SSE replay inspection.
- Runtime summary and ordering findings.
- Debug render policy projection.
- Reasoning privacy audit.
- AI-readable inspection bundle serialization.

依赖：

- `@agent-ux/protocol`
- `@agent-ux/runtime`
- `@agent-ux/render-core`
- `@agent-ux/transport-sse`

不能依赖：

- React/Vue/Svelte.
- provider SDK.
- browser DOM.
```

- [x] **Step 3: Update release docs**

In `docs/10_NPM_RELEASE.md`, update any hardcoded package count from eleven to twelve. Add `@agent-ux/diagnostics` wherever publishable packages are listed.

- [x] **Step 4: Update implementation plan history**

In `docs/07_IMPLEMENTATION_PLAN.md`, add a new current task after D1:

```md
### D1.5. Diagnostics Bundle

读取：`docs/03_CLIENT_RUNTIME.md` + `docs/05_RENDERING_UX_POLICY.md` + existing `examples/agent-run-inspector/src/inspector.ts`

任务：

- Promote the inspector's replay inspection logic into `@agent-ux/diagnostics`.
- Keep the package framework-neutral.
- Return typed findings instead of hardcoded strings.
- Migrate examples to consume the SDK diagnostics API.

验收：

- `inspectAgentUXEvents()` returns state, viewModel, debugViewModel, event rows, run summary, scoped timeline, state preview, privacy audit, message split, and typed findings.
- Core diagnostics package has no React/Vue/Svelte/provider dependency.
- Agent-run-inspector and OpenRouter workbench reuse diagnostics instead of duplicating inspection logic.
```

- [x] **Step 5: Verify Task 4**

Run:

```sh
npm test -- tests/package-release.test.ts
npm run typecheck
```

Expected: all commands pass.

## Final Integration

- [x] Run the focused suite:

```sh
npm test -- packages/diagnostics/tests/diagnostics.test.ts examples/agent-run-inspector/tests/agent-run-inspector.test.ts packages/runtime/tests/runtime.test.ts packages/render-core/tests/render-core.test.ts packages/transport-sse/tests/sse.test.ts
```

- [x] Run release/package checks:

```sh
npm run build
npm run typecheck
npm test -- tests/package-release.test.ts tests/smoke.test.ts
```

- [x] Run full tests:

```sh
npm test
```

If `examples/openrouter-webui/tests/openrouter-webui.test.ts` browser E2E cases time out, report them separately from diagnostics regressions. Do not claim the full suite passes unless it actually passes.

Result: `npm test` was run after the diagnostics integration and review follow-up. It failed only on the four existing `examples/openrouter-webui/tests/openrouter-webui.test.ts` browser E2E timeout cases; 281 tests passed.

## Acceptance Criteria

- `@agent-ux/diagnostics` is publishable and framework-neutral.
- `inspectAgentUXEvents()` is available from SDK code, not only from an example.
- `findings[]` is typed and actionable for AI agents.
- `agent-run-inspector` imports diagnostics rather than owning duplicate inspection rules.
- `openrouter-webui` exposes `GET /api/runs/:runId/inspection`.
- OpenRouter and LM Studio runs capture workbench sidecar `provider.raw`, `adapter.normalized`, and `canonical.event` traces.
- JSONL/SSE text can become one inspection bundle without browser DOM scraping.
- No core package depends on React, Vue, Svelte, provider SDKs, or raw provider stream forwarding.
