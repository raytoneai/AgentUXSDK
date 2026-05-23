import type {
  AgentUXEvent,
  AgentUXEventType,
  AgentUXUsage,
  AgentUXVisibility,
} from "@agent-ux/protocol";
import {
  parseAgentUXEventJSONL,
  replayAgentUXEvents,
  type AgentUXReasoningState,
  type AgentUXRunState,
  type AgentUXState,
  type AgentUXStatePatchRecord,
} from "@agent-ux/runtime";
import {
  createAgentUXViewModel,
  groupTimelineByScope,
  splitAgentUXMessages,
  type AgentUXMessageSplit,
  type AgentUXMessageTimelineItem,
  type AgentUXRenderPolicyInput,
  type AgentUXScopedTimelineNode,
  type AgentUXTimelineItem,
  type AgentUXViewModel,
} from "@agent-ux/render-core";
import { parseSSEStream } from "@agent-ux/transport-sse";

export type { AgentUXMessageSplit } from "@agent-ux/render-core";

export type AgentUXDiagnosticSeverity = "info" | "warning" | "error";

export type AgentUXDiagnosticFinding = {
  code:
    | "sequence_gap"
    | "duplicate_or_old_event"
    | "late_event_after_terminal"
    | "tool_approval_missing_correlation"
    | "tool_unfinished"
    | "privacy_leak"
    | "raw_error_visible_in_debug_model"
    | "usage_missing"
    | "prompt_cache_ineffective"
    | "reasoning_token_dominant"
    | "context_near_limit"
    | "context_over_limit"
    | "usage_inconsistency"
    | "cache_usage_inconsistency"
    | "usage_cost_without_currency"
    | "usage_currency_without_cost";
  severity: AgentUXDiagnosticSeverity;
  message: string;
  runId?: string;
  seq?: number;
  target?: { kind: "run" | "tool" | "reasoning" | "event"; id: string };
  details?: unknown;
};

export type AgentUXDiagnosticEventRow = {
  id: string;
  runId: string;
  seq: number;
  type: AgentUXEventType;
  ts: number;
  visibility?: AgentUXVisibility;
  payloadSummary: string;
};

export type AgentUXDiagnosticEventFilter = {
  type?: AgentUXEventType | "all";
  visibility?: AgentUXVisibility | "default" | "all";
};

export type AgentUXDiagnosticRunSummary = {
  runId?: string;
  title?: string;
  status: AgentUXRunState["status"] | "idle";
  lastSeq: number;
  messageCount: number;
  stepCount: number;
  reasoningCount: number;
  toolCount: number;
  artifactCount: number;
  errorCount: number;
  patchCount: number;
  heartbeatContext?: AgentUXRunState["heartbeatContext"];
  ordering: AgentUXRunState["ordering"];
};

export type AgentUXDiagnosticStatePreview = {
  current?: unknown;
  patches: AgentUXStatePatchRecord[];
};

export type AgentUXReasoningPrivacyAudit = {
  privateContinuationCount: number;
  privateOnlyReasoningIds: string[];
  leakedPrivateOnlyIds: string[];
  leakedPrivateValues: string[];
  leaked: boolean;
};

export type AgentUXDiagnosticBundle = {
  schemaVersion: "0.1";
  state: AgentUXState;
  viewModel: AgentUXViewModel;
  debugViewModel: AgentUXViewModel;
  eventRows: AgentUXDiagnosticEventRow[];
  runSummary: AgentUXDiagnosticRunSummary;
  timeline: AgentUXTimelineItem[];
  scopedTimeline: AgentUXScopedTimelineNode[];
  statePreview: AgentUXDiagnosticStatePreview;
  privacyAudit: AgentUXReasoningPrivacyAudit;
  messageSplit: AgentUXMessageSplit<AgentUXMessageTimelineItem>;
  findings: AgentUXDiagnosticFinding[];
};

export type InspectAgentUXEventsOptions = {
  runId?: string;
  policy?: AgentUXRenderPolicyInput;
};

export function parseAgentUXDiagnosticStream(input: string): AgentUXEvent[] {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [];
  }

  if (looksLikeSSE(trimmed)) {
    const records = parseSSEStream(input);
    const error = records.find((record) => record.kind === "error");
    if (error?.kind === "error") {
      throw error.error;
    }
    return records.flatMap((record) => (record.kind === "event" ? [record.event] : []));
  }

  return parseAgentUXEventJSONL(input);
}

