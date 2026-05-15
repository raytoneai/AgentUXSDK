import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AGENT_UX_CLIENT_EVENT_TYPES,
  AGENT_UX_EVENT_TYPES,
  agentUXClientEventBuilders,
  parseAgentUXClientEvent,
  stringifyAgentUXClientEvent,
  validateAgentUXClientEvent,
  type AgentUXClientEvent,
  type AgentUXClientEventBuilderMeta,
  type AgentUXClientEventType,
} from "../src/index";

const fixtureDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures");

type ClientBuilderCase = {
  type: AgentUXClientEventType;
  build: (meta: AgentUXClientEventBuilderMeta) => AgentUXClientEvent;
};

const baseMeta = (
  clientSeq: number,
  overrides: Partial<AgentUXClientEventBuilderMeta> = {},
): AgentUXClientEventBuilderMeta => ({
  id: `client_evt_${clientSeq}`,
  clientId: "client_browser_1",
  clientSeq,
  ts: 1760000100000 + clientSeq,
  target: { kind: "run", id: "run_1" },
  correlationId: `corr_${clientSeq}`,
  ...overrides,
});

const clientBuilderCases: ClientBuilderCase[] = [
  {
    type: "input.submit",
    build: (meta) =>
      agentUXClientEventBuilders.inputSubmit(meta, {
        value: "Summarize this thread",
      }),
  },
  {
    type: "input.value.changed",
    build: (meta) =>
      agentUXClientEventBuilders.inputValueChanged(meta, {
        fieldPath: "prompt",
        value: "Summarize",
      }),
  },
  {
    type: "tool.call.approval.submitted",
    build: (meta) =>
      agentUXClientEventBuilders.toolCallApprovalSubmitted(
        baseMeta(meta.clientSeq, {
          target: { kind: "tool", id: "tool_1" },
          correlationId: meta.correlationId,
        }),
        {
          approved: true,
        },
      ),
  },
  {
    type: "artifact.action.submitted",
    build: (meta) =>
      agentUXClientEventBuilders.artifactActionSubmitted(
        baseMeta(meta.clientSeq, {
          target: { kind: "artifact", id: "art_form_1" },
          correlationId: meta.correlationId,
        }),
        {
          actionId: "submit_contact",
          value: { email: "agent@example.com" },
        },
      ),
  },
  {
    type: "capability.attach.requested",
    build: (meta) =>
      agentUXClientEventBuilders.capabilityAttachRequested(
        baseMeta(meta.clientSeq, {
          target: { kind: "capability", id: "cap_mcp_github" },
          correlationId: meta.correlationId,
        }),
        {},
      ),
  },
];

describe("Agent UX client events", () => {
  it("keeps upstream client events out of the downstream replayable event union", () => {
    expect(AGENT_UX_CLIENT_EVENT_TYPES).toEqual([
      "input.submit",
      "input.value.changed",
      "tool.call.approval.submitted",
      "artifact.action.submitted",
      "capability.attach.requested",
    ]);
    expect(AGENT_UX_EVENT_TYPES).not.toContain("input.submit");
    expect(AGENT_UX_EVENT_TYPES).not.toContain("tool.call.approval.submitted");
    expect(AGENT_UX_EVENT_TYPES).not.toContain("capability.attach.requested");
  });

  it.each(clientBuilderCases.map((testCase, index) => ({ ...testCase, clientSeq: index + 1 })))(
    "builds a valid upstream $type event",
    ({ type, build, clientSeq }) => {
      const event = build(baseMeta(clientSeq));

      expect(event.type).toBe(type);
      expect(event.protocol).toBe("agent-ux");
      expect(event.version).toBe("0.1");
      expect(event.clientId).toBe("client_browser_1");
      expect(event.clientSeq).toBe(clientSeq);
      expect(event.correlationId).toBe(`corr_${clientSeq}`);
      expect(validateAgentUXClientEvent(event)).toEqual({ ok: true, event });
    },
  );

  it("round-trips a client event through parse and stringify helpers", () => {
    const event = agentUXClientEventBuilders.toolCallApprovalSubmitted(
      baseMeta(1, {
        target: { kind: "tool", id: "tool_1" },
      }),
      {
        approved: false,
        reason: "Needs a narrower command",
      },
    );

    expect(parseAgentUXClientEvent(stringifyAgentUXClientEvent(event))).toEqual(event);
  });

  it("validates the approval client-event fixture", () => {
    const fixture = readFileSync(
      resolve(fixtureDir, "client-events/tool-approval-submitted.json"),
      "utf8",
    );

    expect(validateAgentUXClientEvent(JSON.parse(fixture))).toMatchObject({
      ok: true,
      event: {
        type: "tool.call.approval.submitted",
        clientId: "client_fixture",
        clientSeq: 1,
        correlationId: "corr_fixture_approval",
        target: { kind: "tool", id: "tool_fixture" },
      },
    });
  });

  it("validates the capability attach client-event fixture", () => {
    const fixture = readFileSync(
      resolve(fixtureDir, "client-events/capability-attach-requested.json"),
      "utf8",
    );

    expect(validateAgentUXClientEvent(JSON.parse(fixture))).toMatchObject({
      ok: true,
      event: {
        type: "capability.attach.requested",
        clientId: "client_fixture",
        clientSeq: 2,
        correlationId: "corr_fixture_capability_attach",
        target: { kind: "capability", id: "cap_mcp_github" },
      },
    });
  });

  it("rejects client events without idempotency and correlation fields", () => {
    const invalid = {
      protocol: "agent-ux",
      version: "0.1",
      id: "client_evt_invalid",
      type: "input.submit",
      ts: 1760000100000,
      target: { kind: "run", id: "run_1" },
      payload: { value: "hello" },
    };

    const result = validateAgentUXClientEvent(invalid);

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      errors: expect.arrayContaining([
        { path: "$.clientId", message: "clientId must be a non-empty string." },
        { path: "$.clientSeq", message: "clientSeq must be a non-negative integer." },
        { path: "$.correlationId", message: "correlationId must be a non-empty string." },
      ]),
    });
  });

  it("rejects ambiguous targets", () => {
    const result = validateAgentUXClientEvent({
      ...agentUXClientEventBuilders.artifactActionSubmitted(
        baseMeta(1, {
          target: { kind: "artifact", id: "art_1" },
        }),
        {
          actionId: "submit",
        },
      ),
      target: "art_1",
    });

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      errors: expect.arrayContaining([
        { path: "$.target", message: "target must be an object." },
      ]),
    });
  });
});
