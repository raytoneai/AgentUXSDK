import {
  validateAgentUXUIArtifact,
  type AgentUXHeartbeatContext,
  type AgentUXUIArtifact,
  type AgentUXUsage,
  type AgentUXVisibility,
} from "@agent-ux/protocol";
import type {
  AgentUXArtifactState,
  AgentUXAwaitingInputState,
  AgentUXCapabilityState,
  AgentUXConnectionState,
  AgentUXErrorState,
  AgentUXMessageState,
  AgentUXReasoningState,
  AgentUXRunState,
  AgentUXState,
  AgentUXStepState,
  AgentUXToolCallState,
} from "@agent-ux/runtime";

export type AgentUXRenderVisibilityMode = "user" | "developer" | "debug";

export type AgentUXRenderPolicy = {
  reasoning: {
    show: "never" | "status" | "summary" | "thinking" | "debug";
    showProviderRaw: boolean;
    defaultOpenWhileRunning: boolean;
    collapseWhenDone: boolean;
    collapseDelayMs?: number;
  };
  tool: {
    showArgs: "never" | "safe" | "debug";
    showResult: "summary" | "full" | "custom";
    defaultOpenWhileRunning: boolean;
    collapseWhenDone: boolean;
    requireApprovalFor?: string[];
  };
  text: {
    smoothing: "none" | "char" | "word" | "sentence" | "cjk";
    minDelayMs?: number;
    maxDelayMs?: number;
  };
  code: {
    detectFence: boolean;
    streamInsideCodeBlock: boolean;
    syntaxHighlightWhenStable: boolean;
  };
  error: {
    showDeveloperMessage: boolean;
    showRawError: boolean;
  };
  visibility: {
    show: AgentUXRenderVisibilityMode;
  };
};

export type AgentUXRenderPolicyInput = {
  reasoning?: Partial<AgentUXRenderPolicy["reasoning"]>;
  tool?: Partial<AgentUXRenderPolicy["tool"]>;
  text?: Partial<AgentUXRenderPolicy["text"]>;
  code?: Partial<AgentUXRenderPolicy["code"]>;
  error?: Partial<AgentUXRenderPolicy["error"]>;
  visibility?: Partial<AgentUXRenderPolicy["visibility"]>;
};

export const defaultAgentUXRenderPolicy: AgentUXRenderPolicy = {
  reasoning: {
    show: "status",
    showProviderRaw: false,
    defaultOpenWhileRunning: true,
    collapseWhenDone: true,
    collapseDelayMs: 800,
  },
  tool: {
    showArgs: "safe",
    showResult: "summary",
    defaultOpenWhileRunning: true,
    collapseWhenDone: false,
  },
  text: {
    smoothing: "word",
    minDelayMs: 16,
    maxDelayMs: 120,
  },
  code: {
    detectFence: true,
    streamInsideCodeBlock: true,
    syntaxHighlightWhenStable: true,
  },
  error: {
    showDeveloperMessage: false,
    showRawError: false,
  },
  visibility: {
    show: "user",
  },
};

export type AgentUXTextSegment =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string; language?: string; stable: boolean };

export type AgentUXViewModelStatus =
  | "idle"
  | "running"
  | "awaiting_input"
  | "stalled"
  | "finished"
  | "error";

export type AgentUXMessageTimelineItem = {
  kind: "message";
  id: string;
  text: string;
  format: AgentUXMessageState["format"];
  role: AgentUXMessageState["role"];
  streaming: boolean;
  segments: AgentUXTextSegment[];
  createdAt: number;
  updatedAt: number;
};

export type AgentUXMessageSplit<
  TMessage extends AgentUXMessageTimelineItem = AgentUXMessageTimelineItem,
> = {
  historical: TMessage[];
  active?: TMessage;
};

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

export type AgentUXReasoningTimelineItem = {
  kind: "reasoning";
  id: string;
  label?: string;
  summary?: string;
  summaryKind?: AgentUXReasoningState["summaryKind"];
  providerRaw?: boolean;
  open: boolean;
  status: AgentUXReasoningState["status"];
  createdAt: number;
  updatedAt: number;
};

