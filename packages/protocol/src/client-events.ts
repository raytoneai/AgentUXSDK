import {
  AGENT_UX_PROTOCOL,
  AGENT_UX_SUPPORTED_VERSIONS,
  AGENT_UX_VERSION,
  type AgentUXPayloadMetadata,
  type AgentUXProtocol,
  type AgentUXVersion,
} from "./events.js";

export const AGENT_UX_CLIENT_EVENT_TYPES = [
  "input.submit",
  "input.value.changed",
  "tool.call.approval.submitted",
  "artifact.action.submitted",
  "capability.attach.requested",
] as const;

export const AGENT_UX_CLIENT_TARGET_KINDS = ["tool", "artifact", "run", "capability"] as const;

export type AgentUXClientEventType = typeof AGENT_UX_CLIENT_EVENT_TYPES[number];
export type AgentUXClientTargetKind = typeof AGENT_UX_CLIENT_TARGET_KINDS[number];

export type AgentUXClientEventTarget = {
  kind: AgentUXClientTargetKind;
  id: string;
};

export type AgentUXClientPayloadWithMetadata = {
  metadata?: AgentUXPayloadMetadata;
};

export type AgentUXClientEventBase<TType extends string, TPayload> = {
  protocol: AgentUXProtocol;
  version: AgentUXVersion;
  id: string;
  clientId: string;
  clientSeq: number;
  type: TType;
  ts: number;
  target: AgentUXClientEventTarget;
  correlationId: string;
  payload: TPayload;
};

export type InputSubmitPayload = AgentUXClientPayloadWithMetadata & {
  value: unknown;
};

export type InputValueChangedPayload = AgentUXClientPayloadWithMetadata & {
  value: unknown;
  fieldPath?: string;
};

export type ToolCallApprovalSubmittedPayload = AgentUXClientPayloadWithMetadata & {
  approved: boolean;
  reason?: string;
};

export type ArtifactActionSubmittedPayload = AgentUXClientPayloadWithMetadata & {
  actionId: string;
  value?: unknown;
};

export type CapabilityAttachRequestedPayload = AgentUXClientPayloadWithMetadata;

export type InputSubmitEvent = AgentUXClientEventBase<"input.submit", InputSubmitPayload>;
export type InputValueChangedEvent = AgentUXClientEventBase<
  "input.value.changed",
  InputValueChangedPayload
>;
export type ToolCallApprovalSubmittedEvent = AgentUXClientEventBase<
  "tool.call.approval.submitted",
  ToolCallApprovalSubmittedPayload
>;
export type ArtifactActionSubmittedEvent = AgentUXClientEventBase<
  "artifact.action.submitted",
  ArtifactActionSubmittedPayload
>;
export type CapabilityAttachRequestedEvent = AgentUXClientEventBase<
  "capability.attach.requested",
  CapabilityAttachRequestedPayload
>;

export type AgentUXClientEvent =
  | InputSubmitEvent
  | InputValueChangedEvent
  | ToolCallApprovalSubmittedEvent
  | ArtifactActionSubmittedEvent
  | CapabilityAttachRequestedEvent;

export type AgentUXClientPayloadByType = {
  "input.submit": InputSubmitPayload;
  "input.value.changed": InputValueChangedPayload;
  "tool.call.approval.submitted": ToolCallApprovalSubmittedPayload;
  "artifact.action.submitted": ArtifactActionSubmittedPayload;
  "capability.attach.requested": CapabilityAttachRequestedPayload;
};

export type AgentUXClientEventByType<TType extends AgentUXClientEventType> = Extract<
  AgentUXClientEvent,
  { type: TType }
>;

export type AgentUXClientEventBuilderMeta = {
  id: string;
  clientId: string;
  clientSeq: number;
  ts: number;
  target: AgentUXClientEventTarget;
  correlationId: string;
};

export type AgentUXClientEventValidationIssue = {
  path: string;
  message: string;
};

