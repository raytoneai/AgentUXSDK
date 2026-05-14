import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  agentUXEventBuilders,
  validateAgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "../src/index";

const basicTextFixturePath = fileURLToPath(
  new URL("../../../fixtures/events/basic-text.events.jsonl", import.meta.url),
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
});
