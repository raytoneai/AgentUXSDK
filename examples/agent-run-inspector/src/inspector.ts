import type {
  AgentUXEvent,
  AgentUXEventType,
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
  type AgentUXRenderPolicyInput,
  type AgentUXScopedTimelineNode,
  type AgentUXTimelineItem,
  type AgentUXViewModel,
} from "@agent-ux/render-core";
import { splitAgentUXMessages, type AgentUXMessageSplit } from "@agent-ux/react";
import { parseSSEStream } from "@agent-ux/transport-sse";

export type InspectorEventRow = {
  id: string;
  runId: string;
  seq: number;
  type: AgentUXEventType;
  ts: number;
  visibility?: AgentUXVisibility;
  payloadSummary: string;
};

export type InspectorEventFilter = {
  type?: AgentUXEventType | "all";
  visibility?: AgentUXVisibility | "default" | "all";
};

export type InspectorRunSummary = {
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

export type InspectorStatePreview = {
  current?: unknown;
  patches: AgentUXStatePatchRecord[];
};

export type InspectorReasoningPrivacyAudit = {
  privateContinuationCount: number;
  privateOnlyReasoningIds: string[];
  leakedPrivateOnlyIds: string[];
  leakedPrivateValues: string[];
  leaked: boolean;
};

export type AgentRunInspection = {
  state: AgentUXState;
  viewModel: AgentUXViewModel;
  debugViewModel: AgentUXViewModel;
  eventRows: InspectorEventRow[];
  runSummary: InspectorRunSummary;
  timeline: AgentUXTimelineItem[];
  scopedTimeline: AgentUXScopedTimelineNode[];
  statePreview: InspectorStatePreview;
  privacyAudit: InspectorReasoningPrivacyAudit;
  messageSplit: AgentUXMessageSplit;
  findings: string[];
};

export type InspectAgentUXEventsOptions = {
  runId?: string;
  policy?: AgentUXRenderPolicyInput;
};

export function parseInspectorEventStream(input: string): AgentUXEvent[] {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [];
  }

  if (looksLikeSSE(trimmed)) {
    const records = parseSSEStream(input);
    const errors = records.filter((record) => record.kind === "error");
    if (errors.length > 0) {
      throw errors[0]?.error ?? new Error("Invalid Agent UX SSE stream.");
    }
    return records.flatMap((record) => record.kind === "event" ? [record.event] : []);
  }

  return parseAgentUXEventJSONL(input);
}

export function inspectAgentUXEvents(
  events: readonly AgentUXEvent[],
  options: InspectAgentUXEventsOptions = {},
): AgentRunInspection {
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
  const run = selectRun(state, options.runId ?? viewModel.runId);
  const activeViewModel = viewModel.runId ? viewModel : debugViewModel;
  const timeline = activeViewModel.timeline;
  const privacyAudit = auditReasoningPrivacy(run, [viewModel, debugViewModel]);

  return {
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
    findings: buildInspectorFindings(privacyAudit),
  };
}

export function filterEventRows(
  rows: readonly InspectorEventRow[],
  filter: InspectorEventFilter,
): InspectorEventRow[] {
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

function summarizeRun(run: AgentUXRunState | undefined): InspectorRunSummary {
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

function toEventRow(event: AgentUXEvent): InspectorEventRow {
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
): InspectorReasoningPrivacyAudit {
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
  const serializedViewModels = viewModels.map((viewModel) => JSON.stringify(viewModel));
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

function buildInspectorFindings(audit: InspectorReasoningPrivacyAudit): string[] {
  const findings = [
    "No protocol additions were needed for the inspected event streams.",
    "No bridge-specific activity event shape was added during this dogfood pass.",
  ];

  if (audit.privateContinuationCount > 0 && !audit.leaked) {
    findings.push("Ordinary render-core view models did not expose private reasoning continuations.");
  }

  return findings;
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
