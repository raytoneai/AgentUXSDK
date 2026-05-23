import {
  AGENT_UX_EVENT_TYPES,
  AGENT_UX_PROTOCOL,
  AGENT_UX_SUPPORTED_VERSIONS,
  AGENT_UX_VISIBILITIES,
  ASSESSMENT_OUTCOMES,
  ARTIFACT_DELTA_FORMATS,
  ARTIFACT_KINDS,
  BUDGET_CAP_DIMENSIONS,
  CAPABILITY_DETACHED_REASONS,
  CAPABILITY_ITEM_KINDS,
  CAPABILITY_KINDS,
  CAPABILITY_SOURCE_KINDS,
  REASONING_DELTA_KINDS,
  REASONING_PRIVATE_KINDS,
  REASONING_SUMMARY_KINDS,
  REASONING_STATUSES,
  RUN_ERROR_CATEGORIES,
  RUN_AWAITING_INPUT_REASONS,
  STEP_SCOPE_KINDS,
  STATE_PATCH_FORMATS,
  STEP_KINDS,
  TERMINAL_STATUSES,
  TEXT_FORMATS,
  TEXT_ROLES,
  TOOL_CALL_ARGS_FORMATS,
  TOOL_CALL_SAFETY_LEVELS,
  type AgentUXEvent,
  type AgentUXEventType,
} from "./events.js";
import { validateAgentUXJSONSchemaSubset } from "./ui-artifacts.js";

export type AgentUXValidationIssue = {
  path: string;
  message: string;
};

export type AgentUXValidationResult =
  | {
      ok: true;
      event: AgentUXEvent;
    }
  | {
      ok: false;
      errors: AgentUXValidationIssue[];
    };

type IssueSink = (path: string, message: string) => void;

const knownEventTypes = new Set<string>(AGENT_UX_EVENT_TYPES);
const supportedVersions = new Set<string>(AGENT_UX_SUPPORTED_VERSIONS);

