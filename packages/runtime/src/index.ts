import {
  parseAgentUXEvent,
  validateAgentUXEvent,
  type AgentUXAssessment,
  type AgentUXEvent,
  type AgentUXEventType,
  type AgentUXHeartbeatContext,
  type AgentUXPayloadMetadata,
  type AgentUXStepScope,
  type ReasoningSummaryKind,
  type ReasoningDeltaKind,
  type ReasoningPrivateKind,
  type AgentUXUsage,
  type AgentUXValidationIssue,
  type AgentUXVisibility,
  type ArtifactKind,
  type CapabilityDetachedReason,
  type CapabilityItem,
  type CapabilityKind,
  type CapabilitySource,
  type RunErrorCategory,
  type StepKind,
  type TerminalStatus,
  type TextFormat,
  type TextRole,
} from "@agent-ux/protocol";

export type AgentUXRunStatus =
  | "idle"
  | "running"
  | "awaiting_input"
  | "cancelling"
  | "finished"
  | "error";
export type AgentUXMessageStatus = "streaming" | "finished" | "error";
export type AgentUXStepStatus = "running" | TerminalStatus;
export type AgentUXToolCallStatus =
  | "created"
  | "args_streaming"
  | "awaiting_approval"
  | "running"
  | "success"
  | "error"
  | "cancelled";
export type AgentUXArtifactStatus = "created" | "streaming" | TerminalStatus;
export type AgentUXCapabilityStatus = "attached" | "suggested" | "detached";

export type AgentUXConnectionState = {
  status: "active";
  lastEventAt: number;
  lastHeartbeatAt?: number;
};

export type AgentUXSequenceGap = {
  expectedSeq: number;
  receivedSeq: number;
};

export type AgentUXDroppedEvent = {
  seq: number;
  type: AgentUXEventType;
  reason: "duplicate_or_old";
};

export type AgentUXLateEvent = {
  seq: number;
  type: AgentUXEventType;
  terminalStatus: "finished" | "error";
};

export type AgentUXRunOrderingState = {
  gaps: AgentUXSequenceGap[];
  droppedEvents: AgentUXDroppedEvent[];
  lateEvents: AgentUXLateEvent[];
};

