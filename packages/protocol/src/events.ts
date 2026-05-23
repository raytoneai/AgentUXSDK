import type { AgentUXJSONSchemaSubset } from "./ui-artifacts.js";

export const AGENT_UX_PROTOCOL = "agent-ux" as const;
export const AGENT_UX_VERSION = "0.1" as const;
export const AGENT_UX_SUPPORTED_VERSIONS = [AGENT_UX_VERSION] as const;

export const AGENT_UX_VISIBILITIES = ["user", "developer", "debug", "hidden"] as const;

export const AGENT_UX_EVENT_TYPES = [
  "run.started",
  "run.finished",
  "run.error",
  "run.awaiting_input",
  "step.started",
  "step.finished",
  "text.started",
  "text.delta",
  "text.finished",
  "reasoning.status",
  "reasoning.summary",
  "reasoning.delta",
  "reasoning.private",
  "reasoning.finished",
  "tool.call.started",
  "tool.call.args.delta",
  "tool.call.awaiting_approval",
  "tool.call.running",
  "tool.call.progress",
  "tool.call.result",
  "tool.call.error",
  "tool.call.finished",
  "state.snapshot",
  "state.patch",
  "artifact.created",
  "artifact.delta",
  "artifact.finished",
  "capability.attached",
  "capability.detached",
  "capability.suggested",
  "heartbeat",
] as const;

export type AgentUXProtocol = typeof AGENT_UX_PROTOCOL;
export type AgentUXVersion = typeof AGENT_UX_SUPPORTED_VERSIONS[number];
export type AgentUXEventType = typeof AGENT_UX_EVENT_TYPES[number];
export type AgentUXVisibility = typeof AGENT_UX_VISIBILITIES[number];

export const RUN_ERROR_CATEGORIES = [
  "model",
  "tool",
  "network",
  "auth",
  "quota",
  "policy",
  "parser",
  "unknown",
] as const;

export const STEP_KINDS = [
  "planning",
  "retrieval",
  "tooling",
  "writing",
  "verification",
  "custom",
] as const;

export const TERMINAL_STATUSES = ["success", "error", "cancelled"] as const;
export const RUN_AWAITING_INPUT_REASONS = [
  "verification_failed",
  "max_iterations",
  "stuck",
  "external",
  "budget_cap_reached",
] as const;
export const BUDGET_CAP_DIMENSIONS = [
  "tokens",
  "cost",
  "reasoning",
  "webSearch",
] as const;
export const ASSESSMENT_OUTCOMES = [
  "success",
  "needs_user_decision",
  "incomplete",
  "cancelled",
] as const;
export const STEP_SCOPE_KINDS = [
  "loop_iteration",
  "verification",
  "compaction",
  "custom",
] as const;
export const TEXT_ROLES = ["assistant"] as const;
export const TEXT_FORMATS = ["markdown", "plain"] as const;

export const REASONING_STATUSES = [
  "thinking",
  "planning",
  "checking",
  "using_tools",
  "summarizing",
  "done",
] as const;
export const REASONING_SUMMARY_KINDS = ["summary", "raw", "encrypted"] as const;
export const REASONING_DELTA_KINDS = ["summary", "thinking", "debug_raw"] as const;
export const REASONING_PRIVATE_KINDS = ["encrypted", "signature", "redacted"] as const;

export const TOOL_CALL_SAFETY_LEVELS = ["safe", "needs_approval", "sensitive"] as const;
export const TOOL_CALL_ARGS_FORMATS = ["json-fragment", "text"] as const;
export const STATE_PATCH_FORMATS = ["json-patch", "merge-patch", "custom"] as const;
export const ARTIFACT_KINDS = ["file", "code", "table", "chart", "ui", "custom"] as const;
export const ARTIFACT_DELTA_FORMATS = ["text", "json", "binary-ref", "custom"] as const;
export const CAPABILITY_KINDS = ["tool", "resource", "prompt", "bundle", "custom"] as const;
export const CAPABILITY_SOURCE_KINDS = ["mcp", "skill", "rule", "registry", "custom"] as const;
export const CAPABILITY_ITEM_KINDS = ["tool", "resource", "prompt", "rule", "custom"] as const;
export const CAPABILITY_DETACHED_REASONS = [
  "completed",
  "revoked",
  "unavailable",
  "expired",
  "error",
  "replaced",
  "hidden",
  "custom",
] as const;