export type AgentUXToolTimelineItem = {
  kind: "tool";
  id: string;
  title: string;
  name: string;
  status: AgentUXToolCallState["status"];
  preview?: string;
  open: boolean;
  approval?: {
    prompt?: string;
    correlationId?: string;
    argsPreview?: unknown;
  };
  argsText?: string;
  args?: unknown;
  result?: unknown;
  progress?: AgentUXToolCallState["progress"];
  createdAt: number;
  updatedAt: number;
};

export type AgentUXStepTimelineItem = {
  kind: "step";
  id: string;
  label: string;
  stepKind?: AgentUXStepState["kind"];
  status: AgentUXStepState["status"];
  summary?: string;
  scope?: AgentUXStepState["scope"];
  assessment?: AgentUXStepState["assessment"];
  createdAt: number;
  updatedAt: number;
};

export type AgentUXArtifactTimelineItem = {
  kind: "artifact";
  id: string;
  title?: string;
  artifactKind: AgentUXArtifactState["kind"];
  status: AgentUXArtifactState["status"];
  content?: string;
  data?: AgentUXUIArtifact;
  uri?: string;
  createdAt: number;
  updatedAt: number;
};

export type AgentUXErrorTimelineItem = {
  kind: "error";
  id: string;
  message: string;
  retryable: boolean;
  code: string;
  source: AgentUXErrorState["source"];
  toolCallId?: string;
  createdAt: number;
  userMessage?: string;
  developerMessage?: string;
  raw?: unknown;
};

export type AgentUXTimelineItem =
  | AgentUXMessageTimelineItem
  | AgentUXReasoningTimelineItem
  | AgentUXToolTimelineItem
  | AgentUXStepTimelineItem
  | AgentUXArtifactTimelineItem
  | AgentUXErrorTimelineItem;

export type AgentUXConnectionView = AgentUXConnectionState;

export type AgentUXCapabilityTrayItem = {
  id: string;
  title: string;
  description?: string;
  kind: AgentUXCapabilityState["kind"];
  source: AgentUXCapabilityState["source"];
  status: AgentUXCapabilityState["status"];
  reason?: string;
  detachedReason?: AgentUXCapabilityState["detachedReason"];
  detachedMessage?: string;
  itemCount: number;
  createdAt: number;
  updatedAt: number;
};

export type AgentUXContextWindowView = {
  tokenEstimate?: number;
  contextWindow?: number;
  utilization?: number;
};

export type AgentUXUsageView = AgentUXUsage & {
  cacheHitRatio?: number;
};

export type AgentUXViewModel = {
  runId?: string;
  title?: string;
  status: AgentUXViewModelStatus;
  assessment?: AgentUXRunState["assessment"];
  awaitingInput?: AgentUXAwaitingInputState;
  timeline: AgentUXTimelineItem[];
  capabilities: AgentUXCapabilityTrayItem[];
  visibleMessages: AgentUXMessageTimelineItem[];
  activeTools: AgentUXToolTimelineItem[];
  errors: AgentUXErrorTimelineItem[];
  usage?: AgentUXUsageView;
  contextWindow?: AgentUXContextWindowView;
  connection?: AgentUXConnectionView;
};

export type AgentUXViewModelOptions = {
  runId?: string;
  policy?: AgentUXRenderPolicyInput;
};

type TimelineOrder = {
  at: number;
  priority: number;
};

type OrderedTimelineItem<T extends AgentUXTimelineItem = AgentUXTimelineItem> = T & {
  order: TimelineOrder;
};

export type AgentUXScopedTimelineNode = {
  item: AgentUXTimelineItem;
  children: AgentUXScopedTimelineNode[];
};

