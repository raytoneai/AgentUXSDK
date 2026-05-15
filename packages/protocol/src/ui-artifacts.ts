import type { AgentUXPayloadMetadata } from "./events.js";

export const AGENT_UX_UI_ARTIFACT_KINDS = ["markdown", "card", "form"] as const;
export const AGENT_UX_UI_ACTION_INTENTS = ["primary", "secondary", "destructive"] as const;
export const AGENT_UX_UI_FORM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "boolean",
  "select",
] as const;
export const AGENT_UX_JSON_SCHEMA_SUBSET_TYPES = [
  "string",
  "number",
  "integer",
  "boolean",
  "object",
  "array",
  "null",
] as const;

export type AgentUXUIArtifactKind = typeof AGENT_UX_UI_ARTIFACT_KINDS[number];
export type AgentUXUIActionIntent = typeof AGENT_UX_UI_ACTION_INTENTS[number];
export type AgentUXUIFormFieldType = typeof AGENT_UX_UI_FORM_FIELD_TYPES[number];
export type AgentUXJSONSchemaSubsetType = typeof AGENT_UX_JSON_SCHEMA_SUBSET_TYPES[number];

export type AgentUXJSONSchemaSubset = {
  type: AgentUXJSONSchemaSubsetType;
  title?: string;
  description?: string;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  properties?: Record<string, AgentUXJSONSchemaSubset>;
  required?: string[];
  items?: AgentUXJSONSchemaSubset;
  additionalProperties?: boolean;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
};

export type AgentUXUIAction = {
  actionId: string;
  label: string;
  intent?: AgentUXUIActionIntent;
  payloadSchema?: AgentUXJSONSchemaSubset;
  metadata?: AgentUXPayloadMetadata;
};

export type AgentUXUIArtifactBase<TKind extends AgentUXUIArtifactKind> = {
  schemaVersion: "0.1";
  kind: TKind;
  metadata?: AgentUXPayloadMetadata;
};

export type AgentUXMarkdownUIArtifact = AgentUXUIArtifactBase<"markdown"> & {
  markdown: string;
  actions?: AgentUXUIAction[];
};

export type AgentUXCardField = {
  label: string;
  value: unknown;
};

export type AgentUXCardUIArtifact = AgentUXUIArtifactBase<"card"> & {
  title: string;
  body?: string;
  fields?: AgentUXCardField[];
  actions?: AgentUXUIAction[];
};

export type AgentUXUIFormOption = {
  label: string;
  value: string | number | boolean;
};

export type AgentUXUIFormField = {
  name: string;
  label: string;
  type: AgentUXUIFormFieldType;
  required?: boolean;
  defaultValue?: unknown;
  options?: AgentUXUIFormOption[];
  valueSchema?: AgentUXJSONSchemaSubset;
  metadata?: AgentUXPayloadMetadata;
};

export type AgentUXFormUIArtifact = AgentUXUIArtifactBase<"form"> & {
  title?: string;
  description?: string;
  fields: AgentUXUIFormField[];
  submitAction: AgentUXUIAction;
};

export type AgentUXUIArtifact =
  | AgentUXMarkdownUIArtifact
  | AgentUXCardUIArtifact
  | AgentUXFormUIArtifact;

export type AgentUXUIArtifactValidationIssue = {
  path: string;
  message: string;
};

export type AgentUXJSONSchemaSubsetValidationIssue = {
  path: string;
  message: string;
};

export type AgentUXUIArtifactValidationResult =
  | {
      ok: true;
      artifact: AgentUXUIArtifact;
    }
  | {
      ok: false;
      errors: AgentUXUIArtifactValidationIssue[];
    };

export type AgentUXJSONSchemaSubsetValidationResult =
  | {
      ok: true;
      schema: AgentUXJSONSchemaSubset;
    }
  | {
      ok: false;
      errors: AgentUXJSONSchemaSubsetValidationIssue[];
    };

type IssueSink = (path: string, message: string) => void;