export type AgentUXClientEventValidationResult =
  | {
      ok: true;
      event: AgentUXClientEvent;
    }
  | {
      ok: false;
      errors: AgentUXClientEventValidationIssue[];
    };

type IssueSink = (path: string, message: string) => void;

const knownClientEventTypes = new Set<string>(AGENT_UX_CLIENT_EVENT_TYPES);
const knownTargetKinds = new Set<string>(AGENT_UX_CLIENT_TARGET_KINDS);
const supportedVersions = new Set<string>(AGENT_UX_SUPPORTED_VERSIONS);

export function buildAgentUXClientEvent<TType extends AgentUXClientEventType>(
  type: TType,
  meta: AgentUXClientEventBuilderMeta,
  payload: AgentUXClientPayloadByType[TType],
): AgentUXClientEventByType<TType> {
  return {
    protocol: AGENT_UX_PROTOCOL,
    version: AGENT_UX_VERSION,
    ...meta,
    type,
    payload,
  } as AgentUXClientEventByType<TType>;
}

export const createInputSubmitClientEvent = (
  meta: AgentUXClientEventBuilderMeta,
  payload: InputSubmitPayload,
) => buildAgentUXClientEvent("input.submit", meta, payload);

export const createInputValueChangedClientEvent = (
  meta: AgentUXClientEventBuilderMeta,
  payload: InputValueChangedPayload,
) => buildAgentUXClientEvent("input.value.changed", meta, payload);

export const createToolCallApprovalSubmittedClientEvent = (
  meta: AgentUXClientEventBuilderMeta,
  payload: ToolCallApprovalSubmittedPayload,
) => buildAgentUXClientEvent("tool.call.approval.submitted", meta, payload);

export const createArtifactActionSubmittedClientEvent = (
  meta: AgentUXClientEventBuilderMeta,
  payload: ArtifactActionSubmittedPayload,
) => buildAgentUXClientEvent("artifact.action.submitted", meta, payload);

export const createCapabilityAttachRequestedClientEvent = (
  meta: AgentUXClientEventBuilderMeta,
  payload: CapabilityAttachRequestedPayload = {},
) => buildAgentUXClientEvent("capability.attach.requested", meta, payload);

export const agentUXClientEventBuilders = {
  inputSubmit: createInputSubmitClientEvent,
  inputValueChanged: createInputValueChangedClientEvent,
  toolCallApprovalSubmitted: createToolCallApprovalSubmittedClientEvent,
  artifactActionSubmitted: createArtifactActionSubmittedClientEvent,
  capabilityAttachRequested: createCapabilityAttachRequestedClientEvent,
} as const;

export class AgentUXClientEventParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentUXClientEventParseError";
  }
}

export class AgentUXClientEventValidationError extends Error {
  readonly issues: AgentUXClientEventValidationIssue[];

  constructor(message: string, issues: AgentUXClientEventValidationIssue[]) {
    super(message);
    this.name = "AgentUXClientEventValidationError";
    this.issues = issues;
  }
}

export function parseAgentUXClientEvent(json: string): AgentUXClientEvent {
  let parsed: unknown;

  try {
    parsed = JSON.parse(json);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown JSON parse error";
    throw new AgentUXClientEventParseError(`Invalid Agent UX client event JSON: ${detail}`);
  }

  const result = validateAgentUXClientEvent(parsed);
  if (!result.ok) {
    throw new AgentUXClientEventValidationError("Invalid Agent UX client event.", result.errors);
  }

  return result.event;
}

export function stringifyAgentUXClientEvent(event: AgentUXClientEvent): string {
  const result = validateAgentUXClientEvent(event);
  if (!result.ok) {
    throw new AgentUXClientEventValidationError("Invalid Agent UX client event.", result.errors);
  }

  return JSON.stringify(event);
}

