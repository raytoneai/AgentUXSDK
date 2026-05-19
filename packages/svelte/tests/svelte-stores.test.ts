import { derived, get, writable } from "svelte/store";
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
import type { AgentUXViewModelOptions } from "@agent-ux/render-core";
import type { AgentUXMessageTimelineItem } from "@agent-ux/render-core";

import {
  createAgentUXMessageSplitStore,
  createAgentUXReplayStore,
  createAgentUXRuntime,
  createAgentUXStateStore,
  createAgentUXViewModelStore,
  type CreateAgentUXReplayStoreResult,
} from "../src/index";

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_svelte",
  seq,
  ts: 1760000060000 + seq,
  ...overrides,
});

function projectionEvents(): AgentUXEvent[] {
  return [
    agentUXEventBuilders.runStarted(meta(1), { title: "Svelte wrapper" }),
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
      delta: "Hello Svelte",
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

describe("@agent-ux/svelte stores", () => {
  it("replays canonical Agent UX events into deterministic render-core view model stores", () => {
    const result: CreateAgentUXReplayStoreResult = createAgentUXReplayStore(projectionEvents());

    expect(get(result.state).runs.run_svelte?.lastSeq).toBe(5);
    expect(get(result.viewModel)).toMatchObject({
      runId: "run_svelte",
      title: "Svelte wrapper",
      status: "error",
      visibleMessages: [{ id: "msg_1", text: "Hello Svelte" }],
      activeTools: [{ id: "tool_1", status: "created" }],
      errors: [{ code: "MODEL_ERROR", message: "The model failed." }],
    });
    expect(get(result.viewModel).timeline.map((item) => item.kind)).toEqual([
      "tool",
      "message",
      "error",
    ]);

    result.runtime.replay(projectionEvents());

    expect(get(result.state).runs.run_svelte?.lastSeq).toBe(5);
    expect(get(result.viewModel).visibleMessages.map((message) => message.text)).toEqual([
      "Hello Svelte",
    ]);

    result.destroy();
  });

  it("keeps the runtime stable while readable policy options reproject the view model", () => {
    const runtime = createAgentUXRuntime();
    const showDeveloper = writable(false);
    const viewModel = createAgentUXViewModelStore(
      runtime,
      derived(
        showDeveloper,
        ($showDeveloper): AgentUXViewModelOptions => ({
          policy: {
            visibility: { show: $showDeveloper ? "developer" : "user" },
          },
        }),
      ),
    );

    runtime.replay(visibilityEvents());

    expect(get(viewModel).visibleMessages.map((message) => message.text)).toEqual([
      "User visible",
    ]);

    const initialRuntime = runtime;
    showDeveloper.set(true);

    expect(get(viewModel).visibleMessages.map((message) => message.text)).toEqual([
      "User visible",
      "Developer visible",
    ]);
    expect(runtime).toBe(initialRuntime);
  });

  it("unsubscribes from the runtime store when the last Svelte subscriber unsubscribes", () => {
    let cleanupCalled = 0;
    const runtime = createRuntimeStub(() => {
      cleanupCalled += 1;
    });
    const state = createAgentUXStateStore(runtime);

    const unsubscribe = state.subscribe(() => {});

    expect(cleanupCalled).toBe(0);

    unsubscribe();

    expect(cleanupCalled).toBe(1);
  });

  it("uses a supplied replay runtime without creating an unused internal runtime", () => {
    const externalRuntime = createRuntimeStub(() => {});
    let nowReads = 0;

    const runtimeOptions = {
      get now() {
        nowReads += 1;
        return () => 1760000069999;
      },
    };

    const result = createAgentUXReplayStore(projectionEvents(), {
      runtime: externalRuntime,
      runtimeOptions,
    });

    expect(nowReads).toBe(0);
    expect(externalRuntime.getState().runs.run_svelte?.lastSeq).toBe(5);

    result.destroy();
  });

  it("keeps historical message references stable while the active message updates", () => {
    const finishedMessage = messageItem({
      id: "msg_done",
      text: "Done",
      streaming: false,
      updatedAt: 10,
    });
    const messages = writable([
      { ...finishedMessage },
      messageItem({
        id: "msg_active",
        text: "Hel",
        streaming: true,
        updatedAt: 3,
      }),
    ]);
    const split = createAgentUXMessageSplitStore(messages);
    const first = get(split);

    expect(first).toMatchObject({
      historical: [{ id: "msg_done", text: "Done" }],
      active: { id: "msg_active", text: "Hel" },
    });

    messages.set([
      { ...finishedMessage },
      messageItem({
        id: "msg_active",
        text: "Hello",
        streaming: true,
        updatedAt: 5,
      }),
    ]);
    const second = get(split);

    expect(second).toMatchObject({
      historical: [{ id: "msg_done", text: "Done" }],
      active: { id: "msg_active", text: "Hello" },
    });
    expect(second.historical).toBe(first.historical);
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
