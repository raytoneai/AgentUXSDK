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

function useAgentUXState(runtime: AgentUXRuntime): AgentUXState {
  const subscribe = useCallback(
    (onStoreChange: () => void) => runtime.subscribe(onStoreChange),
    [runtime],
  );
  const getSnapshot = useCallback(() => runtime.getState(), [runtime]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