export function validateAgentUXClientEvent(value: unknown): AgentUXClientEventValidationResult {
  const errors: AgentUXClientEventValidationIssue[] = [];
  const issue: IssueSink = (path, message) => errors.push({ path, message });

  if (!isRecord(value)) {
    return {
      ok: false,
      errors: [{ path: "$", message: "Client event must be an object." }],
    };
  }

  validateClientBaseFields(value, issue);

  if (typeof value.type === "string" && knownClientEventTypes.has(value.type)) {
    if (isRecord(value.payload)) {
      validateClientPayload(value.type as AgentUXClientEventType, value.payload, issue);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, event: value as AgentUXClientEvent };
}

function validateClientBaseFields(event: Record<string, unknown>, issue: IssueSink): void {
  if (event.protocol !== AGENT_UX_PROTOCOL) {
    issue("$.protocol", "protocol must be agent-ux.");
  }

  if (typeof event.version !== "string" || !supportedVersions.has(event.version)) {
    issue("$.version", "version must be a supported Agent UX protocol version.");
  }

  requiredNonEmptyString(event, "id", "$", issue);
  requiredNonEmptyString(event, "clientId", "$", issue);

  if (typeof event.clientSeq !== "number" || !Number.isInteger(event.clientSeq) || event.clientSeq < 0) {
    issue("$.clientSeq", "clientSeq must be a non-negative integer.");
  }

  if (typeof event.type !== "string" || !knownClientEventTypes.has(event.type)) {
    issue("$.type", "type must be a known Agent UX client event type.");
  }

  if (!isNumber(event.ts)) {
    issue("$.ts", "ts must be a number.");
  }

  requiredNonEmptyString(event, "correlationId", "$", issue);
  validateTarget(event.target, issue);

  if (!isRecord(event.payload)) {
    issue("$.payload", "payload must be an object.");
  }
}

function validateTarget(value: unknown, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue("$.target", "target must be an object.");
    return;
  }

  if (typeof value.kind !== "string" || !knownTargetKinds.has(value.kind)) {
    issue("$.target.kind", `kind must be one of: ${AGENT_UX_CLIENT_TARGET_KINDS.join(", ")}.`);
  }

  requiredNonEmptyString(value, "id", "$.target", issue);
}

function validateClientPayload(
  type: AgentUXClientEventType,
  payload: Record<string, unknown>,
  issue: IssueSink,
): void {
  optionalPayloadMetadata(payload, issue);

  switch (type) {
    case "input.submit":
      requiredPresent(payload, "value", "$.payload", issue);
      break;
    case "input.value.changed":
      requiredPresent(payload, "value", "$.payload", issue);
      optionalString(payload, "fieldPath", "$.payload", issue);
      break;
    case "tool.call.approval.submitted":
      requiredBoolean(payload, "approved", "$.payload", issue);
      optionalString(payload, "reason", "$.payload", issue);
      break;
    case "artifact.action.submitted":
      requiredNonEmptyString(payload, "actionId", "$.payload", issue);
      break;
    case "capability.attach.requested":
      break;
  }
}

function optionalPayloadMetadata(payload: Record<string, unknown>, issue: IssueSink): void {
  if (!hasOwn(payload, "metadata")) {
    return;
  }

  if (!isRecord(payload.metadata)) {
    issue("$.payload.metadata", "metadata must be an object when present.");
    return;
  }

  optionalString(payload.metadata, "correlationId", "$.payload.metadata", issue);
}

function requiredPresent(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (!hasOwn(record, key) || record[key] === undefined) {
    issue(`${path}.${key}`, `${key} is required.`);
  }
}

function requiredNonEmptyString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (typeof record[key] !== "string" || record[key].length === 0) {
    issue(`${path}.${key}`, `${key} must be a non-empty string.`);
  }
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && typeof record[key] !== "string") {
    issue(`${path}.${key}`, `${key} must be a string when present.`);
  }
}

function requiredBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (typeof record[key] !== "boolean") {
    issue(`${path}.${key}`, `${key} must be a boolean.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}