export function createAgentUXViewModel(
  state: AgentUXState,
  options: AgentUXViewModelOptions = {},
): AgentUXViewModel {
  const policy = resolveAgentUXRenderPolicy(options.policy);
  const run = selectRun(state, options.runId);

  if (!run) {
    return {
      status: "idle",
      timeline: [],
      capabilities: [],
      visibleMessages: [],
      activeTools: [],
      errors: [],
      connection: state.connection,
    };
  }

  const reasoningItems = Object.values(run.reasoning)
    .filter((reasoning) => isVisible(reasoning, policy))
    .map((reasoning) => toReasoningItem(reasoning, policy))
    .filter(isDefined);

  const toolItems = Object.values(run.tools)
    .filter((tool) => isVisible(tool, policy))
    .map((tool) => toToolItem(tool, policy));

  const stepItems = Object.values(run.steps)
    .filter((step) => isVisible(step, policy))
    .map(toStepItem);

  const messageItems = Object.values(run.messages)
    .filter((message) => isVisible(message, policy))
    .map((message) => toMessageItem(message, policy));

  const artifactItems = Object.values(run.artifacts)
    .filter((artifact) => isVisible(artifact, policy))
    .map(toArtifactItem);

  const errorItems = run.errors
    .filter((error) => isVisible(error, policy))
    .map((error) => toErrorItem(error, policy));
  const capabilityItems = Object.values(run.capabilities)
    .filter((capability) => isVisibleCapability(capability, policy))
    .map(toCapabilityTrayItem)
    .sort(compareCapabilityTrayItems);

  const timelineItems: OrderedTimelineItem[] = [
    ...reasoningItems,
    ...stepItems,
    ...toolItems,
    ...messageItems,
    ...artifactItems,
    ...errorItems,
  ];
  const timeline = stripOrder(timelineItems.sort(compareTimelineItems));

  const viewModel: AgentUXViewModel = {
    runId: run.runId,
    title: run.title,
    status: toViewModelStatus(run),
    assessment: run.assessment,
    awaitingInput: run.awaitingInput,
    timeline,
    capabilities: capabilityItems,
    visibleMessages: stripOrder(messageItems.sort(compareTimelineItems)),
    activeTools: stripOrder(toolItems.filter(isActiveToolItem).sort(compareTimelineItems)),
    errors: stripOrder(errorItems.sort(compareTimelineItems)),
    connection: state.connection,
  };

  if (run.usage !== undefined) {
    viewModel.usage = toUsageView(run.usage);
  }

  const contextWindow = toContextWindowView(run.heartbeatContext);
  if (contextWindow !== undefined) {
    viewModel.contextWindow = contextWindow;
  }

  return viewModel;
}

export function selectAggregateUsage(state: AgentUXState): AgentUXUsageView | undefined {
  const usages = Object.values(state.runs)
    .map((run) => run.usage)
    .filter(isDefined);
  if (usages.length === 0) {
    return undefined;
  }

  const aggregate: AgentUXUsage = {};
  addUsageNumber(aggregate, usages, "inputTokens");
  addUsageNumber(aggregate, usages, "outputTokens");
  addUsageNumber(aggregate, usages, "reasoningTokens");
  addUsageNumber(aggregate, usages, "cacheCreationInputTokens");
  addUsageNumber(aggregate, usages, "cacheReadInputTokens");
  addUsageNumber(aggregate, usages, "cachedInputTokens");
  addUsageNumber(aggregate, usages, "totalTokens");
  addUsageNumber(aggregate, usages, "webSearchRequests");

  const currencies = [...new Set(usages.map((usage) => usage.currency).filter(isDefined))];
  if (currencies.length <= 1) {
    addUsageNumber(aggregate, usages, "cost");
  }
  if (currencies.length === 1 && aggregate.cost !== undefined) {
    aggregate.currency = currencies[0];
  }

  return toUsageView(aggregate);
}

type AgentUXUsageNumberKey = {
  [K in keyof AgentUXUsage]-?: NonNullable<AgentUXUsage[K]> extends number ? K : never;
}[keyof AgentUXUsage];

function addUsageNumber(
  aggregate: AgentUXUsage,
  usages: readonly AgentUXUsage[],
  key: AgentUXUsageNumberKey,
): void {
  let total = 0;
  let found = false;
  for (const usage of usages) {
    const value = usage[key];
    if (value !== undefined) {
      total += value;
      found = true;
    }
  }
  if (found) {
    aggregate[key] = total;
  }
}

