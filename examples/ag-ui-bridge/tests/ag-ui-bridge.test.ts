import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  agentUXEventBuilders,
  validateAgentUXEvent,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";
import { replayAgentUXEvents } from "@agent-ux/runtime";
import { describe, expect, it } from "vitest";

import {
  inspectAGUIBridgeSupport,
  mapAGUIEventsToAgentUXEvents,
  mapAgentUXEventsToAGUIEvents,
  type AGUIEvent,
} from "../src/index";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_agentux_${seq}`,
  runId: "run_bridge",
  threadId: "thread_bridge",
  seq,
  ts: 1760000220000 + seq,
  ...overrides,
});

describe("ag-ui bridge example", () => {
  it("maps AG-UI text, tool, state, reasoning, encrypted, and custom events into AgentUX events", () => {
    const aguiEvents: AGUIEvent[] = [
      {
        type: "RUN_STARTED",
        threadId: "thread_agui",
        runId: "run_agui",
        timestamp: 1760000210001,
      },
      {
        type: "TEXT_MESSAGE_START",
        messageId: "msg_1",
        role: "assistant",
        timestamp: 1760000210002,
      },
      { type: "TEXT_MESSAGE_CONTENT", messageId: "msg_1", delta: "Hello" },
      { type: "TEXT_MESSAGE_END", messageId: "msg_1" },
      {
        type: "TOOL_CALL_START",
        toolCallId: "tool_1",
        toolCallName: "search",
        parentMessageId: "msg_1",
      },
      { type: "TOOL_CALL_ARGS", toolCallId: "tool_1", delta: "{\"query\":\"ux\"}" },
      { type: "TOOL_CALL_END", toolCallId: "tool_1" },
      {
        type: "TOOL_CALL_RESULT",
        messageId: "tool_msg_1",
        toolCallId: "tool_1",
        content: "one result",
        role: "tool",
      },
      { type: "STATE_SNAPSHOT", snapshot: { phase: "searching" } },
      {
        type: "STATE_DELTA",
        delta: [{ op: "replace", path: "/phase", value: "done" }],
      },
      { type: "REASONING_MESSAGE_START", messageId: "rsn_1", role: "reasoning" },
      { type: "REASONING_MESSAGE_CONTENT", messageId: "rsn_1", delta: "Checking sources" },
      { type: "REASONING_MESSAGE_END", messageId: "rsn_1" },
      {
        type: "REASONING_ENCRYPTED_VALUE",
        subtype: "message",
        entityId: "rsn_1",
        encryptedValue: "opaque-cot-token",
      },
      {
        type: "CUSTOM",
        name: "chart",
        value: { points: [1, 2, 3] },
      },
    ];

    const result = mapAGUIEventsToAgentUXEvents(aguiEvents, {
      defaultRunId: "run_agui",
      defaultThreadId: "thread_agui",
      idPrefix: "evt_agui",
      startSeq: 1,
    });

    expect(result.findings).toEqual([]);
    expect(result.events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.finished",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.result",
      "tool.call.finished",
      "state.snapshot",
      "state.patch",
      "reasoning.status",
      "reasoning.delta",
      "reasoning.finished",
      "reasoning.private",
      "artifact.created",
      "artifact.delta",
      "artifact.finished",
    ]);
    expect(result.events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(result.events.map((event) => event.seq)).toEqual(
      Array.from({ length: result.events.length }, (_, index) => index + 1),
    );
    expect(result.events.find((event) => event.type === "reasoning.delta")).toMatchObject({
      visibility: "developer",
      payload: { reasoningId: "rsn_1", kind: "thinking", delta: "Checking sources" },
    });
    expect(result.events.find((event) => event.type === "reasoning.private")).toMatchObject({
      visibility: "hidden",
      payload: {
        reasoningId: "rsn_1",
        kind: "encrypted",
        value: "opaque-cot-token",
        provider: "ag-ui",
      },
    });
    expect(result.events.some((event) => event.type === "reasoning.summary")).toBe(false);

    const state = replayAgentUXEvents(result.events);
    expect(state.runs.run_agui?.messages.msg_1?.text).toBe("Hello");
    expect(state.runs.run_agui?.tools.tool_1).toMatchObject({
      name: "search",
      argsText: "{\"query\":\"ux\"}",
      status: "success",
      resultPreview: "one result",
    });
    expect(state.runs.run_agui?.statePatches).toEqual([
      expect.objectContaining({ format: "json-patch" }),
    ]);
  });

  it("maps AG-UI activity snapshots and deltas to UI artifacts without expanding AgentUX protocol", () => {
    const result = mapAGUIEventsToAgentUXEvents(
      [
        {
          type: "ACTIVITY_SNAPSHOT",
          messageId: "act_1",
          activityType: "SEARCH",
          content: { query: "agent ux", status: "running" },
        },
        {
          type: "ACTIVITY_DELTA",
          messageId: "act_1",
          activityType: "SEARCH",
          patch: [{ op: "replace", path: "/status", value: "done" }],
        },
      ],
      {
        defaultRunId: "run_activity",
        idPrefix: "evt_activity",
      },
    );

    expect(result.events.map((event) => event.type)).toEqual([
      "artifact.created",
      "artifact.delta",
      "artifact.delta",
    ]);
    expect(result.events[0]).toMatchObject({
      payload: {
        artifactId: "activity:act_1",
        kind: "ui",
        title: "SEARCH",
        metadata: {
          source: "ag-ui",
          aguiEventType: "ACTIVITY_SNAPSHOT",
          activityType: "SEARCH",
        },
      },
    });
    expect(result.events[2]).toMatchObject({
      payload: {
        artifactId: "activity:act_1",
        format: "json",
        delta: {
          patch: [{ op: "replace", path: "/status", value: "done" }],
        },
      },
    });
    expect(inspectAGUIBridgeSupport()).toMatchObject({
      activityMapping: "artifact.ui",
      needsProtocolExpansionForActivity: false,
    });
  });

  it("maps AgentUX events back into enough AG-UI events for compatibility clients", () => {
    const agentUXEvents: AgentUXEvent[] = [
      agentUXEventBuilders.runStarted(meta(1), { title: "Bridge" }),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_1" }), {
        textId: "txt_1",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_1" }), {
        textId: "txt_1",
        delta: "Hello",
      }),
      agentUXEventBuilders.textFinished(meta(4, { messageId: "msg_1" }), {
        textId: "txt_1",
      }),
      agentUXEventBuilders.toolCallStarted(meta(5, { messageId: "msg_1" }), {
        toolCallId: "tool_1",
        name: "search",
      }),
      agentUXEventBuilders.toolCallArgsDelta(meta(6), {
        toolCallId: "tool_1",
        delta: "{\"query\":\"ux\"}",
        format: "json-fragment",
      }),
      agentUXEventBuilders.toolCallFinished(meta(7), {
        toolCallId: "tool_1",
        status: "success",
      }),
      agentUXEventBuilders.toolCallResult(meta(8), {
        toolCallId: "tool_1",
        result: "one result",
        resultPreview: "one result",
      }),
      agentUXEventBuilders.stateSnapshot(meta(9), { state: { phase: "searching" } }),
      agentUXEventBuilders.statePatch(meta(10), {
        patch: [{ op: "replace", path: "/phase", value: "done" }],
        format: "json-patch",
      }),
      agentUXEventBuilders.reasoningStatus(meta(11), {
        reasoningId: "rsn_1",
        status: "thinking",
      }),
      agentUXEventBuilders.reasoningDelta(meta(12, { visibility: "developer" }), {
        reasoningId: "rsn_1",
        kind: "thinking",
        delta: "Checking",
      }),
      agentUXEventBuilders.reasoningPrivate(meta(13, { visibility: "hidden" }), {
        reasoningId: "rsn_1",
        kind: "encrypted",
        value: "opaque-cot-token",
        provider: "ag-ui",
      }),
      agentUXEventBuilders.reasoningFinished(meta(14), {
        reasoningId: "rsn_1",
      }),
      agentUXEventBuilders.artifactCreated(meta(15), {
        artifactId: "activity:act_1",
        kind: "ui",
        title: "SEARCH",
        metadata: {
          source: "ag-ui",
          activityType: "SEARCH",
        },
      }),
      agentUXEventBuilders.artifactDelta(meta(16), {
        artifactId: "activity:act_1",
        format: "json",
        delta: { query: "agent ux", status: "running" },
      }),
    ];

    const result = mapAgentUXEventsToAGUIEvents(agentUXEvents);

    expect(result.findings).toEqual([]);
    expect(result.events.map((event) => event.type)).toEqual([
      "RUN_STARTED",
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "TOOL_CALL_START",
      "TOOL_CALL_ARGS",
      "TOOL_CALL_END",
      "TOOL_CALL_RESULT",
      "STATE_SNAPSHOT",
      "STATE_DELTA",
      "REASONING_START",
      "REASONING_MESSAGE_START",
      "REASONING_MESSAGE_CONTENT",
      "REASONING_ENCRYPTED_VALUE",
      "REASONING_MESSAGE_END",
      "REASONING_END",
      "ACTIVITY_SNAPSHOT",
    ]);
    expect(result.events.find((event) => event.type === "REASONING_MESSAGE_CONTENT")).toMatchObject({
      messageId: "rsn_1",
      delta: "Checking",
    });
    expect(result.events.find((event) => event.type === "REASONING_ENCRYPTED_VALUE")).toMatchObject({
      subtype: "message",
      entityId: "rsn_1",
      encryptedValue: "opaque-cot-token",
    });
    expect(result.events.find((event) => event.type === "ACTIVITY_SNAPSHOT")).toMatchObject({
      messageId: "act_1",
      activityType: "SEARCH",
      content: { query: "agent ux", status: "running" },
    });
  });

  it("keeps AG-UI bridge dependencies out of core packages", () => {
    const packageJson = JSON.parse(
      readFileSync(resolve(repoRoot, "examples/ag-ui-bridge/package.json"), "utf8"),
    ) as { private?: boolean; dependencies?: Record<string, string> };
    const source = readFileSync(resolve(repoRoot, "examples/ag-ui-bridge/src/index.ts"), "utf8");

    expect(packageJson.private).toBe(true);
    expect(packageJson.dependencies).toEqual({
      "@agent-ux/protocol": "file:../../packages/protocol",
    });
    expect(packageJson.dependencies).not.toHaveProperty("@ag-ui/core");
    expect(source).toContain("ACTIVITY_SNAPSHOT");
    expect(source).not.toContain("from \"@ag-ui/core\"");

    for (const packageName of [
      "protocol",
      "transport-sse",
      "runtime",
      "render-core",
      "adapters-core",
      "adapters-openai",
      "adapters-anthropic",
      "adapters-gemini",
      "react",
      "vue",
      "svelte",
    ]) {
      const corePackageJson = readFileSync(
        resolve(repoRoot, `packages/${packageName}/package.json`),
        "utf8",
      );
      expect(corePackageJson).not.toContain("@ag-ui/");
    }
  });
});
