import {
  type AgentUXAdapterCapabilities,
  type AgentUXAdapterInput,
  defineAgentUXAdapter,
  emptyAgentUXAdapterCapabilities,
  normalizeAgentUXAdapterChunks,
  normalizeAgentUXAdapterError,
  normalizeAgentUXAdapterInput,
  parseBufferedToolCallArgs,
  shouldCaptureProviderRawReasoning,
  usageFromTokenCounts,
  type AgentUXNormalizedAdapterChunk,
  type ReasoningCapturePolicy,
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

type OpenAIProxyError = {
  error: OpenAIResponseError;
  raw: unknown;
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

type OpenAICompatibleChatChunk = {
  usage?: OpenAICompatibleChatUsage;
  choices: Array<{
    index?: number;
    delta?: {
      role?: string;
      content?: string;
      reasoning_content?: string;
      tool_calls?: OpenAICompatibleToolCall[];
    };
    finish_reason?: string | null;
  }>;
};

type OpenAICompatibleChatUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  completion_tokens_details?: {
    reasoning_tokens?: number;
  };
  total_tokens?: number;
};

type OpenAICompatibleToolCall = {
  index?: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
};

type OpenAICompatibleToolCallState = {
  indexKey: string;
  toolCallId: string;
  name: string;
  argsText: string;
  started: boolean;
  completed: boolean;
};

export const openAIAdapterCapabilities: AgentUXAdapterCapabilities = {
  ...emptyAgentUXAdapterCapabilities,
  textStreaming: true,
  toolCallStreaming: true,
  reasoningSummary: true,
  reasoning: { emits: "summary", control: "none" },
  parallelToolCalls: true,
  structuredOutput: true,
};

export const openAIAdapter = defineAgentUXAdapter<AgentUXAdapterInput<unknown>>({
  name: "openai",
  capabilities: openAIAdapterCapabilities,
  async *toAgentUXEvents(input, context) {
    yield* normalizeAgentUXAdapterChunks(
      toOpenAINormalizedAdapterChunks(input, context.reasoning?.capture),
      context,
    );
  },
});

export async function* toOpenAINormalizedAdapterChunks(
  input: AgentUXAdapterInput<unknown>,
  reasoningCapture?: ReasoningCapturePolicy,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  const toolArgsById = new Map<string, string>();
  const reasoningSummaryById = new Map<string, string>();
  const openAICompatibleToolCalls = new Map<string, OpenAICompatibleToolCallState>();
  let openAICompatibleReasoningStarted = false;
  let openAICompatibleReasoningFinished = false;
  let openAICompatibleTextOpen = false;
  let openAICompatibleTextFinished = false;

  for await (const rawChunk of normalizeAgentUXAdapterInput(input)) {
    const proxyError = openAIProxyError(rawChunk);
    if (proxyError) {
      yield openAIErrorChunk(proxyError.error, proxyError.raw);
      continue;
    }

    const chatChunk = openAICompatibleChatChunk(rawChunk);
    if (chatChunk) {
      for (const choice of chatChunk.choices) {
        const reasoningDelta = choice.delta?.reasoning_content;
        if (typeof reasoningDelta === "string" && reasoningDelta.length > 0) {
          if (!openAICompatibleReasoningStarted) {
            openAICompatibleReasoningStarted = true;
            yield {
              type: "reasoning.status",
              payload: {
                reasoningId: "rsn_openai_compatible",
                status: "thinking",
                label: "Reasoning",
              },
            };
          }

          if (shouldCaptureProviderRawReasoning(reasoningCapture)) {
            yield {
              type: "reasoning.delta",
              payload: {
                reasoningId: "rsn_openai_compatible",
                kind: "debug_raw",
                delta: reasoningDelta,
                providerRaw: true,
                format: "plain",
              },
            };
          }
        }

        const contentDelta = choice.delta?.content;
        if (contentDelta) {
          openAICompatibleTextOpen = true;
          openAICompatibleTextFinished = false;
          yield {
            type: "text.delta",
            messageId: "msg_openai_compatible",
            payload: {
              textId: "txt_openai_compatible",
              delta: contentDelta,
            },
          };
        }

        for (const toolCall of choice.delta?.tool_calls ?? []) {
          yield* openAICompatibleToolCallChunks(
            toolCall,
            choice.index,
            openAICompatibleToolCalls,
          );
        }

        if (typeof choice.finish_reason === "string") {
          if (choice.finish_reason === "tool_calls") {
            for (const toolCall of openAICompatibleToolCalls.values()) {
              if (!toolCall.completed) {
                toolCall.completed = true;
                yield openAICompatibleToolAwaitingApprovalChunk(toolCall);
              }
            }
          }

          if (openAICompatibleReasoningStarted && !openAICompatibleReasoningFinished) {
            openAICompatibleReasoningFinished = true;
            yield openAICompatibleReasoningFinishedChunk();
          }

          if (openAICompatibleTextOpen && !openAICompatibleTextFinished) {
            openAICompatibleTextFinished = true;
            yield openAICompatibleTextFinishedChunk();
          }

          if (choice.finish_reason !== "tool_calls") {
            yield {
              type: "run.finished",
              payload: openAICompatibleRunFinishedPayload(chatChunk.usage),
            };
          }
        }
      }
      continue;
    }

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
        yield openAIErrorChunk(error);
        break;
      }
    }
  }
}

