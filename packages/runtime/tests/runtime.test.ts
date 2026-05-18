import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  agentUXEventBuilders,
  parseAgentUXEvent,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";

import {
  createAgentUXRuntime,
  createAgentUXSmoother,
  parseAgentUXEventJSONL,
  replayAgentUXEvents,
} from "../src/index";

const basicTextFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/basic-text.events.jsonl", import.meta.url),
);

const mixedFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/runtime-mixed.events.jsonl", import.meta.url),
);

const meta = (seq: number, overrides: Partial<AgentUXEventBuilderMeta> = {}): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_inline",
  seq,
  ts: 1760000020000 + seq,
  ...overrides,
});

function readJSONLFixture(path: string): AgentUXEvent[] {
  return parseAgentUXEventJSONL(readFileSync(path, "utf8"));
}

describe("Agent UX runtime replay", () => {
  it("replays the basic text fixture into deterministic final state", () => {
    const events = readJSONLFixture(basicTextFixturePath);

    const state1 = replayAgentUXEvents(events);
    const state2 = replayAgentUXEvents(events);

    expect(state1).toEqual(state2);
    expect(state1.activeRunId).toBe("run_basic");
    expect(state1.runs.run_basic?.status).toBe("finished");
    expect(state1.runs.run_basic?.lastSeq).toBe(6);
    expect(state1.runs.run_basic?.messages.msg_1?.text).toBe("Hello world");
    expect(state1.runs.run_basic?.messages.msg_1?.visibleText).toBe("Hello world");
  });

  it("updates reasoning, tool, artifact, state, and run finished state from a fixture", () => {
    const state = replayAgentUXEvents(readJSONLFixture(mixedFixturePath));
    const run = state.runs.run_runtime;

    expect(run?.status).toBe("finished");
    expect(run?.title).toBe("Runtime");
    expect(run?.lastSeq).toBe(20);
    expect(run?.reasoning.rsn_1).toMatchObject({
      status: "done",
      summary: "Need a small tool call.",
      collapsed: true,
    });
    expect(run?.tools.tool_1).toMatchObject({
      status: "success",
      argsText: "{\"query\":\"agent ux\"}",
      args: { query: "agent ux" },
      resultPreview: "1 result",
    });
    expect(run?.messages.msg_1?.text).toBe("Hello runtime");
    expect(run?.artifacts.art_1).toMatchObject({
      status: "success",
      content: "const value = 1;",
      uri: "memory://art_1",
    });
    expect(run?.state).toEqual({
      phase: "patched",
      count: 2,
      items: ["a", "b"],
      nested: { extra: "yes" },
    });
    expect(run?.statePatches).toHaveLength(2);
    expect(run?.usage).toEqual({ inputTokens: 1, outputTokens: 2, totalTokens: 3 });
  });
});

describe("Agent UX runtime ordering", () => {
  it("ignores duplicate seq events", () => {
    const first = agentUXEventBuilders.runStarted(meta(1), { title: "Original" });
    const duplicate = agentUXEventBuilders.runStarted(
      meta(1, { id: "evt_duplicate" }),
      { title: "Duplicate" },
    );

    const state = replayAgentUXEvents([first, duplicate]);

    expect(state.runs.run_inline?.title).toBe("Original");
    expect(state.runs.run_inline?.lastSeq).toBe(1);
    expect(state.runs.run_inline?.ordering.droppedEvents).toEqual([
      { seq: 1, type: "run.started", reason: "duplicate_or_old" },
    ]);
  });

  it("records missing seq gaps while applying the received event", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(3, { messageId: "msg_gap" }), {
        textId: "txt_gap",
        role: "assistant",
      }),
    ]);

    expect(state.runs.run_inline?.lastSeq).toBe(3);
    expect(state.runs.run_inline?.ordering.gaps).toEqual([
      { expectedSeq: 2, receivedSeq: 3 },
    ]);
    expect(state.runs.run_inline?.messages.msg_gap?.status).toBe("streaming");
  });

  it("records late events after terminal run state without mutating output state", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.runFinished(meta(2), {}),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_late" }), {
        textId: "txt_late",
        delta: "late",
      }),
    ]);

    const run = state.runs.run_inline;
    expect(run?.status).toBe("finished");
    expect(run?.lastSeq).toBe(3);
    expect(run?.messages.msg_late).toBeUndefined();
    expect(run?.ordering.lateEvents).toEqual([
      { seq: 3, type: "text.delta", terminalStatus: "finished" },
    ]);
  });
});

