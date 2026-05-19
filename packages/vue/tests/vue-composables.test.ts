import { effectScope, nextTick, ref } from "vue";
import { describe, expect, it } from "vitest";

import {
  agentUXEventBuilders,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";
import {
  createInitialAgentUXState,
  replayAgentUXEvents,
  type AgentUXRuntime,
  type AgentUXState,
  type AgentUXSmoothPatch,
} from "@agent-ux/runtime";

import {
  useAgentUXReplay,
  useAgentUXMessageSplit,
  useAgentUXRuntime,
  useAgentUXViewModel,
  type UseAgentUXReplayResult,
} from "../src/index";
import type { AgentUXMessageTimelineItem } from "@agent-ux/render-core";

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_vue",
  seq,
  ts: 1760000050000 + seq,
  ...overrides,
});

function projectionEvents(): AgentUXEvent[] {
  return [
    agentUXEventBuilders.runStarted(meta(1), { title: "Vue wrapper" }),
    agentUXEventBuilders.toolCallStarted(meta(2), {
      toolCallId: "tool_1",
      name: "search",
      title: "Search",
    }),
    agentUXEventBuilders.textStarted(meta(3, { messageId: "msg_1" }), {
      textId: "txt_1",
      role: "assistant",
    }),
    agentUXEventBuilders.textDelta(meta(4, { messageId: "msg_1" }), {
      textId: "txt_1",
      delta: "Hello Vue",
    }),
    agentUXEventBuilders.runError(meta(5), {
      code: "MODEL_ERROR",
      category: "model",
      retryable: true,
      userMessage: "The model failed.",
    }),
  ];
}

function visibilityEvents(): AgentUXEvent[] {
  return [
    agentUXEventBuilders.runStarted(meta(1), {}),
    agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_user" }), {
      textId: "txt_user",
      role: "assistant",
    }),
    agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_user" }), {
      textId: "txt_user",
      delta: "User visible",
    }),
    agentUXEventBuilders.textStarted(
      meta(4, { messageId: "msg_developer", visibility: "developer" }),
      {
        textId: "txt_developer",
        role: "assistant",
      },
    ),
    agentUXEventBuilders.textDelta(
      meta(5, { messageId: "msg_developer", visibility: "developer" }),
      {
        textId: "txt_developer",
        delta: "Developer visible",
      },
    ),
  ];
}

