import {
  type AgentUXAdapterInput,
  defineAgentUXAdapter,
  emptyAgentUXAdapterCapabilities,
  normalizeAgentUXAdapterChunks,
  normalizeAgentUXAdapterError,
  normalizeAgentUXAdapterInput,
  parseBufferedToolCallArgs,
  usageFromTokenCounts,
  type AgentUXNormalizedAdapterChunk,
} from "@agent-ux/adapters-core";
import type { RunErrorCategory } from "@agent-ux/protocol";

type OpenAIResponseUsage = {
  input_tokens?: number;
  output_tokens?: number;
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
  total_tokens?: number;
};

type OpenAIResponseError = {
  code?: string;
  type?: string;
  message?: string;
};

type OpenAIKnownResponseStreamChunk =
  | {
      type: "response.created";
      response?: {
        id?: string;
      };
    }
  | {
      type: "response.output_text.delta";
      item_id?: string;
      delta: string;
    }
  | {
      type: "response.reasoning_summary_text.delta";
      item_id?: string;
      delta: string;
    }
  | {
      type: "response.reasoning_summary_text.done";
      item_id?: string;
    }
  | {
      type: "response.reasoning_text.delta";
      item_id?: string;
      delta: string;
    }
  | {
      type: "response.output_item.added";
      item?: {
        type?: string;
        id?: string;
        call_id?: string;
        name?: string;
      };
    }
  | {
      type: "response.function_call_arguments.delta";
      item_id?: string;
      call_id?: string;
      delta: string;
    }
  | {
      type: "response.function_call_arguments.done";
      item_id?: string;
      call_id?: string;
      arguments?: string;
    }
  | {
      type: "response.completed";
      response?: {
        usage?: OpenAIResponseUsage;
      };
    }
  | {
      type: "response.failed";
      response?: {
        error?: OpenAIResponseError;
      };
      error?: OpenAIResponseError;
    };

type OpenAIStreamRecord = {
  type: string;
  raw?: unknown;
  [key: string]: unknown;
};

export const openAIAdapterCapabilities = {
  ...emptyAgentUXAdapterCapabilities,
  textStreaming: true,
  toolCallStreaming: true,
  reasoningSummary: true,
  parallelToolCalls: true,
  structuredOutput: true,
};

export const openAIAdapter = defineAgentUXAdapter<AgentUXAdapterInput<unknown>>({
  name: "openai",
  capabilities: openAIAdapterCapabilities,
  async *toAgentUXEvents(input, context) {
    yield* normalizeAgentUXAdapterChunks(toOpenAINormalizedAdapterChunks(input), context);
  },
});

export async function* toOpenAINormalizedAdapterChunks(
  input: AgentUXAdapterInput<unknown>,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  const toolArgsById = new Map<string, string>();
  const reasoningSummaryById = new Map<string, string>();

  for await (const rawChunk of normalizeAgentUXAdapterInput(input)) {
    if (!isOpenAIStreamRecord(rawChunk)) {
      yield {
        type: "adapter.unknown",
        raw: rawChunk,
        reason: "OpenAI stream chunk must be an object with a string type",
      };
      continue;
    }

    if (!isKnownOpenAIStreamChunk(rawChunk)) {
      yield {
        type: "adapter.unknown",
        raw: "raw" in rawChunk ? rawChunk.raw : rawChunk,
        reason: `Unsupported OpenAI stream chunk: ${rawChunk.type}`,
      };
      continue;
    }

    const chunk = rawChunk;
    switch (chunk.type) {
      case "response.created": {
        yield {
          type: "run.started",
          payload: runStartedPayload(chunk),
        };
        break;
      }
      case "response.output_text.delta": {
        yield {
          type: "text.delta",
          messageId: messageIdFromItem(chunk.item_id),
          payload: {
            textId: textIdFromItem(chunk.item_id),
            delta: chunk.delta,
          },
        };
        break;
      }
      case "response.reasoning_summary_text.delta": {
        yield* reasoningSummaryDeltaChunks(chunk, reasoningSummaryById);
        break;
      }
      case "response.reasoning_summary_text.done": {
        yield {
          type: "reasoning.finished",
          payload: {
            reasoningId: reasoningIdFromItem(chunk.item_id),
          },
        };
        break;
      }
      case "response.reasoning_text.delta":
        yield {
          type: "adapter.ignored",
          reason: "raw OpenAI reasoning text is not public Agent UX output",
        };
        break;
      case "response.output_item.added": {
        if (chunk.item?.type === "function_call") {
          yield toolStartedChunk(chunk.item);
        } else {
          yield { type: "adapter.ignored", reason: "unsupported OpenAI output item" };
        }
        break;
      }
      case "response.function_call_arguments.delta": {
        const toolCallId = toolCallIdFromChunk(chunk);
        parseBufferedToolCallArgs(toolArgsById, toolCallId, chunk.delta);
        yield {
          type: "tool.call.args.delta",
          payload: {
            toolCallId,
            delta: chunk.delta,
            format: "json-fragment",
          },
        };
        break;
      }
      case "response.function_call_arguments.done": {
        yield toolAwaitingApprovalChunk(chunk, toolArgsById);
        break;
      }
      case "response.completed": {
        yield {
          type: "run.finished",
          payload: runFinishedPayload(chunk.response?.usage),
        };
        break;
      }
      case "response.failed": {
        const error = chunk.response?.error ?? chunk.error;
        yield {
          type: "run.error",
          payload: normalizeAgentUXAdapterError(error, {
            code: error?.code,
            category: openAIErrorCategory(error),
            retryable: isRetryableOpenAIError(error),
            userMessage: "The OpenAI request failed.",
            raw: error,
          }),
        };
        break;
      }
    }
  }
}

