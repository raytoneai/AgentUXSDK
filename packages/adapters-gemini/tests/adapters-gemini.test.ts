import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { collectAgentUXAdapterEvents } from "@agent-ux/adapters-core";
import { validateAgentUXEvent } from "@agent-ux/protocol";

import {
  geminiAdapter,
  geminiAdapterCapabilities,
} from "../src/index";

const fixturesDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/provider-chunks",
);

function loadFixture(name: string): unknown[] {
  return readFileSync(resolve(fixturesDir, name), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

describe("Gemini adapter", () => {
  it("declares fixture-only provider capabilities without importing a real SDK", () => {
    const packageJson = JSON.parse(
      readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), "../package.json"),
        "utf8",
      ),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

    expect(geminiAdapter.name).toBe("gemini");
    expect(geminiAdapter.capabilities).toEqual(geminiAdapterCapabilities);
    expect(geminiAdapter.capabilities).toMatchObject({
      textStreaming: true,
      toolCallStreaming: true,
      reasoningSummary: false,
      rawReasoning: false,
      parallelToolCalls: true,
    });
    expect(packageJson.dependencies ?? {}).not.toHaveProperty("@google/genai");
    expect(packageJson.dependencies ?? {}).not.toHaveProperty("@google/generative-ai");
    expect(packageJson.devDependencies ?? {}).not.toHaveProperty("@google/genai");
    expect(packageJson.devDependencies ?? {}).not.toHaveProperty("@google/generative-ai");
  });

  it("normalizes recorded-style GenerateContent stream chunks into canonical Agent UX events", async () => {
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents(loadFixture("gemini-generate-content-basic.chunks.jsonl"), {
        runId: "run_gemini",
        threadId: "thread_gemini",
        startingSeq: 30,
        now: () => 1760000090000,
        idFactory: (prefix) => `${prefix}_fixed`,
      }),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.delta",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
      "text.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([31, 32, 33, 34, 35, 36, 37, 38, 39]);
    expect(events.every((event) => event.runId === "run_gemini")).toBe(true);
    expect(events.every((event) => event.threadId === "thread_gemini")).toBe(true);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);

    const serializedEvents = JSON.stringify(events);
    expect(serializedEvents).not.toContain("private Gemini thought");
    expect(serializedEvents).not.toContain("private Gemini debug field");
    expect(serializedEvents).not.toContain("future Gemini raw chunk");

    expect(events.find((event) => event.type === "run.started")?.payload).toEqual({
      metadata: {
        provider: {
          name: "gemini",
          responseId: "gemini_resp_1",
          model: "gemini-2.5-flash",
        },
      },
    });
    expect(events.find((event) => event.type === "text.started")).toMatchObject({
      messageId: "msg_gemini_resp_1",
      payload: {
        textId: "txt_gemini_resp_1_0",
        role: "assistant",
        format: "markdown",
      },
    });
    expect(
      events
        .filter((event) => event.type === "text.delta")
        .map((event) => event.payload.delta)
        .join(""),
    ).toBe("Gemini can stream text.");
    expect(events.find((event) => event.type === "tool.call.started")?.payload).toEqual({
      toolCallId: "gemini_tool_lookup_weather",
      name: "lookup_weather",
      title: "lookup_weather",
      safety: "safe",
    });
    expect(
      events
        .filter((event) => event.type === "tool.call.args.delta")
        .map((event) => event.payload.delta)
        .join(""),
    ).toBe("{\"city\":\"Singapore\",\"unit\":\"celsius\"}");
    expect(events.find((event) => event.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "gemini_tool_lookup_weather",
        prompt: "Tool call is ready for application execution.",
        argsPreview: {
          city: "Singapore",
          unit: "celsius",
        },
      });
    expect(events.at(-1)?.payload).toEqual({
      usage: {
        inputTokens: 17,
        outputTokens: 23,
        reasoningTokens: 5,
        totalTokens: 45,
      },
      metadata: {
        provider: {
          name: "gemini",
          finishReason: "STOP",
        },
      },
    });
  });

  it("normalizes provider errors into safe run.error events", async () => {
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents(loadFixture("gemini-generate-content-error.chunks.jsonl"), {
        runId: "run_gemini_error",
        now: () => 1760000090000,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toEqual({
      code: "RESOURCE_EXHAUSTED",
      category: "quota",
      retryable: true,
      userMessage: "The Gemini request failed.",
      developerMessage: "raw Gemini quota detail",
      raw: {
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message: "raw Gemini quota detail",
        },
      },
    });
  });

  it("normalizes Gemini-compatible proxy error wrappers into safe run.error events", async () => {
    const proxyError = {
      error: {
        code: 401,
        status: "UNAUTHENTICATED",
        message: "raw Gemini auth detail",
      },
      status: 401,
    };
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents([proxyError], {
        runId: "run_gemini_proxy_error",
        now: () => 1760000090000,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toEqual({
      code: "UNAUTHENTICATED",
      category: "auth",
      retryable: false,
      userMessage: "The Gemini request failed.",
      developerMessage: "raw Gemini auth detail",
      raw: proxyError,
    });
  });

  it("normalizes top-level Gemini proxy error fields into safe run.error events", async () => {
    const proxyError = {
      code: 503,
      status: 503,
      message: "raw Gemini unavailable detail",
    };
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents([proxyError], {
        runId: "run_gemini_proxy_fields_error",
        now: () => 1760000090000,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toEqual({
      code: "http_503",
      category: "network",
      retryable: true,
      userMessage: "The Gemini request failed.",
      developerMessage: "raw Gemini unavailable detail",
      raw: proxyError,
    });
  });
});