export function inspectAgentUXEvents(
  events: readonly AgentUXEvent[],
  options: InspectAgentUXEventsOptions = {},
): AgentUXDiagnosticBundle {
  const state = replayAgentUXEvents([...events]);
  const viewModel = createAgentUXViewModel(state, {
    runId: options.runId,
    policy: options.policy,
  });
  const debugViewModel = createAgentUXViewModel(state, {
    runId: options.runId,
    policy: {
      reasoning: { show: "debug", showProviderRaw: true },
      tool: { showArgs: "debug", showResult: "full" },
      error: { showDeveloperMessage: true, showRawError: true },
      visibility: { show: "debug" },
    },
  });
  const selectedRunId = options.runId ?? viewModel.runId ?? debugViewModel.runId;
  const run = selectRun(state, selectedRunId);
  const activeViewModel = viewModel.runId ? viewModel : debugViewModel;
  const timeline = activeViewModel.timeline;
  const privacyAudit = auditReasoningPrivacy(run, [viewModel, debugViewModel]);
  const runDebugViewModels = createDebugViewModelsByRun(state);

  return {
    schemaVersion: "0.1",
    state,
    viewModel,
    debugViewModel,
    eventRows: events.map(toEventRow),
    runSummary: summarizeRun(run),
    timeline,
    scopedTimeline: groupTimelineByScope(timeline),
    statePreview: {
      current: run?.state,
      patches: run?.statePatches ?? [],
    },
    privacyAudit,
    messageSplit: splitAgentUXMessages(activeViewModel.visibleMessages),
    findings: buildFindings(state, events, runDebugViewModels),
  };
}

export function filterAgentUXDiagnosticEventRows(
  rows: readonly AgentUXDiagnosticEventRow[],
  filter: AgentUXDiagnosticEventFilter,
): AgentUXDiagnosticEventRow[] {
  return rows.filter((row) => {
    const typeMatches = !filter.type || filter.type === "all" || row.type === filter.type;
    const visibilityMatches = !filter.visibility ||
      filter.visibility === "all" ||
      (filter.visibility === "default"
        ? row.visibility === undefined
        : row.visibility === filter.visibility);
    return typeMatches && visibilityMatches;
  });
}

export function stringifyAgentUXDiagnosticBundle(bundle: AgentUXDiagnosticBundle): string {
  return stableStringify(bundle);
}

function looksLikeSSE(input: string): boolean {
  return /^(?:id|event|data|:)(?::|\s)/m.test(input);
}

function selectRun(state: AgentUXState, runId?: string): AgentUXRunState | undefined {
  if (runId && state.runs[runId]) {
    return state.runs[runId];
  }

  if (state.activeRunId && state.runs[state.activeRunId]) {
    return state.runs[state.activeRunId];
  }

  return Object.values(state.runs).sort((left, right) => {
    const timeDelta = (right.updatedAt ?? right.startedAt ?? 0) -
      (left.updatedAt ?? left.startedAt ?? 0);
    if (timeDelta !== 0) {
      return timeDelta;
    }
    return left.runId.localeCompare(right.runId);
  })[0];
}

function summarizeRun(run: AgentUXRunState | undefined): AgentUXDiagnosticRunSummary {
  if (!run) {
    return {
      status: "idle",
      lastSeq: 0,
      messageCount: 0,
      stepCount: 0,
      reasoningCount: 0,
      toolCount: 0,
      artifactCount: 0,
      errorCount: 0,
      patchCount: 0,
      ordering: { gaps: [], droppedEvents: [], lateEvents: [] },
    };
  }

  return {
    runId: run.runId,
    title: run.title,
    status: run.status,
    lastSeq: run.lastSeq,
    messageCount: Object.keys(run.messages).length,
    stepCount: Object.keys(run.steps).length,
    reasoningCount: Object.keys(run.reasoning).length,
    toolCount: Object.keys(run.tools).length,
    artifactCount: Object.keys(run.artifacts).length,
    errorCount: run.errors.length,
    patchCount: run.statePatches.length,
    heartbeatContext: run.heartbeatContext,
    ordering: run.ordering,
  };
}

