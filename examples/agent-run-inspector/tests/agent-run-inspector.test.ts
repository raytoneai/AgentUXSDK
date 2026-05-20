import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { agentUXEventBuilders, type AgentUXEventBuilderMeta } from "@agent-ux/protocol";
import { describe, expect, it } from "vitest";

import {
  filterEventRows,
  inspectAgentUXEvents,
  parseInspectorEventStream,
} from "../src/inspector";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_inspector_${seq}`,
  runId: "run_inspector",
  seq,
  ts: 1760000120000 + seq,
  ...overrides,
});

describe("agent-run-inspector example", () => {
  it("replays required fixtures into runtime state, render-core timeline, and scoped steps", () => {
    const reasoningEvents = parseFixture("fixtures/events/reasoning-policy.events.jsonl");
    const reasoningInspection = inspectAgentUXEvents(reasoningEvents, {
      runId: "run_reasoning_policy",
    });

    expect(reasoningInspection.runSummary).toMatchObject({
      runId: "run_reasoning_policy",
      status: "running",
      lastSeq: 7,
      reasoningCount: 3,
    });
    expect(reasoningInspection.timeline.map((item) => `${item.kind}:${item.id}`)).toContain(
      "reasoning:rsn_safe",
    );
    expect(reasoningInspection.privacyAudit.privateContinuationCount).toBe(1);
    expect(reasoningInspection.privacyAudit.leaked).toBe(false);
    expect(reasoningInspection.privacyAudit.leakedPrivateValues).toEqual([]);

    const pauseEvents = parseFixture("fixtures/events/pause-assessment.events.jsonl");
    const pauseInspection = inspectAgentUXEvents(pauseEvents, { runId: "run_pause" });

    expect(pauseInspection.viewModel).toMatchObject({
      status: "awaiting_input",
      awaitingInput: {
        reason: "verification_failed",
        resume: { allowed: true, prompt: "Retry after fixing the build?" },
      },
      assessment: {
        outcome: "needs_user_decision",
        summary: "Verification failed.",
      },
    });
    expect(pauseInspection.runSummary.heartbeatContext).toMatchObject({
      tokenEstimate: 2048,
      contextWindow: 8192,
      lastCompactionRemovedTurns: 12,
    });
    expect(pauseInspection.scopedTimeline).toEqual([
      expect.objectContaining({
        item: expect.objectContaining({ kind: "step", id: "step_loop_1" }),
        children: [
          expect.objectContaining({
            item: expect.objectContaining({ kind: "step", id: "step_verify_1" }),
          }),
        ],
      }),
    ]);

    const researchEvents = parseFixture("fixtures/events/research-workflow-console.events.jsonl");
    const researchInspection = inspectAgentUXEvents(researchEvents, {
      runId: "run_research_console",
      policy: { tool: { showArgs: "debug", showResult: "full" } },
    });

    expect(researchInspection.viewModel.status).toBe("awaiting_input");
    expect(researchInspection.viewModel.timeline).toContainEqual(
      expect.objectContaining({
        kind: "tool",
        id: "tool_write_draft",
        status: "awaiting_approval",
        approval: expect.objectContaining({
          correlationId: "corr_research_write_draft",
        }),
      }),
    );
    expect(researchInspection.scopedTimeline).toContainEqual(
      expect.objectContaining({
        item: expect.objectContaining({ kind: "step", id: "step_loop_1" }),
        children: [
          expect.objectContaining({
            item: expect.objectContaining({ kind: "step", id: "step_verify_1" }),
          }),
        ],
      }),
    );
  });

  it("previews state snapshots and patches from fixture replay", () => {
    const events = parseFixture("fixtures/events/runtime-mixed.events.jsonl");
    const inspection = inspectAgentUXEvents(events, { runId: "run_runtime" });

    expect(inspection.runSummary.status).toBe("finished");
    expect(inspection.statePreview.current).toMatchObject({
      phase: "patched",
      count: 2,
      items: ["a", "b"],
      nested: { extra: "yes" },
    });
    expect(inspection.statePreview.patches).toEqual([
      expect.objectContaining({ format: "merge-patch" }),
      expect.objectContaining({ format: "json-patch" }),
    ]);
  });

  it("audits private-only reasoning ids against ordinary view models", () => {
    const events = [
      agentUXEventBuilders.runStarted(meta(1), { title: "Private reasoning" }),
      agentUXEventBuilders.reasoningPrivate(meta(2, { visibility: "hidden" }), {
        reasoningId: "rsn_private_only",
        kind: "encrypted",
        value: "opaque-value-must-not-leak",
        provider: "test",
      }),
    ];
    const inspection = inspectAgentUXEvents(events);
    const viewModelJson = JSON.stringify(inspection.viewModel);

    expect(inspection.privacyAudit).toMatchObject({
      privateContinuationCount: 1,
      privateOnlyReasoningIds: ["rsn_private_only"],
      leakedPrivateOnlyIds: [],
      leakedPrivateValues: [],
      leaked: false,
    });
    expect(viewModelJson).not.toContain("rsn_private_only");
    expect(viewModelJson).not.toContain("opaque-value-must-not-leak");
  });

  it("filters canonical event rows by type and visibility and splits active messages", () => {
    const events = [
      agentUXEventBuilders.runStarted(meta(1), { title: "Split" }),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_done" }), {
        textId: "txt_done",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_done" }), {
        textId: "txt_done",
        delta: "Historical",
      }),
      agentUXEventBuilders.textFinished(meta(4, { messageId: "msg_done" }), {
        textId: "txt_done",
      }),
      agentUXEventBuilders.textStarted(meta(5, { messageId: "msg_active" }), {
        textId: "txt_active",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(6, { messageId: "msg_active", visibility: "developer" }), {
        textId: "txt_active",
        delta: "Active",
      }),
    ];
    const inspection = inspectAgentUXEvents(events, {
      policy: { visibility: { show: "developer" } },
    });

    expect(inspection.messageSplit.historical.map((message) => message.id)).toEqual(["msg_done"]);
    expect(inspection.messageSplit.active?.id).toBe("msg_active");
    expect(filterEventRows(inspection.eventRows, { type: "text.delta" }).map((row) => row.seq))
      .toEqual([3, 6]);
    expect(filterEventRows(inspection.eventRows, { visibility: "developer" }).map((row) => row.seq))
      .toEqual([6]);
  });

  it("keeps the example outside core packages and ready to run as a private Vite app", () => {
    const packageJson = JSON.parse(
      readFileSync(resolve(repoRoot, "examples/agent-run-inspector/package.json"), "utf8"),
    ) as { private?: boolean; dependencies?: Record<string, string> };
    const appSource = readFileSync(
      resolve(repoRoot, "examples/agent-run-inspector/src/App.tsx"),
      "utf8",
    );

    expect(packageJson.private).toBe(true);
    expect(packageJson.dependencies).toMatchObject({
      "@agent-ux/protocol": "file:../../packages/protocol",
      "@agent-ux/react": "file:../../packages/react",
      "@agent-ux/render-core": "file:../../packages/render-core",
      "@agent-ux/runtime": "file:../../packages/runtime",
      "@agent-ux/transport-sse": "file:../../packages/transport-sse",
    });
    expect(appSource).toContain("reasoning-policy.events.jsonl?raw");
    expect(appSource).toContain("research-workflow-console.events.jsonl?raw");
    expect(appSource).toContain("pause-assessment.events.jsonl?raw");
    expect(appSource).toContain("useAgentUXMessageSplit");
    expect(appSource).toContain("groupTimelineByScope");
    expect(appSource).toContain("AgentTimelineView");
    expect(appSource).not.toContain("ACTIVITY_");
  });
});

function parseFixture(path: string) {
  return parseInspectorEventStream(readFileSync(resolve(repoRoot, path), "utf8"));
}
