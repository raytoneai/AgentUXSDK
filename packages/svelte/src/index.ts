import { derived, readable, type Readable, type Unsubscriber } from "svelte/store";

import type { AgentUXEvent } from "@agent-ux/protocol";
import {
  createAgentUXViewModel,
  splitAgentUXMessages,
  type AgentUXMessageSplit,
  type AgentUXMessageTimelineItem,
  type AgentUXViewModel,
  type AgentUXViewModelOptions,
} from "@agent-ux/render-core";
import {
  createAgentUXRuntime as createRuntime,
  type AgentUXRuntime,
  type AgentUXRuntimeOptions,
  type AgentUXState,
} from "@agent-ux/runtime";

export type CreateAgentUXRuntimeOptions = AgentUXRuntimeOptions;

export type CreateAgentUXViewModelStoreOptions = AgentUXViewModelOptions;

export type ReadableOrValue<T> = Readable<T> | T;

export type CreateAgentUXReplayStoreOptions = {
  runtime?: AgentUXRuntime;
  runtimeOptions?: CreateAgentUXRuntimeOptions;
  viewModel?: ReadableOrValue<CreateAgentUXViewModelStoreOptions | undefined>;
};

export type CreateAgentUXReplayStoreResult = {
  runtime: AgentUXRuntime;
  state: Readable<AgentUXState>;
  viewModel: Readable<AgentUXViewModel>;
  destroy(): void;
};

export { splitAgentUXMessages };
export type { AgentUXMessageSplit };

export function createAgentUXRuntime(
  options: CreateAgentUXRuntimeOptions = {},
): AgentUXRuntime {
  return createRuntime(options);
}

export function createAgentUXStateStore(runtime: AgentUXRuntime): Readable<AgentUXState> {
  return readable(runtime.getState(), (set) => {
    set(runtime.getState());
    return runtime.subscribe(set);
  });
}

export function createAgentUXViewModelStore(
  runtime: AgentUXRuntime,
  options: ReadableOrValue<CreateAgentUXViewModelStoreOptions | undefined> = {},
): Readable<AgentUXViewModel> {
  const state = createAgentUXStateStore(runtime);
  const optionStore = toReadable(options);

  return derived([state, optionStore], ([$state, $options]) =>
    createAgentUXViewModel($state, $options),
  );
}

export function createAgentUXReplayStore(
  events: ReadableOrValue<readonly AgentUXEvent[]>,
  options: CreateAgentUXReplayStoreOptions = {},
): CreateAgentUXReplayStoreResult {
  const runtime = options.runtime ?? createAgentUXRuntime(options.runtimeOptions);
  const state = createAgentUXStateStore(runtime);
  const viewModel = createAgentUXViewModelStore(runtime, options.viewModel);
  const unsubscribe = toReadable(events).subscribe((nextEvents) => {
    runtime.replay([...nextEvents]);
  });

  return {
    runtime,
    state,
    viewModel,
    destroy: once(unsubscribe),
  };
}

export function createAgentUXMessageSplitStore<TMessage extends AgentUXMessageTimelineItem>(
  messages: ReadableOrValue<readonly TMessage[]>,
): Readable<AgentUXMessageSplit<TMessage>> {
  let previous: AgentUXMessageSplit<TMessage> | undefined;

  return derived(toReadable(messages), ($messages) => {
    const next = splitAgentUXMessages($messages);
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

function toReadable<T>(value: ReadableOrValue<T>): Readable<T> {
  if (isReadable(value)) {
    return value;
  }

  return readable(value);
}

function isReadable<T>(value: ReadableOrValue<T>): value is Readable<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "subscribe" in value &&
    typeof value.subscribe === "function"
  );
}

function once(unsubscribe: Unsubscriber): Unsubscriber {
  let active = true;

  return () => {
    if (!active) {
      return;
    }

    active = false;
    unsubscribe();
  };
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
