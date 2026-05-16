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

function loadLiveHttpBodies(name: string): unknown[] {
  return loadFixture(name).map((chunk) => {
    if (chunk && typeof chunk === "object" && "body" in chunk) {
      return (chunk as { body: unknown }).body;
    }

    return chunk;
  });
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
      reasoning: { emits: "none", control: "none" },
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
      toolCallId: "gemini_tool_lookup_weather_0_0",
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
        toolCallId: "gemini_tool_lookup_weather_0_0",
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

  it("keeps live text streaming events before run.finished despite cumulative usage metadata", async () => {
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents(
        loadFixture("gemini-generate-content-live-text.chunks.jsonl"),
        {
          runId: "run_gemini_live_text",
          now: () => 1760000090000,
        },
      ),
    );
    const runFinishedIndex = events.findIndex((event) => event.type === "run.finished");
    const textDeltaIndexes = events
      .map((event, index) => ({ event, index }))
      .filter(({ event }) => event.type === "text.delta")
      .map(({ index }) => index);

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.delta",
      "text.delta",
      "text.finished",
      "run.finished",
    ]);
    expect(runFinishedIndex).toBeGreaterThan(Math.max(...textDeltaIndexes));
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(
      events
        .filter((event) => event.type === "text.delta")
        .map((event) => event.payload.delta)
        .join(""),
    ).toContain("This allows the main SDK to remain agnostic");
    expect(events.at(-1)?.payload).toMatchObject({
      usage: {
        inputTokens: 13,
        outputTokens: 49,
        totalTokens: 62,
      },
      metadata: {
        provider: {
          finishReason: "STOP",
        },
      },
    });
  });

  it("keeps same-name Gemini function calls distinct when provider ids are absent", async () => {
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents(
        [
          {
            responseId: "gemini_parallel",
            modelVersion: "gemini-2.5-flash",
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "lookup_weather",
                        args: { city: "Singapore" },
                      },
                    },
                    {
                      functionCall: {
                        name: "lookup_weather",
                        args: { city: "Tokyo" },
                      },
                    },
                  ],
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: {
              promptTokenCount: 10,
              candidatesTokenCount: 10,
              totalTokenCount: 20,
            },
          },
        ],
        {
          runId: "run_gemini_parallel_tools",
          now: () => 1760000090000,
        },
      ),
    );
    const startedToolIds = events
      .filter((event) => event.type === "tool.call.started")
      .map((event) => event.payload.toolCallId);
    const awaitingToolIds = events
      .filter((event) => event.type === "tool.call.awaiting_approval")
      .map((event) => event.payload.toolCallId);

    expect(startedToolIds).toEqual([
      "gemini_tool_lookup_weather_0_0",
      "gemini_tool_lookup_weather_0_1",
    ]);
    expect(awaitingToolIds).toEqual(startedToolIds);
  });

  it("classifies live missing-model errors as non-retryable model failures", async () => {
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents(
        loadLiveHttpBodies("gemini-generate-content-live-error-bad-model.chunks.jsonl"),
        {
          runId: "run_gemini_live_bad_model",
          now: () => 1760000090000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toMatchObject({
      code: "NOT_FOUND",
      category: "model",
      retryable: false,
      userMessage: "The Gemini request failed.",
    });
  });

  it("classifies live invalid API key errors by Google error details reason", async () => {
    const events = await collectAgentUXAdapterEvents(
      geminiAdapter.toAgentUXEvents(
        loadLiveHttpBodies("gemini-generate-content-live-error-bad-auth.chunks.jsonl"),
        {
          runId: "run_gemini_live_bad_auth",
          now: () => 1760000090000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toMatchObject({
      code: "API_KEY_INVALID",
      category: "auth",
      retryable: false,
      userMessage: "The Gemini request failed.",
      developerMessage: "API key not valid. Please pass a valid API key.",
    });
  });
});