export type RunErrorCategory = typeof RUN_ERROR_CATEGORIES[number];
export type StepKind = typeof STEP_KINDS[number];
export type TerminalStatus = typeof TERMINAL_STATUSES[number];
export type RunAwaitingInputReason = typeof RUN_AWAITING_INPUT_REASONS[number];
export type BudgetCapDimension = typeof BUDGET_CAP_DIMENSIONS[number];
export type AgentUXAssessmentOutcome = typeof ASSESSMENT_OUTCOMES[number];
export type StepScopeKind = typeof STEP_SCOPE_KINDS[number];
export type TextRole = typeof TEXT_ROLES[number];
export type TextFormat = typeof TEXT_FORMATS[number];
export type ReasoningStatus = typeof REASONING_STATUSES[number];
export type ReasoningSummaryKind = typeof REASONING_SUMMARY_KINDS[number];
export type ReasoningDeltaKind = typeof REASONING_DELTA_KINDS[number];
export type ReasoningPrivateKind = typeof REASONING_PRIVATE_KINDS[number];
export type ToolCallSafety = typeof TOOL_CALL_SAFETY_LEVELS[number];
export type ToolCallArgsFormat = typeof TOOL_CALL_ARGS_FORMATS[number];
export type StatePatchFormat = typeof STATE_PATCH_FORMATS[number];
export type ArtifactKind = typeof ARTIFACT_KINDS[number];
export type ArtifactDeltaFormat = typeof ARTIFACT_DELTA_FORMATS[number];
export type CapabilityKind = typeof CAPABILITY_KINDS[number];
export type CapabilitySourceKind = typeof CAPABILITY_SOURCE_KINDS[number];
export type CapabilityItemKind = typeof CAPABILITY_ITEM_KINDS[number];
export type CapabilityDetachedReason = typeof CAPABILITY_DETACHED_REASONS[number];

export type AgentUXEventBase<TType extends string, TPayload> = {
  protocol: AgentUXProtocol;
  version: AgentUXVersion;
  id: string;
  runId: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  seq: number;
  type: TType;
  ts: number;
  visibility?: AgentUXVisibility;
  payload: TPayload;
};

export type AgentUXUsage = {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
  cachedInputTokens?: number;
  totalTokens?: number;
  cost?: number;
  currency?: string;
  webSearchRequests?: number;
};

export type AgentUXPayloadMetadata = {
  correlationId?: string;
  [key: string]: unknown;
};

export type AgentUXPayloadWithMetadata = {
  metadata?: AgentUXPayloadMetadata;
};

export type AgentUXBudgetCapMetadata = AgentUXPayloadMetadata & {
  budget: number;
  observed: number;
  dimension: BudgetCapDimension;
};

export type AgentUXAssessmentCheck = {
  key: string;
  label: string;
  passed: boolean;
  required: boolean;
  detail?: string;
};

export type AgentUXAssessment = {
  outcome: AgentUXAssessmentOutcome;
  summary: string;
  detail?: string;
  checks?: AgentUXAssessmentCheck[];
};

export type AgentUXStepScope = {
  kind: StepScopeKind;
  index?: number;
  parentStepId?: string;
};

export type AgentUXHeartbeatContext = {
  tokenEstimate?: number;
  contextWindow?: number;
  lastCompactedAt?: number;
  lastCompactionRemovedTurns?: number;
};

export type RunStartedPayload = AgentUXPayloadWithMetadata & {
  input?: unknown;
  title?: string;
};

export type RunFinishedPayload = AgentUXPayloadWithMetadata & {
  usage?: AgentUXUsage;
  assessment?: AgentUXAssessment;
};

