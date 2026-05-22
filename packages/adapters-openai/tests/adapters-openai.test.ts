import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { collectAgentUXAdapterEvents } from "@agent-ux/adapters-core";
import { validateAgentUXEvent } from "@agent-ux/protocol";

import {
  openAIAdapter,
  openAIAdapterCapabilities,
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

describe("OpenAI adapter", () => {
  it("declares provider capabilities without importing a real SDK", () => {
    expect(openAIAdapter.name).toBe("openai");
    expect(openAIAdapter.capabilities).toEqual(openAIAdapterCapabilities);
    expect(openAIAdapter.capabilities).toMatchObject({
      textStreaming: true,
      toolCallStreaming: true,
      reasoningSummary: true,
      rawReasoning: false,
      reasoning: { emits: "summary", control: "none" },
      parallelToolCalls: true,
    });
  });

  it("normalizes recorded mock Responses chunks into canonical Agent UX events", async () => {
    const events = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(loadFixture("openai-basic.chunks.jsonl"), {
        runId: "run_openai",
        threadId: "thread_openai",
        startingSeq: 10,
        now: () => 1760000070000,
        idFactory: (prefix) => `${prefix}_fixed`,
      }),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "reasoning.summary",
      "text.started",
      "text.delta",
      "text.delta",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
      "reasoning.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    expect(events.every((event) => event.runId === "run_openai")).toBe(true);
    expect(events.every((event) => event.threadId === "thread_openai")).toBe(true);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(JSON.stringify(events)).not.toContain("raw hidden chain of thought");
    expect(JSON.stringify(events)).not.toContain("ignored raw chunk");
    expect(events.find((event) => event.type === "text.started")).toMatchObject({
      messageId: "msg_1",
      payload: { textId: "msg_1", role: "assistant", format: "markdown" },
    });
    expect(events.find((event) => event.type === "reasoning.summary")?.payload).toEqual({
      reasoningId: "rsn_1",
      summary: "Checked the SDK layers.",
      format: "markdown",
    });
    expect(events.find((event) => event.type === "tool.call.started")?.payload).toEqual({
      toolCallId: "call_search",
      name: "search_docs",
      title: "search_docs",
      safety: "safe",
    });
    expect(events.find((event) => event.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "call_search",
        prompt: "Tool call is ready for application execution.",
        argsPreview: { query: "agent ux" },
      });
    expect(events.at(-1)?.payload).toEqual({
      usage: {
        inputTokens: 7,
        outputTokens: 11,
        reasoningTokens: 2,
        totalTokens: 18,
      },
    });
  });

  it("normalizes provider errors into safe run.error events", async () => {
    const events = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(
        [
          {
            type: "response.failed",
            response: {
              error: {
                code: "rate_limit_exceeded",
                type: "rate_limit_error",
                message: "raw OpenAI quota detail",
              },
            },
          },
        ],
        {
          runId: "run_openai_error",
          now: () => 1760000070000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events[1].payload).toEqual({
      code: "rate_limit_exceeded",
      category: "quota",
      retryable: true,
      userMessage: "The OpenAI request failed.",
      developerMessage: "raw OpenAI quota detail",
      raw: {
        code: "rate_limit_exceeded",
        type: "rate_limit_error",
        message: "raw OpenAI quota detail",
      },
    });
  });

  it("normalizes OpenAI-compatible proxy error wrappers into safe run.error events", async () => {
    const proxyError = {
      error: {
        message: "raw OpenAI-compatible auth detail",
        type: "invalid_request_error",
        code: "invalid_api_key",
      },
      status: 401,
    };
    const events = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents([proxyError], {
        runId: "run_openai_proxy_error",
        now: () => 1760000070000,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toEqual({
      code: "invalid_api_key",
      category: "auth",
      retryable: false,
      userMessage: "The OpenAI request failed.",
      developerMessage: "raw OpenAI-compatible auth detail",
      raw: proxyError,
    });
  });

  it("ignores unknown chunks without crashing or emitting provider raw data", async () => {
    const events = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(
        [
          {
            type: "response.some_new_event",
            raw: { secret: "diagnostic only" },
          },
        ],
        {
          runId: "run_openai_unknown",
          now: () => 1760000070000,
        },
      ),
    );

    expect(events).toEqual([]);
  });

  it("emits reasoning.status once even when reasoning summary starts with empty deltas", async () => {
    const events = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(
        [
          { type: "response.reasoning_summary_text.delta", item_id: "rsn_empty", delta: "" },
          { type: "response.reasoning_summary_text.delta", item_id: "rsn_empty", delta: "" },
          { type: "response.reasoning_summary_text.delta", item_id: "rsn_empty", delta: "Ready" },
        ],
        {
          runId: "run_openai_empty_reasoning",
          now: () => 1760000070000,
        },
      ),
    );

    expect(events.filter((event) => event.type === "reasoning.status")).toHaveLength(1);
    expect(events.filter((event) => event.type === "reasoning.summary").at(-1)?.payload)
      .toMatchObject({
        reasoningId: "rsn_empty",
        summary: "Ready",
      });
  });

  it("captures OpenAI-compatible reasoning_content only behind explicit debug capture", async () => {
    const chunks = [
      { choices: [{ delta: { role: "assistant" } }] },
      { choices: [{ delta: { reasoning_content: "local raw " } }] },
      { choices: [{ delta: { reasoning_content: "thinking" } }] },
      { choices: [{ delta: { content: "answer: 399" } }] },
      { choices: [{ delta: {}, finish_reason: "stop" }] },
    ];

    const defaultEvents = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(chunks, {
        runId: "run_openai_compatible_default",
        now: () => 1760000070000,
      }),
    );
    const debugEvents = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(chunks, {
        runId: "run_openai_compatible_debug",
        now: () => 1760000070000,
        reasoning: {
          capture: {
            request: "thinking",
            includeProviderRaw: true,
          },
        },
      }),
    );

    expect(defaultEvents.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "text.started",
      "text.delta",
      "reasoning.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(JSON.stringify(defaultEvents)).not.toContain("local raw thinking");
    expect(defaultEvents.filter((event) => event.type === "reasoning.delta")).toHaveLength(0);
    expect(defaultEvents.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(debugEvents.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "reasoning.delta",
      "reasoning.delta",
      "text.started",
      "text.delta",
      "reasoning.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(debugEvents.filter((event) => event.type === "reasoning.delta").map((event) => event.payload))
      .toEqual([
        {
          reasoningId: "rsn_openai_compatible",
          kind: "debug_raw",
          delta: "local raw ",
          providerRaw: true,
          format: "plain",
        },
        {
          reasoningId: "rsn_openai_compatible",
          kind: "debug_raw",
          delta: "thinking",
          providerRaw: true,
          format: "plain",
        },
      ]);
    expect(debugEvents.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
  });

  it("normalizes OpenAI-compatible Gemma reasoning_content fixture without leaking raw reasoning", async () => {
    const events = await collectAgentUXAdapterEvents(
      openAIAdapter.toAgentUXEvents(
        loadFixture("openai-compatible-gemma-reasoning-tool.chunks.jsonl"),
        {
          runId: "run_gemma_reasoning_tool",
          now: () => 1760000070000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "text.started",
      "text.delta",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
      "reasoning.finished",
      "text.finished",
    ]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events.filter((event) => event.type === "reasoning.delta")).toHaveLength(0);
    expect(JSON.stringify(events)).not.toContain("raw Gemma reasoning fragment");
    expect(JSON.stringify(events)).not.toContain("reasoning_content");
    expect(events.find((event) => event.type === "reasoning.status")?.payload).toEqual({
      reasoningId: "rsn_openai_compatible",
      status: "thinking",
      label: "Reasoning",
    });
    expect(events.find((event) => event.type === "reasoning.finished")?.payload).toEqual({
      reasoningId: "rsn_openai_compatible",
      collapsedByDefault: true,
    });
    expect(events.find((event) => event.type === "text.delta")?.payload).toEqual({
      textId: "txt_openai_compatible",
      delta: "I will call the lookup tool.",
    });
    expect(events.find((event) => event.type === "tool.call.started")?.payload).toEqual({
      toolCallId: "call_gemma_lookup",
      name: "lookup_agent_ux_note",
      title: "lookup_agent_ux_note",
      safety: "needs_approval",
    });
    expect(
      events
        .filter((event) => event.type === "tool.call.args.delta")
        .map((event) => event.payload.delta)
        .join(""),
    ).toBe("{\"query\":\"agent ux\"}");
    expect(events.find((event) => event.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "call_gemma_lookup",
        prompt: "Tool call is ready for application execution.",
        argsPreview: { query: "agent ux" },
      });
  });
});