function runStartedPayload(
  chunk: Extract<OpenAIKnownResponseStreamChunk, { type: "response.created" }>,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.started" }>["payload"] {
  const responseId = chunk.response?.id;
  if (responseId === undefined) {
    return {};
  }

  return {
    metadata: {
      provider: {
        name: "openai",
        responseId,
      },
    },
  };
}

function* reasoningSummaryDeltaChunks(
  chunk: Extract<OpenAIKnownResponseStreamChunk, { type: "response.reasoning_summary_text.delta" }>,
  summaries: Map<string, string>,
): Iterable<AgentUXNormalizedAdapterChunk> {
  const reasoningId = reasoningIdFromItem(chunk.item_id);
  const firstSummaryDelta = !summaries.has(reasoningId);
  const summary = `${summaries.get(reasoningId) ?? ""}${chunk.delta}`;
  summaries.set(reasoningId, summary);

  if (firstSummaryDelta) {
    yield {
      type: "reasoning.status",
      payload: {
        reasoningId,
        status: "thinking",
        label: "Reasoning",
      },
    };
  }

  yield {
    type: "reasoning.summary",
    payload: {
      reasoningId,
      summary,
      format: "markdown",
    },
  };
}

function toolStartedChunk(
  item: NonNullable<
    Extract<OpenAIKnownResponseStreamChunk, { type: "response.output_item.added" }>["item"]
  >,
): AgentUXNormalizedAdapterChunk {
  const toolCallId = toolCallIdFromItem(item);
  const name = item.name ?? "openai_tool";
  return {
    type: "tool.call.started",
    payload: {
      toolCallId,
      name,
      title: name,
      safety: "safe",
    },
  };
}

function toolAwaitingApprovalChunk(
  chunk: Extract<OpenAIKnownResponseStreamChunk, { type: "response.function_call_arguments.done" }>,
  buffers: Map<string, string>,
): AgentUXNormalizedAdapterChunk {
  const toolCallId = toolCallIdFromChunk(chunk);
  const parsed =
    chunk.arguments !== undefined
      ? parseToolArgsString(chunk.arguments)
      : parseBufferedToolCallArgs(buffers, toolCallId);

  const payload: Extract<
    AgentUXNormalizedAdapterChunk,
    { type: "tool.call.awaiting_approval" }
  >["payload"] = {
    toolCallId,
    prompt: "Tool call is ready for application execution.",
  };

  if (parsed.ok) {
    payload.argsPreview = parsed.value;
  }

  return {
    type: "tool.call.awaiting_approval",
    payload,
  };
}

function runFinishedPayload(
  usage: OpenAIResponseUsage | undefined,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.finished" }>["payload"] {
  if (usage === undefined) {
    return {};
  }

  return {
    usage: usageFromTokenCounts({
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      reasoningTokens: usage.output_tokens_details?.reasoning_tokens,
      totalTokens: usage.total_tokens,
    }),
  };
}

function parseToolArgsString(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function openAIErrorCategory(error: OpenAIResponseError | undefined): RunErrorCategory {
  const marker = `${error?.code ?? ""} ${error?.type ?? ""}`.toLowerCase();
  if (marker.includes("rate") || marker.includes("quota")) {
    return "quota";
  }
  if (marker.includes("auth") || marker.includes("api_key") || marker.includes("permission")) {
    return "auth";
  }
  if (marker.includes("policy") || marker.includes("content")) {
    return "policy";
  }
  if (marker.includes("timeout") || marker.includes("network") || marker.includes("server")) {
    return "network";
  }
  return "model";
}

function isRetryableOpenAIError(error: OpenAIResponseError | undefined): boolean {
  const category = openAIErrorCategory(error);
  return category === "quota" || category === "network";
}

function messageIdFromItem(itemId: string | undefined): string {
  return stableItemId("msg", itemId);
}

function textIdFromItem(itemId: string | undefined): string {
  return stableItemId("txt", itemId);
}

function reasoningIdFromItem(itemId: string | undefined): string {
  return stableItemId("rsn", itemId);
}

function toolCallIdFromItem(item: { id?: string; call_id?: string }): string {
  return item.call_id ?? item.id ?? "openai_tool_call";
}

function toolCallIdFromChunk(chunk: { item_id?: string; call_id?: string }): string {
  return chunk.call_id ?? chunk.item_id ?? "openai_tool_call";
}

function stableItemId(prefix: string, itemId: string | undefined): string {
  return itemId ?? `${prefix}_default`;
}

function isOpenAIStreamRecord(value: unknown): value is OpenAIStreamRecord {
  return isRecord(value) && typeof value.type === "string";
}

function isKnownOpenAIStreamChunk(value: OpenAIStreamRecord): value is OpenAIKnownResponseStreamChunk {
  switch (value.type) {
    case "response.created":
    case "response.output_text.delta":
    case "response.reasoning_summary_text.delta":
    case "response.reasoning_summary_text.done":
    case "response.reasoning_text.delta":
    case "response.output_item.added":
    case "response.function_call_arguments.delta":
    case "response.function_call_arguments.done":
    case "response.completed":
    case "response.failed":
      return true;
    default:
      return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
