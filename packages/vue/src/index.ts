import {
  computed,
  getCurrentScope,
  onScopeDispose,
  shallowRef,
  toValue,
  watchEffect,
  type ComputedRef,
  type MaybeRefOrGetter,
  type ShallowRef,
} from "vue";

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
  viewModel?: MaybeRefOrGetter<UseAgentUXViewModelOptions | undefined>;
};

export type UseAgentUXReplayResult = {
  runtime: AgentUXRuntime;
  state: ShallowRef<AgentUXState>;
  viewModel: ComputedRef<AgentUXViewModel>;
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
  return createAgentUXRuntime(options);
}

export function useAgentUXState(runtime: AgentUXRuntime): ShallowRef<AgentUXState> {
  const state = shallowRef(runtime.getState()) as ShallowRef<AgentUXState>;
  const unsubscribe = runtime.subscribe((nextState) => {
    state.value = nextState;
  });

  if (getCurrentScope()) {
    onScopeDispose(unsubscribe);
  }

  return state;
}

export function useAgentUXViewModel(
  runtime: AgentUXRuntime,
  options: MaybeRefOrGetter<UseAgentUXViewModelOptions | undefined> = {},
): ComputedRef<AgentUXViewModel> {
  const state = useAgentUXState(runtime);

  return computed(() => createAgentUXViewModel(state.value, toValue(options)));
}

export function useAgentUXReplay(
  events: MaybeRefOrGetter<readonly AgentUXEvent[]>,
  options: UseAgentUXReplayOptions = {},
): UseAgentUXReplayResult {
  const runtime = options.runtime ?? createAgentUXRuntime(options.runtimeOptions);
  const state = useAgentUXState(runtime);
  const viewModel = computed(() =>
    createAgentUXViewModel(state.value, toValue(options.viewModel)),
  );

  watchEffect(
    () => {
      runtime.replay([...toValue(events)]);
    },
    { flush: "sync" },
  );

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
  messages: MaybeRefOrGetter<readonly TMessage[]>,
): ComputedRef<AgentUXMessageSplit<TMessage>> {
  let previous: AgentUXMessageSplit<TMessage> | undefined;

  return computed(() => {
    const next = splitAgentUXMessages(toValue(messages));
    const historical = previous && sameHistoricalMessages(previous.historical, next.historical)
      ? previous.historical
      : next.historical;
    const stable = {
      historical,
      active: next.active,
    };
    previous = stable;
    return stable;
  });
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