function toEventRow(event: AgentUXEvent): AgentUXDiagnosticEventRow {
  return {
    id: event.id,
    runId: event.runId,
    seq: event.seq,
    type: event.type,
    ts: event.ts,
    visibility: event.visibility,
    payloadSummary: summarizePayload(event.payload),
  };
}

function summarizePayload(payload: AgentUXEvent["payload"]): string {
  const serialized = stableStringify(payload);
  return serialized.length > 180 ? `${serialized.slice(0, 177)}...` : serialized;
}

function auditReasoningPrivacy(
  run: AgentUXRunState | undefined,
  viewModels: readonly AgentUXViewModel[],
): AgentUXReasoningPrivacyAudit {
  const reasoningRecords = Object.values(run?.reasoning ?? {});
  const privateContinuations = reasoningRecords.flatMap((reasoning) =>
    (reasoning.privateContinuations ?? []).map((continuation) => ({
      reasoningId: reasoning.reasoningId,
      value: continuation.value,
    })),
  );
  const privateOnlyReasoningIds = reasoningRecords
    .filter(isPrivateOnlyReasoning)
    .map((reasoning) => reasoning.reasoningId)
    .sort();
  const serializedViewModels = viewModels.map((viewModel) => stableStringify(viewModel));
  const leakedPrivateOnlyIds = privateOnlyReasoningIds.filter((reasoningId) =>
    serializedViewModels.some((serialized) => serialized.includes(reasoningId)),
  );
  const leakedPrivateValues = privateContinuations
    .map((continuation) => continuation.value)
    .filter((value, index, values) => values.indexOf(value) === index)
    .filter((value) => serializedViewModels.some((serialized) => serialized.includes(value)));

  return {
    privateContinuationCount: privateContinuations.length,
    privateOnlyReasoningIds,
    leakedPrivateOnlyIds,
    leakedPrivateValues,
    leaked: leakedPrivateOnlyIds.length > 0 || leakedPrivateValues.length > 0,
  };
}

function isPrivateOnlyReasoning(reasoning: AgentUXReasoningState): boolean {
  return (
    (reasoning.privateContinuations?.length ?? 0) > 0 &&
    reasoning.hasPublicSignal !== true &&
    reasoning.summary === undefined &&
    reasoning.label === undefined &&
    reasoning.providerRaw !== true
  );
}

function buildFindings(
  state: AgentUXState,
  events: readonly AgentUXEvent[],
  debugViewModels: ReadonlyMap<string, AgentUXViewModel>,
): AgentUXDiagnosticFinding[] {
  const findings: AgentUXDiagnosticFinding[] = [];

  for (const event of events) {
    if (event.type === "run.finished") {
      findings.push(...buildUsageFindings(event));
    }

    if (
      event.type === "tool.call.awaiting_approval" &&
      !event.payload.metadata?.correlationId
    ) {
      findings.push({
        code: "tool_approval_missing_correlation",
        severity: "error",
        message: `Tool ${event.payload.toolCallId} is awaiting approval without an approval correlation id.`,
        runId: event.runId,
        seq: event.seq,
        target: { kind: "tool", id: event.payload.toolCallId },
        details: { toolCallId: event.payload.toolCallId },
      });
    }
  }

  for (const run of Object.values(state.runs).sort((left, right) => left.runId.localeCompare(right.runId))) {
    for (const gap of run.ordering.gaps) {
      findings.push({
        code: "sequence_gap",
        severity: "warning",
        message: `Run ${run.runId} skipped from seq ${gap.expectedSeq} to ${gap.receivedSeq}.`,
        runId: run.runId,
        seq: gap.receivedSeq,
        target: { kind: "run", id: run.runId },
        details: gap,
      });
    }

    for (const dropped of run.ordering.droppedEvents) {
      findings.push({
        code: "duplicate_or_old_event",
        severity: "info",
        message: `Run ${run.runId} dropped duplicate or old ${dropped.type} at seq ${dropped.seq}.`,
        runId: run.runId,
        seq: dropped.seq,
        target: { kind: "event", id: `${run.runId}:${dropped.seq}` },
        details: dropped,
      });
    }

    for (const late of run.ordering.lateEvents) {
      findings.push({
        code: "late_event_after_terminal",
        severity: "warning",
        message: `Run ${run.runId} received ${late.type} at seq ${late.seq} after ${late.terminalStatus}.`,
        runId: run.runId,
        seq: late.seq,
        target: { kind: "event", id: `${run.runId}:${late.seq}` },
        details: late,
      });
    }

    for (const tool of Object.values(run.tools)) {
      if (isUnfinishedToolStatus(tool.status) && isTerminalRunStatus(run.status)) {
        findings.push({
          code: "tool_unfinished",
          severity: "warning",
          message: `Tool ${tool.toolCallId} is ${tool.status} after the run reached ${run.status}.`,
          runId: run.runId,
          target: { kind: "tool", id: tool.toolCallId },
          details: { toolCallId: tool.toolCallId, status: tool.status, runStatus: run.status },
        });
      }
    }

    findings.push(...buildContextFindings(run));
  }

  for (const run of Object.values(state.runs).sort((left, right) => left.runId.localeCompare(right.runId))) {
    const debugViewModel = debugViewModels.get(run.runId);
    if (!debugViewModel) {
      continue;
    }
    const runPrivacyAudit = auditReasoningPrivacy(run, [debugViewModel]);

    if (runPrivacyAudit.leaked) {
      findings.push({
        code: "privacy_leak",
        severity: "error",
        message: "Private reasoning identifiers or continuation values are visible in inspected view models.",
        runId: run.runId,
        target: { kind: "run", id: run.runId },
        details: runPrivacyAudit,
      });
    }

    for (const error of debugViewModel.errors) {
      if (error.raw !== undefined) {
        findings.push({
          code: "raw_error_visible_in_debug_model",
          severity: "info",
          message: `Debug view model exposes raw error data for ${error.code}.`,
          runId: run.runId,
          target: { kind: "run", id: run.runId },
          details: { code: error.code, source: error.source, toolCallId: error.toolCallId },
        });
      }
    }
  }

  return findings;
}

