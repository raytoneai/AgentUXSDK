import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  agentUXEventBuilders,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";
import {
  parseAgentUXEventJSONL,
  replayAgentUXEvents,
  type AgentUXMessageState,
  type AgentUXRunState,
  type AgentUXState,
} from "@agent-ux/runtime";

import {
  createAgentUXViewModel,
  defaultAgentUXRenderPolicy,
  groupTimelineByScope,
  segmentAgentUXText,
  selectAggregateUsage,
  splitAgentUXMessages,
} from "../src/index";

const meta = (seq: number, overrides: Partial<AgentUXEventBuilderMeta> = {}): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_render",
  seq,
  ts: 1760000030000 + seq,
  ...overrides,
});

const metaForRun = (
  runId: string,
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_${runId}_${seq}`,
  runId,
  seq,
  ts: 1760000030000 + seq,
  ...overrides,
});

describe("Agent UX render-core view model", () => {
  it("derives status, visible messages, active tools, timeline, and errors from runtime state", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), { title: "Render" }),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_1",
        status: "planning",
        label: "Planning",
      }),
      agentUXEventBuilders.toolCallStarted(meta(3), {
        toolCallId: "tool_1",
        name: "search",
        title: "Search",
      }),
      agentUXEventBuilders.textStarted(meta(4, { messageId: "msg_1" }), {
        textId: "txt_1",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(5, { messageId: "msg_1" }), {
        textId: "txt_1",
        delta: "Hello render core",
      }),
      agentUXEventBuilders.artifactCreated(meta(6), {
        artifactId: "art_1",
        kind: "code",
        title: "Result file",
      }),
      agentUXEventBuilders.toolCallRunning(meta(7), {
        toolCallId: "tool_1",
        args: { query: "agent ux" },
      }),
      agentUXEventBuilders.runError(meta(8), {
        code: "MODEL_ERROR",
        category: "model",
        retryable: true,
        userMessage: "The model failed.",
        developerMessage: "Provider timeout.",
      }),
    ]);

    const viewModel = createAgentUXViewModel(state);

    expect(viewModel).toMatchObject({
      runId: "run_render",
      title: "Render",
      status: "error",
      visibleMessages: [
        {
          kind: "message",
          id: "msg_1",
          text: "Hello render core",
          streaming: true,
        },
      ],
      activeTools: [
        {
          kind: "tool",
          id: "tool_1",
          title: "Search",
          status: "running",
          open: true,
        },
      ],
      errors: [
        {
          kind: "error",
          id: "error:run:MODEL_ERROR:1760000030008",
          message: "The model failed.",
          retryable: true,
        },
      ],
    });
    expect(viewModel.timeline.map((item) => `${item.kind}:${item.id}`)).toEqual([
      "reasoning:rsn_1",
      "tool:tool_1",
      "message:msg_1",
      "artifact:art_1",
      "error:error:run:MODEL_ERROR:1760000030008",
    ]);
  });

  it("exposes P0 UI artifact data for headless rendering", () => {
    const fixture = readFileSync(
      new URL("../../../fixtures/events/ui-artifact-form.events.jsonl", import.meta.url),
      "utf8",
    );
    const state = replayAgentUXEvents(parseAgentUXEventJSONL(fixture));

    const artifact = createAgentUXViewModel(state).timeline.find((item) => item.kind === "artifact");

    expect(artifact).toMatchObject({
      kind: "artifact",
      id: "art_contact",
      title: "Contact form",
      artifactKind: "ui",
      status: "success",
      uri: "memory://art_contact",
      data: {
        schemaVersion: "0.1",
        kind: "form",
        title: "Contact",
        submitAction: {
          actionId: "submit_contact",
          label: "Submit",
        },
      },
    });
  });

  it("exposes capability tray items and hides UI-only hidden detachments", () => {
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
      agentUXEventBuilders.capabilityAttached(meta(4), {
        capabilityId: "cap_hidden",
        kind: "tool",
        source: { kind: "custom", name: "hidden" },
        title: "Hidden tool",
      }),
      agentUXEventBuilders.capabilityDetached(meta(5), {
        capabilityId: "cap_hidden",
        reason: "hidden",
      }),
      agentUXEventBuilders.capabilityDetached(meta(6), {
        capabilityId: "cap_mcp_filesystem",
        reason: "unavailable",
        message: "Filesystem server disconnected.",
      }),
    ]);

    expect(state.runs.run_render.capabilities.cap_hidden?.status).toBe("detached");
    expect(createAgentUXViewModel(state).capabilities).toEqual([
      expect.objectContaining({
        id: "cap_mcp_filesystem",
        title: "Filesystem",
        status: "detached",
        detachedReason: "unavailable",
      }),
      expect.objectContaining({
        id: "cap_mcp_github",
        title: "GitHub",
        status: "suggested",
        reason: "The current task references a GitHub repository.",
      }),
    ]);
  });

  it("surfaces awaiting_input status and the latest assessment", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), { title: "Needs input" }),
      agentUXEventBuilders.runAwaitingInput(meta(2), {
        reason: "budget_cap_reached",
        message: "Token budget reached. Continue?",
        metadata: {
          budget: 1_000,
          observed: 1_128,
          dimension: "tokens",
        },
        assessment: {
          outcome: "needs_user_decision",
          summary: "Token budget reached.",
        },
        resume: { allowed: true },
      }),
    ]);

    expect(createAgentUXViewModel(state)).toMatchObject({
      runId: "run_render",
      title: "Needs input",
      status: "awaiting_input",
      assessment: {
        outcome: "needs_user_decision",
        summary: "Token budget reached.",
      },
      awaitingInput: {
        reason: "budget_cap_reached",
        message: "Token budget reached. Continue?",
        metadata: {
          budget: 1_000,
          observed: 1_128,
          dimension: "tokens",
        },
        resume: { allowed: true },
      },
    });
  });

  it("groups scoped step timeline items by parent step id", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.stepStarted(meta(2), {
        stepId: "step_loop",
        label: "Iteration 1",
        kind: "custom",
        scope: {
          kind: "loop_iteration",
          index: 1,
        },
      }),
      agentUXEventBuilders.stepStarted(meta(3), {
        stepId: "step_verify",
        label: "Verify",
        kind: "verification",
        scope: {
          kind: "verification",
          parentStepId: "step_loop",
        },
      }),
      agentUXEventBuilders.stepFinished(meta(4), {
        stepId: "step_verify",
        status: "success",
        assessment: {
          outcome: "success",
          summary: "Verification passed.",
        },
      }),
    ]);
    const viewModel = createAgentUXViewModel(state);

    expect(viewModel.timeline.map((item) => `${item.kind}:${item.id}`)).toEqual([
      "step:step_loop",
      "step:step_verify",
    ]);
    expect(groupTimelineByScope(viewModel.timeline)).toEqual([
      expect.objectContaining({
        item: expect.objectContaining({
          kind: "step",
          id: "step_loop",
          scope: { kind: "loop_iteration", index: 1 },
        }),
        children: [
          expect.objectContaining({
            item: expect.objectContaining({
              kind: "step",
              id: "step_verify",
              scope: { kind: "verification", parentStepId: "step_loop" },
              assessment: {
                outcome: "success",
                summary: "Verification passed.",
              },
            }),
          }),
        ],
      }),
    ]);
  });

  it("sorts timeline items deterministically when timestamps tie", () => {
    const messageA: AgentUXMessageState = {
      messageId: "msg_a",
      role: "assistant",
      status: "finished",
      text: "A",
      visibleText: "A",
      format: "plain",
      textIds: ["txt_a"],
      createdAt: 10,
      updatedAt: 10,
      finishedAt: 10,
    };
    const messageB: AgentUXMessageState = {
      ...messageA,
      messageId: "msg_b",
      text: "B",
      visibleText: "B",
      textIds: ["txt_b"],
    };
    const state = {
      activeRunId: "run_render",
      runs: {
        run_render: {
          runId: "run_render",
          status: "running",
          lastSeq: 1,
          messages: {
            msg_b: messageB,
            msg_a: messageA,
          },
          texts: {},
          steps: {},
          reasoning: {},
          tools: {},
          artifacts: {},
          capabilities: {},
          errors: [],
          statePatches: [],
          ordering: { gaps: [], droppedEvents: [], lateEvents: [] },
        } satisfies AgentUXRunState,
      },
    } satisfies AgentUXState;

    expect(createAgentUXViewModel(state).timeline.map((item) => item.id)).toEqual([
      "msg_a",
      "msg_b",
    ]);
  });

  it("splits the latest streaming message as active", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_done" }), {
        textId: "txt_done",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_done" }), {
        textId: "txt_done",
        delta: "Done",
      }),
      agentUXEventBuilders.textFinished(meta(4, { messageId: "msg_done" }), {
        textId: "txt_done",
      }),
      agentUXEventBuilders.textStarted(meta(5, { messageId: "msg_old_stream" }), {
        textId: "txt_old_stream",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(6, { messageId: "msg_old_stream" }), {
        textId: "txt_old_stream",
        delta: "Older active",
      }),
      agentUXEventBuilders.textStarted(meta(7, { messageId: "msg_latest_stream" }), {
        textId: "txt_latest_stream",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(8, { messageId: "msg_latest_stream" }), {
        textId: "txt_latest_stream",
        delta: "Latest active",
      }),
    ]);

    const split = splitAgentUXMessages(createAgentUXViewModel(state).visibleMessages);

    expect(split.active?.id).toBe("msg_latest_stream");
    expect(split.historical.map((message) => message.id)).toEqual([
      "msg_done",
      "msg_old_stream",
    ]);
  });

  it("filters developer, debug, and hidden records by default", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_user" }), {
        textId: "txt_user",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_user" }), {
        textId: "txt_user",
        delta: "User visible",
      }),
      agentUXEventBuilders.textStarted(meta(4, { messageId: "msg_hidden", visibility: "hidden" }), {
        textId: "txt_hidden",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(5, { messageId: "msg_hidden", visibility: "hidden" }), {
        textId: "txt_hidden",
        delta: "Hidden",
      }),
      agentUXEventBuilders.textStarted(meta(6, { messageId: "msg_dev", visibility: "developer" }), {
        textId: "txt_dev",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(7, { messageId: "msg_dev", visibility: "developer" }), {
        textId: "txt_dev",
        delta: "Developer",
      }),
      agentUXEventBuilders.textStarted(meta(8, { messageId: "msg_debug", visibility: "debug" }), {
        textId: "txt_debug",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(9, { messageId: "msg_debug", visibility: "debug" }), {
        textId: "txt_debug",
        delta: "Debug",
      }),
    ]);

    expect(createAgentUXViewModel(state).visibleMessages.map((message) => message.id)).toEqual([
      "msg_user",
    ]);
    expect(
      createAgentUXViewModel(state, {
        policy: { visibility: { show: "developer" } },
      }).visibleMessages.map((message) => message.id),
    ).toEqual(["msg_user", "msg_dev"]);
    expect(
      createAgentUXViewModel(state, {
        policy: { visibility: { show: "debug" } },
      }).visibleMessages.map((message) => message.id),
    ).toEqual(["msg_user", "msg_dev", "msg_debug"]);
  });

  it("applies reasoning collapse policy", () => {
    const runningState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_1",
        status: "checking",
        label: "Checking",
      }),
    ]);
    const finishedState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_1",
        status: "checking",
        label: "Checking",
      }),
      agentUXEventBuilders.reasoningFinished(meta(3), { reasoningId: "rsn_1" }),
    ]);

    expect(createAgentUXViewModel(runningState).timeline[0]).toMatchObject({
      kind: "reasoning",
      id: "rsn_1",
      open: true,
    });
    expect(createAgentUXViewModel(finishedState).timeline[0]).toMatchObject({
      kind: "reasoning",
      id: "rsn_1",
      open: false,
    });
    expect(
      createAgentUXViewModel(finishedState, {
        policy: { reasoning: { collapseWhenDone: false } },
      }).timeline[0],
    ).toMatchObject({
      kind: "reasoning",
      id: "rsn_1",
      open: true,
    });
  });

  it("keeps reasoning status lighter than summary and debug modes", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_1",
        status: "checking",
        label: "Checking constraints",
      }),
      agentUXEventBuilders.reasoningSummary(meta(3), {
        reasoningId: "rsn_1",
        summary: "Checked protocol and runtime boundaries.",
      }),
    ]);

    expect(createAgentUXViewModel(state).timeline[0]).toMatchObject({
      kind: "reasoning",
      label: "Checking constraints",
      summary: undefined,
    });
    expect(
      createAgentUXViewModel(state, {
        policy: { reasoning: { show: "summary" } },
      }).timeline[0],
    ).toMatchObject({
      kind: "reasoning",
      label: "Checking constraints",
      summary: "Checked protocol and runtime boundaries.",
    });
    expect(
      createAgentUXViewModel(state, {
        policy: { reasoning: { show: "debug" } },
      }).timeline[0],
    ).toMatchObject({
      kind: "reasoning",
      label: "Checking constraints",
      summary: "Checked protocol and runtime boundaries.",
    });
  });

  it("hides provider raw reasoning unless debug policy and raw display are explicit", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningStatus(meta(2), {
        reasoningId: "rsn_raw",
        status: "thinking",
        label: "Reasoning",
      }),
      agentUXEventBuilders.reasoningDelta(meta(3), {
        reasoningId: "rsn_raw",
        delta: "private raw chain of thought",
        kind: "debug_raw",
        providerRaw: true,
      }),
      agentUXEventBuilders.reasoningStatus(meta(4), {
        reasoningId: "rsn_public",
        status: "thinking",
        label: "Reasoning",
      }),
      agentUXEventBuilders.reasoningSummary(meta(5), {
        reasoningId: "rsn_public",
        summary: "Public reasoning summary.",
        kind: "summary",
      }),
    ]);

    const summaryItems = createAgentUXViewModel(state, {
      policy: { reasoning: { show: "summary" } },
    }).timeline.filter((item) => item.kind === "reasoning");
    const debugItems = createAgentUXViewModel(state, {
      policy: { reasoning: { show: "debug" } },
    }).timeline.filter((item) => item.kind === "reasoning");
    const rawDebugItems = createAgentUXViewModel(state, {
      policy: { reasoning: { show: "debug", showProviderRaw: true } },
    }).timeline.filter((item) => item.kind === "reasoning");

    expect(summaryItems).toEqual([
      expect.objectContaining({
        id: "rsn_raw",
        summary: undefined,
      }),
      expect.objectContaining({
        id: "rsn_public",
        summary: "Public reasoning summary.",
      }),
    ]);
    expect(debugItems).toEqual([
      expect.objectContaining({
        id: "rsn_raw",
        summary: undefined,
      }),
      expect.objectContaining({
        id: "rsn_public",
        summary: "Public reasoning summary.",
      }),
    ]);
    expect(rawDebugItems).toEqual([
      expect.objectContaining({
        id: "rsn_raw",
        summary: "private raw chain of thought",
      }),
      expect.objectContaining({
        id: "rsn_public",
        summary: "Public reasoning summary.",
      }),
    ]);
  });

  it("does not expose private-only reasoning records through the view model", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningPrivate(meta(2), {
        reasoningId: "rsn_private_only",
        kind: "encrypted",
        value: "opaque-continuation",
        provider: "anthropic",
      }),
    ]);

    expect(state.runs.run_render?.reasoning.rsn_private_only?.privateContinuations).toHaveLength(1);

    const viewModel = createAgentUXViewModel(state, {
      policy: {
        reasoning: { show: "debug", showProviderRaw: true },
        visibility: { show: "debug" },
      },
    });
    const serializedViewModel = JSON.stringify(viewModel);

    expect(viewModel.timeline.map((item) => `${item.kind}:${item.id}`)).not.toContain(
      "reasoning:rsn_private_only",
    );
    expect(serializedViewModel).not.toContain("rsn_private_only");
    expect(serializedViewModel).not.toContain("opaque-continuation");
  });

  it("shows provider-sanctioned thinking only in thinking or debug mode", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.reasoningDelta(meta(2), {
        reasoningId: "rsn_thinking",
        kind: "thinking",
        delta: "Provider-sanctioned thinking.",
      }),
    ]);

    expect(createAgentUXViewModel(state, {
      policy: { reasoning: { show: "summary" } },
    }).timeline[0]).toMatchObject({
      kind: "reasoning",
      summary: undefined,
    });
    expect(createAgentUXViewModel(state, {
      policy: { reasoning: { show: "thinking" } },
    }).timeline[0]).toMatchObject({
      kind: "reasoning",
      summary: "Provider-sanctioned thinking.",
    });
  });

  it("does not synthesize stalled status without runtime state support", () => {
    const state = replayAgentUXEvents([agentUXEventBuilders.runStarted(meta(1), {})]);

    expect(
      createAgentUXViewModel({
        ...state,
        connection: { status: "stalled", lastEventAt: 1760000030001 } as never,
      }).status,
    ).toBe("running");
  });

  it("maps tool approval, result, and error states into render-safe items", () => {
    const approvalState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.toolCallStarted(meta(2), {
        toolCallId: "tool_approval",
        name: "shell",
      }),
      agentUXEventBuilders.toolCallAwaitingApproval(meta(3), {
        toolCallId: "tool_approval",
        prompt: "Run command?",
        argsPreview: "npm test",
        metadata: { correlationId: "corr_tool_approval" },
      }),
    ]);
    const resultState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.toolCallStarted(meta(2), {
        toolCallId: "tool_result",
        name: "search",
      }),
      agentUXEventBuilders.toolCallResult(meta(3), {
        toolCallId: "tool_result",
        result: { rows: [{ id: 1 }] },
        resultPreview: "1 row",
      }),
    ]);
    const errorState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.toolCallStarted(meta(2), {
        toolCallId: "tool_error",
        name: "search",
      }),
      agentUXEventBuilders.toolCallError(meta(3), {
        toolCallId: "tool_error",
        code: "TOOL_ERROR",
        retryable: false,
        userMessage: "Search failed.",
        developerMessage: "Bad status.",
      }),
    ]);

    expect(createAgentUXViewModel(approvalState).timeline[0]).toMatchObject({
      kind: "tool",
      id: "tool_approval",
      status: "awaiting_approval",
      approval: {
        prompt: "Run command?",
        correlationId: "corr_tool_approval",
        argsPreview: "npm test",
      },
      preview: "npm test",
    });
    expect(createAgentUXViewModel(resultState).timeline[0]).toMatchObject({
      kind: "tool",
      id: "tool_result",
      status: "success",
      preview: "1 row",
      open: true,
    });
    expect(createAgentUXViewModel(errorState).timeline[0]).toMatchObject({
      kind: "tool",
      id: "tool_error",
      status: "error",
      preview: "Search failed.",
      open: true,
    });
  });

  it("shows user-safe errors by default and developer details in debug policy", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.runError(meta(2), {
        code: "MODEL_ERROR",
        category: "model",
        retryable: true,
        userMessage: "The model failed.",
        developerMessage: "Provider timeout.",
        raw: { status: 504 },
      }),
    ]);

    expect(createAgentUXViewModel(state).errors[0]).toEqual({
      kind: "error",
      id: "error:run:MODEL_ERROR:1760000030002",
      message: "The model failed.",
      retryable: true,
      code: "MODEL_ERROR",
      source: "run",
      createdAt: 1760000030002,
    });
    expect(
      createAgentUXViewModel(state, {
        policy: { error: { showDeveloperMessage: true, showRawError: true } },
      }).errors[0],
    ).toMatchObject({
      message: "Provider timeout.",
      userMessage: "The model failed.",
      raw: { status: 504 },
    });
  });

  it("segments unclosed code fences without breaking message view models", () => {
    const text = "Before\n```ts\nconst value = 1;";
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_code" }), {
        textId: "txt_code",
        role: "assistant",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_code" }), {
        textId: "txt_code",
        delta: text,
      }),
    ]);

    expect(segmentAgentUXText(text)).toEqual([
      { kind: "text", text: "Before\n" },
      { kind: "code", text: "const value = 1;", language: "ts", stable: false },
    ]);
    expect(createAgentUXViewModel(state).visibleMessages[0]).toMatchObject({
      id: "msg_code",
      text,
      segments: [
        { kind: "text", text: "Before\n" },
        { kind: "code", text: "const value = 1;", language: "ts", stable: false },
      ],
    });
  });

  it("omits usage and contextWindow when the run has not reported them", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), { title: "No usage" }),
    ]);

    const viewModel = createAgentUXViewModel(state);

    expect(viewModel.usage).toBeUndefined();
    expect(viewModel.contextWindow).toBeUndefined();
  });

  it("derives usage cache hit ratio on the view model when run.finished carries usage", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), { title: "Usage" }),
      agentUXEventBuilders.runFinished(meta(2), {
        usage: {
          inputTokens: 100,
          outputTokens: 50,
          reasoningTokens: 20,
          cacheCreationInputTokens: 20,
          cacheReadInputTokens: 30,
          cachedInputTokens: 50,
          totalTokens: 150,
          cost: 0.012,
          currency: "USD",
        },
      }),
    ]);

    const viewModel = createAgentUXViewModel(state);

    expect(viewModel.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      reasoningTokens: 20,
      cacheCreationInputTokens: 20,
      cacheReadInputTokens: 30,
      cachedInputTokens: 50,
      cacheHitRatio: 0.3,
      totalTokens: 150,
      cost: 0.012,
      currency: "USD",
    });
    expect(state.runs.run_render?.usage).not.toHaveProperty("cacheHitRatio");
  });

  it("falls back to cachedInputTokens for usage cache hit ratio when cache read split is absent", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), { title: "OpenAI-style usage" }),
      agentUXEventBuilders.runFinished(meta(2), {
        usage: {
          inputTokens: 100,
          outputTokens: 50,
          cachedInputTokens: 25,
          totalTokens: 150,
        },
      }),
    ]);

    expect(createAgentUXViewModel(state).usage).toMatchObject({
      inputTokens: 100,
      cachedInputTokens: 25,
      cacheHitRatio: 0.25,
    });
  });

  it("selects aggregate usage across runs without mutating runtime state", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(metaForRun("run_usage_a", 1), {}),
      agentUXEventBuilders.runFinished(metaForRun("run_usage_a", 2), {
        usage: {
          inputTokens: 100,
          outputTokens: 20,
          cacheCreationInputTokens: 10,
          cacheReadInputTokens: 30,
          cachedInputTokens: 40,
          totalTokens: 120,
          cost: 0.01,
          currency: "USD",
          webSearchRequests: 1,
        },
      }),
      agentUXEventBuilders.runStarted(metaForRun("run_usage_b", 1), {}),
      agentUXEventBuilders.runFinished(metaForRun("run_usage_b", 2), {
        usage: {
          inputTokens: 200,
          outputTokens: 30,
          cacheReadInputTokens: 40,
          cachedInputTokens: 40,
          totalTokens: 230,
          cost: 0.02,
          currency: "USD",
          webSearchRequests: 2,
        },
      }),
      agentUXEventBuilders.runStarted(metaForRun("run_no_usage", 1), {}),
    ]);

    expect(selectAggregateUsage(state)).toEqual({
      inputTokens: 300,
      outputTokens: 50,
      cacheCreationInputTokens: 10,
      cacheReadInputTokens: 70,
      cachedInputTokens: 80,
      totalTokens: 350,
      cost: 0.03,
      currency: "USD",
      webSearchRequests: 3,
      cacheHitRatio: 70 / 300,
    });
    expect(state.runs.run_usage_a?.usage).not.toHaveProperty("cacheHitRatio");
    expect(selectAggregateUsage({ runs: {} })).toBeUndefined();
  });

  it("omits aggregate cost when runs report mixed currencies", () => {
    const state = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(metaForRun("run_usage_usd", 1), {}),
      agentUXEventBuilders.runFinished(metaForRun("run_usage_usd", 2), {
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          cost: 0.01,
          currency: "USD",
        },
      }),
      agentUXEventBuilders.runStarted(metaForRun("run_usage_eur", 1), {}),
      agentUXEventBuilders.runFinished(metaForRun("run_usage_eur", 2), {
        usage: {
          inputTokens: 20,
          outputTokens: 10,
          totalTokens: 30,
          cost: 0.02,
          currency: "EUR",
        },
      }),
    ]);

    expect(selectAggregateUsage(state)).toEqual({
      inputTokens: 30,
      outputTokens: 15,
      totalTokens: 45,
    });
  });

  it("derives contextWindow + utilization from heartbeat context", () => {
    const fullState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), { title: "Heartbeat" }),
      agentUXEventBuilders.heartbeat(meta(2), {
        serverTime: 1760000030002,
        context: { tokenEstimate: 4000, contextWindow: 16000 },
      }),
    ]);

    expect(createAgentUXViewModel(fullState).contextWindow).toEqual({
      tokenEstimate: 4000,
      contextWindow: 16000,
      utilization: 0.25,
    });

    const partialState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.heartbeat(meta(2), {
        serverTime: 1760000030002,
        context: { tokenEstimate: 4000 },
      }),
    ]);

    expect(createAgentUXViewModel(partialState).contextWindow).toEqual({
      tokenEstimate: 4000,
    });

    const zeroWindowState = replayAgentUXEvents([
      agentUXEventBuilders.runStarted(meta(1), {}),
      agentUXEventBuilders.heartbeat(meta(2), {
        serverTime: 1760000030002,
        context: { tokenEstimate: 4000, contextWindow: 0 },
      }),
    ]);

    expect(createAgentUXViewModel(zeroWindowState).contextWindow).toEqual({
      tokenEstimate: 4000,
      contextWindow: 0,
    });
  });

  it("keeps render-core independent from transport, provider adapters, and UI frameworks", () => {
    const packageJsonPath = fileURLToPath(new URL("../package.json", import.meta.url));
    const indexPath = fileURLToPath(new URL("../src/index.ts", import.meta.url));
    const runtimeIndexPath = fileURLToPath(
      new URL("../../runtime/src/index.ts", import.meta.url),
    );
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const dependencies = Object.keys(packageJson.dependencies ?? {});
    const source = readFileSync(indexPath, "utf8");
    const runtimeSource = readFileSync(runtimeIndexPath, "utf8");

    expect(defaultAgentUXRenderPolicy).toMatchObject({
      reasoning: { show: "status" },
      tool: { showArgs: "safe" },
    });
    expect(dependencies).not.toContain("@agent-ux/transport-sse");
    expect(dependencies.some((name) => name.startsWith("@agent-ux/adapters"))).toBe(false);
    expect(dependencies).not.toEqual(expect.arrayContaining(["react", "vue", "svelte", "next"]));
    expect(source).not.toMatch(/@agent-ux\/transport-sse|@agent-ux\/adapters|react|vue|svelte|next/);
    expect(runtimeSource).not.toMatch(/export type AgentUXRenderPolicy/);
    expect(runtimeSource).not.toMatch(/renderPolicy\?/);
  });
});
