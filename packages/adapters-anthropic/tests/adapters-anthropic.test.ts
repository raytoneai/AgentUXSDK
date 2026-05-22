import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { collectAgentUXAdapterEvents } from "@agent-ux/adapters-core";
import { validateAgentUXEvent } from "@agent-ux/protocol";

import {
  anthropicAdapter,
  anthropicAdapterCapabilities,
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

describe("Anthropic adapter", () => {
  it("declares fixture-only provider capabilities without importing a real SDK", () => {
    const packageJson = JSON.parse(
      readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), "../package.json"),
        "utf8",
      ),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

    expect(anthropicAdapter.name).toBe("anthropic");
    expect(anthropicAdapter.capabilities).toEqual(anthropicAdapterCapabilities);
    expect(anthropicAdapter.capabilities).toMatchObject({
      textStreaming: true,
      toolCallStreaming: true,
      reasoningSummary: false,
      rawReasoning: false,
      reasoning: { emits: "status", control: "none" },
      parallelToolCalls: true,
    });
    expect(packageJson.dependencies ?? {}).not.toHaveProperty("@anthropic-ai/sdk");
    expect(packageJson.devDependencies ?? {}).not.toHaveProperty("@anthropic-ai/sdk");
  });

  it("normalizes recorded-style Messages stream chunks into canonical Agent UX events", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(loadFixture("anthropic-messages-basic.chunks.jsonl"), {
        runId: "run_anthropic",
        threadId: "thread_anthropic",
        startingSeq: 20,
        now: () => 1760000080000,
        idFactory: (prefix) => `${prefix}_fixed`,
      }),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "reasoning.finished",
      "text.started",
      "text.delta",
      "text.delta",
      "text.finished",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]);
    expect(events.every((event) => event.runId === "run_anthropic")).toBe(true);
    expect(events.every((event) => event.threadId === "thread_anthropic")).toBe(true);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);

    const eventsJson = JSON.stringify(events);
    expect(eventsJson).not.toContain("private Anthropic thinking");
    expect(eventsJson).not.toContain("private Anthropic signature");
    expect(eventsJson).not.toContain("raw private Anthropic thinking");
    expect(eventsJson).not.toContain("raw private Anthropic signature");
    expect(events.filter((event) => event.type === "reasoning.summary")).toHaveLength(0);

    expect(events.find((event) => event.type === "run.started")?.payload).toEqual({
      metadata: {
        provider: {
          name: "anthropic",
          messageId: "msg_anthropic_1",
          model: "claude-sonnet-4-5",
        },
      },
    });
    expect(events.find((event) => event.type === "reasoning.status")?.payload).toEqual({
      reasoningId: "rsn_msg_anthropic_1_0",
      status: "thinking",
      label: "Reasoning",
    });
    expect(events.find((event) => event.type === "text.started")).toMatchObject({
      messageId: "msg_anthropic_1",
      payload: { textId: "txt_msg_anthropic_1_1", role: "assistant", format: "markdown" },
    });
    expect(events.find((event) => event.type === "text.finished")).toMatchObject({
      messageId: "msg_anthropic_1",
      payload: { textId: "txt_msg_anthropic_1_1" },
    });
    expect(events.find((event) => event.type === "tool.call.started")?.payload).toEqual({
      toolCallId: "toolu_search",
      name: "search_docs",
      title: "search_docs",
      safety: "safe",
    });
    expect(
      events
        .filter((event) => event.type === "tool.call.args.delta")
        .map((event) => event.payload.delta)
        .join(""),
    ).toBe("{\"query\":\"agent ux\"}");
    expect(events.find((event) => event.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "toolu_search",
        prompt: "Tool call is ready for application execution.",
        argsPreview: { query: "agent ux" },
      });
    expect(events.at(-1)?.payload).toEqual({
      usage: {
        inputTokens: 13,
        outputTokens: 25,
        totalTokens: 38,
      },
      metadata: {
        provider: {
          name: "anthropic",
          stopReason: "tool_use",
        },
      },
    });
  });

  it("maps Anthropic cache token usage into provider-neutral cachedInputTokens", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(
        loadFixture("anthropic-messages-live-text.chunks.jsonl"),
        {
          runId: "run_anthropic_cache",
          now: () => 1760000080000,
        },
      ),
    );

    const finished = events.find((event) => event.type === "run.finished");
    expect(finished?.payload).toMatchObject({
      usage: {
        inputTokens: 34,
        outputTokens: 32,
        cachedInputTokens: 0,
        totalTokens: 66,
      },
    });
  });

  it("aggregates Anthropic uncached + cache_creation + cache_read into canonical inputTokens", async () => {
    // Anthropic reports cache_creation_input_tokens / cache_read_input_tokens
    // as buckets that are NOT counted inside input_tokens. The canonical Agent
    // UX inputTokens must sum all three; cachedInputTokens carries the cached
    // subset; totalTokens derives from the canonical input + output.
    const chunks = [
      {
        type: "message_start",
        message: {
          id: "msg_cache_nonzero",
          model: "claude-haiku-4-5-20251001",
          usage: {
            input_tokens: 100,
            cache_creation_input_tokens: 200,
            cache_read_input_tokens: 300,
          },
        },
      },
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn" },
        usage: { output_tokens: 50 },
      },
      { type: "message_stop" },
    ];

    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(chunks, {
        runId: "run_anthropic_cache_nonzero",
        now: () => 1760000080000,
      }),
    );

    const finished = events.find((event) => event.type === "run.finished");
    expect(finished?.payload).toMatchObject({
      usage: {
        inputTokens: 600,
        outputTokens: 50,
        cachedInputTokens: 500,
        totalTokens: 650,
      },
    });
  });

  it("normalizes provider errors into safe run.error events", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(loadFixture("anthropic-messages-error.chunks.jsonl"), {
        runId: "run_anthropic_error",
        now: () => 1760000080000,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toEqual({
      code: "overloaded_error",
      category: "network",
      retryable: true,
      userMessage: "The Anthropic request failed.",
      developerMessage: "raw Anthropic overloaded detail",
      raw: {
        type: "overloaded_error",
        message: "raw Anthropic overloaded detail",
      },
    });
  });

  it("normalizes Anthropic-compatible proxy error wrappers into safe run.error events", async () => {
    const proxyError = {
      error: "Claude API error",
      status: 404,
      details: JSON.stringify({
        type: "error",
        error: {
          type: "not_found_error",
          message: "model: claude-missing-model-for-sdk-test",
        },
        request_id: "req_proxy_error",
      }),
      timestamp: "2026-05-15T13:11:58.171Z",
    };
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents([proxyError], {
        runId: "run_anthropic_proxy_error",
        now: () => 1760000080000,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toEqual({
      code: "not_found_error",
      category: "model",
      retryable: false,
      userMessage: "The Anthropic request failed.",
      developerMessage: "model: claude-missing-model-for-sdk-test",
      raw: proxyError,
    });
  });

  it("classifies live invalid API key errors as auth failures", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(
        loadLiveHttpBodies("anthropic-messages-live-error-bad-auth.chunks.jsonl"),
        {
          runId: "run_anthropic_live_bad_auth",
          now: () => 1760000080000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events[1].payload).toMatchObject({
      category: "auth",
      retryable: false,
      userMessage: "The Anthropic request failed.",
      developerMessage: "Invalid API key",
    });
  });

  it("preserves a specific code for live invalid API key string errors", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(
        loadLiveHttpBodies("anthropic-messages-live-error-bad-auth.chunks.jsonl"),
        {
          runId: "run_anthropic_live_bad_auth_code",
          now: () => 1760000080000,
        },
      ),
    );

    expect(events[1].payload).toMatchObject({
      code: "invalid_api_key",
    });
  });

  it("ignores unsupported and raw reasoning-like chunks without emitting provider raw data", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(
        [
          {
            type: "content_block_delta",
            index: 9,
            delta: {
              type: "thinking_delta",
              thinking: "unassociated raw thinking must not leak",
            },
          },
          {
            type: "message_delta",
            usage: {
              output_tokens: 3,
            },
          },
          {
            type: "provider_future_event",
            raw: {
              secret: "future raw provider payload must not leak",
            },
          },
        ],
        {
          runId: "run_anthropic_unknown",
          now: () => 1760000080000,
        },
      ),
    );

    expect(events).toEqual([]);
  });

  it("normalizes /v1/messages extended thinking text-only fixture without exposing raw thinking", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(
        loadFixture("anthropic-messages-extended-thinking-text.chunks.jsonl"),
        {
          runId: "run_anthropic_extended_text",
          now: () => 1760000080000,
        },
      ),
    );
    const eventsJson = JSON.stringify(events);

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "reasoning.finished",
      "text.started",
      "text.delta",
      "text.finished",
      "run.finished",
    ]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(eventsJson).not.toContain("raw Anthropic text-only thinking fragment");
    expect(eventsJson).not.toContain("thinking_delta");
    expect(eventsJson).not.toContain("signature_delta");
    expect(eventsJson).not.toContain("signature");
    expect(events.find((event) => event.type === "text.delta")?.payload).toEqual({
      textId: "txt_msg_anthropic_ext_text_1",
      delta: "Stable text answer.",
    });
    expect(events.at(-1)?.payload).toEqual({
      usage: {
        inputTokens: 21,
        outputTokens: 17,
        totalTokens: 38,
      },
      metadata: {
        provider: {
          name: "anthropic",
          stopReason: "end_turn",
        },
      },
    });
  });

  it("normalizes /v1/messages extended thinking forced tool fixture without exposing raw thinking", async () => {
    const events = await collectAgentUXAdapterEvents(
      anthropicAdapter.toAgentUXEvents(
        loadFixture("anthropic-messages-extended-thinking-forced-tool.chunks.jsonl"),
        {
          runId: "run_anthropic_extended_tool",
          now: () => 1760000080000,
        },
      ),
    );
    const eventsJson = JSON.stringify(events);

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "reasoning.finished",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
      "run.finished",
    ]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(eventsJson).not.toContain("raw Anthropic forced-tool thinking fragment");
    expect(eventsJson).not.toContain("thinking_delta");
    expect(eventsJson).not.toContain("signature_delta");
    expect(eventsJson).not.toContain("signature");
    expect(events.find((event) => event.type === "tool.call.started")?.payload).toEqual({
      toolCallId: "toolu_forced_lookup",
      name: "lookup_agent_ux_note",
      title: "lookup_agent_ux_note",
      safety: "safe",
    });
    expect(events.find((event) => event.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "toolu_forced_lookup",
        prompt: "Tool call is ready for application execution.",
        argsPreview: { query: "extended thinking" },
      });
  });
});
