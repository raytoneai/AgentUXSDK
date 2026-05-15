import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  agentUXClientEventBuilders,
  agentUXEventBuilders,
  validateAgentUXClientEvent,
  validateAgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "../src/index";

const basicTextFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/basic-text.events.jsonl", import.meta.url),
);
const capabilityFilesystemFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/capability-filesystem.events.jsonl", import.meta.url),
);
const capabilityGithubFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/capability-github.events.jsonl", import.meta.url),
);

const meta: AgentUXEventBuilderMeta = {
  id: "evt_1",
  runId: "run_validation",
  seq: 1,
  ts: 1760000000000,
};

const validEvent = () =>
  agentUXEventBuilders.textDelta(meta, {
    textId: "txt_1",
    delta: "Hello",
  });

describe("validateAgentUXEvent", () => {
  it("accepts a valid event", () => {
    expect(validateAgentUXEvent(validEvent()).ok).toBe(true);
  });

  it("rejects a missing runId", () => {
    const event = validEvent();
    const { runId: _runId, ...withoutRunId } = event;

    expect(validateAgentUXEvent(withoutRunId).ok).toBe(false);
  });

  it("rejects a missing seq", () => {
    const event = validEvent();
    const { seq: _seq, ...withoutSeq } = event;

    expect(validateAgentUXEvent(withoutSeq).ok).toBe(false);
  });

  it("rejects an unknown event type", () => {
    expect(
      validateAgentUXEvent({
        ...validEvent(),
        type: "provider.raw.delta",
      }),
    ).toMatchObject({ ok: false });
  });

  it("keeps downstream and upstream validators from accepting the other plane", () => {
    const clientEvent = agentUXClientEventBuilders.inputSubmit({
      id: "client_evt_1",
      clientId: "client_validation",
      clientSeq: 1,
      ts: 1760000000100,
      target: { kind: "run", id: "run_validation" },
      correlationId: "corr_validation",
    }, {
      value: "hello",
    });

    expect(validateAgentUXEvent(clientEvent)).toMatchObject({ ok: false });
    expect(validateAgentUXClientEvent(validEvent())).toMatchObject({ ok: false });
  });

  it("accepts extra fields on known events for forward compatibility", () => {
    expect(
      validateAgentUXEvent({
        ...validEvent(),
        providerTraceId: "trace_1",
        payload: {
          ...validEvent().payload,
          optionalFutureField: { ok: true },
        },
      }).ok,
    ).toBe(true);
  });

  it("rejects payload type errors", () => {
    expect(
      validateAgentUXEvent({
        ...validEvent(),
        payload: { textId: "txt_1", delta: 42 },
      }),
    ).toMatchObject({ ok: false });
  });

  it("accepts a tool call capabilityId string", () => {
    const event = agentUXEventBuilders.toolCallStarted(meta, {
      toolCallId: "tool_1",
      name: "read_text_file",
      capabilityId: "cap_mcp_filesystem",
    });

    expect(validateAgentUXEvent(event)).toEqual({ ok: true, event });
  });

  it("rejects an ambiguous tool call capabilityId array", () => {
    const event = agentUXEventBuilders.toolCallStarted(meta, {
      toolCallId: "tool_1",
      name: "search",
      capabilityId: "cap_mcp_github",
    });
    const invalid = {
      ...event,
      payload: {
        ...event.payload,
        capabilityId: ["cap_mcp_github", "cap_skill_search"],
      },
    };

    expect(validateAgentUXEvent(invalid)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([
        {
          path: "$.payload.capabilityId",
          message: "capabilityId must be a non-empty string when present.",
        },
      ]),
    });
  });

  it("rejects capability item schemas outside the AgentUXJSONSchemaSubset", () => {
    const event = agentUXEventBuilders.capabilityAttached(meta, {
      capabilityId: "cap_mcp_github",
      kind: "bundle",
      source: { kind: "mcp", vendor: "mcp", name: "github" },
      title: "GitHub",
      items: [
        {
          kind: "tool",
          name: "create_pull_request_review",
          schema: {
            type: "object",
            properties: {
              comments: { type: "array" },
            },
          },
        },
      ],
    });
    const invalid = {
      ...event,
      payload: {
        ...event.payload,
        items: [
          {
            kind: "tool",
            name: "create_pull_request_review",
            schema: {
              type: "object",
              oneOf: [{ type: "string" }],
            },
          },
        ],
      },
    };

    expect(validateAgentUXEvent(invalid)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([
        {
          path: "$.payload.items[0].schema.oneOf",
          message: "oneOf is not part of AgentUXJSONSchemaSubset.",
        },
      ]),
    });
  });

  it("rejects a negative seq", () => {
    expect(validateAgentUXEvent({ ...validEvent(), seq: -1 })).toMatchObject({ ok: false });
  });

  it("validates every event in the basic text fixture", () => {
    const fixtureEvents = readFileSync(basicTextFixturePath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as unknown);

    expect(fixtureEvents).toHaveLength(6);
    expect(fixtureEvents.map((event) => validateAgentUXEvent(event).ok)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it("validates filesystem and GitHub capability fixtures", () => {
    const fixtureEvents = [capabilityFilesystemFixturePath, capabilityGithubFixturePath].flatMap(
      (fixturePath) =>
        readFileSync(fixturePath, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as unknown),
    );

    expect(fixtureEvents).toHaveLength(2);
    expect(fixtureEvents.map((event) => validateAgentUXEvent(event).ok)).toEqual([true, true]);
  });
});
