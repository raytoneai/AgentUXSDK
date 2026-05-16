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