describe("@agent-ux/vue composables", () => {
  it("replays canonical Agent UX events into deterministic render-core view models", () => {
    const scope = effectScope();
    let result!: UseAgentUXReplayResult;

    scope.run(() => {
      result = useAgentUXReplay(projectionEvents());
    });

    expect(result.state.value.runs.run_vue?.lastSeq).toBe(5);
    expect(result.viewModel.value).toMatchObject({
      runId: "run_vue",
      title: "Vue wrapper",
      status: "error",
      visibleMessages: [{ id: "msg_1", text: "Hello Vue" }],
      activeTools: [{ id: "tool_1", status: "created" }],
      errors: [{ code: "MODEL_ERROR", message: "The model failed." }],
    });
    expect(result.viewModel.value.timeline.map((item) => item.kind)).toEqual([
      "tool",
      "message",
      "error",
    ]);

    result.runtime.replay(projectionEvents());

    expect(result.state.value.runs.run_vue?.lastSeq).toBe(5);
    expect(result.viewModel.value.visibleMessages.map((message) => message.text)).toEqual([
      "Hello Vue",
    ]);

    scope.stop();
  });

  it("keeps the runtime stable while reactive policy options reproject the view model", async () => {
    const scope = effectScope();
    const showDeveloper = ref(false);
    let runtime!: AgentUXRuntime;
    let viewModel!: ReturnType<typeof useAgentUXViewModel>;

    scope.run(() => {
      runtime = useAgentUXRuntime();
      viewModel = useAgentUXViewModel(runtime, () => ({
        policy: {
          visibility: { show: showDeveloper.value ? "developer" : "user" },
        },
      }));
      runtime.replay(visibilityEvents());
    });

    expect(viewModel.value.visibleMessages.map((message) => message.text)).toEqual([
      "User visible",
    ]);

    const initialRuntime = runtime;
    showDeveloper.value = true;
    await nextTick();

    expect(viewModel.value.visibleMessages.map((message) => message.text)).toEqual([
      "User visible",
      "Developer visible",
    ]);
    expect(runtime).toBe(initialRuntime);

    scope.stop();
  });

  it("unsubscribes from the runtime store when the active Vue scope is disposed", () => {
    let cleanupCalled = 0;
    const runtime = createRuntimeStub(() => {
      cleanupCalled += 1;
    });
    const scope = effectScope();

    scope.run(() => {
      useAgentUXViewModel(runtime);
    });

    expect(cleanupCalled).toBe(0);

    scope.stop();

    expect(cleanupCalled).toBe(1);
  });

  it("uses a supplied replay runtime without creating an unused internal runtime", () => {
    const externalRuntime = createRuntimeStub(() => {});
    let nowReads = 0;
    const scope = effectScope();

    const runtimeOptions = {
      get now() {
        nowReads += 1;
        return () => 1760000059999;
      },
    };

    scope.run(() => {
      useAgentUXReplay(projectionEvents(), {
        runtime: externalRuntime,
        runtimeOptions,
      });
    });

    expect(nowReads).toBe(0);
    expect(externalRuntime.getState().runs.run_vue?.lastSeq).toBe(5);

    scope.stop();
  });

  it("keeps historical message references stable while the active message updates", async () => {
    const scope = effectScope();
    const finishedMessage = messageItem({
      id: "msg_done",
      text: "Done",
      streaming: false,
      updatedAt: 10,
    });
    const messages = ref([
      { ...finishedMessage },
      messageItem({
        id: "msg_active",
        text: "Hel",
        streaming: true,
        updatedAt: 3,
      }),
    ]);
    let split!: ReturnType<typeof useAgentUXMessageSplit>;

    scope.run(() => {
      split = useAgentUXMessageSplit(messages);
    });

    const firstHistorical = split.value.historical;
    expect(split.value).toMatchObject({
      historical: [{ id: "msg_done", text: "Done" }],
      active: { id: "msg_active", text: "Hel" },
    });

    messages.value = [
      { ...finishedMessage },
      messageItem({
        id: "msg_active",
        text: "Hello",
        streaming: true,
        updatedAt: 5,
      }),
    ];
    await nextTick();

    expect(split.value).toMatchObject({
      historical: [{ id: "msg_done", text: "Done" }],
      active: { id: "msg_active", text: "Hello" },
    });
    expect(split.value.historical).toBe(firstHistorical);

    scope.stop();
  });
});

function messageItem(
  overrides: Pick<AgentUXMessageTimelineItem, "id" | "text" | "streaming" | "updatedAt">,
): AgentUXMessageTimelineItem {
  return {
    kind: "message",
    format: "plain",
    role: "assistant",
    segments: [{ kind: "text", text: overrides.text }],
    createdAt: 1,
    ...overrides,
  };
}

function createRuntimeStub(onUnsubscribe: () => void): AgentUXRuntime {
  let state = createInitialAgentUXState();
  const listeners = new Set<(state: AgentUXState) => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener(state);
    }
  };

  return {
    dispatch(event) {
      state = replayAgentUXEvents([event], {});
      notify();
    },
    dispatchMany(events) {
      state = replayAgentUXEvents(events, {});
      notify();
    },
    getState(): AgentUXState {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        onUnsubscribe();
      };
    },
    reset() {
      state = createInitialAgentUXState();
      notify();
    },
    replay(events) {
      state = replayAgentUXEvents(events, {});
      notify();
    },
    tick(): AgentUXSmoothPatch[] {
      return [];
    },
    flush(): AgentUXSmoothPatch[] {
      return [];
    },
  };
}