function buildUsageFindings(
  event: Extract<AgentUXEvent, { type: "run.finished" }>,
): AgentUXDiagnosticFinding[] {
  const usage = event.payload.usage;
  if (usage === undefined) {
    return [{
      code: "usage_missing",
      severity: "warning",
      message: `Run ${event.runId} finished without usage data.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "event", id: `${event.runId}:${event.seq}` },
    }];
  }

  const findings: AgentUXDiagnosticFinding[] = [];

  if (usage.cachedInputTokens === 0 && (usage.inputTokens ?? 0) > 1_000) {
    findings.push({
      code: "prompt_cache_ineffective",
      severity: "warning",
      message: `Run ${event.runId} reported ${usage.inputTokens} input tokens and no cached input tokens.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "run", id: event.runId },
      details: pickUsageDetails(usage, [
        "inputTokens",
        "cachedInputTokens",
        "cacheCreationInputTokens",
        "cacheReadInputTokens",
      ]),
    });
  }

  if (
    usage.reasoningTokens !== undefined &&
    usage.outputTokens !== undefined &&
    usage.reasoningTokens > usage.outputTokens / 2
  ) {
    findings.push({
      code: "reasoning_token_dominant",
      severity: "info",
      message: `Run ${event.runId} spent most output tokens on reasoning.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "run", id: event.runId },
      details: pickUsageDetails(usage, ["outputTokens", "reasoningTokens"]),
    });
  }

  const acceptedTotals = acceptedTotalTokens(usage);
  if (
    usage.totalTokens !== undefined &&
    acceptedTotals.length > 0 &&
    !acceptedTotals.includes(usage.totalTokens)
  ) {
    findings.push({
      code: "usage_inconsistency",
      severity: "warning",
      message: `Run ${event.runId} reported totalTokens that do not match token components.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "run", id: event.runId },
      details: {
        ...pickUsageDetails(usage, [
          "inputTokens",
          "outputTokens",
          "reasoningTokens",
          "totalTokens",
        ]),
        acceptedTotalTokens: acceptedTotals,
      },
    });
  }

  const expectedCachedInputTokens = splitCachedInputTokens(usage);
  if (
    expectedCachedInputTokens !== undefined &&
    usage.cachedInputTokens !== undefined &&
    usage.cachedInputTokens !== expectedCachedInputTokens
  ) {
    findings.push({
      code: "cache_usage_inconsistency",
      severity: "warning",
      message: `Run ${event.runId} reported cachedInputTokens that do not match cache split fields.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "run", id: event.runId },
      details: {
        ...pickUsageDetails(usage, [
          "cacheCreationInputTokens",
          "cacheReadInputTokens",
          "cachedInputTokens",
        ]),
        expectedCachedInputTokens,
      },
    });
  }

  if (usage.cost !== undefined && usage.currency === undefined) {
    findings.push({
      code: "usage_cost_without_currency",
      severity: "warning",
      message: `Run ${event.runId} reported usage cost without a currency.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "run", id: event.runId },
      details: pickUsageDetails(usage, ["cost"]),
    });
  }

  if (usage.currency !== undefined && usage.cost === undefined) {
    findings.push({
      code: "usage_currency_without_cost",
      severity: "warning",
      message: `Run ${event.runId} reported usage currency without a cost.`,
      runId: event.runId,
      seq: event.seq,
      target: { kind: "run", id: event.runId },
      details: pickUsageDetails(usage, ["currency"]),
    });
  }

  return findings;
}