export function validateAgentUXEvent(value: unknown): AgentUXValidationResult {
  const errors: AgentUXValidationIssue[] = [];
  const issue: IssueSink = (path, message) => errors.push({ path, message });

  if (!isRecord(value)) {
    return {
      ok: false,
      errors: [{ path: "$", message: "Event must be an object." }],
    };
  }

  validateBaseFields(value, issue);

  if (typeof value.type === "string" && knownEventTypes.has(value.type)) {
    if (isRecord(value.payload)) {
      validatePayload(value.type as AgentUXEventType, value.payload, issue);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, event: value as AgentUXEvent };
}

function validateBaseFields(event: Record<string, unknown>, issue: IssueSink): void {
  if (event.protocol !== AGENT_UX_PROTOCOL) {
    issue("$.protocol", "protocol must be agent-ux.");
  }

  if (typeof event.version !== "string" || !supportedVersions.has(event.version)) {
    issue("$.version", "version must be a supported Agent UX protocol version.");
  }

  requiredNonEmptyString(event, "id", "$", issue);
  requiredNonEmptyString(event, "runId", "$", issue);

  if (typeof event.seq !== "number" || !Number.isInteger(event.seq) || event.seq < 0) {
    issue("$.seq", "seq must be a non-negative integer.");
  }

  if (typeof event.type !== "string" || !knownEventTypes.has(event.type)) {
    issue("$.type", "type must be a known Agent UX event type.");
  }

  if (!isNumber(event.ts)) {
    issue("$.ts", "ts must be a number.");
  }

  optionalString(event, "threadId", "$", issue);
  optionalString(event, "messageId", "$", issue);
  optionalString(event, "parentId", "$", issue);
  optionalEnum(event, "visibility", AGENT_UX_VISIBILITIES, "$", issue);

  if (!isRecord(event.payload)) {
    issue("$.payload", "payload must be an object.");
  }
}

function validatePayload(
  type: AgentUXEventType,
  payload: Record<string, unknown>,
  issue: IssueSink,
): void {
  optionalPayloadMetadata(payload, issue);

  switch (type) {
    case "run.started":
      // input is intentionally schema-free; adapters may pass any JSON-shaped prompt context.
      optionalString(payload, "title", "$.payload", issue);
      break;
    case "run.finished":
      optionalUsage(payload, issue);
      optionalAssessment(payload, "$.payload", issue);
      break;
    case "run.error":
      requiredNonEmptyString(payload, "code", "$.payload", issue);
      requiredEnum(payload, "category", RUN_ERROR_CATEGORIES, "$.payload", issue);
      requiredBoolean(payload, "retryable", "$.payload", issue);
      requiredString(payload, "userMessage", "$.payload", issue);
      optionalString(payload, "developerMessage", "$.payload", issue);
      // raw is intentionally schema-free for diagnostics and must not be rendered directly.
      break;
    case "run.awaiting_input":
      requiredEnum(payload, "reason", RUN_AWAITING_INPUT_REASONS, "$.payload", issue);
      optionalString(payload, "message", "$.payload", issue);
      optionalAssessment(payload, "$.payload", issue);
      optionalResume(payload, issue);
      budgetCapMetadata(payload, issue);
      break;
    case "step.started":
      requiredNonEmptyString(payload, "stepId", "$.payload", issue);
      requiredString(payload, "label", "$.payload", issue);
      optionalEnum(payload, "kind", STEP_KINDS, "$.payload", issue);
      optionalStepScope(payload, issue);
      break;
    case "step.finished":
      requiredNonEmptyString(payload, "stepId", "$.payload", issue);
      requiredEnum(payload, "status", TERMINAL_STATUSES, "$.payload", issue);
      optionalString(payload, "summary", "$.payload", issue);
      optionalAssessment(payload, "$.payload", issue);
      break;
    case "text.started":
      requiredNonEmptyString(payload, "textId", "$.payload", issue);
      requiredEnum(payload, "role", TEXT_ROLES, "$.payload", issue);
      optionalEnum(payload, "format", TEXT_FORMATS, "$.payload", issue);
      break;
    case "text.delta":
      requiredNonEmptyString(payload, "textId", "$.payload", issue);
      requiredString(payload, "delta", "$.payload", issue);
      break;
    case "text.finished":
      requiredNonEmptyString(payload, "textId", "$.payload", issue);
      optionalString(payload, "finalText", "$.payload", issue);
      break;
    case "reasoning.status":
      requiredNonEmptyString(payload, "reasoningId", "$.payload", issue);
      requiredEnum(payload, "status", REASONING_STATUSES, "$.payload", issue);
      optionalString(payload, "label", "$.payload", issue);
      break;
    case "reasoning.summary":
      requiredNonEmptyString(payload, "reasoningId", "$.payload", issue);
      requiredString(payload, "summary", "$.payload", issue);
      optionalEnum(payload, "kind", REASONING_SUMMARY_KINDS, "$.payload", issue);
      optionalEnum(payload, "format", TEXT_FORMATS, "$.payload", issue);
      break;
    case "reasoning.delta":
      requiredNonEmptyString(payload, "reasoningId", "$.payload", issue);
      requiredString(payload, "delta", "$.payload", issue);
      requiredEnum(payload, "kind", REASONING_DELTA_KINDS, "$.payload", issue);
      optionalBoolean(payload, "providerRaw", "$.payload", issue);
      optionalEnum(payload, "format", TEXT_FORMATS, "$.payload", issue);
      break;
    case "reasoning.private":
      requiredNonEmptyString(payload, "reasoningId", "$.payload", issue);
      requiredEnum(payload, "kind", REASONING_PRIVATE_KINDS, "$.payload", issue);
      requiredString(payload, "value", "$.payload", issue);
      optionalString(payload, "provider", "$.payload", issue);
      break;
    case "reasoning.finished":
      requiredNonEmptyString(payload, "reasoningId", "$.payload", issue);
      optionalBoolean(payload, "collapsedByDefault", "$.payload", issue);
      break;
    case "tool.call.started":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredNonEmptyString(payload, "name", "$.payload", issue);
      optionalString(payload, "title", "$.payload", issue);
      optionalString(payload, "description", "$.payload", issue);
      optionalEnum(payload, "safety", TOOL_CALL_SAFETY_LEVELS, "$.payload", issue);
      optionalNonEmptyString(payload, "capabilityId", "$.payload", issue);
      break;
    case "tool.call.args.delta":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredString(payload, "delta", "$.payload", issue);
      requiredEnum(payload, "format", TOOL_CALL_ARGS_FORMATS, "$.payload", issue);
      break;
    case "tool.call.awaiting_approval":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredString(payload, "prompt", "$.payload", issue);
      // argsPreview is intentionally schema-free because tools own their argument shape.
      break;
    case "tool.call.running":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      // args is intentionally schema-free because tools own their argument shape.
      break;
    case "tool.call.progress":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredString(payload, "label", "$.payload", issue);
      optionalNumber(payload, "current", "$.payload", issue);
      optionalNumber(payload, "total", "$.payload", issue);
      break;
    case "tool.call.result":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredPresent(payload, "result", "$.payload", issue);
      optionalString(payload, "resultPreview", "$.payload", issue);
      break;
    case "tool.call.error":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredNonEmptyString(payload, "code", "$.payload", issue);
      requiredBoolean(payload, "retryable", "$.payload", issue);
      requiredString(payload, "userMessage", "$.payload", issue);
      optionalString(payload, "developerMessage", "$.payload", issue);
      // raw is intentionally schema-free for diagnostics and must not be rendered directly.
      break;
    case "tool.call.finished":
      requiredNonEmptyString(payload, "toolCallId", "$.payload", issue);
      requiredEnum(payload, "status", TERMINAL_STATUSES, "$.payload", issue);
      break;
    case "state.snapshot":
      requiredPresent(payload, "state", "$.payload", issue);
      break;
    case "state.patch":
      requiredPresent(payload, "patch", "$.payload", issue);
      requiredEnum(payload, "format", STATE_PATCH_FORMATS, "$.payload", issue);
      break;
    case "artifact.created":
      requiredNonEmptyString(payload, "artifactId", "$.payload", issue);
      requiredEnum(payload, "kind", ARTIFACT_KINDS, "$.payload", issue);
      optionalString(payload, "title", "$.payload", issue);
      optionalString(payload, "mimeType", "$.payload", issue);
      break;
    case "artifact.delta":
      requiredNonEmptyString(payload, "artifactId", "$.payload", issue);
      requiredPresent(payload, "delta", "$.payload", issue);
      optionalEnum(payload, "format", ARTIFACT_DELTA_FORMATS, "$.payload", issue);
      break;
    case "artifact.finished":
      requiredNonEmptyString(payload, "artifactId", "$.payload", issue);
      requiredEnum(payload, "status", TERMINAL_STATUSES, "$.payload", issue);
      optionalString(payload, "uri", "$.payload", issue);
      break;
    case "capability.attached":
      validateCapabilityDescriptorPayload(payload, false, issue);
      break;
    case "capability.detached":
      requiredNonEmptyString(payload, "capabilityId", "$.payload", issue);
      requiredEnum(payload, "reason", CAPABILITY_DETACHED_REASONS, "$.payload", issue);
      optionalString(payload, "message", "$.payload", issue);
      break;
    case "capability.suggested":
      validateCapabilityDescriptorPayload(payload, true, issue);
      break;
    case "heartbeat":
      requiredNumber(payload, "serverTime", "$.payload", issue);
      optionalHeartbeatContext(payload, issue);
      break;
  }
}

function optionalAssessment(
  payload: Record<string, unknown>,
  path: string,
  issue: IssueSink,
): void {
  if (!hasOwn(payload, "assessment")) {
    return;
  }

  validateAssessment(payload.assessment, `${path}.assessment`, issue);
}

function validateAssessment(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "assessment must be an object when present.");
    return;
  }

  requiredEnum(value, "outcome", ASSESSMENT_OUTCOMES, path, issue);
  requiredString(value, "summary", path, issue);
  optionalString(value, "detail", path, issue);

  if (!hasOwn(value, "checks")) {
    return;
  }

  if (!Array.isArray(value.checks)) {
    issue(`${path}.checks`, "checks must be an array when present.");
    return;
  }

  value.checks.forEach((check, index) => {
    validateAssessmentCheck(check, `${path}.checks[${index}]`, issue);
  });
}