describe("Agent UX runtime reducer behavior", () => {
  it("tracks attached, suggested, and detached capabilities deterministically", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.capabilityAttached(meta(2), {
        capabilityId: "cap_mcp_filesystem",
        kind: "bundle",
        source: { kind: "mcp", vendor: "mcp", name: "filesystem" },
        title: "Filesystem",
        items: [{ kind: "tool", name: "read_text_file", title: "Read text file" }],
      }),
      agentUXEventBuilders.capabilitySuggested(meta(3), {
        capabilityId: "cap_mcp_github",
        kind: "bundle",
        source: { kind: "mcp", vendor: "mcp", name: "github" },
        title: "GitHub",
        reason: "The current task references a GitHub repository.",
      }),
      agentUXEventBuilders.capabilityDetached(meta(4), {
        capabilityId: "cap_mcp_filesystem",
        reason: "unavailable",
        message: "Filesystem server disconnected.",
      }),
    ]);

    expect(state.runs.run_inline?.capabilities).toMatchObject({
      cap_mcp_filesystem: {
        capabilityId: "cap_mcp_filesystem",
        title: "Filesystem",
        status: "detached",
        detachedReason: "unavailable",
        detachedMessage: "Filesystem server disconnected.",
        items: [{ kind: "tool", name: "read_text_file", title: "Read text file" }],
      },
      cap_mcp_github: {
        capabilityId: "cap_mcp_github",
        title: "GitHub",
        status: "suggested",
        suggestedReason: "The current task references a GitHub repository.",
      },
    });
    expect(state.runs.run_inline?.lastSeq).toBe(4);
  });

  it("updates step state and heartbeat connection state", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.stepStarted(meta(2), {
        stepId: "step_1",
        label: "Planning",
        kind: "planning",
      }),
      agentUXEventBuilders.stepFinished(meta(3), {
        stepId: "step_1",
        status: "success",
        summary: "Plan ready",
      }),
      agentUXEventBuilders.heartbeat(meta(4), {
        serverTime: 1760000020100,
      }),
    ]);

    expect(state.runs.run_inline?.steps.step_1).toMatchObject({
      stepId: "step_1",
      label: "Planning",
      kind: "planning",
      status: "success",
      summary: "Plan ready",
      finishedAt: 1760000020003,
    });
    expect(state.runs.run_inline?.lastSeq).toBe(4);
    expect(state.connection).toEqual({
      status: "active",
      lastEventAt: 1760000020004,
      lastHeartbeatAt: 1760000020100,
    });
  });

  it("applies merge and JSON state patches while recording custom patches", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.stateSnapshot(meta(2), {
        state: {
          count: 1,
          items: ["a"],
          nested: { keep: true },
        },
      }),
      agentUXEventBuilders.statePatch(meta(3), {
        format: "merge-patch",
        patch: {
          count: 2,
          nested: { extra: "yes" },
        },
      }),
      agentUXEventBuilders.statePatch(meta(4), {
        format: "json-patch",
        patch: [
          { op: "add", path: "/items/1", value: "b" },
          { op: "replace", path: "/nested/keep", value: false },
          { op: "remove", path: "/count" },
          { op: "copy", from: "/items/0", path: "/firstItem" },
          { op: "test", path: "/firstItem", value: "a" },
        ],
      }),
      agentUXEventBuilders.statePatch(meta(5), {
        format: "custom",
        patch: { ignoredByRuntime: true },
      }),
    ]);

    expect(state.runs.run_inline?.state).toEqual({
      firstItem: "a",
      items: ["a", "b"],
      nested: { keep: false, extra: "yes" },
    });
    expect(state.runs.run_inline?.statePatches.map((patch) => patch.format)).toEqual([
      "merge-patch",
      "json-patch",
      "custom",
    ]);
  });

  it("updates run error state", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.runError(meta(2), {
        code: "MODEL_ERROR",
        category: "model",
        retryable: true,
        userMessage: "Model failed",
        developerMessage: "Provider timeout",
      }),
    ]);

    const run = state.runs.run_inline;
    expect(run?.status).toBe("error");
    expect(run?.errors).toEqual([
      {
        code: "MODEL_ERROR",
        category: "model",
        retryable: true,
        userMessage: "Model failed",
        developerMessage: "Provider timeout",
        source: "run",
        createdAt: 1760000020002,
      },
    ]);
  });

  it("uses reducerPolicy for reducer-owned reasoning collapse behavior", () => {
    const state = replayAgentUXEvents(
      [
        agentUXEventBuilders.runStarted(meta(1), {}),
        agentUXEventBuilders.reasoningStatus(meta(2), {
          reasoningId: "rsn_policy",
          status: "thinking",
        }),
        agentUXEventBuilders.reasoningFinished(meta(3), {
          reasoningId: "rsn_policy",
        }),
      ],
      {
        reducerPolicy: { collapseReasoningAfterFinish: false },
      },
    );

    expect(state.runs.run_inline?.reasoning.rsn_policy?.collapsed).toBe(false);
  });

  it("preserves reasoning summary kind for render policy decisions", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_raw",
        status: "thinking",
      }),
      agentUXEventBuilders.reasoningSummary(meta(3), {
        reasoningId: "rsn_raw",
        summary: "private raw trace",
        kind: "raw",
      }),
      agentUXEventBuilders.reasoningFinished(meta(4), {
        reasoningId: "rsn_raw",
      }),
    ]);

    expect(state.runs.run_inline?.reasoning.rsn_raw).toMatchObject({
      status: "done",
      summary: "private raw trace",
      summaryKind: "raw",
    });
  });

  it("accumulates reasoning deltas and stores private continuation separately", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_debug",
        status: "thinking",
      }),
      agentUXEventBuilders.reasoningDelta(meta(3), {
        reasoningId: "rsn_debug",
        kind: "debug_raw",
        delta: "local ",
        providerRaw: true,
      }),
      agentUXEventBuilders.reasoningDelta(meta(4), {
        reasoningId: "rsn_debug",
        kind: "debug_raw",
        delta: "thinking",
        providerRaw: true,
      }),
      agentUXEventBuilders.reasoningPrivate(meta(5), {
        reasoningId: "rsn_debug",
        kind: "encrypted",
        value: "opaque-continuation",
        provider: "lmstudio",
      }),
    ]);

    expect(state.runs.run_inline?.reasoning.rsn_debug).toMatchObject({
      summary: "local thinking",
      summaryKind: "debug_raw",
      providerRaw: true,
      privateContinuations: [
        {
          kind: "encrypted",
          value: "opaque-continuation",
          provider: "lmstudio",
          createdAt: 1760000020005,
        },
      ],
    });
  });

  it("applies text deltas to the correct text item and message", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_a" }), {
        textId: "txt_a",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textStarted(meta(3, { messageId: "msg_b" }), {
        textId: "txt_b",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(4, { messageId: "msg_b" }), {
        textId: "txt_b",
        delta: "B",
      }),
      agentUXEventBuilders.textDelta(meta(5, { messageId: "msg_a" }), {
        textId: "txt_a",
        delta: "A",
      }),
    ]);

    const run = state.runs.run_inline;
    expect(run?.texts.txt_a?.text).toBe("A");
    expect(run?.texts.txt_b?.text).toBe("B");
    expect(run?.messages.msg_a?.text).toBe("A");
    expect(run?.messages.msg_b?.text).toBe("B");
  });
});