export type RunErrorPayload = AgentUXPayloadWithMetadata & {
  code: string;
  category: RunErrorCategory;
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
};

export type RunAwaitingInputPayloadBase = {
  message?: string;
  assessment?: AgentUXAssessment;
  resume?: {
    allowed: boolean;
    prompt?: string;
  };
};

export type RunAwaitingInputPayload =
  | (AgentUXPayloadWithMetadata & RunAwaitingInputPayloadBase & {
      reason: Exclude<RunAwaitingInputReason, "budget_cap_reached">;
    })
  | (RunAwaitingInputPayloadBase & {
      reason: "budget_cap_reached";
      metadata: AgentUXBudgetCapMetadata;
    });

export type StepStartedPayload = AgentUXPayloadWithMetadata & {
  stepId: string;
  label: string;
  kind?: StepKind;
  scope?: AgentUXStepScope;
};

export type StepFinishedPayload = AgentUXPayloadWithMetadata & {
  stepId: string;
  status: TerminalStatus;
  summary?: string;
  assessment?: AgentUXAssessment;
};

export type TextStartedPayload = AgentUXPayloadWithMetadata & {
  textId: string;
  role: TextRole;
  format?: TextFormat;
};

export type TextDeltaPayload = AgentUXPayloadWithMetadata & {
  textId: string;
  delta: string;
};

export type TextFinishedPayload = AgentUXPayloadWithMetadata & {
  textId: string;
  finalText?: string;
};

export type ReasoningStatusPayload = AgentUXPayloadWithMetadata & {
  reasoningId: string;
  status: ReasoningStatus;
  label?: string;
};

export type ReasoningSummaryPayload = AgentUXPayloadWithMetadata & {
  reasoningId: string;
  summary: string;
  kind?: ReasoningSummaryKind;
  format?: TextFormat;
};

export type ReasoningDeltaPayload = AgentUXPayloadWithMetadata & {
  reasoningId: string;
  delta: string;
  kind: ReasoningDeltaKind;
  providerRaw?: boolean;
  format?: TextFormat;
};

export type ReasoningPrivatePayload = AgentUXPayloadWithMetadata & {
  reasoningId: string;
  kind: ReasoningPrivateKind;
  value: string;
  provider?: string;
};

export type ReasoningFinishedPayload = AgentUXPayloadWithMetadata & {
  reasoningId: string;
  collapsedByDefault?: boolean;
};

export type ToolCallStartedPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  name: string;
  title?: string;
  description?: string;
  safety?: ToolCallSafety;
  capabilityId?: string;
};

export type ToolCallArgsDeltaPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  delta: string;
  format: ToolCallArgsFormat;
};

export type ToolCallAwaitingApprovalPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  prompt: string;
  argsPreview?: unknown;
};

export type ToolCallRunningPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  args?: unknown;
};

export type ToolCallProgressPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  label: string;
  current?: number;
  total?: number;
};

export type ToolCallResultPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  result: unknown;
  resultPreview?: string;
};

export type ToolCallErrorPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  code: string;
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
};

export type ToolCallFinishedPayload = AgentUXPayloadWithMetadata & {
  toolCallId: string;
  status: TerminalStatus;
};

export type StateSnapshotPayload = AgentUXPayloadWithMetadata & {
  state: unknown;
};

export type StatePatchPayload = AgentUXPayloadWithMetadata & {
  patch: unknown;
  format: StatePatchFormat;
};

export type ArtifactCreatedPayload = AgentUXPayloadWithMetadata & {
  artifactId: string;
  kind: ArtifactKind;
  title?: string;
  mimeType?: string;
};

export type ArtifactDeltaPayload = AgentUXPayloadWithMetadata & {
  artifactId: string;
  delta: unknown;
  format?: ArtifactDeltaFormat;
};

export type ArtifactFinishedPayload = AgentUXPayloadWithMetadata & {
  artifactId: string;
  status: TerminalStatus;
  uri?: string;
};

