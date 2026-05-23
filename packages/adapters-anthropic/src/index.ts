import {
  type AgentUXAdapterCapabilities,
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

type AnthropicUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
};

type AnthropicMessageStart = {
  id?: string;
  model?: string;
  usage?: AnthropicUsage;
};

type AnthropicMessageDelta = {
  stop_reason?: string | null;
  stop_sequence?: string | null;
};

type AnthropicError = {
  type?: string;
  message?: string;
};

type AnthropicProxyError = {
  error: AnthropicError;
  raw: unknown;
};

type AnthropicContentBlock =
  | {
      type: "text";
      text?: string;
    }
  | {
      type: "tool_use";
      id?: string;
      name?: string;
      input?: unknown;
    }
  | {
      type: "thinking";
      thinking?: string;
      signature?: string;
    }
  | {
      type: "redacted_thinking";
      data?: string;
    };

type AnthropicContentDelta =
  | {
      type: "text_delta";
      text?: string;
    }
  | {
      type: "input_json_delta";
      partial_json?: string;
    }
  | {
      type: "thinking_delta";
      thinking?: string;
    }
  | {
      type: "signature_delta";
      signature?: string;
    };

type AnthropicKnownMessagesStreamChunk =
  | {
      type: "message_start";
      message?: AnthropicMessageStart;
    }
  | {
      type: "content_block_start";
      index: number;
      content_block?: AnthropicContentBlock;
    }
  | {
      type: "content_block_delta";
      index: number;
      delta?: AnthropicContentDelta;
    }
  | {
      type: "content_block_stop";
      index: number;
    }
  | {
      type: "message_delta";
      delta?: AnthropicMessageDelta;
      usage?: AnthropicUsage;
    }
  | {
      type: "message_stop";
    }
  | {
      type: "error";
      error?: AnthropicError;
    }
  | {
      type: "ping";
    };

type AnthropicStreamRecord = {
  type: string;
  raw?: unknown;
  [key: string]: unknown;
};

type AnthropicBlockState =
  | {
      kind: "text";
      textId: string;
      messageId?: string;
    }
  | {
      kind: "tool";
      toolCallId: string;
    }
  | {
      kind: "reasoning";
      reasoningId: string;
    };

export const anthropicAdapterCapabilities: AgentUXAdapterCapabilities = {
  ...emptyAgentUXAdapterCapabilities,
  textStreaming: true,
  toolCallStreaming: true,
  reasoning: { emits: "status", control: "none" },
  parallelToolCalls: true,
  structuredOutput: true,
};

export const anthropicAdapter = defineAgentUXAdapter<AgentUXAdapterInput<unknown>>({
  name: "anthropic",
  capabilities: anthropicAdapterCapabilities,
  async *toAgentUXEvents(input, context) {
    yield* normalizeAgentUXAdapterChunks(toAnthropicNormalizedAdapterChunks(input), context);
  },
});

