import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { validateAgentUXEvent, type AgentUXEvent } from "@agent-ux/protocol";

import {
  collectAgentUXAdapterEvents,
  defineAgentUXAdapter,
  normalizeAgentUXAdapterChunks,
  normalizeAgentUXAdapterError,
  normalizeAgentUXAdapterInput,
  parseBufferedToolCallArgs,
  assertReasoningRequestPolicySupported,
  isReasoningRequestPolicySupported,
  shouldCaptureProviderRawReasoning,
  usageFromTokenCounts,
  type AgentUXAdapter,
  type AgentUXAdapterCapabilities,
  type AgentUXNormalizedAdapterChunk,
} from "../src/index";

type MockProviderChunk =
  | { kind: "run_started"; title: string }
  | { kind: "reasoning_status"; status: "thinking"; label: string; raw: string }
  | { kind: "text_delta"; delta: string; visibility?: "user" | "developer" | "debug" | "hidden" }
  | { kind: "tool_started"; toolCallId: string; name: string }
  | { kind: "tool_args_delta"; toolCallId: string; delta: string }
  | { kind: "tool_running"; toolCallId: string }
  | { kind: "usage"; inputTokens: number; outputTokens: number; totalTokens: number }
  | { kind: "provider_error"; code: string; message: string }
  | { kind: "unknown"; raw: unknown };

const capabilities: AgentUXAdapterCapabilities = {
  textStreaming: true,
  toolCallStreaming: true,
  reasoningSummary: false,
  rawReasoning: false,
  encryptedReasoning: false,
  reasoning: { emits: "none", control: "none" },
  parallelToolCalls: false,
  structuredOutput: false,
  vision: false,
  audio: false,
};

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/provider-chunks/adapter-core-mock.chunks.jsonl",
);

function loadFixture(): MockProviderChunk[] {
  return readFileSync(fixturePath, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as MockProviderChunk);
}

async function* toNormalizedChunks(
  input: MockProviderChunk[],
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  for (const chunk of input) {
    switch (chunk.kind) {
      case "run_started":
        yield { type: "run.started", payload: { title: chunk.title } };
        break;
      case "reasoning_status":
        yield {
          type: "reasoning.status",
          payload: {
            reasoningId: "rsn_mock",
            status: chunk.status,
            label: chunk.label,
          },
        };
        yield { type: "adapter.ignored", reason: "raw reasoning is not public" };
        break;
      case "text_delta":
        yield {
          type: "text.delta",
          payload: { textId: "txt_mock", delta: chunk.delta },
          visibility: chunk.visibility,
        };
        break;
      case "tool_started":
        yield {
          type: "tool.call.started",
          payload: { toolCallId: chunk.toolCallId, name: chunk.name },
        };
        break;
      case "tool_args_delta":
        yield {
          type: "tool.call.args.delta",
          payload: {
            toolCallId: chunk.toolCallId,
            delta: chunk.delta,
            format: "json-fragment",
          },
        };
        break;
      case "tool_running":
        yield {
          type: "tool.call.running",
          payload: { toolCallId: chunk.toolCallId },
        };
        yield {
          type: "tool.call.finished",
          payload: { toolCallId: chunk.toolCallId, status: "success" },
        };
        break;
      case "usage":
        yield {
          type: "run.finished",
          payload: {
            usage: {
              inputTokens: chunk.inputTokens,
              outputTokens: chunk.outputTokens,
              totalTokens: chunk.totalTokens,
            },
          },
        };
        break;
      case "provider_error":
        yield {
          type: "run.error",
          payload: normalizeAgentUXAdapterError(chunk, {
            code: chunk.code,
            category: "model",
            retryable: false,
            userMessage: "The model request failed.",
          }),
        };
        break;
      case "unknown":
        yield { type: "adapter.unknown", raw: chunk.raw, reason: "unsupported mock chunk" };
        break;
    }
  }
}

const mockAdapter: AgentUXAdapter<MockProviderChunk[]> = defineAgentUXAdapter({
  name: "mock-adapter-core",
  capabilities,
  async *toAgentUXEvents(input, context) {
    yield* normalizeAgentUXAdapterChunks(toNormalizedChunks(input), context);
  },
});