function validateAssessmentCheck(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "check must be an object.");
    return;
  }

  requiredNonEmptyString(value, "key", path, issue);
  requiredString(value, "label", path, issue);
  requiredBoolean(value, "passed", path, issue);
  requiredBoolean(value, "required", path, issue);
  optionalString(value, "detail", path, issue);
}

function optionalResume(payload: Record<string, unknown>, issue: IssueSink): void {
  if (!hasOwn(payload, "resume")) {
    return;
  }

  if (!isRecord(payload.resume)) {
    issue("$.payload.resume", "resume must be an object when present.");
    return;
  }

  requiredBoolean(payload.resume, "allowed", "$.payload.resume", issue);
  optionalString(payload.resume, "prompt", "$.payload.resume", issue);
}

function optionalStepScope(payload: Record<string, unknown>, issue: IssueSink): void {
  if (!hasOwn(payload, "scope")) {
    return;
  }

  if (!isRecord(payload.scope)) {
    issue("$.payload.scope", "scope must be an object when present.");
    return;
  }

  requiredEnum(payload.scope, "kind", STEP_SCOPE_KINDS, "$.payload.scope", issue);
  optionalNumber(payload.scope, "index", "$.payload.scope", issue);
  optionalNonEmptyString(payload.scope, "parentStepId", "$.payload.scope", issue);
}

