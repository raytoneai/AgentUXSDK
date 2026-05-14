export const AGENT_UX_PROTOCOL = "agent-ux" as const;
export const AGENT_UX_VERSION = "0.1" as const;
export const AGENT_UX_SUPPORTED_VERSIONS = [AGENT_UX_VERSION] as const;

export const AGENT_UX_VISIBILITIES = ["user", "developer", "debug", "hidden"] as const;

export const AGENT_UX_EVENT_TYPES = [
  "run.started",
  "run.finished",
  "run.error",
  "step.started",
  "step.finished",
  "text.started",
  "text.delta",
  "text.finished",
  "reasoning.status",
  "reasoning.summary",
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

export const TOOL_CALL_SAFETY_LEVELS = ["safe", "needs_approval", "sensitive"] as const;
export const TOOL_CALL_ARGS_FORMATS = ["json-fragment", "text"] as const;
export const STATE_PATCH_FORMATS = ["json-patch", "merge-patch", "custom"] as const;
export const ARTIFACT_KINDS = ["file", "code", "table", "chart", "ui", "custom"] as const;
export const ARTIFACT_DELTA_FORMATS = ["text", "json", "binary-ref", "custom"] as const;

export type RunErrorCategory = typeof RUN_ERROR_CATEGORIES[number];
export type StepKind = typeof STEP_KINDS[number];
export type TerminalStatus = typeof TERMINAL_STATUSES[number];
export type TextRole = typeof TEXT_ROLES[number];
export type TextFormat = typeof TEXT_FORMATS[number];
export type ReasoningStatus = typeof REASONING_STATUSES[number];
export type ToolCallSafety = typeof TOOL_CALL_SAFETY_LEVELS[number];
export type ToolCallArgsFormat = typeof TOOL_CALL_ARGS_FORMATS[number];
export type StatePatchFormat = typeof STATE_PATCH_FORMATS[number];
export type ArtifactKind = typeof ARTIFACT_KINDS[number];
export type ArtifactDeltaFormat = typeof ARTIFACT_DELTA_FORMATS[number];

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
  totalTokens?: number;
};

export type RunStartedPayload = {
  input?: unknown;
  title?: string;
  metadata?: Record<string, unknown>;
};

export type RunFinishedPayload = {
  usage?: AgentUXUsage;
  metadata?: Record<string, unknown>;
};

export type RunErrorPayload = {
  code: string;
  category: RunErrorCategory;
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
};

export type StepStartedPayload = {
  stepId: string;
  label: string;
  kind?: StepKind;
};

export type StepFinishedPayload = {
  stepId: string;
  status: TerminalStatus;
  summary?: string;
};

export type TextStartedPayload = {
  textId: string;
  role: TextRole;
  format?: TextFormat;
};

export type TextDeltaPayload = {
  textId: string;
  delta: string;
};

export type TextFinishedPayload = {
  textId: string;
  finalText?: string;
};

export type ReasoningStatusPayload = {
  reasoningId: string;
  status: ReasoningStatus;
  label?: string;
};

export type ReasoningSummaryPayload = {
  reasoningId: string;
  summary: string;
  format?: TextFormat;
};

export type ReasoningFinishedPayload = {
  reasoningId: string;
  collapsedByDefault?: boolean;
};

export type ToolCallStartedPayload = {
  toolCallId: string;
  name: string;
  title?: string;
  description?: string;
  safety?: ToolCallSafety;
};

export type ToolCallArgsDeltaPayload = {
  toolCallId: string;
  delta: string;
  format: ToolCallArgsFormat;
};

export type ToolCallAwaitingApprovalPayload = {
  toolCallId: string;
  prompt: string;
  argsPreview?: unknown;
};

export type ToolCallRunningPayload = {
  toolCallId: string;
  args?: unknown;
};

export type ToolCallProgressPayload = {
  toolCallId: string;
  label: string;
  current?: number;
  total?: number;
};

export type ToolCallResultPayload = {
  toolCallId: string;
  result: unknown;
  resultPreview?: string;
};

export type ToolCallErrorPayload = {
  toolCallId: string;
  code: string;
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
};

export type ToolCallFinishedPayload = {
  toolCallId: string;
  status: TerminalStatus;
};

export type StateSnapshotPayload = {
  state: unknown;
};

export type StatePatchPayload = {
  patch: unknown;
  format: StatePatchFormat;
};

export type ArtifactCreatedPayload = {
  artifactId: string;
  kind: ArtifactKind;
  title?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
};

export type ArtifactDeltaPayload = {
  artifactId: string;
  delta: unknown;
  format?: ArtifactDeltaFormat;
};

export type ArtifactFinishedPayload = {
  artifactId: string;
  status: TerminalStatus;
  uri?: string;
};

export type HeartbeatPayload = {
  /**
   * Server-side heartbeat send time. The base `ts` remains the canonical event timestamp
   * used for event ordering; `serverTime` also maps to SSE heartbeat comments.
   */
  serverTime: number;
};

export type RunStartedEvent = AgentUXEventBase<"run.started", RunStartedPayload>;
export type RunFinishedEvent = AgentUXEventBase<"run.finished", RunFinishedPayload>;
export type RunErrorEvent = AgentUXEventBase<"run.error", RunErrorPayload>;
export type StepStartedEvent = AgentUXEventBase<"step.started", StepStartedPayload>;
export type StepFinishedEvent = AgentUXEventBase<"step.finished", StepFinishedPayload>;
export type TextStartedEvent = AgentUXEventBase<"text.started", TextStartedPayload>;
export type TextDeltaEvent = AgentUXEventBase<"text.delta", TextDeltaPayload>;
export type TextFinishedEvent = AgentUXEventBase<"text.finished", TextFinishedPayload>;
export type ReasoningStatusEvent = AgentUXEventBase<"reasoning.status", ReasoningStatusPayload>;
export type ReasoningSummaryEvent = AgentUXEventBase<"reasoning.summary", ReasoningSummaryPayload>;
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
export type HeartbeatEvent = AgentUXEventBase<"heartbeat", HeartbeatPayload>;

export type AgentUXEvent =
  | RunStartedEvent
  | RunFinishedEvent
  | RunErrorEvent
  | StepStartedEvent
  | StepFinishedEvent
  | TextStartedEvent
  | TextDeltaEvent
  | TextFinishedEvent
  | ReasoningStatusEvent
  | ReasoningSummaryEvent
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
  | HeartbeatEvent;

export type AgentUXPayloadByType = {
  "run.started": RunStartedPayload;
  "run.finished": RunFinishedPayload;
  "run.error": RunErrorPayload;
  "step.started": StepStartedPayload;
  "step.finished": StepFinishedPayload;
  "text.started": TextStartedPayload;
  "text.delta": TextDeltaPayload;
  "text.finished": TextFinishedPayload;
  "reasoning.status": ReasoningStatusPayload;
  "reasoning.summary": ReasoningSummaryPayload;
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
  heartbeat: HeartbeatPayload;
};

export type AgentUXEventByType<TType extends AgentUXEventType> = Extract<
  AgentUXEvent,
  { type: TType }
>;
