import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import type { AgentUXEvent } from "@agent-ux/protocol";
import {
  createAgentUXViewModel,
  type AgentUXMessageTimelineItem,
  type AgentUXViewModel,
  type AgentUXViewModelOptions,
} from "@agent-ux/render-core";
import {
  createAgentUXRuntime,
  type AgentUXRuntime,
  type AgentUXRuntimeOptions,
  type AgentUXState,
} from "@agent-ux/runtime";

export type UseAgentUXRuntimeOptions = AgentUXRuntimeOptions;

export type UseAgentUXViewModelOptions = AgentUXViewModelOptions;

export type UseAgentUXReplayOptions = {
  runtime?: AgentUXRuntime;
  runtimeOptions?: UseAgentUXRuntimeOptions;
  viewModel?: UseAgentUXViewModelOptions;
};

export type UseAgentUXReplayResult = {
  runtime: AgentUXRuntime;
  state: AgentUXState;
  viewModel: AgentUXViewModel;
};

export type AgentUXMessageSplit<
  TMessage extends AgentUXMessageTimelineItem = AgentUXMessageTimelineItem,
> = {
  historical: TMessage[];
  active?: TMessage;
};

export function useAgentUXRuntime(
  options: UseAgentUXRuntimeOptions = {},
): AgentUXRuntime {
  const runtimeRef = useRef<AgentUXRuntime | undefined>(undefined);

  if (!runtimeRef.current) {
    runtimeRef.current = createAgentUXRuntime(options);
  }

  return runtimeRef.current;
}

export function useAgentUXViewModel(
  runtime: AgentUXRuntime,
  options: UseAgentUXViewModelOptions = {},
): AgentUXViewModel {
  const state = useAgentUXState(runtime);

  return useMemo(
    () => createAgentUXViewModel(state, options),
    [state, options],
  );
}

export function useAgentUXReplay(
  events: readonly AgentUXEvent[],
  options: UseAgentUXReplayOptions = {},
): UseAgentUXReplayResult {
  const internalRuntimeRef = useRef<AgentUXRuntime | undefined>(undefined);
  const runtime =
    options.runtime ??
    (internalRuntimeRef.current ??= createAgentUXRuntime(options.runtimeOptions));
  const state = useAgentUXState(runtime);
  const viewModel = useMemo(
    () => createAgentUXViewModel(state, options.viewModel),
    [state, options.viewModel],
  );

  useEffect(() => {
    runtime.replay([...events]);
  }, [events, runtime]);

  return {
    runtime,
    state,
    viewModel,
  };
}

export function splitAgentUXMessages<TMessage extends AgentUXMessageTimelineItem>(
  messages: readonly TMessage[],
): AgentUXMessageSplit<TMessage> {
  let activeIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.streaming) {
      activeIndex = index;
      break;
    }
  }

  if (activeIndex === -1) {
    return {
      historical: [...messages],
    };
  }

  return {
    historical: messages.filter((_, index) => index !== activeIndex),
    active: messages[activeIndex],
  };
}

export function useAgentUXMessageSplit<TMessage extends AgentUXMessageTimelineItem>(
  messages: readonly TMessage[],
): AgentUXMessageSplit<TMessage> {
  const previousRef = useRef<AgentUXMessageSplit<TMessage> | undefined>(undefined);

  return useMemo(() => {
    const next = splitAgentUXMessages(messages);
    const previous = previousRef.current;
    const historical = previous && sameHistoricalMessages(previous.historical, next.historical)
      ? previous.historical
      : next.historical;
    const stable = {
      historical,
      active: next.active,
    };
    previousRef.current = stable;
    return stable;
  }, [messages]);
}

function useAgentUXState(runtime: AgentUXRuntime): AgentUXState {
  const subscribe = useCallback(
    (onStoreChange: () => void) => runtime.subscribe(onStoreChange),
    [runtime],
  );
  const getSnapshot = useCallback(() => runtime.getState(), [runtime]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function sameHistoricalMessages<TMessage extends AgentUXMessageTimelineItem>(
  left: readonly TMessage[],
  right: readonly TMessage[],
): boolean {
  return (
    left.length === right.length &&
    left.every((message, index) => sameMessageForSplit(message, right[index]))
  );
}

function sameMessageForSplit(
  left: AgentUXMessageTimelineItem,
  right: AgentUXMessageTimelineItem | undefined,
): boolean {
  return (
    right !== undefined &&
    left.id === right.id &&
    left.text === right.text &&
    left.streaming === right.streaming &&
    left.updatedAt === right.updatedAt
  );
}