function optionalHeartbeatContext(payload: Record<string, unknown>, issue: IssueSink): void {
  if (!hasOwn(payload, "context")) {
    return;
  }

  if (!isRecord(payload.context)) {
    issue("$.payload.context", "context must be an object when present.");
    return;
  }

  optionalNumber(payload.context, "tokenEstimate", "$.payload.context", issue);
  optionalNumber(payload.context, "contextWindow", "$.payload.context", issue);
  optionalNumber(payload.context, "lastCompactedAt", "$.payload.context", issue);
  optionalNumber(payload.context, "lastCompactionRemovedTurns", "$.payload.context", issue);
}

function validateCapabilityDescriptorPayload(
  payload: Record<string, unknown>,
  allowReason: boolean,
  issue: IssueSink,
): void {
  requiredNonEmptyString(payload, "capabilityId", "$.payload", issue);
  requiredEnum(payload, "kind", CAPABILITY_KINDS, "$.payload", issue);
  validateCapabilitySource(payload.source, "$.payload.source", issue);
  requiredNonEmptyString(payload, "title", "$.payload", issue);
  optionalString(payload, "description", "$.payload", issue);

  if (allowReason) {
    optionalString(payload, "reason", "$.payload", issue);
  }

  if (hasOwn(payload, "items")) {
    if (!Array.isArray(payload.items)) {
      issue("$.payload.items", "items must be an array when present.");
    } else {
      payload.items.forEach((item, index) =>
        validateCapabilityItem(item, `$.payload.items[${index}]`, issue),
      );
    }
  }
}

function validateCapabilitySource(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "source must be an object.");
    return;
  }

  requiredEnum(value, "kind", CAPABILITY_SOURCE_KINDS, path, issue);
  optionalNonEmptyString(value, "vendor", path, issue);
  optionalNonEmptyString(value, "name", path, issue);
}

