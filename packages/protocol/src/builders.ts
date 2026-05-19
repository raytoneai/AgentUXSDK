import {
  AGENT_UX_PROTOCOL,
  AGENT_UX_VERSION,
  type AgentUXEventByType,
  type AgentUXEventType,
  type AgentUXPayloadByType,
  type AgentUXVisibility,
  type ArtifactCreatedPayload,
  type ArtifactDeltaPayload,
  type ArtifactFinishedPayload,
  type CapabilityAttachedPayload,
  type CapabilityDetachedPayload,
  type CapabilitySuggestedPayload,
  type HeartbeatPayload,
  type ReasoningFinishedPayload,
  type ReasoningDeltaPayload,
  type ReasoningPrivatePayload,
  type ReasoningStatusPayload,
  type ReasoningSummaryPayload,
  type RunAwaitingInputPayload,
  type RunErrorPayload,
  type RunFinishedPayload,
  type RunStartedPayload,
  type StatePatchPayload,
  type StateSnapshotPayload,
  type StepFinishedPayload,
  type StepStartedPayload,
  type TextDeltaPayload,
  type TextFinishedPayload,
  type TextStartedPayload,
  type ToolCallArgsDeltaPayload,
  type ToolCallAwaitingApprovalPayload,
  type ToolCallErrorPayload,
  type ToolCallFinishedPayload,
  type ToolCallProgressPayload,
  type ToolCallResultPayload,
  type ToolCallRunningPayload,
  type ToolCallStartedPayload,
} from "./events.js";

export type AgentUXEventBuilderMeta = {
  id: string;
  runId: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  seq: number;
  ts: number;
  visibility?: AgentUXVisibility;
};

export function buildAgentUXEvent<TType extends AgentUXEventType>(
  type: TType,
  meta: AgentUXEventBuilderMeta,
  payload: AgentUXPayloadByType[TType],
): AgentUXEventByType<TType> {
  return {
    protocol: AGENT_UX_PROTOCOL,
    version: AGENT_UX_VERSION,
    ...meta,
    type,
    payload,
  } as AgentUXEventByType<TType>;
}

export const createRunStartedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: RunStartedPayload = {},
) => buildAgentUXEvent("run.started", meta, payload);

export const createRunFinishedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: RunFinishedPayload = {},
) => buildAgentUXEvent("run.finished", meta, payload);

export const createRunErrorEvent = (meta: AgentUXEventBuilderMeta, payload: RunErrorPayload) =>
  buildAgentUXEvent("run.error", meta, payload);

export const createRunAwaitingInputEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: RunAwaitingInputPayload,
) => buildAgentUXEvent("run.awaiting_input", meta, payload);

export const createStepStartedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: StepStartedPayload,
) => buildAgentUXEvent("step.started", meta, payload);

export const createStepFinishedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: StepFinishedPayload,
) => buildAgentUXEvent("step.finished", meta, payload);

export const createTextStartedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: TextStartedPayload,
) => buildAgentUXEvent("text.started", meta, payload);

export const createTextDeltaEvent = (meta: AgentUXEventBuilderMeta, payload: TextDeltaPayload) =>
  buildAgentUXEvent("text.delta", meta, payload);

export const createTextFinishedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: TextFinishedPayload,
) => buildAgentUXEvent("text.finished", meta, payload);

export const createReasoningStatusEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ReasoningStatusPayload,
) => buildAgentUXEvent("reasoning.status", meta, payload);

export const createReasoningSummaryEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ReasoningSummaryPayload,
) => buildAgentUXEvent("reasoning.summary", meta, payload);

export const createReasoningDeltaEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ReasoningDeltaPayload,
) => buildAgentUXEvent("reasoning.delta", meta, payload);

export const createReasoningPrivateEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ReasoningPrivatePayload,
) => buildAgentUXEvent("reasoning.private", meta, payload);

export const createReasoningFinishedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ReasoningFinishedPayload,
) => buildAgentUXEvent("reasoning.finished", meta, payload);

export const createToolCallStartedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallStartedPayload,
) => buildAgentUXEvent("tool.call.started", meta, payload);

export const createToolCallArgsDeltaEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallArgsDeltaPayload,
) => buildAgentUXEvent("tool.call.args.delta", meta, payload);

export const createToolCallAwaitingApprovalEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallAwaitingApprovalPayload,
) => buildAgentUXEvent("tool.call.awaiting_approval", meta, payload);

export const createToolCallRunningEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallRunningPayload,
) => buildAgentUXEvent("tool.call.running", meta, payload);

export const createToolCallProgressEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallProgressPayload,
) => buildAgentUXEvent("tool.call.progress", meta, payload);

export const createToolCallResultEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallResultPayload,
) => buildAgentUXEvent("tool.call.result", meta, payload);

export const createToolCallErrorEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallErrorPayload,
) => buildAgentUXEvent("tool.call.error", meta, payload);

export const createToolCallFinishedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ToolCallFinishedPayload,
) => buildAgentUXEvent("tool.call.finished", meta, payload);

export const createStateSnapshotEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: StateSnapshotPayload,
) => buildAgentUXEvent("state.snapshot", meta, payload);

export const createStatePatchEvent = (meta: AgentUXEventBuilderMeta, payload: StatePatchPayload) =>
  buildAgentUXEvent("state.patch", meta, payload);

export const createArtifactCreatedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ArtifactCreatedPayload,
) => buildAgentUXEvent("artifact.created", meta, payload);

export const createArtifactDeltaEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ArtifactDeltaPayload,
) => buildAgentUXEvent("artifact.delta", meta, payload);

export const createArtifactFinishedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: ArtifactFinishedPayload,
) => buildAgentUXEvent("artifact.finished", meta, payload);

export const createCapabilityAttachedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: CapabilityAttachedPayload,
) => buildAgentUXEvent("capability.attached", meta, payload);

export const createCapabilityDetachedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: CapabilityDetachedPayload,
) => buildAgentUXEvent("capability.detached", meta, payload);

export const createCapabilitySuggestedEvent = (
  meta: AgentUXEventBuilderMeta,
  payload: CapabilitySuggestedPayload,
) => buildAgentUXEvent("capability.suggested", meta, payload);

export const createHeartbeatEvent = (meta: AgentUXEventBuilderMeta, payload: HeartbeatPayload) =>
  buildAgentUXEvent("heartbeat", meta, payload);

export const agentUXEventBuilders = {
  runStarted: createRunStartedEvent,
  runFinished: createRunFinishedEvent,
  runError: createRunErrorEvent,
  runAwaitingInput: createRunAwaitingInputEvent,
  stepStarted: createStepStartedEvent,
  stepFinished: createStepFinishedEvent,
  textStarted: createTextStartedEvent,
  textDelta: createTextDeltaEvent,
  textFinished: createTextFinishedEvent,
  reasoningStatus: createReasoningStatusEvent,
  reasoningSummary: createReasoningSummaryEvent,
  reasoningDelta: createReasoningDeltaEvent,
  reasoningPrivate: createReasoningPrivateEvent,
  reasoningFinished: createReasoningFinishedEvent,
  toolCallStarted: createToolCallStartedEvent,
  toolCallArgsDelta: createToolCallArgsDeltaEvent,
  toolCallAwaitingApproval: createToolCallAwaitingApprovalEvent,
  toolCallRunning: createToolCallRunningEvent,
  toolCallProgress: createToolCallProgressEvent,
  toolCallResult: createToolCallResultEvent,
  toolCallError: createToolCallErrorEvent,
  toolCallFinished: createToolCallFinishedEvent,
  stateSnapshot: createStateSnapshotEvent,
  statePatch: createStatePatchEvent,
  artifactCreated: createArtifactCreatedEvent,
  artifactDelta: createArtifactDeltaEvent,
  artifactFinished: createArtifactFinishedEvent,
  capabilityAttached: createCapabilityAttachedEvent,
  capabilityDetached: createCapabilityDetachedEvent,
  capabilitySuggested: createCapabilitySuggestedEvent,
  heartbeat: createHeartbeatEvent,
} as const;