export async function* toAnthropicNormalizedAdapterChunks(
  input: AgentUXAdapterInput<unknown>,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  const blocks = new Map<number, AnthropicBlockState>();
  const toolArgsById = new Map<string, string>();
  let messageId: string | undefined;
  let model: string | undefined;
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let cacheCreationInputTokens: number | undefined;
  let cacheReadInputTokens: number | undefined;
  let stopReason: string | undefined;

  const mergeUsage = (usage: AnthropicUsage | undefined) => {
    if (usage?.input_tokens !== undefined) {
      inputTokens = usage.input_tokens;
    }
    if (usage?.output_tokens !== undefined) {
      outputTokens = usage.output_tokens;
    }
    if (usage?.cache_creation_input_tokens !== undefined) {
      cacheCreationInputTokens = usage.cache_creation_input_tokens;
    }
    if (usage?.cache_read_input_tokens !== undefined) {
      cacheReadInputTokens = usage.cache_read_input_tokens;
    }
  };

  for await (const rawChunk of normalizeAgentUXAdapterInput(input)) {
    const proxyError = anthropicProxyError(rawChunk);
    if (proxyError) {
      yield anthropicRunErrorChunk(proxyError.error, proxyError.raw);
      continue;
    }

    if (!isAnthropicStreamRecord(rawChunk)) {
      yield {
        type: "adapter.unknown",
        raw: rawChunk,
        reason: "Anthropic stream chunk must be an object with a string type",
      };
      continue;
    }

    if (!isKnownAnthropicStreamChunk(rawChunk)) {
      yield {
        type: "adapter.unknown",
        raw: "raw" in rawChunk ? rawChunk.raw : rawChunk,
        reason: `Unsupported Anthropic stream chunk: ${rawChunk.type}`,
      };
      continue;
    }

    const chunk = rawChunk;
    switch (chunk.type) {
      case "message_start": {
        messageId = chunk.message?.id;
        model = chunk.message?.model;
        mergeUsage(chunk.message?.usage);
        yield {
          type: "run.started",
          payload: runStartedPayload(messageId, model),
        };
        break;
      }
      case "content_block_start": {
        yield* contentBlockStartChunks(chunk.index, chunk.content_block, {
          blocks,
          messageId,
          toolArgsById,
        });
        break;
      }
      case "content_block_delta": {
        yield* contentBlockDeltaChunks(chunk.index, chunk.delta, {
          blocks,
          messageId,
          toolArgsById,
        });
        break;
      }
      case "content_block_stop": {
        yield* contentBlockStopChunks(chunk.index, blocks, toolArgsById);
        break;
      }
      case "message_delta": {
        if (typeof chunk.delta?.stop_reason === "string") {
          stopReason = chunk.delta.stop_reason;
        }
        mergeUsage(chunk.usage);
        break;
      }
      case "message_stop": {
        yield {
          type: "run.finished",
          payload: runFinishedPayload({
            inputTokens,
            outputTokens,
            cacheCreationInputTokens,
            cacheReadInputTokens,
            stopReason,
          }),
        };
        break;
      }
      case "error": {
        yield anthropicRunErrorChunk(chunk.error);
        break;
      }
      case "ping":
        yield { type: "adapter.ignored", reason: "Anthropic ping" };
        break;
    }
  }
}

function anthropicRunErrorChunk(
  error: AnthropicError | undefined,
  raw: unknown = error,
): AgentUXNormalizedAdapterChunk {
  return {
    type: "run.error",
    payload: normalizeAgentUXAdapterError(error, {
      code: error?.type,
      category: anthropicErrorCategory(error, raw),
      retryable: isRetryableAnthropicError(error, raw),
      userMessage: "The Anthropic request failed.",
      raw,
    }),
  };
}

function* contentBlockStartChunks(
  index: number,
  block: AnthropicContentBlock | undefined,
  context: {
    blocks: Map<number, AnthropicBlockState>;
    messageId: string | undefined;
    toolArgsById: Map<string, string>;
  },
): Iterable<AgentUXNormalizedAdapterChunk> {
  if (block === undefined) {
    yield { type: "adapter.ignored", reason: "Anthropic content block start missing block" };
    return;
  }

  switch (block.type) {
    case "text": {
      const textId = textIdFromBlock(context.messageId, index);
      context.blocks.set(index, {
        kind: "text",
        textId,
        messageId: context.messageId,
      });
      if (block.text !== undefined && block.text.length > 0) {
        yield {
          type: "text.delta",
          messageId: context.messageId,
          payload: {
            textId,
            delta: block.text,
          },
        };
      }
      break;
    }
    case "tool_use": {
      const toolCallId = toolCallIdFromBlock(block, index);
      const name = block.name ?? "anthropic_tool";
      context.blocks.set(index, { kind: "tool", toolCallId });
      yield {
        type: "tool.call.started",
        payload: {
          toolCallId,
          name,
          title: name,
          safety: "safe",
        },
      };
      if (block.input !== undefined && !isEmptyRecord(block.input)) {
        const delta = JSON.stringify(block.input);
        parseBufferedToolCallArgs(context.toolArgsById, toolCallId, delta);
        yield {
          type: "tool.call.args.delta",
          payload: {
            toolCallId,
            delta,
            format: "json-fragment",
          },
        };
      }
      break;
    }
    case "thinking":
    case "redacted_thinking": {
      const reasoningId = reasoningIdFromBlock(context.messageId, index);
      context.blocks.set(index, { kind: "reasoning", reasoningId });
      yield {
        type: "reasoning.status",
        payload: {
          reasoningId,
          status: "thinking",
          label: "Reasoning",
        },
      };
      break;
    }
  }
}

