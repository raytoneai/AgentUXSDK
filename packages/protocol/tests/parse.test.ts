import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  AgentUXParseError,
  AgentUXValidationError,
  type AgentUXEvent,
  agentUXEventBuilders,
  parseAgentUXEvent,
  stringifyAgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "../src/index";

const basicTextFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/basic-text.events.jsonl", import.meta.url),
);

const meta: AgentUXEventBuilderMeta = {
  id: "evt_parse",
  runId: "run_parse",
  seq: 1,
  ts: 1760000000000,
  threadId: "thread_1",
  messageId: "msg_1",
  parentId: "parent_1",
  visibility: "developer",
};

describe("Agent UX JSON helpers", () => {
  it("stringifies and parses without losing fields", () => {
    const event = agentUXEventBuilders.toolCallResult(meta, {
      toolCallId: "tool_1",
      result: { ok: true, rows: [1, 2, 3] },
      resultPreview: "3 rows",
    });

    expect(parseAgentUXEvent(stringifyAgentUXEvent(event))).toEqual(event);
  });

  it("throws parse errors for invalid JSON", () => {
    expect(() => parseAgentUXEvent("{")).toThrow(AgentUXParseError);
  });

  it("throws when parsed JSON is not a valid Agent UX event", () => {
    expect(() =>
      parseAgentUXEvent(
        JSON.stringify({
          protocol: "agent-ux",
          version: "0.1",
          id: "evt_bad",
          runId: "",
          seq: 1,
          type: "heartbeat",
          ts: 1760000000000,
          payload: { serverTime: 1760000000000 },
        }),
      ),
    ).toThrow(AgentUXValidationError);
  });

  it("throws validation errors when stringifying invalid events", () => {
    const invalidEvent = {
      ...agentUXEventBuilders.heartbeat(meta, {
        serverTime: 1760000000000,
      }),
      runId: "",
    } as AgentUXEvent;

    expect(() => stringifyAgentUXEvent(invalidEvent)).toThrow(AgentUXValidationError);
  });

  it("parses every line from the basic text fixture", () => {
    const parsedEvents = readFileSync(basicTextFixturePath, "utf8")
      .trim()
      .split("\n")
      .map((line) => parseAgentUXEvent(line));

    expect(parsedEvents.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