function toUsageView(usage: AgentUXUsage): AgentUXUsageView {
  const view: AgentUXUsageView = { ...usage };
  const cacheHitRatio = deriveCacheHitRatio(usage);
  if (cacheHitRatio !== undefined) {
    view.cacheHitRatio = cacheHitRatio;
  }
  return view;
}

function deriveCacheHitRatio(usage: AgentUXUsage): number | undefined {
  if (usage.inputTokens === undefined || usage.inputTokens <= 0) {
    return undefined;
  }

  const cacheReadTokens = usage.cacheReadInputTokens ?? usage.cachedInputTokens;
  if (cacheReadTokens === undefined) {
    return undefined;
  }

  return cacheReadTokens / usage.inputTokens;
}

function toContextWindowView(
  heartbeat: AgentUXHeartbeatContext | undefined,
): AgentUXContextWindowView | undefined {
  if (heartbeat === undefined) {
    return undefined;
  }
  const { tokenEstimate, contextWindow } = heartbeat;
  if (tokenEstimate === undefined && contextWindow === undefined) {
    return undefined;
  }
  const view: AgentUXContextWindowView = {};
  if (tokenEstimate !== undefined) {
    view.tokenEstimate = tokenEstimate;
  }
  if (contextWindow !== undefined) {
    view.contextWindow = contextWindow;
  }
  if (
    typeof tokenEstimate === "number"
    && typeof contextWindow === "number"
    && contextWindow > 0
  ) {
    view.utilization = tokenEstimate / contextWindow;
  }
  return view;
}

export function resolveAgentUXRenderPolicy(
  policy: AgentUXRenderPolicyInput = {},
): AgentUXRenderPolicy {
  return {
    reasoning: { ...defaultAgentUXRenderPolicy.reasoning, ...policy.reasoning },
    tool: { ...defaultAgentUXRenderPolicy.tool, ...policy.tool },
    text: { ...defaultAgentUXRenderPolicy.text, ...policy.text },
    code: { ...defaultAgentUXRenderPolicy.code, ...policy.code },
    error: { ...defaultAgentUXRenderPolicy.error, ...policy.error },
    visibility: { ...defaultAgentUXRenderPolicy.visibility, ...policy.visibility },
  };
}

export function segmentAgentUXText(text: string): AgentUXTextSegment[] {
  if (text.length === 0) {
    return [];
  }

  const segments: AgentUXTextSegment[] = [];
  const fencePattern = /```([^\n\r`]*)\r?\n?/g;
  let cursor = 0;

  while (true) {
    fencePattern.lastIndex = cursor;
    const openFence = fencePattern.exec(text);
    if (!openFence) {
      pushTextSegment(segments, text.slice(cursor));
      return segments;
    }

    pushTextSegment(segments, text.slice(cursor, openFence.index));

    const language = openFence[1]?.trim() || undefined;
    const codeStart = fencePattern.lastIndex;
    const closeAt = text.indexOf("```", codeStart);

    if (closeAt === -1) {
      pushCodeSegment(segments, text.slice(codeStart), language, false);
      return segments;
    }

    pushCodeSegment(segments, text.slice(codeStart, closeAt), language, true);
    cursor = closeAt + 3;
  }
}

export function groupTimelineByScope(
  timeline: readonly AgentUXTimelineItem[],
): AgentUXScopedTimelineNode[] {
  const nodes: AgentUXScopedTimelineNode[] = timeline.map((item) => ({
    item,
    children: [],
  }));
  const stepNodes = new Map<string, AgentUXScopedTimelineNode>();

  for (const node of nodes) {
    if (node.item.kind === "step") {
      stepNodes.set(node.item.id, node);
    }
  }

  const roots: AgentUXScopedTimelineNode[] = [];
  for (const node of nodes) {
    if (node.item.kind === "step" && node.item.scope?.parentStepId) {
      const parent = stepNodes.get(node.item.scope.parentStepId);
      if (parent) {
        parent.children.push(node);
        continue;
      }
    }

    roots.push(node);
  }

  return roots;
}