const knownUIArtifactKinds = new Set<string>(AGENT_UX_UI_ARTIFACT_KINDS);
const knownActionIntents = new Set<string>(AGENT_UX_UI_ACTION_INTENTS);
const knownFormFieldTypes = new Set<string>(AGENT_UX_UI_FORM_FIELD_TYPES);
const knownSchemaTypes = new Set<string>(AGENT_UX_JSON_SCHEMA_SUBSET_TYPES);
const knownSchemaKeys = new Set<string>([
  "type",
  "title",
  "description",
  "enum",
  "const",
  "default",
  "properties",
  "required",
  "items",
  "additionalProperties",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
]);

export function validateAgentUXJSONSchemaSubset(
  value: unknown,
): AgentUXJSONSchemaSubsetValidationResult {
  const errors: AgentUXJSONSchemaSubsetValidationIssue[] = [];
  const issue: IssueSink = (path, message) => errors.push({ path, message });

  validateJSONSchemaSubset(value, "$", issue);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, schema: value as AgentUXJSONSchemaSubset };
}

export function validateAgentUXUIArtifact(value: unknown): AgentUXUIArtifactValidationResult {
  const errors: AgentUXUIArtifactValidationIssue[] = [];
  const issue: IssueSink = (path, message) => errors.push({ path, message });

  if (!isRecord(value)) {
    return {
      ok: false,
      errors: [{ path: "$", message: "UI artifact must be an object." }],
    };
  }

  if (value.schemaVersion !== "0.1") {
    issue("$.schemaVersion", "schemaVersion must be 0.1.");
  }

  if (typeof value.kind !== "string" || !knownUIArtifactKinds.has(value.kind)) {
    issue("$.kind", `kind must be one of: ${AGENT_UX_UI_ARTIFACT_KINDS.join(", ")}.`);
  }

  optionalPayloadMetadata(value, "$", issue);

  switch (value.kind) {
    case "markdown":
      validateMarkdownArtifact(value, issue);
      break;
    case "card":
      validateCardArtifact(value, issue);
      break;
    case "form":
      validateFormArtifact(value, issue);
      break;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, artifact: value as AgentUXUIArtifact };
}

function validateMarkdownArtifact(value: Record<string, unknown>, issue: IssueSink): void {
  requiredString(value, "markdown", "$", issue);
  optionalActions(value, "$", issue);
}

function validateCardArtifact(value: Record<string, unknown>, issue: IssueSink): void {
  requiredNonEmptyString(value, "title", "$", issue);
  optionalString(value, "body", "$", issue);
  optionalActions(value, "$", issue);

  if (!hasOwn(value, "fields")) {
    return;
  }

  if (!Array.isArray(value.fields)) {
    issue("$.fields", "fields must be an array when present.");
    return;
  }

  value.fields.forEach((field, index) => validateCardField(field, `$.fields[${index}]`, issue));
}

function validateCardField(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "field must be an object.");
    return;
  }

  requiredNonEmptyString(value, "label", path, issue);
  requiredPresent(value, "value", path, issue);
}

function validateFormArtifact(value: Record<string, unknown>, issue: IssueSink): void {
  optionalString(value, "title", "$", issue);
  optionalString(value, "description", "$", issue);

  if (!Array.isArray(value.fields)) {
    issue("$.fields", "fields must be an array.");
  } else {
    value.fields.forEach((field, index) => validateFormField(field, `$.fields[${index}]`, issue));
  }

  if (!isRecord(value.submitAction)) {
    issue("$.submitAction", "submitAction must be an object.");
  } else {
    validateAction(value.submitAction, "$.submitAction", issue);
  }
}

function validateFormField(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "field must be an object.");
    return;
  }

  requiredNonEmptyString(value, "name", path, issue);
  requiredNonEmptyString(value, "label", path, issue);

  if (typeof value.type !== "string" || !knownFormFieldTypes.has(value.type)) {
    issue(`${path}.type`, `type must be one of: ${AGENT_UX_UI_FORM_FIELD_TYPES.join(", ")}.`);
  }

  optionalBoolean(value, "required", path, issue);
  optionalPayloadMetadata(value, path, issue);

  if (hasOwn(value, "valueSchema")) {
    validateJSONSchemaSubset(value.valueSchema, `${path}.valueSchema`, issue);
  }

  if (hasOwn(value, "options")) {
    validateFormOptions(value.options, `${path}.options`, issue);
  }
}