export type CapabilitySource = {
  kind: CapabilitySourceKind;
  vendor?: string;
  name?: string;
};

export type CapabilityItem = {
  kind: CapabilityItemKind;
  name?: string;
  title?: string;
  description?: string;
  schema?: AgentUXJSONSchemaSubset;
  metadata?: AgentUXPayloadMetadata;
};

export type CapabilityAttachedPayload = AgentUXPayloadWithMetadata & {
  capabilityId: string;
  kind: CapabilityKind;
  source: CapabilitySource;
  title: string;
  description?: string;
  items?: CapabilityItem[];
};

export type CapabilityDetachedPayload = AgentUXPayloadWithMetadata & {
  capabilityId: string;
  reason: CapabilityDetachedReason;
  message?: string;
};

export type CapabilitySuggestedPayload = AgentUXPayloadWithMetadata & {
  capabilityId: string;
  kind: CapabilityKind;
  source: CapabilitySource;
  title: string;
  description?: string;
  reason?: string;
  items?: CapabilityItem[];
};

export type HeartbeatPayload = AgentUXPayloadWithMetadata & {
  /**
   * Server-side heartbeat send time. The base `ts` remains the canonical event timestamp
   * used for event ordering; `serverTime` also maps to SSE heartbeat comments.
   */
  serverTime: number;
  context?: AgentUXHeartbeatContext;
};

export type RunStartedEvent = AgentUXEventBase<"run.started", RunStartedPayload>;
export type RunFinishedEvent = AgentUXEventBase<"run.finished", RunFinishedPayload>;
export type RunErrorEvent = AgentUXEventBase<"run.error", RunErrorPayload>;
export type RunAwaitingInputEvent = AgentUXEventBase<
  "run.awaiting_input",
  RunAwaitingInputPayload
>;
export type StepStartedEvent = AgentUXEventBase<"step.started", StepStartedPayload>;
export type StepFinishedEvent = AgentUXEventBase<"step.finished", StepFinishedPayload>;
export type TextStartedEvent = AgentUXEventBase<"text.started", TextStartedPayload>;
export type TextDeltaEvent = AgentUXEventBase<"text.delta", TextDeltaPayload>;
export type TextFinishedEvent = AgentUXEventBase<"text.finished", TextFinishedPayload>;
export type ReasoningStatusEvent = AgentUXEventBase<"reasoning.status", ReasoningStatusPayload>;
export type ReasoningSummaryEvent = AgentUXEventBase<"reasoning.summary", ReasoningSummaryPayload>;
export type ReasoningDeltaEvent = AgentUXEventBase<"reasoning.delta", ReasoningDeltaPayload>;
export type ReasoningPrivateEvent = AgentUXEventBase<"reasoning.private", ReasoningPrivatePayload>;
export type ReasoningFinishedEvent = AgentUXEventBase<"reasoning.finished", ReasoningFinishedPayload>;
export type ToolCallStartedEvent = AgentUXEventBase<"tool.call.started", ToolCallStartedPayload>;
export type ToolCallArgsDeltaEvent = AgentUXEventBase<"tool.call.args.delta", ToolCallArgsDeltaPayload>;
export type ToolCallAwaitingApprovalEvent = AgentUXEventBase<
  "tool.call.awaiting_approval",
  ToolCallAwaitingApprovalPayload
>;
export type ToolCallRunningEvent = AgentUXEventBase<"tool.call.running", ToolCallRunningPayload>;
export type ToolCallProgressEvent = AgentUXEventBase<"tool.call.progress", ToolCallProgressPayload>;
export type ToolCallResultEvent = AgentUXEventBase<"tool.call.result", ToolCallResultPayload>;
export type ToolCallErrorEvent = AgentUXEventBase<"tool.call.error", ToolCallErrorPayload>;
export type ToolCallFinishedEvent = AgentUXEventBase<"tool.call.finished", ToolCallFinishedPayload>;
export type StateSnapshotEvent = AgentUXEventBase<"state.snapshot", StateSnapshotPayload>;
export type StatePatchEvent = AgentUXEventBase<"state.patch", StatePatchPayload>;
export type ArtifactCreatedEvent = AgentUXEventBase<"artifact.created", ArtifactCreatedPayload>;
export type ArtifactDeltaEvent = AgentUXEventBase<"artifact.delta", ArtifactDeltaPayload>;
export type ArtifactFinishedEvent = AgentUXEventBase<"artifact.finished", ArtifactFinishedPayload>;
export type CapabilityAttachedEvent = AgentUXEventBase<
  "capability.attached",
  CapabilityAttachedPayload