function openAIErrorChunk(
  error: OpenAIResponseError | undefined,
  raw: unknown = error,
): AgentUXNormalizedAdapterChunk {
  return {
    type: "run.error",
    payload: normalizeAgentUXAdapterError(error, {
      code: error?.code,
      category: openAIErrorCategory(error, raw),
      retryable: isRetryableOpenAIError(error, raw),
      userMessage: "The OpenAI request failed.",
      raw,
    }),
  };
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

function* openAICompatibleToolCallChunks(
  toolCall: OpenAICompatibleToolCall,
  choiceIndex: number | undefined,
  states: Map<string, OpenAICompatibleToolCallState>,
): Iterable<AgentUXNormalizedAdapterChunk> {
  const indexKey = openAICompatibleToolIndexKey(choiceIndex, toolCall.index);
  const existing = states.get(indexKey);
  const toolCallId = toolCall.id ?? existing?.toolCallId ?? indexKey;
  const name = toolCall.function?.name ?? existing?.name ?? "openai_tool";
  const state: OpenAICompatibleToolCallState = {
    indexKey,
    toolCallId,
    name,
    argsText: existing?.argsText ?? "",
    started: existing?.started ?? false,
    completed: existing?.completed ?? false,
  };
  states.set(indexKey, state);

  if (!state.started) {
    state.started = true;
    yield {
      type: "tool.call.started",
      payload: {
        toolCallId,
        name,
        title: name,
        safety: "needs_approval",
      },
    };
  }

  const argsDelta = toolCall.function?.arguments;
  if (typeof argsDelta === "string" && argsDelta.length > 0) {
    state.argsText += argsDelta;
    yield {
      type: "tool.call.args.delta",
      payload: {
        toolCallId,
        delta: argsDelta,
        format: "json-fragment",
      },
    };
  }
}

function openAICompatibleToolAwaitingApprovalChunk(
  state: OpenAICompatibleToolCallState,
): AgentUXNormalizedAdapterChunk {
  const parsed = parseToolArgsString(state.argsText);
  const payload: Extract<
    AgentUXNormalizedAdapterChunk,
    { type: "tool.call.awaiting_approval" }
  >["payload"] = {
    toolCallId: state.toolCallId,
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

function openAICompatibleReasoningFinishedChunk(): AgentUXNormalizedAdapterChunk {
  return {
    type: "reasoning.finished",
    payload: {
      reasoningId: "rsn_openai_compatible",
      collapsedByDefault: true,
    },
  };
}

function openAICompatibleTextFinishedChunk(): AgentUXNormalizedAdapterChunk {
  return {
    type: "text.finished",
    messageId: "msg_openai_compatible",
    payload: {
      textId: "txt_openai_compatible",
    },
  };
}

function openAICompatibleRunFinishedPayload(
  usage: OpenAICompatibleChatUsage | undefined,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.finished" }>["payload"] {
  if (usage === undefined) {
    return {};
  }

  return {
    usage: usageFromTokenCounts({
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      reasoningTokens: usage.completion_tokens_details?.reasoning_tokens,
      totalTokens: usage.total_tokens,
    }),
  };
}

function openAICompatibleToolIndexKey(
  choiceIndex: number | undefined,
  toolIndex: number | undefined,
): string {
  return `openai_compatible_tool_${choiceIndex ?? 0}_${toolIndex ?? 0}`;
}

function parseToolArgsString(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function openAIErrorCategory(
  error: OpenAIResponseError | undefined,
  raw?: unknown,
): RunErrorCategory {
  const status = errorStatus(raw);
  if (status === 401 || status === 403) {
    return "auth";
  }
  if (status === 429) {
    return "quota";
  }
  if (status !== undefined && status >= 500) {
    return "network";
  }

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

function isRetryableOpenAIError(
  error: OpenAIResponseError | undefined,
  raw?: unknown,
): boolean {
  const category = openAIErrorCategory(error, raw);
  return category === "quota" || category === "network";
}

function openAIProxyError(value: unknown): OpenAIProxyError | undefined {
  if (!isRecord(value) || typeof value.type === "string") {
    return undefined;
  }

  const error = openAIErrorFromValue(value.error) ?? openAIErrorFromProxyFields(value);
  if (error === undefined) {
    return undefined;
  }

  return {
    error,
    raw: value,
  };
}

function openAIErrorFromValue(value: unknown): OpenAIResponseError | undefined {
  if (isRecord(value)) {
    const code = stringField(value, "code");
    const type = stringField(value, "type");
    const message = stringField(value, "message");
    if (code !== undefined || type !== undefined || message !== undefined) {
      return { code, type, message };
    }
    return undefined;
  }

  if (typeof value === "string" && value.length > 0) {
    return { message: value };
  }

  return undefined;
}

function openAIErrorFromProxyFields(value: Record<string, unknown>): OpenAIResponseError | undefined {
  const message =
    stringField(value, "message") ??
    (typeof value.error === "string" ? value.error : undefined);

  if (message === undefined) {
    return undefined;
  }

  return {
    code: stringField(value, "code") ?? statusCode(value.status),
    type: stringField(value, "error_type") ?? stringField(value, "errorType"),
    message,
  };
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

function openAICompatibleChatChunk(value: unknown): OpenAICompatibleChatChunk | undefined {
  if (!isRecord(value) || typeof value.type === "string" || !Array.isArray(value.choices)) {
    return undefined;
  }

  const choices = value.choices.filter(isOpenAICompatibleChoice);
  return choices.length > 0
    ? {
        choices,
        usage: isRecord(value.usage) ? value.usage : undefined,
      }
    : undefined;
}

function isOpenAICompatibleChoice(
  value: unknown,
): value is OpenAICompatibleChatChunk["choices"][number] {
  if (!isRecord(value)) {
    return false;
  }

  const delta = value.delta;
  if (delta !== undefined && !isRecord(delta)) {
    return false;
  }

  return (
    isOpenAICompatibleDelta(delta) ||
    value.finish_reason === null ||
    typeof value.finish_reason === "string"
  );
}

function isOpenAICompatibleDelta(value: unknown): value is NonNullable<
  OpenAICompatibleChatChunk["choices"][number]["delta"]
> {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.role === "string" ||
    typeof value.content === "string" ||
    typeof value.reasoning_content === "string" ||
    Array.isArray(value.tool_calls)
  );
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

function stringField(value: unknown, field: string): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const fieldValue = value[field];
  return typeof fieldValue === "string" ? fieldValue : undefined;
}

function errorStatus(value: unknown): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const status = value.status;
  return typeof status === "number" ? status : undefined;
}

function statusCode(value: unknown): string | undefined {
  return typeof value === "number" ? `http_${value}` : undefined;
}