function* contentBlockDeltaChunks(
  index: number,
  delta: AnthropicContentDelta | undefined,
  context: {
    blocks: Map<number, AnthropicBlockState>;
    messageId: string | undefined;
    toolArgsById: Map<string, string>;
  },
): Iterable<AgentUXNormalizedAdapterChunk> {
  if (delta === undefined) {
    yield { type: "adapter.ignored", reason: "Anthropic content block delta missing delta" };
    return;
  }

  const block = context.blocks.get(index);

  switch (delta.type) {
    case "text_delta": {
      if (typeof delta.text !== "string") {
        yield { type: "adapter.ignored", reason: "Anthropic text delta missing text" };
        return;
      }

      const textId =
        block?.kind === "text" ? block.textId : textIdFromBlock(context.messageId, index);
      if (block === undefined) {
        context.blocks.set(index, {
          kind: "text",
          textId,
          messageId: context.messageId,
        });
      }

      yield {
        type: "text.delta",
        messageId: block?.kind === "text" ? block.messageId : context.messageId,
        payload: {
          textId,
          delta: delta.text,
        },
      };
      break;
    }
    case "input_json_delta": {
      if (block?.kind !== "tool" || typeof delta.partial_json !== "string") {
        yield { type: "adapter.ignored", reason: "Anthropic tool args delta missing tool block" };
        return;
      }

      parseBufferedToolCallArgs(context.toolArgsById, block.toolCallId, delta.partial_json);
      yield {
        type: "tool.call.args.delta",
        payload: {
          toolCallId: block.toolCallId,
          delta: delta.partial_json,
          format: "json-fragment",
        },
      };
      break;
    }
    case "thinking_delta":
    case "signature_delta":
      yield {
        type: "adapter.ignored",
        reason: "raw Anthropic reasoning-like delta is not public Agent UX output",
      };
      break;
  }
}

function* contentBlockStopChunks(
  index: number,
  blocks: Map<number, AnthropicBlockState>,
  toolArgsById: Map<string, string>,
): Iterable<AgentUXNormalizedAdapterChunk> {
  const block = blocks.get(index);
  blocks.delete(index);

  if (block === undefined) {
    yield { type: "adapter.ignored", reason: "Anthropic content block stop missing block state" };
    return;
  }

  switch (block.kind) {
    case "text":
      yield {
        type: "text.finished",
        messageId: block.messageId,
        payload: {
          textId: block.textId,
        },
      };
      break;
    case "tool":
      yield toolAwaitingApprovalChunk(block.toolCallId, toolArgsById);
      break;
    case "reasoning":
      yield {
        type: "reasoning.finished",
        payload: {
          reasoningId: block.reasoningId,
          collapsedByDefault: true,
        },
      };
      break;
  }
}