>;
export type CapabilityDetachedEvent = AgentUXEventBase<
  "capability.detached",
  CapabilityDetachedPayload
>;
export type CapabilitySuggestedEvent = AgentUXEventBase<
  "capability.suggested",
  CapabilitySuggestedPayload
>;
export type HeartbeatEvent = AgentUXEventBase<"heartbeat", HeartbeatPayload>;

export type AgentUXEvent =
  | RunStartedEvent
  | RunFinishedEvent
  | RunErrorEvent
  | RunAwaitingInputEvent
  | StepStartedEvent
  | StepFinishedEvent
  | TextStartedEvent
  | TextDeltaEvent
  | TextFinishedEvent
  | ReasoningStatusEvent
  | ReasoningSummaryEvent
  | ReasoningDeltaEvent
  | ReasoningPrivateEvent
  | ReasoningFinishedEvent
  | ToolCallStartedEvent
  | ToolCallArgsDeltaEvent
  | ToolCallAwaitingApprovalEvent
  | ToolCallRunningEvent
  | ToolCallProgressEvent
  | ToolCallResultEvent
  | ToolCallErrorEvent
  | ToolCallFinishedEvent
  | StateSnapshotEvent
  | StatePatchEvent
  | ArtifactCreatedEvent
  | ArtifactDeltaEvent
  | ArtifactFinishedEvent
  | CapabilityAttachedEvent
  | CapabilityDetachedEvent
  | CapabilitySuggestedEvent
  | HeartbeatEvent;

export type AgentUXPayloadByType = {
  "run.started": RunStartedPayload;
  "run.finished": RunFinishedPayload;
  "run.error": RunErrorPayload;
  "run.awaiting_input": RunAwaitingInputPayload;
  "step.started": StepStartedPayload;
  "step.finished": StepFinishedPayload;
  "text.started": TextStartedPayload;
  "text.delta": TextDeltaPayload;
  "text.finished": TextFinishedPayload;
  "reasoning.status": ReasoningStatusPayload;
  "reasoning.summary": ReasoningSummaryPayload;
  "reasoning.delta": ReasoningDeltaPayload;
  "reasoning.private": ReasoningPrivatePayload;
  "reasoning.finished": ReasoningFinishedPayload;
  "tool.call.started": ToolCallStartedPayload;
  "tool.call.args.delta": ToolCallArgsDeltaPayload;
  "tool.call.awaiting_approval": ToolCallAwaitingApprovalPayload;
  "tool.call.running": ToolCallRunningPayload;
  "tool.call.progress": ToolCallProgressPayload;
  "tool.call.result": ToolCallResultPayload;
  "tool.call.error": ToolCallErrorPayload;
  "tool.call.finished": ToolCallFinishedPayload;
  "state.snapshot": StateSnapshotPayload;
  "state.patch": StatePatchPayload;
  "artifact.created": ArtifactCreatedPayload;
  "artifact.delta": ArtifactDeltaPayload;
  "artifact.finished": ArtifactFinishedPayload;
  "capability.attached": CapabilityAttachedPayload;
  "capability.detached": CapabilityDetachedPayload;
  "capability.suggested": CapabilitySuggestedPayload;
  heartbeat: HeartbeatPayload;
};

export type AgentUXEventByType<TType extends AgentUXEventType> = Extract<
  AgentUXEvent,
  { type: TType }
>;
