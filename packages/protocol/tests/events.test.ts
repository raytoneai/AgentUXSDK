import { describe, expect, it } from "vitest";

import {
  AGENT_UX_EVENT_TYPES,
  agentUXEventBuilders,
  validateAgentUXEvent,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
  type AgentUXEventType,
} from "../src/index";

type BuilderCase = {
  type: AgentUXEventType;
  build: (meta: AgentUXEventBuilderMeta) => AgentUXEvent;
};

const baseMeta = (seq: number): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_all_events",
  seq,
  ts: 1760000000000 + seq,
});

const builderCases: BuilderCase[] = [
  {
    type: "run.started",
    build: (meta) => agentUXEventBuilders.runStarted(meta, { title: "Demo" }),
  },
  {
    type: "run.finished",
    build: (meta) =>
      agentUXEventBuilders.runFinished(meta, {
        usage: {
          inputTokens: 10,
          outputTokens: 2,
          reasoningTokens: 1,
          cacheCreationInputTokens: 1,
          cacheReadInputTokens: 2,
          cachedInputTokens: 3,
          totalTokens: 12,
          cost: 0.001,
          currency: "USD",
          webSearchRequests: 1,
        },
      }),
  },
  {
    type: "run.error",
    build: (meta) =>
      agentUXEventBuilders.runError(meta, {
        code: "MODEL_ERROR",
        category: "model",
        retryable: true,
        userMessage: "Model failed",
      }),
  },
  {
    type: "run.awaiting_input",
    build: (meta) =>
      agentUXEventBuilders.runAwaitingInput(meta, {
        reason: "verification_failed",
        message: "Verification failed. Choose whether to retry.",
        assessment: {
          outcome: "needs_user_decision",
          summary: "Verification failed.",
          checks: [
            {
              key: "build",
              label: "Build",
              passed: false,
              required: true,
              detail: "Type error.",
            },
          ],
        },
        resume: {
          allowed: true,
          prompt: "Retry after fixing the build?",
        },
      }),
  },
  {
    type: "step.started",
    build: (meta) =>
      agentUXEventBuilders.stepStarted(meta, {
        stepId: "step_1",
        label: "Planning",
        kind: "planning",
        scope: {
          kind: "loop_iteration",
          index: 1,
        },
      }),
  },
  {
    type: "step.finished",
    build: (meta) =>
      agentUXEventBuilders.stepFinished(meta, {
        stepId: "step_1",
        status: "success",
        assessment: {
          outcome: "success",
          summary: "Step passed.",
        },
      }),
  },
  {
    type: "text.started",
    build: (meta) =>
      agentUXEventBuilders.textStarted(meta, {
        textId: "txt_1",
        role: "assistant",
        format: "markdown",
      }),
  },
  {
    type: "text.delta",
    build: (meta) =>
      agentUXEventBuilders.textDelta(meta, {
        textId: "txt_1",
        delta: "Hello",
      }),
  },
  {
    type: "text.finished",
    build: (meta) =>
      agentUXEventBuilders.textFinished(meta, {
        textId: "txt_1",
        finalText: "Hello",
      }),
  },
  {
    type: "reasoning.status",
    build: (meta) =>
      agentUXEventBuilders.reasoningStatus(meta, {
        reasoningId: "rsn_1",
        status: "thinking",
        label: "Thinking",
      }),
  },
  {
    type: "reasoning.summary",
    build: (meta) =>
      agentUXEventBuilders.reasoningSummary(meta, {
        reasoningId: "rsn_1",
        summary: "Checked the request.",
        kind: "summary",
        format: "plain",
      }),
  },
  {
    type: "reasoning.delta",
    build: (meta) =>
      agentUXEventBuilders.reasoningDelta(meta, {
        reasoningId: "rsn_1",
        delta: "Provider-sanctioned thinking.",
        kind: "thinking",
        format: "plain",
      }),
  },
  {
    type: "reasoning.private",
    build: (meta) =>
      agentUXEventBuilders.reasoningPrivate(meta, {
        reasoningId: "rsn_1",
        kind: "encrypted",
        value: "opaque-continuation",
        provider: "openai",
      }),
  },
  {
    type: "reasoning.finished",
    build: (meta) =>
      agentUXEventBuilders.reasoningFinished(meta, {
        reasoningId: "rsn_1",
        collapsedByDefault: true,
      }),
  },
  {
    type: "tool.call.started",
    build: (meta) =>
      agentUXEventBuilders.toolCallStarted(meta, {
        toolCallId: "tool_1",
        name: "search",
        title: "Search",
        safety: "needs_approval",
      }),
  },
  {
    type: "tool.call.args.delta",
    build: (meta) =>
      agentUXEventBuilders.toolCallArgsDelta(meta, {
        toolCallId: "tool_1",
        delta: "{\"query\"",
        format: "json-fragment",
      }),
  },
  {
    type: "tool.call.awaiting_approval",
    build: (meta) =>
      agentUXEventBuilders.toolCallAwaitingApproval(meta, {
        toolCallId: "tool_1",
        prompt: "Allow search?",
        argsPreview: { query: "agent ux" },
      }),
  },
  {
    type: "tool.call.running",
    build: (meta) =>
      agentUXEventBuilders.toolCallRunning(meta, {
        toolCallId: "tool_1",
        args: { query: "agent ux" },
      }),
  },
  {
    type: "tool.call.progress",
    build: (meta) =>
      agentUXEventBuilders.toolCallProgress(meta, {
        toolCallId: "tool_1",
        label: "Searching",
        current: 1,
        total: 3,
      }),
  },
  {
    type: "tool.call.result",
    build: (meta) =>
      agentUXEventBuilders.toolCallResult(meta, {
        toolCallId: "tool_1",
        result: [{ title: "Example" }],
        resultPreview: "Found 1 result",
      }),
  },
  {
    type: "tool.call.error",
    build: (meta) =>
      agentUXEventBuilders.toolCallError(meta, {
        toolCallId: "tool_1",
        code: "TOOL_ERROR",
        retryable: false,
        userMessage: "Search failed",
      }),
  },
  {
    type: "tool.call.finished",
    build: (meta) =>
      agentUXEventBuilders.toolCallFinished(meta, {
        toolCallId: "tool_1",
        status: "success",
      }),
  },
  {
    type: "state.snapshot",
    build: (meta) =>
      agentUXEventBuilders.stateSnapshot(meta, {
        state: { plan: ["one"] },
      }),
  },
  {
    type: "state.patch",
    build: (meta) =>
      agentUXEventBuilders.statePatch(meta, {
        patch: { status: "updated" },
        format: "merge-patch",
      }),
  },
  {
    type: "artifact.created",
    build: (meta) =>
      agentUXEventBuilders.artifactCreated(meta, {
        artifactId: "art_1",
        kind: "code",
        title: "Example",
        mimeType: "text/typescript",
      }),
  },
  {
    type: "artifact.delta",
    build: (meta) =>
      agentUXEventBuilders.artifactDelta(meta, {
        artifactId: "art_1",
        delta: "const x = 1;",
        format: "text",
      }),
  },
  {
    type: "artifact.finished",
    build: (meta) =>
      agentUXEventBuilders.artifactFinished(meta, {
        artifactId: "art_1",
        status: "success",
        uri: "file:///artifact.ts",
      }),
  },
  {
    type: "capability.attached",
    build: (meta) =>
      agentUXEventBuilders.capabilityAttached(meta, {
        capabilityId: "cap_mcp_filesystem",
        kind: "bundle",
        source: { kind: "mcp", vendor: "mcp", name: "filesystem" },
        title: "Filesystem",
        items: [
          {
            kind: "tool",
            name: "read_text_file",
            title: "Read text file",
            schema: {
              type: "object",
              properties: {
                path: { type: "string" },
              },
              required: ["path"],
              additionalProperties: false,
            },
          },
        ],
      }),
  },
  {
    type: "capability.detached",
    build: (meta) =>
      agentUXEventBuilders.capabilityDetached(meta, {
        capabilityId: "cap_mcp_filesystem",
        reason: "hidden",
        message: "Hidden from the capability tray.",
      }),
  },
  {
    type: "capability.suggested",
    build: (meta) =>
      agentUXEventBuilders.capabilitySuggested(meta, {
        capabilityId: "cap_mcp_github",
        kind: "bundle",
        source: { kind: "mcp", vendor: "mcp", name: "github" },
        title: "GitHub",
        reason: "The current task references a GitHub repository.",
      }),
  },
  {
    type: "heartbeat",
    build: (meta) =>
      agentUXEventBuilders.heartbeat(meta, {
        serverTime: 1760000001000,
        context: {
          tokenEstimate: 1200,
          contextWindow: 8192,
          lastCompactedAt: 1760000000000,
          lastCompactionRemovedTurns: 4,
        },
      }),
  },
];

describe("Agent UX event builders", () => {
  it("covers every MVP event type", () => {
    expect(builderCases.map((testCase) => testCase.type)).toEqual(AGENT_UX_EVENT_TYPES);
  });

  it.each(builderCases.map((testCase, index) => ({ ...testCase, seq: index + 1 })))(
    "builds a valid $type event",
    ({ type, build, seq }) => {
      const event = build(baseMeta(seq));

      expect(event.type).toBe(type);
      expect(event.protocol).toBe("agent-ux");
      expect(event.version).toBe("0.1");
      expect(validateAgentUXEvent(event)).toEqual({ ok: true, event });
    },
  );
});
