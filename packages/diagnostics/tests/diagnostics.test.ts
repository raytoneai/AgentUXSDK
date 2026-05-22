import { readFileSync } from "node:fs";

import {
  agentUXEventBuilders,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";
import { encodeSSEEvent } from "@agent-ux/transport-sse";
import { describe, expect, it } from "vitest";

import {
  filterAgentUXDiagnosticEventRows,
  inspectAgentUXEvents,
  parseAgentUXDiagnosticStream,
  stringifyAgentUXDiagnosticBundle,
} from "../src/index.js";

describe("@agent-ux/diagnostics", () => {
  it("parses a JSONL fixture and returns a stable inspection bundle", () => {
    const input = readFileSync("fixtures/events/scenarios/reasoning-kinds.events.jsonl", "utf8");
    const events = parseAgentUXDiagnosticStream(input);
    const bundle = inspectAgentUXEvents(events);

    expect(events).toHaveLength(8);
    expect(bundle.schemaVersion).toBe("0.1");
    expect(bundle.runSummary).toMatchObject({
      runId: "scenario_reasoning_kinds",
      status: "running",
      lastSeq: 8,
      reasoningCount: 4,
    });
    expect(bundle.eventRows[0]).toMatchObject({
      id: "evt_reasoning_kinds_1",
      runId: "scenario_reasoning_kinds",
      seq: 1,
      type: "run.started",
    });
    expect(bundle.privacyAudit.privateContinuationCount).toBe(1);
    expect(bundle.privacyAudit.leaked).toBe(false);
    expect(bundle.messageSplit.historical.length + (bundle.messageSplit.active ? 1 : 0)).toBe(
      bundle.viewModel.visibleMessages.length,
    );

    const serialized = stringifyAgentUXDiagnosticBundle(bundle);
    expect(serialized).toContain("\"schemaVersion\":\"0.1\"");
    expect(serialized.indexOf("\"debugViewModel\"")).toBeLessThan(serialized.indexOf("\"eventRows\""));
  });

  it("parses SSE text and filters event rows by visibility", () => {
    const events = [
      agentUXEventBuilders.runStarted(meta(1), { title: "SSE run" }),
      agentUXEventBuilders.reasoningPrivate(
        meta(2, { visibility: "hidden" }),
        { reasoningId: "secret", kind: "encrypted", value: "ciphertext" },
      ),
    ];

    const parsed = parseAgentUXDiagnosticStream(events.map(encodeSSEEvent).join(""));
    const bundle = inspectAgentUXEvents(parsed);

    expect(parsed.map((event) => event.seq)).toEqual([1, 2]);
    expect(filterAgentUXDiagnosticEventRows(bundle.eventRows, { visibility: "hidden" })).toEqual([
      expect.objectContaining({ seq: 2, visibility: "hidden" }),
    ]);
    expect(filterAgentUXDiagnosticEventRows(bundle.eventRows, { visibility: "default" })).toEqual([
      expect.objectContaining({ seq: 1, visibility: undefined }),
    ]);
  });

  it("reports ordering, tool, privacy, and debug raw error findings", () => {
    const events: AgentUXEvent[] = [
      agentUXEventBuilders.runStarted(meta(1), { title: "Findings" }),
      agentUXEventBuilders.toolCallStarted(meta(3), {
        toolCallId: "tool_1",
        name: "dangerous_tool",
      }),
      agentUXEventBuilders.toolCallAwaitingApproval(meta(4), {
        toolCallId: "tool_1",
        prompt: "Approve?",
      }),
      agentUXEventBuilders.toolCallStarted(meta(5), {
        toolCallId: "tool_2",
        name: "unfinished_tool",
      }),
      agentUXEventBuilders.runError(meta(6), {
        code: "boom",
        category: "unknown",
        retryable: false,
        userMessage: "Something failed.",
        raw: { stack: "raw stack" },
      }),
      agentUXEventBuilders.textStarted(meta(7), {
        textId: "late_text",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.runStarted(meta(6), { title: "Duplicate" }),
    ];

    const bundle = inspectAgentUXEvents(events);

    expect(bundle.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "sequence_gap", severity: "warning" }),
        expect.objectContaining({ code: "duplicate_or_old_event", severity: "info" }),
        expect.objectContaining({ code: "late_event_after_terminal", severity: "warning" }),
        expect.objectContaining({
          code: "tool_approval_missing_correlation",
          severity: "error",
          target: { kind: "tool", id: "tool_1" },
        }),
        expect.objectContaining({ code: "tool_unfinished", severity: "warning" }),
        expect.objectContaining({ code: "raw_error_visible_in_debug_model", severity: "info" }),
      ]),
    );
  });

  it("keeps event-level approval findings after later tool state changes", () => {
    const events: AgentUXEvent[] = [
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.toolCallStarted(meta(2), {
        toolCallId: "tool_missing_corr",
        name: "shell.exec",
      }),
      agentUXEventBuilders.toolCallAwaitingApproval(meta(3), {
        toolCallId: "tool_missing_corr",
        prompt: "Approve?",
      }),
      agentUXEventBuilders.toolCallRunning(meta(4), {
        toolCallId: "tool_missing_corr",
      }),
      agentUXEventBuilders.toolCallFinished(meta(5), {
        toolCallId: "tool_missing_corr",
        status: "success",
      }),
    ];

    const bundle = inspectAgentUXEvents(events);

    expect(bundle.findings).toContainEqual(
      expect.objectContaining({
        code: "tool_approval_missing_correlation",
        severity: "error",
        seq: 3,
        target: { kind: "tool", id: "tool_missing_corr" },
      }),
    );
  });

  it("reports awaiting approval as unfinished when a run ends", () => {
    const events: AgentUXEvent[] = [
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.toolCallStarted(meta(2), {
        toolCallId: "tool_waiting",
        name: "shell.exec",
      }),
      agentUXEventBuilders.toolCallAwaitingApproval(meta(3), {
        toolCallId: "tool_waiting",
        prompt: "Approve?",
        metadata: { correlationId: "corr_tool_waiting" },
      }),
      agentUXEventBuilders.runFinished(meta(4), {}),
    ];

    const bundle = inspectAgentUXEvents(events);

    expect(bundle.findings).toContainEqual(
      expect.objectContaining({
        code: "tool_unfinished",
        severity: "warning",
        target: { kind: "tool", id: "tool_waiting" },
      }),
    );
    expect(bundle.findings).not.toContainEqual(
      expect.objectContaining({
        code: "tool_approval_missing_correlation",
        target: { kind: "tool", id: "tool_waiting" },
      }),
    );
  });

  it("splits the latest streaming message as active without dropping later historical messages", () => {
    const events: AgentUXEvent[] = [
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_streaming_older" }), {
        textId: "txt_streaming_older",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_streaming_older" }), {
        textId: "txt_streaming_older",
        delta: "Older",
      }),
      agentUXEventBuilders.textStarted(meta(4, { messageId: "msg_done_later" }), {
        textId: "txt_done_later",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(5, { messageId: "msg_done_later" }), {
        textId: "txt_done_later",
        delta: "Done later",
      }),
      agentUXEventBuilders.textFinished(meta(6, { messageId: "msg_done_later" }), {
        textId: "txt_done_later",
      }),
      agentUXEventBuilders.textStarted(meta(7, { messageId: "msg_streaming_latest" }), {
        textId: "txt_streaming_latest",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(8, { messageId: "msg_streaming_latest" }), {
        textId: "txt_streaming_latest",
        delta: "Latest",
      }),
    ];

    const bundle = inspectAgentUXEvents(events);

    expect(bundle.messageSplit.active?.id).toBe("msg_streaming_latest");
    expect(bundle.messageSplit.historical.map((message) => message.id)).toEqual([
      "msg_streaming_older",
      "msg_done_later",
    ]);
  });

  it("reports ordering findings for non-selected runs in a multi-run stream", () => {
    const events: AgentUXEvent[] = [
      agentUXEventBuilders.runStarted(metaForRun("run_with_gap", 1), {}),
      agentUXEventBuilders.textStarted(metaForRun("run_with_gap", 3, { messageId: "msg_gap" }), {
        textId: "txt_gap",
        role: "assistant",
      }),
      agentUXEventBuilders.runError(metaForRun("run_with_raw_error", 1), {
        code: "raw_error",
        category: "unknown",
        retryable: false,
        userMessage: "Raw error.",
        raw: { stack: "raw stack" },
      }),
      agentUXEventBuilders.reasoningPrivate(metaForRun("run_with_private", 1), {
        reasoningId: "rsn_private",
        kind: "encrypted",
        value: "leaky-private-token",
      }),
      agentUXEventBuilders.reasoningSummary(metaForRun("run_with_private", 2), {
        reasoningId: "rsn_public",
        summary: "leaky-private-token",
        kind: "summary",
      }),
      agentUXEventBuilders.runStarted(metaForRun("run_selected", 1), {}),
    ];

    const bundle = inspectAgentUXEvents(events, {
      runId: "run_selected",
    });

    expect(bundle.runSummary.runId).toBe("run_selected");
    expect(bundle.findings).toContainEqual(
      expect.objectContaining({
        code: "sequence_gap",
        runId: "run_with_gap",
        seq: 3,
      }),
    );
    expect(bundle.findings).toContainEqual(
      expect.objectContaining({
        code: "raw_error_visible_in_debug_model",
        runId: "run_with_raw_error",
      }),
    );
    expect(bundle.findings).toContainEqual(
      expect.objectContaining({
        code: "privacy_leak",
        runId: "run_with_private",
      }),
    );
  });
});

function meta(
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta {
  return metaForRun("diagnostics_test_run", seq, overrides);
}

function metaForRun(
  runId: string,
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta {
  return {
    id: `evt_${seq}`,
    runId,
    seq,
    ts: 1_760_000_000_000 + seq,
    ...overrides,
  };
}