function validateCapabilityItem(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "item must be an object.");
    return;
  }

  requiredEnum(value, "kind", CAPABILITY_ITEM_KINDS, path, issue);
  optionalNonEmptyString(value, "name", path, issue);
  optionalString(value, "title", path, issue);
  optionalString(value, "description", path, issue);
  optionalPayloadMetadataAtPath(value, path, issue);

  if (hasOwn(value, "schema")) {
    const result = validateAgentUXJSONSchemaSubset(value.schema);
    if (!result.ok) {
      result.errors.forEach((error) => {
        const schemaPath = error.path === "$" ? `${path}.schema` : `${path}.schema${error.path.slice(1)}`;
        issue(schemaPath, error.message);
      });
    }
  }
}

function optionalPayloadMetadata(payload: Record<string, unknown>, issue: IssueSink): void {
  optionalPayloadMetadataAtPath(payload, "$.payload", issue);
}

function budgetCapMetadata(payload: Record<string, unknown>, issue: IssueSink): void {
  if (payload.reason !== "budget_cap_reached") {
    return;
  }

  if (!isRecord(payload.metadata)) {
    issue(
      "$.payload.metadata",
      "metadata must be an object with budget, observed, and dimension when reason is budget_cap_reached.",
    );
    return;
  }

  requiredNumber(payload.metadata, "budget", "$.payload.metadata", issue);
  requiredNumber(payload.metadata, "observed", "$.payload.metadata", issue);
  requiredEnum(payload.metadata, "dimension", BUDGET_CAP_DIMENSIONS, "$.payload.metadata", issue);
}

function optionalPayloadMetadataAtPath(
  payload: Record<string, unknown>,
  path: string,
  issue: IssueSink,
): void {
  if (!hasOwn(payload, "metadata")) {
    return;
  }

  if (!isRecord(payload.metadata)) {
    issue(`${path}.metadata`, "metadata must be an object when present.");
    return;
  }

  optionalString(payload.metadata, "correlationId", `${path}.metadata`, issue);
}

function optionalUsage(payload: Record<string, unknown>, issue: IssueSink): void {
  if (!hasOwn(payload, "usage")) {
    return;
  }

  if (!isRecord(payload.usage)) {
    issue("$.payload.usage", "usage must be an object.");
    return;
  }

  optionalNumber(payload.usage, "inputTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "outputTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "reasoningTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "cacheCreationInputTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "cacheReadInputTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "cachedInputTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "totalTokens", "$.payload.usage", issue);
  optionalNumber(payload.usage, "cost", "$.payload.usage", issue);
  optionalString(payload.usage, "currency", "$.payload.usage", issue);
  optionalNumber(payload.usage, "webSearchRequests", "$.payload.usage", issue);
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

function requiredString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (typeof record[key] !== "string") {
    issue(`${path}.${key}`, `${key} must be a string.`);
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

function optionalNonEmptyString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && (typeof record[key] !== "string" || record[key].length === 0)) {
    issue(`${path}.${key}`, `${key} must be a non-empty string when present.`);
  }
}

function requiredNumber(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (!isNumber(record[key])) {
    issue(`${path}.${key}`, `${key} must be a number.`);
  }
}

function optionalNumber(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && !isNumber(record[key])) {
    issue(`${path}.${key}`, `${key} must be a number when present.`);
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

function optionalBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && typeof record[key] !== "boolean") {
    issue(`${path}.${key}`, `${key} must be a boolean when present.`);
  }
}

function requiredEnum(
  record: Record<string, unknown>,
  key: string,
  values: readonly string[],
  path: string,
  issue: IssueSink,
): void {
  if (typeof record[key] !== "string" || !values.includes(record[key])) {
    issue(`${path}.${key}`, `${key} must be one of: ${values.join(", ")}.`);
  }
}

function optionalEnum(
  record: Record<string, unknown>,
  key: string,
  values: readonly string[],
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && (typeof record[key] !== "string" || !values.includes(record[key]))) {
    issue(`${path}.${key}`, `${key} must be one of: ${values.join(", ")} when present.`);
  }
}

function optionalRecord(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && !isRecord(record[key])) {
    issue(`${path}.${key}`, `${key} must be an object when present.`);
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