function validateFormOptions(value: unknown, path: string, issue: IssueSink): void {
  if (!Array.isArray(value)) {
    issue(path, "options must be an array when present.");
    return;
  }

  value.forEach((option, index) => {
    const optionPath = `${path}[${index}]`;
    if (!isRecord(option)) {
      issue(optionPath, "option must be an object.");
      return;
    }

    requiredNonEmptyString(option, "label", optionPath, issue);
    const optionValue = option.value;
    if (
      typeof optionValue !== "string" &&
      typeof optionValue !== "number" &&
      typeof optionValue !== "boolean"
    ) {
      issue(`${optionPath}.value`, "value must be a string, number, or boolean.");
    }
  });
}

function optionalActions(record: Record<string, unknown>, path: string, issue: IssueSink): void {
  if (!hasOwn(record, "actions")) {
    return;
  }

  if (!Array.isArray(record.actions)) {
    issue(`${path}.actions`, "actions must be an array when present.");
    return;
  }

  record.actions.forEach((action, index) =>
    validateAction(action, `${path}.actions[${index}]`, issue),
  );
}

function validateAction(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "action must be an object.");
    return;
  }

  requiredNonEmptyString(value, "actionId", path, issue);
  requiredNonEmptyString(value, "label", path, issue);
  optionalEnum(value, "intent", knownActionIntents, AGENT_UX_UI_ACTION_INTENTS, path, issue);
  optionalPayloadMetadata(value, path, issue);

  if (hasOwn(value, "payloadSchema")) {
    validateJSONSchemaSubset(value.payloadSchema, `${path}.payloadSchema`, issue);
  }
}

function validateJSONSchemaSubset(value: unknown, path: string, issue: IssueSink): void {
  if (!isRecord(value)) {
    issue(path, "schema must be an object.");
    return;
  }

  Object.keys(value).forEach((key) => {
    if (!knownSchemaKeys.has(key)) {
      issue(`${path}.${key}`, `${key} is not part of AgentUXJSONSchemaSubset.`);
    }
  });

  if (typeof value.type !== "string" || !knownSchemaTypes.has(value.type)) {
    issue(`${path}.type`, `type must be one of: ${AGENT_UX_JSON_SCHEMA_SUBSET_TYPES.join(", ")}.`);
  }

  optionalString(value, "title", path, issue);
  optionalString(value, "description", path, issue);
  optionalNumber(value, "minLength", path, issue);
  optionalNumber(value, "maxLength", path, issue);
  optionalNumber(value, "minimum", path, issue);
  optionalNumber(value, "maximum", path, issue);
  optionalBoolean(value, "additionalProperties", path, issue);

  if (hasOwn(value, "required")) {
    if (!Array.isArray(value.required) || value.required.some((item) => typeof item !== "string")) {
      issue(`${path}.required`, "required must be an array of strings when present.");
    }
  }

  if (hasOwn(value, "enum") && !Array.isArray(value.enum)) {
    issue(`${path}.enum`, "enum must be an array when present.");
  }

  if (hasOwn(value, "properties")) {
    if (!isRecord(value.properties)) {
      issue(`${path}.properties`, "properties must be an object when present.");
    } else {
      Object.entries(value.properties).forEach(([key, child]) =>
        validateJSONSchemaSubset(child, `${path}.properties.${key}`, issue),
      );
    }
  }

  if (hasOwn(value, "items")) {
    validateJSONSchemaSubset(value.items, `${path}.items`, issue);
  }
}

function optionalPayloadMetadata(
  record: Record<string, unknown>,
  path: string,
  issue: IssueSink,
): void {
  if (!hasOwn(record, "metadata")) {
    return;
  }

  if (!isRecord(record.metadata)) {
    issue(`${path}.metadata`, "metadata must be an object when present.");
    return;
  }

  optionalString(record.metadata, "correlationId", `${path}.metadata`, issue);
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

function optionalEnum(
  record: Record<string, unknown>,
  key: string,
  valueSet: ReadonlySet<string>,
  values: readonly string[],
  path: string,
  issue: IssueSink,
): void {
  if (hasOwn(record, key) && (typeof record[key] !== "string" || !valueSet.has(record[key]))) {
    issue(`${path}.${key}`, `${key} must be one of: ${values.join(", ")} when present.`);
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