export type AgentUXErrorState = {
  code: string;
  category?: RunErrorCategory;
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
  source: "run" | "tool";
  toolCallId?: string;
  createdAt: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXTextState = {
  textId: string;
  messageId: string;
  status: AgentUXMessageStatus;
  text: string;
  visibleText: string;
  format: TextFormat;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXMessageState = {
  messageId: string;
  role: TextRole | "user" | "system";
  status: AgentUXMessageStatus;
  text: string;
  visibleText: string;
  format: TextFormat;
  textIds: string[];
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXStepState = {
  stepId: string;
  label: string;
  kind?: StepKind;
  scope?: AgentUXStepScope;
  status: AgentUXStepStatus;
  summary?: string;
  assessment?: AgentUXAssessment;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXReasoningState = {
  reasoningId: string;
  status: "thinking" | "planning" | "checking" | "using_tools" | "summarizing" | "done";
  label?: string;
  summary?: string;
  summaryKind?: ReasoningSummaryKind | ReasoningDeltaKind;
  providerRaw?: boolean;
  hasPublicSignal?: boolean;
  privateContinuations?: AgentUXReasoningPrivateContinuationState[];
  collapsed: boolean;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXReasoningPrivateContinuationState = {
  kind: ReasoningPrivateKind;
  value: string;
  provider?: string;
  createdAt: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXToolCallProgressState = {
  label: string;
  current?: number;
  total?: number;
};

export type AgentUXToolCallState = {
  toolCallId: string;
  name: string;
  title?: string;
  description?: string;
  status: AgentUXToolCallStatus;
  argsText: string;
  args?: unknown;
  approvalPrompt?: string;
  approvalCorrelationId?: string;
  argsPreview?: unknown;
  progress?: AgentUXToolCallProgressState;
  result?: unknown;
  resultPreview?: string;
  error?: AgentUXErrorState;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXArtifactDeltaRecord = {
  delta: unknown;
  format?: "text" | "json" | "binary-ref" | "custom";
  createdAt: number;
};

export type AgentUXArtifactState = {
  artifactId: string;
  kind: ArtifactKind;
  title?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
  status: AgentUXArtifactStatus;
  content?: string;
  deltas: AgentUXArtifactDeltaRecord[];
  uri?: string;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXCapabilityState = {
  capabilityId: string;
  kind: CapabilityKind;
  source: CapabilitySource;
  title: string;
  description?: string;
  items?: CapabilityItem[];
  metadata?: AgentUXPayloadMetadata;
  status: AgentUXCapabilityStatus;
  suggestedReason?: string;
  detachedReason?: CapabilityDetachedReason;
  detachedMessage?: string;
  createdAt: number;
  updatedAt: number;
  detachedAt?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXAwaitingInputState = {
  reason: Extract<AgentUXEvent, { type: "run.awaiting_input" }>["payload"]["reason"];
  message?: string;
  metadata?: AgentUXPayloadMetadata;
  resume?: Extract<AgentUXEvent, { type: "run.awaiting_input" }>["payload"]["resume"];
  createdAt: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXStatePatchRecord = {
  patch: unknown;
  format: "json-patch" | "merge-patch" | "custom";
  createdAt: number;
};

export type AgentUXRunState = {
  runId: string;
  status: AgentUXRunStatus;
  title?: string;
  startedAt?: number;
  updatedAt?: number;
  finishedAt?: number;
  lastSeq: number;
  usage?: AgentUXUsage;
  assessment?: AgentUXAssessment;
  awaitingInput?: AgentUXAwaitingInputState;
  heartbeatContext?: AgentUXHeartbeatContext;
  metadata?: Record<string, unknown>;
  messages: Record<string, AgentUXMessageState>;
  texts: Record<string, AgentUXTextState>;
  steps: Record<string, AgentUXStepState>;
  reasoning: Record<string, AgentUXReasoningState>;
  tools: Record<string, AgentUXToolCallState>;
  artifacts: Record<string, AgentUXArtifactState>;
  capabilities: Record<string, AgentUXCapabilityState>;
  errors: AgentUXErrorState[];
  state?: unknown;
  statePatches: AgentUXStatePatchRecord[];
  ordering: AgentUXRunOrderingState;
};

export type AgentUXState = {
  runs: Record<string, AgentUXRunState>;
  activeRunId?: string;
  connection?: AgentUXConnectionState;
};

export type AgentUXReducerPolicy = {
  collapseReasoningAfterFinish?: boolean;
};

export type AgentUXReducer = (state: AgentUXState, event: AgentUXEvent) => AgentUXState;

export type AgentUXSmootherOptions = {
  mode: "none" | "char" | "word" | "sentence" | "cjk";
  tickMs: number;
  minChunkChars?: number;
  maxChunkChars?: number;
  maxDelayMs?: number;
};

export type AgentUXSmoothPatch = {
  textId: string;
  delta: string;
};

export type AgentUXSmoother = {
  enqueue(textId: string, delta: string): void;
  flush(textId?: string): void;
  tick(now: number): AgentUXSmoothPatch[];
  reset(): void;
};

export type AgentUXRuntimeOptions = {
  reducer?: AgentUXReducer;
  smoother?: AgentUXSmoother;
  reducerPolicy?: AgentUXReducerPolicy;
  now?: () => number;
};

export type AgentUXApplyEventOptions = {
  reducer?: AgentUXReducer;
  reducerPolicy?: AgentUXReducerPolicy;
  smoothText?: boolean;
};

export type AgentUXApplyEventResult = {
  state: AgentUXState;
  applied: boolean;
  reason?: "duplicate_or_old" | "late_after_terminal";
};

export type AgentUXRuntime = {
  dispatch(event: AgentUXEvent): void;
  dispatchMany(events: AgentUXEvent[]): void;
  getState(): AgentUXState;
  subscribe(listener: (state: AgentUXState) => void): () => void;
  reset(): void;
  replay(events: AgentUXEvent[]): void;
  tick(now?: number): AgentUXSmoothPatch[];
  flush(textId?: string): AgentUXSmoothPatch[];
};

export class AgentUXRuntimeValidationError extends Error {
  readonly issues: AgentUXValidationIssue[];

  constructor(issues: AgentUXValidationIssue[]) {
    super("Invalid Agent UX event.");
    this.name = "AgentUXRuntimeValidationError";
    this.issues = issues;
  }
}

const defaultReducerPolicy: Required<AgentUXReducerPolicy> = {
  collapseReasoningAfterFinish: true,
};

export function createInitialAgentUXState(): AgentUXState {
  return { runs: {} };
}

export function parseAgentUXEventJSONL(input: string): AgentUXEvent[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => parseAgentUXEvent(line));
}

export function replayAgentUXEvents(
  events: AgentUXEvent[],
  options: AgentUXApplyEventOptions = {},
): AgentUXState {
  return events.reduce(
    (state, event) => applyAgentUXEvent(state, event, options).state,
    createInitialAgentUXState(),
  );
}

export function reduceAgentUXEvent(state: AgentUXState, event: AgentUXEvent): AgentUXState {
  return applyAgentUXEvent(state, event).state;
}

export function applyAgentUXEvent(
  state: AgentUXState,
  event: AgentUXEvent,
  options: AgentUXApplyEventOptions = {},
): AgentUXApplyEventResult {
  assertValidEvent(event);

  const existingRun = state.runs[event.runId] ?? createRunState(event.runId);

  if (event.seq <= existingRun.lastSeq) {
    const run = appendDroppedEvent(existingRun, event);
    return {
      state: putRun(state, run),
      applied: false,
      reason: "duplicate_or_old",
    };
  }

  let run = existingRun;
  if (event.seq > run.lastSeq + 1) {
    run = appendSequenceGap(run, {
      expectedSeq: run.lastSeq + 1,
      receivedSeq: event.seq,
    });
  }

  if (run.status === "awaiting_input" && event.type !== "heartbeat" && event.type !== "run.awaiting_input") {
    run = {
      ...run,
      status: "running",
      awaitingInput: undefined,
    };
  }

  if (isTerminalRunStatus(run.status) && event.type !== "heartbeat") {
    // Late events advance lastSeq so resume/dedupe stays correct, but they do not mutate business state.
    const nextRun = stampRun(
      appendLateEvent(run, {
        seq: event.seq,
        type: event.type,
        terminalStatus: run.status,
      }),
      event,
    );

    return {
      state: putRun(withConnection(state, event), nextRun),
      applied: false,
      reason: "late_after_terminal",
    };
  }

  const preparedState = putRun(state, run);
  if (options.reducer) {
    const reducedState = options.reducer(preparedState, event);
    const reducedRun = reducedState.runs[event.runId] ?? run;
    return {
      state: putRun(withConnection(reducedState, event), stampRun(reducedRun, event)),
      applied: true,
    };
  }

  return {
    state: putRun(withConnection(preparedState, event), reduceRunEvent(run, event, options)),
    applied: true,
  };
}

export function createAgentUXRuntime(options: AgentUXRuntimeOptions = {}): AgentUXRuntime {
  const listeners = new Set<(state: AgentUXState) => void>();
  const now = options.now ?? (() => Date.now());
  let state = createInitialAgentUXState();

  const notify = () => {
    for (const listener of listeners) {
      listener(state);
    }
  };

  const setState = (nextState: AgentUXState) => {
    if (nextState === state) {
      return;
    }

    state = nextState;
    notify();
  };

  const applyPatches = (patches: AgentUXSmoothPatch[]) => {
    if (patches.length === 0) {
      return;
    }

    setState(patches.reduce(applySmoothPatch, state));
  };

  const dispatch = (event: AgentUXEvent) => {
    const result = applyAgentUXEvent(state, event, {
      reducer: options.reducer,
      reducerPolicy: options.reducerPolicy,
      smoothText: options.smoother !== undefined,
    });

    if (result.applied && options.smoother && event.type === "text.delta") {
      options.smoother.enqueue(event.payload.textId, event.payload.delta);
    }

    setState(result.state);
  };

  const dispatchMany = (events: AgentUXEvent[]) => {
    for (const event of events) {
      dispatch(event);
    }
  };

  const reset = () => {
    options.smoother?.reset();
    setState(createInitialAgentUXState());
  };

  const tick = (timestamp = now()) => {
    const patches = options.smoother?.tick(timestamp) ?? [];
    applyPatches(patches);
    return patches;
  };

  const flush = (textId?: string) => {
    if (!options.smoother) {
      return [];
    }

    options.smoother.flush(textId);
    const patches: AgentUXSmoothPatch[] = [];
    while (true) {
      const batch = options.smoother.tick(Number.POSITIVE_INFINITY);
      if (batch.length === 0) {
        break;
      }
      patches.push(...batch);
    }
    applyPatches(patches);
    return patches;
  };

  return {
    dispatch,
    dispatchMany,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset,
    replay(events) {
      reset();
      dispatchMany(events);
    },
    tick,
    flush,
  };
}

export function createAgentUXSmoother(options: AgentUXSmootherOptions): AgentUXSmoother {
  const queues = new Map<string, { pending: string; nextAt: number }>();
  const tickMs = Math.max(0, options.tickMs);
  const maxChunkChars = Math.max(1, options.maxChunkChars ?? defaultChunkSize(options.mode));
  const minChunkChars = Math.max(1, options.minChunkChars ?? 1);

  const takePatch = (textId: string, entry: { pending: string; nextAt: number }, now: number) => {
    if (entry.pending.length === 0 || now < entry.nextAt) {
      return undefined;
    }

    const delta = takeChunk(entry.pending, options.mode, minChunkChars, maxChunkChars);
    entry.pending = entry.pending.slice(delta.length);
    entry.nextAt = now + tickMs;

    if (entry.pending.length === 0) {
      queues.delete(textId);
    } else {
      queues.set(textId, entry);
    }

    return { textId, delta };
  };

  return {
    enqueue(textId, delta) {
      if (delta.length === 0) {
        return;
      }

      const existing = queues.get(textId);
      queues.set(textId, {
        pending: `${existing?.pending ?? ""}${delta}`,
        nextAt: existing?.nextAt ?? 0,
      });
    },
    flush(textId) {
      if (textId !== undefined) {
        const entry = queues.get(textId);
        if (entry) {
          queues.set(textId, { ...entry, nextAt: 0 });
        }
        return;
      }

      for (const [id, entry] of queues) {
        queues.set(id, { ...entry, nextAt: 0 });
      }
    },
    tick(now) {
      const patches: AgentUXSmoothPatch[] = [];

      for (const [textId, entry] of [...queues.entries()]) {
        const patch = takePatch(textId, entry, now);
        if (patch) {
          patches.push(patch);
        }
      }

      return patches;
    },
    reset() {
      queues.clear();
    },
  };
}

function reduceRunEvent(
  run: AgentUXRunState,
  event: AgentUXEvent,
  options: AgentUXApplyEventOptions,
): AgentUXRunState {
  const policy = { ...defaultReducerPolicy, ...options.reducerPolicy };

  switch (event.type) {
    case "run.started":
      return stampRun(
        {
          ...run,
          status: "running",
          title: event.payload.title ?? run.title,
          startedAt: run.startedAt ?? event.ts,
          updatedAt: event.ts,
          metadata: event.payload.metadata ?? run.metadata,
        },
        event,
      );
    case "run.finished":
      return stampRun(
        {
          ...run,
          status: "finished",
          finishedAt: event.ts,
          updatedAt: event.ts,
          usage: event.payload.usage ?? run.usage,
          assessment: event.payload.assessment ?? run.assessment,
          awaitingInput: undefined,
          metadata: event.payload.metadata ?? run.metadata,
        },
        event,
      );
    case "run.error": {
      const error = runErrorToState(event);
      return stampRun(
        {
          ...run,
          status: "error",
          finishedAt: event.ts,
          updatedAt: event.ts,
          awaitingInput: undefined,
          errors: [...run.errors, error],
        },
        event,
      );
    }
    case "run.awaiting_input":
      return stampRun(
        {
          ...run,
          status: "awaiting_input",
          updatedAt: event.ts,
          assessment: event.payload.assessment ?? run.assessment,
          awaitingInput: awaitingInputToState(event),
          metadata: event.payload.metadata ?? run.metadata,
        },
        event,
      );
    case "step.started":
      return stampRun(upsertStepStarted(run, event), event);
    case "step.finished":
      return stampRun(upsertStepFinished(run, event), event);
    case "text.started":
      return stampRun(upsertText(run, event, { smoothText: options.smoothText ?? false }), event);
    case "text.delta":
      return stampRun(upsertText(run, event, { smoothText: options.smoothText ?? false }), event);
    case "text.finished":
      return stampRun(upsertText(run, event, { smoothText: options.smoothText ?? false }), event);
    case "reasoning.status":
      return stampRun(upsertReasoningStatus(run, event), event);
    case "reasoning.summary":
      return stampRun(upsertReasoningSummary(run, event), event);
    case "reasoning.delta":
      return stampRun(upsertReasoningDelta(run, event), event);
    case "reasoning.private":
      return stampRun(upsertReasoningPrivate(run, event), event);
    case "reasoning.finished":
      return stampRun(upsertReasoningFinished(run, event, policy), event);
    case "tool.call.started":
      return stampRun(upsertToolStarted(run, event), event);
    case "tool.call.args.delta":
      return stampRun(upsertToolArgsDelta(run, event), event);
    case "tool.call.awaiting_approval":
      return stampRun(upsertToolAwaitingApproval(run, event), event);
    case "tool.call.running":
      return stampRun(upsertToolRunning(run, event), event);
    case "tool.call.progress":
      return stampRun(upsertToolProgress(run, event), event);
    case "tool.call.result":
      return stampRun(upsertToolResult(run, event), event);
    case "tool.call.error":
      return stampRun(upsertToolError(run, event), event);
    case "tool.call.finished":
      return stampRun(upsertToolFinished(run, event), event);
    case "state.snapshot":
      return stampRun(
        {
          ...run,
          state: event.payload.state,
          updatedAt: event.ts,
        },
        event,
      );
    case "state.patch": {
      const patchRecord: AgentUXStatePatchRecord = {
        patch: event.payload.patch,
        format: event.payload.format,
        createdAt: event.ts,
      };
      return stampRun(
        {
          ...run,
          state: applyStatePatch(run.state, event.payload.patch, event.payload.format),
          statePatches: [...run.statePatches, patchRecord],
          updatedAt: event.ts,
        },
        event,
      );
    }
    case "artifact.created":
      return stampRun(upsertArtifactCreated(run, event), event);
    case "artifact.delta":
      return stampRun(upsertArtifactDelta(run, event), event);
    case "artifact.finished":
      return stampRun(upsertArtifactFinished(run, event), event);
    case "capability.attached":
      return stampRun(upsertCapabilityAttached(run, event), event);
    case "capability.detached":
      return stampRun(upsertCapabilityDetached(run, event), event);
    case "capability.suggested":
      return stampRun(upsertCapabilitySuggested(run, event), event);
    case "heartbeat":
      return stampRun(
        {
          ...run,
          heartbeatContext: event.payload.context ?? run.heartbeatContext,
          updatedAt: event.ts,
        },
        event,
      );
  }
}

function upsertStepStarted(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "step.started" }>,
): AgentUXRunState {
  const existing = run.steps[event.payload.stepId];
  const step: AgentUXStepState = {
    stepId: event.payload.stepId,
    label: event.payload.label,
    kind: event.payload.kind ?? existing?.kind,
    scope: event.payload.scope ?? existing?.scope,
    status: "running",
    summary: existing?.summary,
    assessment: existing?.assessment,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: existing?.finishedAt,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    steps: { ...run.steps, [step.stepId]: step },
  };
}

function upsertStepFinished(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "step.finished" }>,
): AgentUXRunState {
  const existing = run.steps[event.payload.stepId];
  const step: AgentUXStepState = {
    stepId: event.payload.stepId,
    label: existing?.label ?? event.payload.stepId,
    kind: existing?.kind,
    scope: existing?.scope,
    status: event.payload.status,
    summary: event.payload.summary ?? existing?.summary,
    assessment: event.payload.assessment ?? existing?.assessment,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    assessment: event.payload.assessment ?? run.assessment,
    steps: { ...run.steps, [step.stepId]: step },
  };
}

function upsertText(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "text.started" | "text.delta" | "text.finished" }>,
  options: { smoothText: boolean },
): AgentUXRunState {
  const textId = event.payload.textId;
  const existingText = run.texts[textId];
  const messageId = existingText?.messageId ?? event.messageId ?? textId;
  const existingMessage = run.messages[messageId];
  const format = event.type === "text.started" ? (event.payload.format ?? "markdown") : existingText?.format ?? "markdown";

  let text = existingText?.text ?? "";
  let visibleText = existingText?.visibleText ?? "";
  let status: AgentUXMessageStatus = existingText?.status ?? "streaming";
  let finishedAt = existingText?.finishedAt;

  if (event.type === "text.delta") {
    text += event.payload.delta;
    if (!options.smoothText) {
      visibleText += event.payload.delta;
    }
  } else if (event.type === "text.finished") {
    text = event.payload.finalText ?? text;
    if (!options.smoothText) {
      visibleText = text;
    }
    status = "finished";
    finishedAt = event.ts;
  }

  const textState: AgentUXTextState = {
    textId,
    messageId,
    status,
    text,
    visibleText,
    format,
    createdAt: existingText?.createdAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt,
    ...visibilityProperty(mergeVisibility(existingText?.visibility, event.visibility)),
  };

  const textIds = existingMessage?.textIds.includes(textId)
    ? existingMessage.textIds
    : [...(existingMessage?.textIds ?? []), textId];
  const texts = { ...run.texts, [textId]: textState };
  const messageVisibility = textIds.reduce(
    (visibility, id) => mergeVisibility(visibility, texts[id]?.visibility),
    mergeVisibility(existingMessage?.visibility, event.visibility),
  );
  const messageStatus = textIds.every((id) => texts[id]?.status === "finished")
    ? "finished"
    : "streaming";
  const message: AgentUXMessageState = {
    messageId,
    role: existingMessage?.role ?? (event.type === "text.started" ? event.payload.role : "assistant"),
    status: messageStatus,
    text: textIds.map((id) => texts[id]?.text ?? "").join(""),
    visibleText: textIds.map((id) => texts[id]?.visibleText ?? "").join(""),
    format: existingMessage?.format ?? format,
    textIds,
    createdAt: existingMessage?.createdAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: messageStatus === "finished" ? event.ts : existingMessage?.finishedAt,
    ...visibilityProperty(messageVisibility),
  };

  return {
    ...run,
    updatedAt: event.ts,
    texts,
    messages: { ...run.messages, [messageId]: message },
  };
}

function upsertReasoningStatus(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "reasoning.status" }>,
): AgentUXRunState {
  const existing = run.reasoning[event.payload.reasoningId];
  const reasoning: AgentUXReasoningState = {
    reasoningId: event.payload.reasoningId,
    status: event.payload.status,
    label: event.payload.label ?? existing?.label,
    summary: existing?.summary,
    summaryKind: existing?.summaryKind,
    providerRaw: existing?.providerRaw,
    hasPublicSignal: true,
    privateContinuations: existing?.privateContinuations,
    collapsed: event.payload.status === "done" ? (existing?.collapsed ?? true) : false,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: event.payload.status === "done" ? event.ts : existing?.finishedAt,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    reasoning: { ...run.reasoning, [reasoning.reasoningId]: reasoning },
  };
}

function upsertReasoningSummary(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "reasoning.summary" }>,
): AgentUXRunState {
  const existing = run.reasoning[event.payload.reasoningId];
  const reasoning: AgentUXReasoningState = {
    reasoningId: event.payload.reasoningId,
    status: existing?.status ?? "thinking",
    label: existing?.label,
    summary: event.payload.summary,
    summaryKind: event.payload.kind ?? "summary",
    providerRaw: existing?.providerRaw ?? (event.payload.kind === "raw"),
    hasPublicSignal: true,
    privateContinuations: existing?.privateContinuations,
    collapsed: existing?.collapsed ?? false,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: existing?.finishedAt,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    reasoning: { ...run.reasoning, [reasoning.reasoningId]: reasoning },
  };
}

function upsertReasoningDelta(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "reasoning.delta" }>,
): AgentUXRunState {
  const existing = run.reasoning[event.payload.reasoningId];
  const reasoning: AgentUXReasoningState = {
    reasoningId: event.payload.reasoningId,
    status: existing?.status ?? "thinking",
    label: existing?.label,
    summary: `${existing?.summary ?? ""}${event.payload.delta}`,
    summaryKind: event.payload.kind,
    providerRaw: (existing?.providerRaw ?? false) || event.payload.providerRaw === true,
    hasPublicSignal: true,
    privateContinuations: existing?.privateContinuations,
    collapsed: existing?.collapsed ?? false,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: existing?.finishedAt,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    reasoning: { ...run.reasoning, [reasoning.reasoningId]: reasoning },
  };
}

function upsertReasoningPrivate(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "reasoning.private" }>,
): AgentUXRunState {
  const existing = run.reasoning[event.payload.reasoningId];
  const continuation: AgentUXReasoningPrivateContinuationState = {
    kind: event.payload.kind,
    value: event.payload.value,
    provider: event.payload.provider,
    createdAt: event.ts,
    ...visibilityProperty(event.visibility),
  };
  const reasoning: AgentUXReasoningState = {
    reasoningId: event.payload.reasoningId,
    status: existing?.status ?? "thinking",
    label: existing?.label,
    summary: existing?.summary,
    summaryKind: existing?.summaryKind,
    providerRaw: existing?.providerRaw,
    hasPublicSignal: existing?.hasPublicSignal ?? false,
    privateContinuations: [...(existing?.privateContinuations ?? []), continuation],
    collapsed: existing?.collapsed ?? false,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: existing?.finishedAt,
    ...visibilityProperty(existing?.visibility),
  };

  return {
    ...run,
    updatedAt: event.ts,
    reasoning: { ...run.reasoning, [reasoning.reasoningId]: reasoning },
  };
}

function upsertReasoningFinished(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "reasoning.finished" }>,
  policy: Required<AgentUXReducerPolicy>,
): AgentUXRunState {
  const existing = run.reasoning[event.payload.reasoningId];
  const reasoning: AgentUXReasoningState = {
    reasoningId: event.payload.reasoningId,
    status: "done",
    label: existing?.label,
    summary: existing?.summary,
    summaryKind: existing?.summaryKind,
    providerRaw: existing?.providerRaw,
    hasPublicSignal: existing?.hasPublicSignal ?? false,
    privateContinuations: existing?.privateContinuations,
    collapsed: event.payload.collapsedByDefault ?? policy.collapseReasoningAfterFinish,
    startedAt: existing?.startedAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    reasoning: { ...run.reasoning, [reasoning.reasoningId]: reasoning },
  };
}

function upsertToolStarted(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.started" }>,
): AgentUXRunState {
  const existing = run.tools[event.payload.toolCallId];
  // Canonical streams are expected to emit started before later tool states for the same toolCallId.
  const tool: AgentUXToolCallState = {
    ...createToolState(event.payload.toolCallId, event.ts, event.visibility),
    ...existing,
    name: event.payload.name,
    title: event.payload.title ?? existing?.title,
    description: event.payload.description ?? existing?.description,
    status: "created",
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolArgsDelta(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.args.delta" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const argsText = `${existing.argsText}${event.payload.delta}`;
  const parsedArgs = event.payload.format === "json-fragment" ? tryParseJSON(argsText) : undefined;
  const tool: AgentUXToolCallState = {
    ...existing,
    status: "args_streaming",
    argsText,
    args: parsedArgs === undefined ? existing.args : parsedArgs,
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolAwaitingApproval(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.awaiting_approval" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const tool: AgentUXToolCallState = {
    ...existing,
    status: "awaiting_approval",
    approvalPrompt: event.payload.prompt,
    approvalCorrelationId: event.payload.metadata?.correlationId ?? existing.approvalCorrelationId,
    argsPreview: event.payload.argsPreview,
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolRunning(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.running" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const tool: AgentUXToolCallState = {
    ...existing,
    status: "running",
    args: event.payload.args ?? existing.args,
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolProgress(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.progress" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const tool: AgentUXToolCallState = {
    ...existing,
    status: existing.status === "created" ? "running" : existing.status,
    progress: {
      label: event.payload.label,
      current: event.payload.current,
      total: event.payload.total,
    },
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolResult(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.result" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const tool: AgentUXToolCallState = {
    ...existing,
    status: "success",
    result: event.payload.result,
    resultPreview: event.payload.resultPreview,
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolError(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.error" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const error = toolErrorToState(event);
  const tool: AgentUXToolCallState = {
    ...existing,
    status: "error",
    error,
    updatedAt: event.ts,
    finishedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    errors: [...run.errors, error],
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertToolFinished(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "tool.call.finished" }>,
): AgentUXRunState {
  const existing =
    run.tools[event.payload.toolCallId] ??
    createToolState(event.payload.toolCallId, event.ts, event.visibility);
  const tool: AgentUXToolCallState = {
    ...existing,
    status: toToolStatus(event.payload.status),
    updatedAt: event.ts,
    finishedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    tools: { ...run.tools, [tool.toolCallId]: tool },
  };
}

function upsertArtifactCreated(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "artifact.created" }>,
): AgentUXRunState {
  const existing = run.artifacts[event.payload.artifactId];
  const artifact: AgentUXArtifactState = {
    artifactId: event.payload.artifactId,
    kind: event.payload.kind,
    title: event.payload.title ?? existing?.title,
    mimeType: event.payload.mimeType ?? existing?.mimeType,
    metadata: event.payload.metadata ?? existing?.metadata,
    status: "created",
    content: existing?.content,
    deltas: existing?.deltas ?? [],
    uri: existing?.uri,
    createdAt: existing?.createdAt ?? event.ts,
    updatedAt: event.ts,
    finishedAt: existing?.finishedAt,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    artifacts: { ...run.artifacts, [artifact.artifactId]: artifact },
  };
}

function upsertArtifactDelta(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "artifact.delta" }>,
): AgentUXRunState {
  const existing =
    run.artifacts[event.payload.artifactId] ??
    createArtifactState(event.payload.artifactId, event.ts, event.visibility);
  const record: AgentUXArtifactDeltaRecord = {
    delta: event.payload.delta,
    format: event.payload.format,
    createdAt: event.ts,
  };
  const artifact: AgentUXArtifactState = {
    ...existing,
    status: "streaming",
    content:
      event.payload.format === "text" && typeof event.payload.delta === "string"
        ? `${existing.content ?? ""}${event.payload.delta}`
        : existing.content,
    deltas: [...existing.deltas, record],
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    artifacts: { ...run.artifacts, [artifact.artifactId]: artifact },
  };
}

function upsertArtifactFinished(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "artifact.finished" }>,
): AgentUXRunState {
  const existing =
    run.artifacts[event.payload.artifactId] ??
    createArtifactState(event.payload.artifactId, event.ts, event.visibility);
  const artifact: AgentUXArtifactState = {
    ...existing,
    status: event.payload.status,
    uri: event.payload.uri ?? existing.uri,
    updatedAt: event.ts,
    finishedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    artifacts: { ...run.artifacts, [artifact.artifactId]: artifact },
  };
}

function upsertCapabilityAttached(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "capability.attached" }>,
): AgentUXRunState {
  const existing = run.capabilities[event.payload.capabilityId];
  const capability: AgentUXCapabilityState = {
    capabilityId: event.payload.capabilityId,
    kind: event.payload.kind,
    source: event.payload.source,
    title: event.payload.title,
    description: event.payload.description,
    items: event.payload.items,
    metadata: event.payload.metadata,
    status: "attached",
    createdAt: existing?.createdAt ?? event.ts,
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    capabilities: { ...run.capabilities, [capability.capabilityId]: capability },
  };
}

function upsertCapabilitySuggested(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "capability.suggested" }>,
): AgentUXRunState {
  const existing = run.capabilities[event.payload.capabilityId];
  const capability: AgentUXCapabilityState = {
    capabilityId: event.payload.capabilityId,
    kind: event.payload.kind,
    source: event.payload.source,
    title: event.payload.title,
    description: event.payload.description,
    items: event.payload.items,
    metadata: event.payload.metadata,
    status: "suggested",
    suggestedReason: event.payload.reason,
    createdAt: existing?.createdAt ?? event.ts,
    updatedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    capabilities: { ...run.capabilities, [capability.capabilityId]: capability },
  };
}

function upsertCapabilityDetached(
  run: AgentUXRunState,
  event: Extract<AgentUXEvent, { type: "capability.detached" }>,
): AgentUXRunState {
  const existing = run.capabilities[event.payload.capabilityId];
  const capability: AgentUXCapabilityState = {
    capabilityId: event.payload.capabilityId,
    kind: existing?.kind ?? "custom",
    source: existing?.source ?? { kind: "custom" },
    title: existing?.title ?? event.payload.capabilityId,
    description: existing?.description,
    items: existing?.items,
    metadata: event.payload.metadata ?? existing?.metadata,
    status: "detached",
    detachedReason: event.payload.reason,
    detachedMessage: event.payload.message,
    createdAt: existing?.createdAt ?? event.ts,
    updatedAt: event.ts,
    detachedAt: event.ts,
    ...visibilityProperty(mergeVisibility(existing?.visibility, event.visibility)),
  };

  return {
    ...run,
    updatedAt: event.ts,
    capabilities: { ...run.capabilities, [capability.capabilityId]: capability },
  };
}

function applySmoothPatch(state: AgentUXState, patch: AgentUXSmoothPatch): AgentUXState {
  for (const run of Object.values(state.runs)) {
    const text = run.texts[patch.textId];
    if (!text) {
      continue;
    }

    const visibleText = `${text.visibleText}${patch.delta}`.slice(0, text.text.length);
    const nextText: AgentUXTextState = {
      ...text,
      visibleText,
      // Smoother ticks are display-only and should not reorder real event timelines.
      updatedAt: run.updatedAt ?? text.updatedAt,
    };
    const texts = { ...run.texts, [patch.textId]: nextText };
    const message = run.messages[text.messageId];
    const messages = message
      ? {
          ...run.messages,
          [text.messageId]: {
            ...message,
            visibleText: message.textIds.map((id) => texts[id]?.visibleText ?? "").join(""),
          },
        }
      : run.messages;

    return putRun(state, {
      ...run,
      texts,
      messages,
    });
  }

  return state;
}

function createRunState(runId: string): AgentUXRunState {
  return {
    runId,
    status: "idle",
    lastSeq: 0,
    messages: {},
    texts: {},
    steps: {},
    reasoning: {},
    tools: {},
    artifacts: {},
    capabilities: {},
    errors: [],
    statePatches: [],
    ordering: {
      gaps: [],
      droppedEvents: [],
      lateEvents: [],
    },
  };
}

function createToolState(
  toolCallId: string,
  ts: number,
  visibility?: AgentUXVisibility,
): AgentUXToolCallState {
  return {
    toolCallId,
    name: toolCallId,
    status: "created",
    argsText: "",
    startedAt: ts,
    updatedAt: ts,
    ...visibilityProperty(visibility),
  };
}

function createArtifactState(
  artifactId: string,
  ts: number,
  visibility?: AgentUXVisibility,
): AgentUXArtifactState {
  return {
    artifactId,
    kind: "custom",
    status: "created",
    deltas: [],
    createdAt: ts,
    updatedAt: ts,
    ...visibilityProperty(visibility),
  };
}

function putRun(state: AgentUXState, run: AgentUXRunState): AgentUXState {
  return {
    ...state,
    // MVP active run policy: the run touched by the latest accepted runtime event is active.
    activeRunId: run.runId,
    runs: {
      ...state.runs,
      [run.runId]: run,
    },
  };
}

function stampRun(run: AgentUXRunState, event: AgentUXEvent): AgentUXRunState {
  return {
    ...run,
    lastSeq: event.seq,
    updatedAt: event.ts,
  };
}

function appendSequenceGap(run: AgentUXRunState, gap: AgentUXSequenceGap): AgentUXRunState {
  return {
    ...run,
    ordering: {
      ...run.ordering,
      gaps: [...run.ordering.gaps, gap],
    },
  };
}

function appendDroppedEvent(run: AgentUXRunState, event: AgentUXEvent): AgentUXRunState {
  return {
    ...run,
    ordering: {
      ...run.ordering,
      droppedEvents: [
        ...run.ordering.droppedEvents,
        { seq: event.seq, type: event.type, reason: "duplicate_or_old" },
      ],
    },
  };
}

function appendLateEvent(run: AgentUXRunState, event: AgentUXLateEvent): AgentUXRunState {
  return {
    ...run,
    ordering: {
      ...run.ordering,
      lateEvents: [...run.ordering.lateEvents, event],
    },
  };
}

function withConnection(state: AgentUXState, event: AgentUXEvent): AgentUXState {
  return {
    ...state,
    connection: {
      status: "active",
      lastEventAt: event.ts,
      lastHeartbeatAt:
        event.type === "heartbeat" ? event.payload.serverTime : state.connection?.lastHeartbeatAt,
    },
  };
}

function isTerminalRunStatus(status: AgentUXRunStatus): status is "finished" | "error" {
  return status === "finished" || status === "error";
}

function awaitingInputToState(
  event: Extract<AgentUXEvent, { type: "run.awaiting_input" }>,
): AgentUXAwaitingInputState {
  return {
    reason: event.payload.reason,
    message: event.payload.message,
    metadata: event.payload.metadata,
    resume: event.payload.resume,
    createdAt: event.ts,
    ...visibilityProperty(event.visibility),
  };
}

function runErrorToState(event: Extract<AgentUXEvent, { type: "run.error" }>): AgentUXErrorState {
  return {
    code: event.payload.code,
    category: event.payload.category,
    retryable: event.payload.retryable,
    userMessage: event.payload.userMessage,
    developerMessage: event.payload.developerMessage,
    raw: event.payload.raw,
    source: "run",
    createdAt: event.ts,
    ...visibilityProperty(event.visibility),
  };
}

function toolErrorToState(
  event: Extract<AgentUXEvent, { type: "tool.call.error" }>,
): AgentUXErrorState {
  return {
    code: event.payload.code,
    retryable: event.payload.retryable,
    userMessage: event.payload.userMessage,
    developerMessage: event.payload.developerMessage,
    raw: event.payload.raw,
    source: "tool",
    toolCallId: event.payload.toolCallId,
    createdAt: event.ts,
    ...visibilityProperty(event.visibility),
  };
}

function toToolStatus(status: TerminalStatus): AgentUXToolCallStatus {
  switch (status) {
    case "success":
      return "success";
    case "error":
      return "error";
    case "cancelled":
      return "cancelled";
  }
}

function mergeVisibility(
  current: AgentUXVisibility | undefined,
  incoming: AgentUXVisibility | undefined,
): AgentUXVisibility | undefined {
  if (!incoming) {
    return current;
  }

  if (!current) {
    return incoming;
  }

  return visibilityRank(incoming) > visibilityRank(current) ? incoming : current;
}

function visibilityRank(visibility: AgentUXVisibility): number {
  switch (visibility) {
    case "user":
      return 0;
    case "developer":
      return 1;
    case "debug":
      return 2;
    case "hidden":
      return 3;
  }
}

function visibilityProperty(
  visibility: AgentUXVisibility | undefined,
): { visibility?: AgentUXVisibility } {
  return visibility === undefined ? {} : { visibility };
}

function tryParseJSON(input: string): unknown | undefined {
  try {
    return JSON.parse(input);
  } catch {
    return undefined;
  }
}

function applyMergePatch(target: unknown, patch: unknown): unknown {
  if (!isRecord(patch)) {
    return patch;
  }

  const output: Record<string, unknown> = isRecord(target) ? { ...target } : {};

  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete output[key];
    } else {
      output[key] = applyMergePatch(output[key], value);
    }
  }

  return output;
}

function applyStatePatch(
  target: unknown,
  patch: unknown,
  format: AgentUXStatePatchRecord["format"],
): unknown {
  switch (format) {
    case "merge-patch":
      return applyMergePatch(target, patch);
    case "json-patch":
      return applyJsonPatch(target, patch);
    case "custom":
      // Custom patches are recorded for application-owned reducers; the default reducer cannot interpret them.
      return target;
  }
}

function applyJsonPatch(target: unknown, patch: unknown): unknown {
  if (!Array.isArray(patch)) {
    return target;
  }

  let document = cloneJSONValue(target);
  for (const operation of patch) {
    if (!isJsonPatchOperation(operation)) {
      continue;
    }

    switch (operation.op) {
      case "add":
        document = setJsonPointerValue(document, operation.path, operation.value, "add");
        break;
      case "replace":
        document = setJsonPointerValue(document, operation.path, operation.value, "replace");
        break;
      case "remove":
        document = removeJsonPointerValue(document, operation.path);
        break;
      case "copy": {
        if (typeof operation.from !== "string") {
          break;
        }
        const value = getJsonPointerValue(document, operation.from);
        document = setJsonPointerValue(document, operation.path, cloneJSONValue(value), "add");
        break;
      }
      case "move": {
        if (typeof operation.from !== "string") {
          break;
        }
        const value = getJsonPointerValue(document, operation.from);
        document = removeJsonPointerValue(document, operation.from);
        document = setJsonPointerValue(document, operation.path, value, "add");
        break;
      }
      case "test":
        if (!jsonValuesEqual(getJsonPointerValue(document, operation.path), operation.value)) {
          return document;
        }
        break;
    }
  }

  return document;
}

type JsonPatchOperation = {
  op: "add" | "remove" | "replace" | "move" | "copy" | "test";
  path: string;
  from?: string;
  value?: unknown;
};

function isJsonPatchOperation(value: unknown): value is JsonPatchOperation {
  return (
    isRecord(value) &&
    typeof value.op === "string" &&
    ["add", "remove", "replace", "move", "copy", "test"].includes(value.op) &&
    typeof value.path === "string"
  );
}

function getJsonPointerValue(document: unknown, path: string): unknown {
  const segments = parseJsonPointer(path);
  if (!segments) {
    return undefined;
  }

  let current = document;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = parseArrayIndex(segment);
      current = index === undefined ? undefined : current[index];
    } else if (isRecord(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }

  return current;
}

function setJsonPointerValue(
  document: unknown,
  path: string,
  value: unknown,
  mode: "add" | "replace",
): unknown {
  const segments = parseJsonPointer(path);
  if (!segments) {
    return document;
  }

  if (segments.length === 0) {
    return cloneJSONValue(value);
  }

  const root = cloneJSONValue(document);
  const parent = getJsonPointerParent(root, segments);
  if (!parent) {
    return root;
  }

  const key = segments[segments.length - 1] ?? "";
  if (Array.isArray(parent)) {
    const index = key === "-" ? parent.length : parseArrayIndex(key);
    if (index === undefined) {
      return root;
    }

    if (mode === "add") {
      parent.splice(index, 0, cloneJSONValue(value));
    } else if (index < parent.length) {
      parent[index] = cloneJSONValue(value);
    }
    return root;
  }

  if (isRecord(parent)) {
    parent[key] = cloneJSONValue(value);
  }

  return root;
}

function removeJsonPointerValue(document: unknown, path: string): unknown {
  const segments = parseJsonPointer(path);
  if (!segments) {
    return document;
  }

  if (segments.length === 0) {
    return undefined;
  }

  const root = cloneJSONValue(document);
  const parent = getJsonPointerParent(root, segments);
  if (!parent) {
    return root;
  }

  const key = segments[segments.length - 1] ?? "";
  if (Array.isArray(parent)) {
    const index = parseArrayIndex(key);
    if (index !== undefined && index < parent.length) {
      parent.splice(index, 1);
    }
  } else if (isRecord(parent)) {
    delete parent[key];
  }

  return root;
}

function getJsonPointerParent(document: unknown, segments: string[]): unknown {
  let current = document;
  for (const segment of segments.slice(0, -1)) {
    if (Array.isArray(current)) {
      const index = parseArrayIndex(segment);
      current = index === undefined ? undefined : current[index];
    } else if (isRecord(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }

  return current;
}

function parseJsonPointer(path: string): string[] | undefined {
  if (path === "") {
    return [];
  }

  if (!path.startsWith("/")) {
    return undefined;
  }

  return path
    .slice(1)
    .split("/")
    .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function parseArrayIndex(value: string): number | undefined {
  if (!/^(0|[1-9]\d*)$/.test(value)) {
    return undefined;
  }

  return Number(value);
}

function cloneJSONValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => cloneJSONValue(item));
  }

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneJSONValue(entry)]),
    );
  }

  return value;
}

function jsonValuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function defaultChunkSize(mode: AgentUXSmootherOptions["mode"]): number {
  switch (mode) {
    case "none":
      return Number.MAX_SAFE_INTEGER;
    case "word":
      return 12;
    case "sentence":
      return 48;
    case "cjk":
      return 2;
    case "char":
      return 1;
  }
}

function takeChunk(
  pending: string,
  mode: AgentUXSmootherOptions["mode"],
  minChunkChars: number,
  maxChunkChars: number,
): string {
  if (mode === "none" || pending.length <= maxChunkChars) {
    return pending;
  }

  if (mode === "char" || mode === "cjk") {
    return pending.slice(0, maxChunkChars);
  }

  const hardLimit = Math.min(maxChunkChars, pending.length);
  const candidate = pending.slice(0, hardLimit);
  const boundaryPattern = mode === "sentence" ? /[.!?。！？]\s*$/ : /\s+$/;

  for (let index = candidate.length; index >= minChunkChars; index -= 1) {
    const slice = candidate.slice(0, index);
    if (boundaryPattern.test(slice)) {
      return slice;
    }
  }

  return candidate;
}

function assertValidEvent(event: AgentUXEvent): void {
  // Runtime validation is a hard boundary check; transport/adapters should convert stream errors separately.
  const validation = validateAgentUXEvent(event);
  if (!validation.ok) {
    throw new AgentUXRuntimeValidationError(validation.errors);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
