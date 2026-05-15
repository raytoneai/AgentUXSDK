import type { AgentUXEvent } from "./events.js";
import { validateAgentUXEvent, type AgentUXValidationIssue } from "./validate.js";

export class AgentUXParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentUXParseError";
  }
}

export class AgentUXValidationError extends Error {
  readonly issues: AgentUXValidationIssue[];

  constructor(message: string, issues: AgentUXValidationIssue[]) {
    super(message);
    this.name = "AgentUXValidationError";
    this.issues = issues;
  }
}

export function parseAgentUXEvent(json: string): AgentUXEvent {
  let parsed: unknown;

  try {
    parsed = JSON.parse(json);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown JSON parse error";
    throw new AgentUXParseError(`Invalid Agent UX event JSON: ${detail}`);
  }

  const result = validateAgentUXEvent(parsed);
  if (!result.ok) {
    throw new AgentUXValidationError("Invalid Agent UX event.", result.errors);
  }

  return result.event;
}

export function stringifyAgentUXEvent(event: AgentUXEvent): string {
  const result = validateAgentUXEvent(event);
  if (!result.ok) {
    throw new AgentUXValidationError("Invalid Agent UX event.", result.errors);
  }

  return JSON.stringify(event);
}
