import React, { useEffect } from "react";
import TestRenderer, { act } from "react-test-renderer";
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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_react",
  seq,
  ts: 1760000040000 + seq,
  ...overrides,
});

function projectionEvents(): AgentUXEvent[] {
  return [
    agentUXEventBuilders.runStarted(meta(1), { title: "React wrapper" }),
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
      delta: "Hello React",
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
    agentUXEventBuilders.textStarted(meta(4, { messageId: "msg_developer", visibility: "developer" }), {
      textId: "txt_developer",
      role: "assistant",
    }),
    agentUXEventBuilders.textDelta(meta(5, { messageId: "msg_developer", visibility: "developer" }), {
      textId: "txt_developer",
      delta: "Developer visible",
    }),
  ];
}

describe("@agent-ux/react hooks", () => {
  it("replays canonical Agent UX events into deterministic render-core view models", () => {
    const snapshots: UseAgentUXReplayResult[] = [];

    function Probe({ events }: { events: AgentUXEvent[] }) {
      const result = useAgentUXReplay(events);
      snapshots.push(result);
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Probe, { events: projectionEvents() }));
    });

    const first = snapshots.at(-1);
    expect(first?.state.runs.run_react?.lastSeq).toBe(5);
    expect(first?.viewModel).toMatchObject({
      runId: "run_react",
      title: "React wrapper",
      status: "error",
      visibleMessages: [{ id: "msg_1", text: "Hello React" }],
      activeTools: [{ id: "tool_1", status: "created" }],
      errors: [{ code: "MODEL_ERROR", message: "The model failed." }],
    });
    expect(first?.viewModel.timeline.map((item) => item.kind)).toEqual([
      "tool",
      "message",
      "error",
    ]);

    act(() => {
      renderer.update(React.createElement(Probe, { events: projectionEvents() }));
    });

    const second = snapshots.at(-1);
    expect(second?.state).toEqual(first?.state);
    expect(second?.viewModel).toEqual(first?.viewModel);
  });

  it("keeps the runtime stable across rerenders while policy changes reproject the view model", () => {
    const runtimes: AgentUXRuntime[] = [];
    const visibleMessageTexts: string[][] = [];

    function Probe({ showDeveloper }: { showDeveloper: boolean }) {
      const runtime = useAgentUXRuntime();
      const viewModel = useAgentUXViewModel(runtime, {
        policy: {
          visibility: { show: showDeveloper ? "developer" : "user" },
        },
      });

      useEffect(() => {
        runtime.replay(visibilityEvents());
      }, [runtime]);

      runtimes.push(runtime);
      visibleMessageTexts.push(viewModel.visibleMessages.map((message) => message.text));
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Probe, { showDeveloper: false }));
    });

    expect(runtimes.at(-1)).toBe(runtimes[0]);
    expect(visibleMessageTexts.at(-1)).toEqual(["User visible"]);

    act(() => {
      renderer.update(React.createElement(Probe, { showDeveloper: true }));
    });

    expect(runtimes.at(-1)).toBe(runtimes[0]);
    expect(visibleMessageTexts.at(-1)).toEqual(["User visible", "Developer visible"]);
  });

  it("unsubscribes from the runtime store when a view model consumer unmounts", () => {
    let cleanupCalled = 0;
    const runtime = createRuntimeStub(() => {
      cleanupCalled += 1;
    });

    function Probe() {
      useAgentUXViewModel(runtime);
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });

    expect(cleanupCalled).toBe(0);

    act(() => {
      renderer.unmount();
    });

    expect(cleanupCalled).toBe(1);
  });

  it("uses a supplied replay runtime without creating an unused internal runtime", () => {
    const externalRuntime = createRuntimeStub(() => {});
    let nowReads = 0;

    const runtimeOptions = {
      get now() {
        nowReads += 1;
        return () => 1760000049999;
      },
    };

    function Probe() {
      useAgentUXReplay(projectionEvents(), {
        runtime: externalRuntime,
        runtimeOptions,
      });
      return null;
    }

    act(() => {
      TestRenderer.create(React.createElement(Probe));
    });

    expect(nowReads).toBe(0);
    expect(externalRuntime.getState().runs.run_react?.lastSeq).toBe(5);
  });

  it("keeps historical message references stable while the active message updates", () => {
    const splits: ReturnType<typeof useAgentUXMessageSplit>[] = [];
    const finishedMessage = messageItem({
      id: "msg_done",
      text: "Done",
      streaming: false,
      updatedAt: 10,
    });

    function Probe({ activeText }: { activeText: string }) {
      splits.push(
        useAgentUXMessageSplit([
          { ...finishedMessage },
          messageItem({
            id: "msg_active",
            text: activeText,
            streaming: true,
            updatedAt: activeText.length,
          }),
        ]),
      );
      return null;
    }

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Probe, { activeText: "Hel" }));
    });
    act(() => {
      renderer.update(React.createElement(Probe, { activeText: "Hello" }));
    });

    expect(splits[0]).toMatchObject({
      historical: [{ id: "msg_done", text: "Done" }],
      active: { id: "msg_active", text: "Hel" },
    });
    expect(splits[1]).toMatchObject({
      historical: [{ id: "msg_done", text: "Done" }],
      active: { id: "msg_active", text: "Hello" },
    });
    expect(splits[1]?.historical).toBe(splits[0]?.historical);
    expect(splits[1]?.active).not.toBe(splits[0]?.active);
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

  return {
    dispatch(event) {
      state = replayAgentUXEvents([event], {});
    },
    dispatchMany(events) {
      state = replayAgentUXEvents(events, {});
    },
    getState(): AgentUXState {
      return state;
    },
    subscribe() {
      return onUnsubscribe;
    },
    reset() {
      state = createInitialAgentUXState();
    },
    replay(events) {
      state = replayAgentUXEvents(events, {});
    },
    tick(): AgentUXSmoothPatch[] {
      return [];
    },
    flush(): AgentUXSmoothPatch[] {
      return [];
    },
  };
}