function toolAwaitingApprovalChunk(
  toolCallId: string,
  buffers: Map<string, string>,
): AgentUXNormalizedAdapterChunk {
  const parsed = parseBufferedToolCallArgs(buffers, toolCallId);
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

function runStartedPayload(
  messageId: string | undefined,
  model: string | undefined,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.started" }>["payload"] {
  const provider: Record<string, unknown> = {
    name: "anthropic",
  };

  if (messageId !== undefined) {
    provider.messageId = messageId;
  }
  if (model !== undefined) {
    provider.model = model;
  }

  return {
    metadata: {
      provider,
    },
  };
}

function runFinishedPayload(input: {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  cacheCreationInputTokens: number | undefined;
  cacheReadInputTokens: number | undefined;
  stopReason: string | undefined;
}): Extract<AgentUXNormalizedAdapterChunk, { type: "run.finished" }>["payload"] {
  const payload: Extract<
    AgentUXNormalizedAdapterChunk,
    { type: "run.finished" }
  >["payload"] = {
    metadata: {
      provider: providerFinishedMetadata(input.stopReason),
    },
  };
  // Anthropic's `input_tokens` field is uncached input only; cache_creation and
  // cache_read buckets are reported separately. The canonical inputTokens must
  // aggregate all three so totalTokens reflects the real input footprint, with
  // cachedInputTokens carrying the cached subset.
  const canonicalInputTokens = totalInputTokens(
    input.inputTokens,
    input.cacheCreationInputTokens,
    input.cacheReadInputTokens,
  );
  const usage = usageFromTokenCounts({
    inputTokens: canonicalInputTokens,
    outputTokens: input.outputTokens,
    cacheCreationInputTokens: input.cacheCreationInputTokens,
    cacheReadInputTokens: input.cacheReadInputTokens,
    cachedInputTokens: cachedInputTokens(
      input.cacheCreationInputTokens,
      input.cacheReadInputTokens,
    ),
    totalTokens: totalTokens(canonicalInputTokens, input.outputTokens),
  });

  if (Object.keys(usage).length > 0) {
    payload.usage = usage;
  }

  return payload;
}

function totalInputTokens(
  uncachedInputTokens: number | undefined,
  cacheCreationInputTokens: number | undefined,
  cacheReadInputTokens: number | undefined,
): number | undefined {
  if (uncachedInputTokens === undefined) {
    return undefined;
  }
  return (
    uncachedInputTokens
    + (cacheCreationInputTokens ?? 0)
    + (cacheReadInputTokens ?? 0)
  );
}

function cachedInputTokens(
  cacheCreationInputTokens: number | undefined,
  cacheReadInputTokens: number | undefined,
): number | undefined {
  if (cacheCreationInputTokens === undefined && cacheReadInputTokens === undefined) {
    return undefined;
  }
  return (cacheCreationInputTokens ?? 0) + (cacheReadInputTokens ?? 0);
}

function providerFinishedMetadata(stopReason: string | undefined): Record<string, unknown> {
  const provider: Record<string, unknown> = {
    name: "anthropic",
  };

  if (stopReason !== undefined) {
    provider.stopReason = stopReason;
  }

  return provider;
}

function totalTokens(
  inputTokens: number | undefined,
  outputTokens: number | undefined,
): number | undefined {
  if (inputTokens === undefined || outputTokens === undefined) {
    return undefined;
  }

  return inputTokens + outputTokens;
}

function anthropicErrorCategory(
  error: AnthropicError | undefined,
  raw?: unknown,
): RunErrorCategory {
  const status = numericField(raw, "status");
  if (status === 401 || status === 403) {
    return "auth";
  }
  if (status === 429) {
    return "quota";
  }
  if (status !== undefined && status >= 500) {
    return "network";
  }

  const marker = `${error?.type ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (marker.includes("rate_limit") || marker.includes("quota")) {
    return "quota";
  }
  if (
    marker.includes("authentication") ||
    marker.includes("permission") ||
    marker.includes("api_key") ||
    marker.includes("api key") ||
    marker.includes("invalid api")
  ) {
    return "auth";
  }
  if (marker.includes("policy") || marker.includes("content")) {
    return "policy";
  }
  if (marker.includes("overloaded") || marker.includes("timeout") || marker.includes("network")) {
    return "network";
  }
  return "model";
}

function isRetryableAnthropicError(
  error: AnthropicError | undefined,
  raw?: unknown,
): boolean {
  const category = anthropicErrorCategory(error, raw);
  return category === "network" || category === "quota";
}

function anthropicProxyError(value: unknown): AnthropicProxyError | undefined {
  if (!isRecord(value) || typeof value.type === "string") {
    return undefined;
  }

  const error =
    anthropicErrorFromProxyDetails(value.details) ??
    anthropicErrorFromValue(value.error) ??
    anthropicErrorFromProxyFields(value);

  if (error === undefined) {
    return undefined;
  }

  return {
    error,
    raw: value,
  };
}

function anthropicErrorFromProxyDetails(value: unknown): AnthropicError | undefined {
  if (typeof value !== "string" && !isRecord(value)) {
    return undefined;
  }

  const parsed = typeof value === "string" ? parseJSON(value) : value;
  if (!isRecord(parsed)) {
    return undefined;
  }

  return anthropicErrorFromValue(parsed.error) ?? anthropicErrorFromValue(parsed);
}

function anthropicErrorFromValue(value: unknown): AnthropicError | undefined {
  if (isRecord(value)) {
    const type = stringField(value, "type");
    const message = stringField(value, "message");
    if (type !== undefined || message !== undefined) {
      return { type: type ?? inferredAnthropicErrorType(message), message };
    }
    return undefined;
  }

  if (typeof value === "string" && value.length > 0) {
    return { type: inferredAnthropicErrorType(value), message: value };
  }

  return undefined;
}

function inferredAnthropicErrorType(message: string | undefined): string | undefined {
  const marker = message?.toLowerCase() ?? "";
  if (marker.includes("api key") || marker.includes("api_key") || marker.includes("invalid api")) {
    return "invalid_api_key";
  }

  return undefined;
}

function anthropicErrorFromProxyFields(value: Record<string, unknown>): AnthropicError | undefined {
  const message =
    stringField(value, "message") ??
    (typeof value.error === "string" ? value.error : undefined);

  if (message === undefined) {
    return undefined;
  }

  return {
    type: stringField(value, "code") ?? statusCode(value.status) ?? "anthropic_proxy_error",
    message,
  };
}

function textIdFromBlock(messageId: string | undefined, index: number): string {
  return `txt_${stableMessagePart(messageId)}_${index}`;
}

function reasoningIdFromBlock(messageId: string | undefined, index: number): string {
  return `rsn_${stableMessagePart(messageId)}_${index}`;
}

function stableMessagePart(messageId: string | undefined): string {
  return messageId ?? "anthropic_message";
}

function toolCallIdFromBlock(
  block: Extract<AnthropicContentBlock, { type: "tool_use" }>,
  index: number,
): string {
  return block.id ?? `anthropic_tool_${index}`;
}

function isKnownAnthropicStreamChunk(
  value: AnthropicStreamRecord,
): value is AnthropicKnownMessagesStreamChunk {
  switch (value.type) {
    case "message_start":
    case "content_block_start":
    case "content_block_delta":
    case "content_block_stop":
    case "message_delta":
    case "message_stop":
    case "error":
    case "ping":
      return true;
    default:
      return false;
  }
}

function isAnthropicStreamRecord(value: unknown): value is AnthropicStreamRecord {
  return isRecord(value) && typeof value.type === "string";
}

function isEmptyRecord(value: unknown): boolean {
  return isRecord(value) && Object.keys(value).length === 0;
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

function numericField(value: unknown, field: string): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const fieldValue = value[field];
  return typeof fieldValue === "number" ? fieldValue : undefined;
}

function statusCode(value: unknown): string | undefined {
  return typeof value === "number" ? `http_${value}` : undefined;
}

function parseJSON(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