describe("Agent UX runtime store and smoother", () => {
  it("notifies subscribers for applied events and reset", () => {
    const runtime = createAgentUXRuntime();
    const seen: string[] = [];
    const unsubscribe = runtime.subscribe((state) => {
      seen.push(state.runs.run_inline?.status ?? "none");
    });

    runtime.dispatch(agentUXEventBuilders.runStarted(meta(1), {}));
    runtime.dispatch(agentUXEventBuilders.runFinished(meta(2), {}));
    unsubscribe();
    runtime.reset();

    expect(seen).toEqual(["running", "finished"]);
    expect(runtime.getState()).toEqual({ runs: {} });
  });

  it("keeps full text immediate and advances visible text by smoother ticks", () => {
    const runtime = createAgentUXRuntime({
      smoother: createAgentUXSmoother({
        mode: "char",
        tickMs: 10,
        maxChunkChars: 2,
      }),
    });

    runtime.dispatchMany([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_smooth" }), {
        textId: "txt_smooth",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_smooth" }), {
        textId: "txt_smooth",
        delta: "abcd",
      }),
    ]);

    expect(runtime.getState().runs.run_inline?.messages.msg_smooth?.text).toBe("abcd");
    expect(runtime.getState().runs.run_inline?.messages.msg_smooth?.visibleText).toBe("");

    expect(runtime.tick(0)).toEqual([{ textId: "txt_smooth", delta: "ab" }]);
    expect(runtime.getState().runs.run_inline?.messages.msg_smooth?.visibleText).toBe("ab");
    expect(runtime.tick(5)).toEqual([]);
    expect(runtime.tick(10)).toEqual([{ textId: "txt_smooth", delta: "cd" }]);
    expect(runtime.getState().runs.run_inline?.messages.msg_smooth?.visibleText).toBe("abcd");
  });

  it("flushes all pending smoother text regardless of chunk size", () => {
    const runtime = createAgentUXRuntime({
      smoother: createAgentUXSmoother({
        mode: "char",
        tickMs: 10,
        maxChunkChars: 2,
      }),
    });

    runtime.dispatchMany([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_flush" }), {
        textId: "txt_flush",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_flush" }), {
        textId: "txt_flush",
        delta: "abcdef",
      }),
    ]);

    expect(runtime.flush()).toEqual([
      { textId: "txt_flush", delta: "ab" },
      { textId: "txt_flush", delta: "cd" },
      { textId: "txt_flush", delta: "ef" },
    ]);
    expect(runtime.getState().runs.run_inline?.messages.msg_flush?.visibleText).toBe("abcdef");
  });
});

describe("Agent UX JSONL parsing helper", () => {
  it("parses non-empty JSONL lines through protocol validation", () => {
    const events = parseAgentUXEventJSONL(`
${JSON.stringify(agentUXEventBuilders.runStarted(meta(1), {}))}

${JSON.stringify(agentUXEventBuilders.runFinished(meta(2), {}))}
`);

    expect(events).toEqual([
      parseAgentUXEvent(JSON.stringify(agentUXEventBuilders.runStarted(meta(1), {}))),
      parseAgentUXEvent(JSON.stringify(agentUXEventBuilders.runFinished(meta(2), {}))),
    ]);
  });
});