describe("adapter core", () => {
  it("defines provider-neutral adapters with declared capabilities", () => {
    expect(mockAdapter.name).toBe("mock-adapter-core");
    expect(mockAdapter.capabilities).toEqual(capabilities);
  });

  it("validates reasoning request policies against adapter capabilities", () => {
    const effortOnly = { emits: "raw", control: "effort" } as const;
    const budgetOnly = { emits: "raw", control: "budget" } as const;

    expect(isReasoningRequestPolicySupported({ mode: "auto" }, capabilities.reasoning)).toBe(true);
    expect(isReasoningRequestPolicySupported({ mode: "off" }, capabilities.reasoning)).toBe(true);
    expect(isReasoningRequestPolicySupported({ mode: "effort", effort: "high" }, effortOnly))
      .toBe(true);
    expect(isReasoningRequestPolicySupported({
      mode: "budget",
      budget: { maxReasoningTokens: 512 },
    }, effortOnly)).toBe(false);
    expect(isReasoningRequestPolicySupported({ mode: "effort", effort: "medium" }, budgetOnly))
      .toBe(false);
    expect(() => assertReasoningRequestPolicySupported({
      mode: "budget",
      budget: { maxReasoningTokens: 512 },
    }, effortOnly)).toThrow(/does not support budget reasoning control/);
  });

  it("requires explicit capture policy before provider raw reasoning can enter events", () => {
    expect(shouldCaptureProviderRawReasoning()).toBe(false);
    expect(shouldCaptureProviderRawReasoning({ request: "thinking" })).toBe(false);
    expect(shouldCaptureProviderRawReasoning({
      request: "thinking",
      includeProviderRaw: true,
    })).toBe(true);
    expect(shouldCaptureProviderRawReasoning({
      request: "off",
      includeProviderRaw: true,
    })).toBe(false);
  });

  it("normalizes recorded mock chunks into canonical Agent UX events", async () => {
    const events = await collectAgentUXAdapterEvents(
      mockAdapter.toAgentUXEvents(loadFixture(), {
        runId: "run_adapter_core",
        threadId: "thread_1",
        startingSeq: 10,
        now: () => 1760000000000,
        idFactory: (prefix) => `${prefix}_fixed`,
      }),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "text.started",
      "text.delta",
      "text.delta",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
    expect(events.every((event) => event.runId === "run_adapter_core")).toBe(true);
    expect(events.every((event) => event.threadId === "thread_1")).toBe(true);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(JSON.stringify(events)).not.toContain("hidden chain of thought");
    expect(JSON.stringify(events)).not.toContain("ignored raw chunk");
    expect(events.find((event) => event.type === "tool.call.running")?.payload).toEqual({
      toolCallId: "tool_search",
      args: { query: "agent ux" },
    });
    expect(events.at(-1)?.payload).toEqual({
      usage: { inputTokens: 3, outputTokens: 5, totalTokens: 8 },
    });
  });

  it("keeps default message ids separated by visibility when adapters omit messageId", async () => {
    const chunks: AgentUXNormalizedAdapterChunk[] = [
      {
        type: "text.delta",
        payload: { textId: "txt_user", delta: "Public" },
        visibility: "user",
      },
      {
        type: "text.delta",
        payload: { textId: "txt_debug", delta: "Debug detail" },
        visibility: "debug",
      },
      {
        type: "run.finished",
        payload: {},
      },
    ];

    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(chunks, {
        runId: "run_visibility",
        now: () => 1760000000000,
        idFactory: (prefix) => `${prefix}_id`,
      }),
    );
    const textStartedEvents = events.filter(
      (event): event is Extract<AgentUXEvent, { type: "text.started" }> =>
        event.type === "text.started",
    );

    expect(textStartedEvents).toHaveLength(2);
    expect(textStartedEvents[0].messageId).not.toBe(textStartedEvents[1].messageId);
    expect(textStartedEvents.map((event) => event.visibility)).toEqual(["user", "debug"]);
  });

  it("keeps visibility-separated message ids even when idFactory returns a constant", async () => {
    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "text.delta",
            payload: { textId: "txt_user", delta: "Public" },
            visibility: "user",
          },
          {
            type: "text.delta",
            payload: { textId: "txt_debug", delta: "Debug detail" },
            visibility: "debug",
          },
        ],
        {
          runId: "run_constant_id_factory",
          now: () => 1760000000000,
          idFactory: () => "fixed",
        },
      ),
    );
    const textStartedEvents = events.filter(
      (event): event is Extract<AgentUXEvent, { type: "text.started" }> =>
        event.type === "text.started",
    );

    expect(textStartedEvents.map((event) => event.messageId)).toEqual(["fixed_user", "fixed_debug"]);
  });

  it("does not parse text-format tool args as JSON", async () => {
    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "tool.call.started",
            payload: { toolCallId: "tool_text", name: "freeform" },
          },
          {
            type: "tool.call.args.delta",
            payload: {
              toolCallId: "tool_text",
              delta: "{\"looks\":\"like json but is text\"}",
              format: "text",
            },
          },
          {
            type: "tool.call.running",
            payload: { toolCallId: "tool_text" },
          },
        ],
        {
          runId: "run_text_args",
          now: () => 1760000000000,
        },
      ),
    );

    expect(events.find((event) => event.type === "tool.call.running")?.payload).toEqual({
      toolCallId: "tool_text",
    });
  });

  it("normalizes provider errors into safe run.error payloads", async () => {
    const events = await collectAgentUXAdapterEvents(
      mockAdapter.toAgentUXEvents(
        [{ kind: "provider_error", code: "RATE_LIMITED", message: "raw provider quota detail" }],
        {
          runId: "run_error",
          now: () => 1760000000000,
          idFactory: (prefix) => `${prefix}_id`,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events[1].payload).toEqual({
      code: "RATE_LIMITED",
      category: "model",
      retryable: false,
      userMessage: "The model request failed.",
      developerMessage: "raw provider quota detail",
      raw: { kind: "provider_error", code: "RATE_LIMITED", message: "raw provider quota detail" },
    });
  });

  it("finishes open text before terminal run.error events", async () => {
    const events = await collectAgentUXAdapterEvents(
      mockAdapter.toAgentUXEvents(
        [
          { kind: "text_delta", delta: "Partial answer" },
          { kind: "provider_error", code: "MODEL_FAILED", message: "raw model failure" },
        ],
        {
          runId: "run_error_after_text",
          now: () => 1760000000000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.finished",
      "run.error",
    ]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events.find((event) => event.type === "text.finished")).toMatchObject({
      messageId: "msg_user",
      payload: { textId: "txt_mock" },
    });
  });

  it("finishes every open text before terminal run.error events", async () => {
    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "text.delta",
            payload: { textId: "txt_first", delta: "First partial" },
          },
          {
            type: "text.delta",
            payload: { textId: "txt_second", delta: "Second partial" },
          },
          {
            type: "run.error",
            payload: normalizeAgentUXAdapterError(new Error("failure")),
          },
        ],
        {
          runId: "run_error_after_multiple_texts",
          now: () => 1760000000000,
        },
      ),
    );

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.started",
      "text.delta",
      "text.finished",
      "text.finished",
      "run.error",
    ]);
    expect(
      events.filter((event) => event.type === "text.finished").map((event) => event.payload),
    ).toEqual([{ textId: "txt_first" }, { textId: "txt_second" }]);
  });

  it("omits undefined optional fields from helper payloads", async () => {
    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "run.finished",
            payload: { usage: usageFromTokenCounts({ inputTokens: 1 }) },
          },
          {
            type: "run.error",
            payload: normalizeAgentUXAdapterError(undefined),
          },
        ],
        {
          runId: "run_optional_fields",
          now: () => 1760000000000,
        },
      ),
    );

    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(events.find((event) => event.type === "run.finished")?.payload).toEqual({
      usage: { inputTokens: 1 },
    });
    expect(events.find((event) => event.type === "run.error")?.payload).toEqual({
      code: "ADAPTER_ERROR",
      category: "unknown",
      retryable: false,
      userMessage: "The model request failed.",
    });
  });

  it("preserves split cache usage fields in helper payloads", () => {
    expect(usageFromTokenCounts({
      inputTokens: 600,
      outputTokens: 50,
      cacheCreationInputTokens: 200,
      cacheReadInputTokens: 300,
      cachedInputTokens: 500,
      totalTokens: 650,
    })).toEqual({
      inputTokens: 600,
      outputTokens: 50,
      cacheCreationInputTokens: 200,
      cacheReadInputTokens: 300,
      cachedInputTokens: 500,
      totalTokens: 650,
    });
  });

  it("routes unknown chunks to callback only with configured fallback visibility", async () => {
    const unknownChunks: unknown[] = [];
    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "adapter.unknown",
            raw: { provider: "mock", secret: "diagnostic only" },
            reason: "unsupported",
          },
        ],
        {
          runId: "run_unknown",
          now: () => 1760000000000,
          visibilityPolicy: { unknownChunkVisibility: "hidden" },
        },
        {
          onUnknownChunk: (chunk) => unknownChunks.push(chunk),
        },
      ),
    );

    expect(events).toEqual([]);
    expect(unknownChunks).toEqual([
      {
        type: "adapter.unknown",
        raw: { provider: "mock", secret: "diagnostic only" },
        reason: "unsupported",
        visibility: "hidden",
      },
    ]);
  });

  it("respects disabled run and text lifecycle synthesis options", async () => {
    const noRunStartedEvents = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "text.delta",
            payload: { textId: "txt_no_run", delta: "Hello" },
          },
        ],
        {
          runId: "run_no_synthesis",
          now: () => 1760000000000,
        },
        { synthesizeRunStarted: false },
      ),
    );
    const noTextFinishedEvents = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "text.delta",
            payload: { textId: "txt_open", delta: "Hello" },
          },
          {
            type: "run.finished",
            payload: {},
          },
        ],
        {
          runId: "run_no_text_finish",
          now: () => 1760000000000,
        },
        { finishOpenTextOnRunFinished: false },
      ),
    );

    expect(noRunStartedEvents.map((event) => event.type)).toEqual(["text.started", "text.delta"]);
    expect(noTextFinishedEvents.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "run.finished",
    ]);

    const noTextFinishedOnErrorEvents = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "text.delta",
            payload: { textId: "txt_open", delta: "Hello" },
          },
          {
            type: "run.error",
            payload: normalizeAgentUXAdapterError(new Error("failure")),
          },
        ],
        {
          runId: "run_no_text_finish_on_error",
          now: () => 1760000000000,
        },
        { finishOpenTextOnRunTerminal: false },
      ),
    );

    expect(noTextFinishedOnErrorEvents.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "run.error",
    ]);
  });

  it("converts supported adapter input shapes to async iterables", async () => {
    const syncValues = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterInput([1, 2, 3] as Iterable<number>),
    );
    const asyncValues = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterInput((async function* () {
        yield 4;
        yield 5;
      })()),
    );
    const streamValues = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterInput(new ReadableStream({ start(controller) {
        controller.enqueue(6);
        controller.enqueue(7);
        controller.close();
      } })),
    );
    const singleValue = await collectAgentUXAdapterEvents(normalizeAgentUXAdapterInput(8));

    expect(syncValues).toEqual([1, 2, 3]);
    expect(asyncValues).toEqual([4, 5]);
    expect(streamValues).toEqual([6, 7]);
    expect(singleValue).toEqual([8]);
  });

  it("buffers partial JSON tool args without throwing until they are complete", () => {
    const buffers = new Map<string, string>();

    expect(parseBufferedToolCallArgs(buffers, "tool_1", "{\"query\":")).toEqual({
      ok: false,
      raw: "{\"query\":",
    });
    expect(parseBufferedToolCallArgs(buffers, "tool_1", "\"agent ux\"}")).toEqual({
      ok: true,
      value: { query: "agent ux" },
      raw: "{\"query\":\"agent ux\"}",
    });
  });
});