function selectRun(state: AgentUXState, runId?: string): AgentUXRunState | undefined {
  if (runId) {
    return state.runs[runId];
  }

  if (state.activeRunId && state.runs[state.activeRunId]) {
    return state.runs[state.activeRunId];
  }

  return Object.values(state.runs).sort((left, right) => {
    const timeDelta = (right.updatedAt ?? right.startedAt ?? 0) - (left.updatedAt ?? left.startedAt ?? 0);
    if (timeDelta !== 0) {
      return timeDelta;
    }
    return left.runId.localeCompare(right.runId);
  })[0];
}

function toViewModelStatus(run: AgentUXRunState): AgentUXViewModelStatus {
  switch (run.status) {
    case "error":
      return "error";
    case "finished":
      return "finished";
    case "running":
    case "cancelling":
      return "running";
    case "awaiting_input":
      return "awaiting_input";
    case "idle":
      return "idle";
  }
}

function toMessageItem(
  message: AgentUXMessageState,
  policy: AgentUXRenderPolicy,
): OrderedTimelineItem<AgentUXMessageTimelineItem> {
  const text = message.visibleText;
  return {
    kind: "message",
    id: message.messageId,
    text,
    format: message.format,
    role: message.role,
    streaming: message.status === "streaming",
    segments: policy.code.detectFence ? segmentAgentUXText(text) : [{ kind: "text", text }],
    createdAt: message.createdAt,
    updatedAt: message.updatedAt,
    order: {
      at: message.createdAt,
      priority: 30,
    },
  };
}

function toReasoningItem(
  reasoning: AgentUXReasoningState,
  policy: AgentUXRenderPolicy,
): OrderedTimelineItem<AgentUXReasoningTimelineItem> | undefined {
  if (policy.reasoning.show === "never" || !hasPublicReasoningSignal(reasoning)) {
    return undefined;
  }

  const done = reasoning.status === "done" || reasoning.finishedAt !== undefined;
  const showSummary = shouldShowReasoningSummary(reasoning, policy);
  const open = done
    ? !policy.reasoning.collapseWhenDone
    : policy.reasoning.defaultOpenWhileRunning;

  return {
    kind: "reasoning",
    id: reasoning.reasoningId,
    label: reasoning.label,
    summary: showSummary ? reasoning.summary : undefined,
    summaryKind: reasoning.summaryKind,
    providerRaw: reasoning.providerRaw,
    open,
    status: reasoning.status,
    createdAt: reasoning.startedAt,
    updatedAt: reasoning.updatedAt,
    order: {
      at: reasoning.startedAt,
      priority: 10,
    },
  };
}

function hasPublicReasoningSignal(reasoning: AgentUXReasoningState): boolean {
  if (reasoning.hasPublicSignal !== undefined) {
    return reasoning.hasPublicSignal;
  }

  return (
    reasoning.summary !== undefined ||
    reasoning.providerRaw === true ||
    reasoning.label !== undefined ||
    reasoning.privateContinuations === undefined ||
    reasoning.privateContinuations.length === 0
  );
}

function shouldShowReasoningSummary(
  reasoning: AgentUXReasoningState,
  policy: AgentUXRenderPolicy,
): boolean {
  const kind = reasoning.summaryKind ?? "summary";
  const providerRaw = reasoning.providerRaw === true || kind === "raw" || kind === "debug_raw";

  if (kind === "encrypted") {
    return false;
  }

  switch (policy.reasoning.show) {
    case "never":
    case "status":
      return false;
    case "summary":
      return kind === "summary";
    case "thinking":
      return kind === "summary" || kind === "thinking";
    case "debug":
      return !providerRaw || policy.reasoning.showProviderRaw;
  }
}