function buildContextFindings(run: AgentUXRunState): AgentUXDiagnosticFinding[] {
  const { tokenEstimate, contextWindow } = run.heartbeatContext ?? {};
  if (
    tokenEstimate === undefined ||
    contextWindow === undefined ||
    contextWindow <= 0
  ) {
    return [];
  }

  const utilization = tokenEstimate / contextWindow;
  if (utilization <= 0.85) {
    return [];
  }

  const compactionStepIds = Object.values(run.steps)
    .filter((step) => step.scope?.kind === "compaction")
    .map((step) => step.stepId)
    .sort();
  const details = {
    tokenEstimate,
    contextWindow,
    utilization,
    compactionStepIds,
  };

  if (utilization >= 1) {
    return [{
      code: "context_over_limit",
      severity: "warning",
      message: `Run ${run.runId} context utilization is at or over the reported context window.`,
      runId: run.runId,
      target: { kind: "run", id: run.runId },
      details,
    }];
  }

  return [{
    code: "context_near_limit",
    severity: "warning",
    message: `Run ${run.runId} context utilization is above 85%.`,
    runId: run.runId,
    target: { kind: "run", id: run.runId },
    details,
  }];
}

function acceptedTotalTokens(usage: AgentUXUsage): number[] {
  if (usage.inputTokens === undefined || usage.outputTokens === undefined) {
    return [];
  }

  const accepted = [usage.inputTokens + usage.outputTokens];
  if (usage.reasoningTokens !== undefined) {
    accepted.push(usage.inputTokens + usage.outputTokens + usage.reasoningTokens);
  }
  return [...new Set(accepted)];
}

function splitCachedInputTokens(usage: AgentUXUsage): number | undefined {
  if (
    usage.cacheCreationInputTokens === undefined &&
    usage.cacheReadInputTokens === undefined
  ) {
    return undefined;
  }

  return (usage.cacheCreationInputTokens ?? 0) + (usage.cacheReadInputTokens ?? 0);
}

function pickUsageDetails<T extends keyof AgentUXUsage>(
  usage: AgentUXUsage,
  keys: readonly T[],
): Partial<Pick<AgentUXUsage, T>> {
  const details: Partial<Pick<AgentUXUsage, T>> = {};
  for (const key of keys) {
    if (usage[key] !== undefined) {
      details[key] = usage[key];
    }
  }
  return details;
}

function createDebugViewModelsByRun(state: AgentUXState): Map<string, AgentUXViewModel> {
  const viewModels = new Map<string, AgentUXViewModel>();
  for (const runId of Object.keys(state.runs)) {
    viewModels.set(runId, createAgentUXViewModel(state, {
      runId,
      policy: {
        reasoning: { show: "debug", showProviderRaw: true },
        tool: { showArgs: "debug", showResult: "full" },
        error: { showDeveloperMessage: true, showRawError: true },
        visibility: { show: "debug" },
      },
    }));
  }
  return viewModels;
}

function isUnfinishedToolStatus(status: AgentUXRunState["tools"][string]["status"]): boolean {
  return (
    status === "created" ||
    status === "args_streaming" ||
    status === "awaiting_approval" ||
    status === "running"
  );
}

function isTerminalRunStatus(status: AgentUXRunState["status"]): boolean {
  return status === "finished" || status === "error";
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, sortValue(nested)]),
    );
  }

  return value;
}
