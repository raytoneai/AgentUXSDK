import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AGENT_UX_UI_ARTIFACT_KINDS,
  validateAgentUXUIArtifact,
  type AgentUXUIArtifact,
} from "../src/index";

const fixtureDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures");

describe("Agent UX UI artifact schema", () => {
  it("defines the P0 UI artifact kinds only", () => {
    expect(AGENT_UX_UI_ARTIFACT_KINDS).toEqual(["markdown", "card", "form"]);
  });

  it("accepts markdown artifacts with declared actions", () => {
    const artifact: AgentUXUIArtifact = {
      schemaVersion: "0.1",
      kind: "markdown",
      markdown: "Review the generated plan.",
      actions: [
        {
          actionId: "accept_plan",
          label: "Accept",
          intent: "primary",
          payloadSchema: {
            type: "object",
            properties: {
              accepted: { type: "boolean" },
            },
            required: ["accepted"],
          },
        },
      ],
    };

    expect(validateAgentUXUIArtifact(artifact)).toEqual({ ok: true, artifact });
  });

  it("accepts cards with structured fields and actions", () => {
    const artifact: AgentUXUIArtifact = {
      schemaVersion: "0.1",
      kind: "card",
      title: "Deployment",
      body: "Production deploy is ready.",
      fields: [
        { label: "Environment", value: "production" },
        { label: "Risk", value: "low" },
      ],
      actions: [
        {
          actionId: "deploy",
          label: "Deploy",
          intent: "primary",
        },
      ],
    };

    expect(validateAgentUXUIArtifact(artifact)).toEqual({ ok: true, artifact });
  });

  it("accepts forms with JSON-schema-subset field validation hints", () => {
    const artifact: AgentUXUIArtifact = {
      schemaVersion: "0.1",
      kind: "form",
      title: "Contact",
      description: "Collect an email before continuing.",
      fields: [
        {
          name: "email",
          label: "Email",
          type: "text",
          required: true,
          valueSchema: {
            type: "string",
            minLength: 3,
          },
        },
        {
          name: "notify",
          label: "Notify me",
          type: "boolean",
          defaultValue: true,
        },
      ],
      submitAction: {
        actionId: "submit_contact",
        label: "Submit",
        intent: "primary",
        payloadSchema: {
          type: "object",
          properties: {
            email: { type: "string" },
            notify: { type: "boolean" },
          },
          required: ["email"],
        },
      },
    };

    expect(validateAgentUXUIArtifact(artifact)).toEqual({ ok: true, artifact });
  });

  it("validates the form UI artifact fixture", () => {
    const fixture = readFileSync(resolve(fixtureDir, "ui-artifacts/contact-form.json"), "utf8");

    expect(validateAgentUXUIArtifact(JSON.parse(fixture))).toMatchObject({
      ok: true,
      artifact: {
        schemaVersion: "0.1",
        kind: "form",
        submitAction: {
          actionId: "submit_contact",
        },
      },
    });
  });

  it("rejects full component-tree shapes outside the P0 contract", () => {
    const result = validateAgentUXUIArtifact({
      schemaVersion: "0.1",
      kind: "component-tree",
      root: { component: "Button" },
    });

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      errors: expect.arrayContaining([
        { path: "$.kind", message: "kind must be one of: markdown, card, form." },
      ]),
    });
  });

  it("rejects form actions without stable action ids", () => {
    const result = validateAgentUXUIArtifact({
      schemaVersion: "0.1",
      kind: "form",
      fields: [{ name: "email", label: "Email", type: "text" }],
      submitAction: { label: "Submit" },
    });

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      errors: expect.arrayContaining([
        {
          path: "$.submitAction.actionId",
          message: "actionId must be a non-empty string.",
        },
      ]),
    });
  });
});