function toToolItem(
  tool: AgentUXToolCallState,
  policy: AgentUXRenderPolicy,
): OrderedTimelineItem<AgentUXToolTimelineItem> {
  const item: OrderedTimelineItem<AgentUXToolTimelineItem> = {
    kind: "tool",
    id: tool.toolCallId,
    title: tool.title ?? tool.name,
    name: tool.name,
    status: tool.status,
    preview: toolPreview(tool, policy),
    open: toolOpen(tool, policy),
    progress: tool.progress,
    createdAt: tool.startedAt,
    updatedAt: tool.updatedAt,
    order: {
      at: tool.startedAt,
      priority: 20,
    },
  };

  if (tool.status === "awaiting_approval") {
    item.approval = {
      prompt: tool.approvalPrompt,
      correlationId: tool.approvalCorrelationId,
      argsPreview: tool.argsPreview,
    };
  }

  if (policy.tool.showArgs === "debug") {
    item.argsText = tool.argsText;
    item.args = tool.args;
  }

  if (policy.tool.showResult === "full") {
    item.result = tool.result;
  }

  return item;
}

function toStepItem(step: AgentUXStepState): OrderedTimelineItem<AgentUXStepTimelineItem> {
  return {
    kind: "step",
    id: step.stepId,
    label: step.label,
    stepKind: step.kind,
    status: step.status,
    summary: step.summary,
    scope: step.scope,
    assessment: step.assessment,
    createdAt: step.startedAt,
    updatedAt: step.updatedAt,
    order: {
      at: step.startedAt,
      priority: 15,
    },
  };
}

function toArtifactItem(artifact: AgentUXArtifactState): OrderedTimelineItem<AgentUXArtifactTimelineItem> {
  const data = artifact.kind === "ui" ? latestUIArtifactData(artifact) : undefined;
  return {
    kind: "artifact",
    id: artifact.artifactId,
    title: artifact.title,
    artifactKind: artifact.kind,
    status: artifact.status,
    content: artifact.content,
    data,
    uri: artifact.uri,
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt,
    order: {
      at: artifact.createdAt,
      priority: 40,
    },
  };
}

function latestUIArtifactData(artifact: AgentUXArtifactState): AgentUXUIArtifact | undefined {
  for (let index = artifact.deltas.length - 1; index >= 0; index -= 1) {
    const record = artifact.deltas[index];
    if (record.format !== "json") {
      continue;
    }

    const validation = validateAgentUXUIArtifact(record.delta);
    if (validation.ok) {
      return validation.artifact;
    }
  }

  return undefined;
}

function toErrorItem(
  error: AgentUXErrorState,
  policy: AgentUXRenderPolicy,
): OrderedTimelineItem<AgentUXErrorTimelineItem> {
  const showDeveloperMessage = policy.error.showDeveloperMessage && error.developerMessage;
  const item: OrderedTimelineItem<AgentUXErrorTimelineItem> = {
    kind: "error",
    id: `error:${error.source}:${error.toolCallId ?? error.code}:${error.createdAt}`,
    message: showDeveloperMessage ? error.developerMessage ?? error.userMessage : error.userMessage,
    retryable: error.retryable,
    code: error.code,
    source: error.source,
    toolCallId: error.toolCallId,
    createdAt: error.createdAt,
    order: {
      at: error.createdAt,
      priority: 50,
    },
  };

  if (showDeveloperMessage) {
    item.userMessage = error.userMessage;
    item.developerMessage = error.developerMessage;
  }

  if (policy.error.showRawError) {
    item.raw = error.raw;
  }

  return item;
}

function toolOpen(tool: AgentUXToolCallState, policy: AgentUXRenderPolicy): boolean {
  switch (tool.status) {
    case "created":
    case "args_streaming":
    case "awaiting_approval":
    case "running":
      return policy.tool.defaultOpenWhileRunning;
    case "error":
      return true;
    case "success":
    case "cancelled":
      return !policy.tool.collapseWhenDone;
  }
}

function toolPreview(
  tool: AgentUXToolCallState,
  policy: AgentUXRenderPolicy,
): string | undefined {
  if (tool.error) {
    return tool.error.userMessage;
  }

  if (tool.status === "awaiting_approval" && policy.tool.showArgs !== "never") {
    return stringifyPreview(tool.argsPreview);
  }

  if (tool.status === "args_streaming" && policy.tool.showArgs === "debug") {
    return tool.argsText;
  }

  if (tool.progress) {
    return progressPreview(tool.progress);
  }

  if (tool.status === "success") {
    if (policy.tool.showResult === "custom") {
      return undefined;
    }
    return tool.resultPreview ?? stringifyPreview(tool.result);
  }

  return undefined;
}

function progressPreview(progress: NonNullable<AgentUXToolCallState["progress"]>): string {
  if (typeof progress.current === "number" && typeof progress.total === "number") {
    return `${progress.label} (${progress.current}/${progress.total})`;
  }

  if (typeof progress.current === "number") {
    return `${progress.label} (${progress.current})`;
  }

  return progress.label;
}

function stringifyPreview(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }

  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

function isActiveToolItem(item: AgentUXToolTimelineItem): boolean {
  return (
    item.status === "created" ||
    item.status === "args_streaming" ||
    item.status === "awaiting_approval" ||
    item.status === "running"
  );
}

function toCapabilityTrayItem(capability: AgentUXCapabilityState): AgentUXCapabilityTrayItem {
  return {
    id: capability.capabilityId,
    title: capability.title,
    description: capability.description,
    kind: capability.kind,
    source: capability.source,
    status: capability.status,
    reason: capability.suggestedReason,
    detachedReason: capability.detachedReason,
    detachedMessage: capability.detachedMessage,
    itemCount: capability.items?.length ?? 0,
    createdAt: capability.createdAt,
    updatedAt: capability.updatedAt,
  };
}

function isVisibleCapability(capability: AgentUXCapabilityState, policy: AgentUXRenderPolicy): boolean {
  if (capability.status === "detached" && capability.detachedReason === "hidden") {
    return false;
  }

  return isVisible(capability, policy);
}

function isVisible(record: unknown, policy: AgentUXRenderPolicy): boolean {
  const visibility = readVisibility(record) ?? "user";
  if (visibility === "hidden") {
    return false;
  }

  if (visibility === "user") {
    return true;
  }

  if (visibility === "developer") {
    return policy.visibility.show === "developer" || policy.visibility.show === "debug";
  }

  return policy.visibility.show === "debug";
}

function readVisibility(record: unknown): AgentUXVisibility | undefined {
  if (!record || typeof record !== "object" || !("visibility" in record)) {
    return undefined;
  }

  const visibility = (record as { visibility?: unknown }).visibility;
  return visibility === "user" ||
    visibility === "developer" ||
    visibility === "debug" ||
    visibility === "hidden"
    ? visibility
    : undefined;
}

function compareTimelineItems(left: OrderedTimelineItem, right: OrderedTimelineItem): number {
  const timeDelta = left.order.at - right.order.at;
  if (timeDelta !== 0) {
    return timeDelta;
  }

  const priorityDelta = left.order.priority - right.order.priority;
  if (priorityDelta !== 0) {
    return priorityDelta;
  }

  return left.id.localeCompare(right.id);
}

function compareCapabilityTrayItems(
  left: AgentUXCapabilityTrayItem,
  right: AgentUXCapabilityTrayItem,
): number {
  const timeDelta = left.createdAt - right.createdAt;
  if (timeDelta !== 0) {
    return timeDelta;
  }

  return left.id.localeCompare(right.id);
}

function stripOrder<T extends AgentUXTimelineItem>(items: OrderedTimelineItem<T>[]): T[] {
  return items.map(({ order: _order, ...item }) => item as unknown as T);
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function pushTextSegment(segments: AgentUXTextSegment[], text: string): void {
  if (text.length > 0) {
    segments.push({ kind: "text", text });
  }
}

function pushCodeSegment(
  segments: AgentUXTextSegment[],
  text: string,
  language: string | undefined,
  stable: boolean,
): void {
  const segment: Extract<AgentUXTextSegment, { kind: "code" }> = {
    kind: "code",
    text,
    stable,
  };

  if (language) {
    segment.language = language;
  }

  segments.push(segment);
}
