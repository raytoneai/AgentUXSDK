import {
  normalizeAgentUXAdapterChunks,
  normalizeAgentUXAdapterError,
  normalizeAgentUXAdapterInput,
  parseBufferedToolCallArgs,
  usageFromTokenCounts,
  type AgentUXAdapterContext,
  type AgentUXNormalizedAdapterChunk,
} from "@agent-ux/adapters-core";
import type { AgentUXEvent, RunErrorCategory } from "@agent-ux/protocol";

import {
  DEMO_OPENROUTER_TOOL_NAME,
  type OpenRouterChatCompletionChunk,
  type OpenRouterReasoningDetail,
  type OpenRouterStreamError,
  type OpenRouterUsage,
} from "./openrouter";

export const OPENROUTER_TEXT_ID = "openrouter_text";
export const OPENROUTER_MESSAGE_ID = "openrouter_message";
export const OPENROUTER_REASONING_ID = "rsn_openrouter";

export type OpenRouterAdapterOptions = {
  model: string;
  providerName?: string;
  title?: string;
  executeDemoTools?: boolean;
  demoToolExecutor?: DemoOpenRouterToolExecutor;
};

export type DemoOpenRouterToolResult = {
  result: unknown;
  resultPreview: string;
};

export type DemoOpenRouterToolExecutor = (args: unknown) => DemoOpenRouterToolResult;

type OpenRouterToolCallState = {
  indexKey: string;
  toolCallId: string;
  name: string;
  argsText: string;
  started: boolean;
  completed: boolean;
};

type OpenRouterRunFinishState = {
  finishReason?: string;
  nativeFinishReason?: string;
  provider?: string;
  systemFingerprint?: string;
  serviceTier?: string;
  model?: string;
  outputText: string;
};

export async function* streamOpenRouterAgentUXEvents(
  input: AsyncIterable<OpenRouterChatCompletionChunk> | Iterable<OpenRouterChatCompletionChunk>,
  context: AgentUXAdapterContext,
  options: OpenRouterAdapterOptions,
): AsyncIterable<AgentUXEvent> {
  yield* normalizeAgentUXAdapterChunks(
    toOpenRouterNormalizedAdapterChunks(input, options),
    context,
  );
}

export async function* toOpenRouterNormalizedAdapterChunks(
  input: AsyncIterable<OpenRouterChatCompletionChunk> | Iterable<OpenRouterChatCompletionChunk>,
  options: OpenRouterAdapterOptions,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  let usage: OpenRouterUsage | undefined;
  let awaitingApproval = false;
  let reasoningStarted = false;
  const toolCalls = new Map<string, OpenRouterToolCallState>();
  const finishState: OpenRouterRunFinishState = {
    model: options.model,
    outputText: "",
  };

  yield {
    type: "run.started",
    payload: {
      title: options.title ?? "OpenRouter chat",
      metadata: {
        provider: {
          name: options.providerName ?? "openrouter",
          model: options.model,
        },
      },
    },
  };

  try {
    for await (const chunk of normalizeAgentUXAdapterInput(input)) {
      if (chunk.error) {
        yield openRouterErrorChunk(chunk.error);
        return;
      }

      if (chunk.usage) {
        usage = chunk.usage;
      }
      updateOpenRouterFinishState(finishState, chunk);

      for (const choice of chunk.choices ?? []) {
        updateOpenRouterChoiceFinishState(finishState, choice);
        const reasoningChunks = openRouterReasoningChunks(choice.delta);
        for (const reasoningChunk of reasoningChunks) {
          if (!reasoningStarted) {
            reasoningStarted = true;
            yield {
              type: "reasoning.status",
              payload: {
                reasoningId: OPENROUTER_REASONING_ID,
                status: "thinking",
                label: "Reasoning",
              },
            };
          }
          if (reasoningChunk) {
            yield reasoningChunk;
          }
        }

        const content = choice.delta?.content;
        if (typeof content === "string" && content.length > 0) {
          finishState.outputText += content;
          yield {
            type: "text.delta",
            messageId: OPENROUTER_MESSAGE_ID,
            payload: {
              textId: OPENROUTER_TEXT_ID,
              delta: content,
            },
          };
        }

        for (const toolCall of choice.delta?.tool_calls ?? []) {
          const indexKey = toolIndexKey(choice.index, toolCall.index);
          const existing = toolCalls.get(indexKey);
          const toolCallId = toolCall.id ?? existing?.toolCallId ?? indexKey;
          const name = toolCall.function?.name ?? existing?.name ?? "tool_call";
          const nextState: OpenRouterToolCallState = {
            indexKey,
            toolCallId,
            name,
            argsText: existing?.argsText ?? "",
            started: existing?.started ?? false,
            completed: existing?.completed ?? false,
          };
          toolCalls.set(indexKey, nextState);

          if (!nextState.started) {
            nextState.started = true;
            yield {
              type: "tool.call.started",
              payload: {
                toolCallId,
                name,
                title: name,
                safety: options.executeDemoTools && name === DEMO_OPENROUTER_TOOL_NAME
                  ? "safe"
                  : "needs_approval",
              },
            };
          }

          const argsDelta = toolCall.function?.arguments;
          if (typeof argsDelta === "string" && argsDelta.length > 0) {
            nextState.argsText += argsDelta;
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

        if (choice.finish_reason === "tool_calls") {
          for (const toolCall of toolCalls.values()) {
            if (!toolCall.completed) {
              toolCall.completed = true;
              for (const chunk of completeOpenRouterToolCall(toolCall, options)) {
                if (chunk.type === "tool.call.awaiting_approval") {
                  awaitingApproval = true;
                }
                yield chunk;
              }
            }
          }
        }
      }
    }

    if (reasoningStarted) {
      yield {
        type: "reasoning.finished",
        payload: {
          reasoningId: OPENROUTER_REASONING_ID,
        },
      };
    }

    if (finishState.finishReason === "length" && isEmptyOutput(finishState.outputText)) {
      yield {
        type: "run.error",
        payload: {
          code: "MODEL_OUTPUT_TRUNCATED",
          category: "model",
          retryable: false,
          userMessage: "The model output was truncated before producing a usable answer.",
          developerMessage: "OpenRouter returned finish_reason=length before emitting usable output.",
          metadata: openRouterRunMetadata(options, finishState, { truncated: true }),
        },
      };
      return;
    }

    if (finishState.finishReason === "content_filter") {
      yield {
        type: "run.error",
        payload: {
          code: "MODEL_OUTPUT_FILTERED",
          category: "policy",
          retryable: false,
          userMessage: "The model response was blocked by a content policy.",
          developerMessage: "OpenRouter returned finish_reason=content_filter.",
          metadata: {
            provider: {
              name: "openrouter",
              model: finishState.model ?? options.model,
              finishReason: "content_filter",
            },
          },
        },
      };
      return;
    }

    if (!awaitingApproval) {
      yield {
        type: "run.finished",
        payload: runFinishedPayload(usage, options, finishState),
      };
    }
  } catch (error) {
    yield openRouterErrorChunk(error);
  }
}

function openRouterReasoningChunks(
  delta: NonNullable<OpenRouterChatCompletionChunk["choices"]>[number]["delta"] | undefined,
): Array<AgentUXNormalizedAdapterChunk | undefined> {
  if (!delta) {
    return [];
  }

  const chunks: Array<AgentUXNormalizedAdapterChunk | undefined> = [];

  if (
    (typeof delta.reasoning === "string" && delta.reasoning.length > 0) ||
    (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0)
  ) {
    chunks.push(undefined);
  }

  for (const detail of reasoningDetails(delta.reasoning_details)) {
    const kind = reasoningDetailKind(detail);
    if (kind === "summary") {
      const summary = reasoningDetailText(detail);
      if (summary !== undefined && summary.length > 0) {
        chunks.push({
          type: "reasoning.summary",
          payload: {
            reasoningId: OPENROUTER_REASONING_ID,
            summary,
            kind: "summary",
            format: "markdown",
          },
        });
        continue;
      }
    }

    chunks.push(undefined);
  }

  return chunks;
}

function reasoningDetails(value: unknown): OpenRouterReasoningDetail[] {
  if (Array.isArray(value)) {
    return value.filter(isRecord);
  }

  return isRecord(value) ? [value] : [];
}

function reasoningDetailKind(detail: OpenRouterReasoningDetail): "summary" | "raw" | "encrypted" {
  const type = typeof detail.type === "string" ? detail.type.toLowerCase() : "";
  if (type.includes("summary")) {
    return "summary";
  }
  if (type.includes("encrypted")) {
    return "encrypted";
  }
  return "raw";
}

function reasoningDetailText(detail: OpenRouterReasoningDetail): string | undefined {
  if (typeof detail.summary === "string") {
    return detail.summary;
  }
  if (typeof detail.text === "string") {
    return detail.text;
  }
  return undefined;
}

function* completeOpenRouterToolCall(
  toolCall: OpenRouterToolCallState,
  options: OpenRouterAdapterOptions,
): Iterable<AgentUXNormalizedAdapterChunk> {
  const parsedArgs = parseToolArgs(toolCall);
  const args = parsedArgs.ok ? parsedArgs.value : undefined;

  if (options.executeDemoTools && toolCall.name === DEMO_OPENROUTER_TOOL_NAME) {
    const runningPayload: Extract<
      AgentUXNormalizedAdapterChunk,
      { type: "tool.call.running" }
    >["payload"] = {
      toolCallId: toolCall.toolCallId,
    };
    if (args !== undefined) {
      runningPayload.args = args;
    }

    yield {
      type: "tool.call.running",
      payload: runningPayload,
    };

    try {
      // Real apps should use a tool registry keyed by name instead of branching
      // on provider tool names inside the stream adapter.
      const result = (options.demoToolExecutor ?? executeDemoOpenRouterTool)(args);
      yield {
        type: "tool.call.result",
        payload: {
          toolCallId: toolCall.toolCallId,
          result: result.result,
          resultPreview: result.resultPreview,
        },
      };
      yield {
        type: "tool.call.finished",
        payload: {
          toolCallId: toolCall.toolCallId,
          status: "success",
        },
      };
    } catch (error) {
      yield {
        type: "tool.call.error",
        payload: demoToolErrorPayload(toolCall.toolCallId, error),
      };
      yield {
        type: "tool.call.finished",
        payload: {
          toolCallId: toolCall.toolCallId,
          status: "error",
        },
      };
    }

    return;
  }

  const awaitingPayload: Extract<
    AgentUXNormalizedAdapterChunk,
    { type: "tool.call.awaiting_approval" }
  >["payload"] = {
    toolCallId: toolCall.toolCallId,
    prompt: "Tool call is ready for application execution.",
  };
  if (parsedArgs.ok) {
    awaitingPayload.argsPreview = parsedArgs.value;
  }

  yield {
    type: "tool.call.awaiting_approval",
    payload: awaitingPayload,
  };
}

function demoToolErrorPayload(
  toolCallId: string,
  error: unknown,
): Extract<AgentUXNormalizedAdapterChunk, { type: "tool.call.error" }>["payload"] {
  const developerMessage = error instanceof Error ? error.message : String(error);
  const raw = error instanceof Error
    ? { name: error.name, message: error.message }
    : error;

  return {
    toolCallId,
    code: "DEMO_TOOL_ERROR",
    retryable: false,
    userMessage: "The demo tool failed.",
    developerMessage,
    raw,
  };
}

export function executeDemoOpenRouterTool(args: unknown): DemoOpenRouterToolResult {
  const query = isRecord(args) && typeof args.query === "string"
    ? args.query
    : "Agent UX";

  return {
    result: {
      query,
      note: "Agent UX maps provider tool calls into canonical tool.call.* events before UI state updates.",
    },
    resultPreview: `Demo note for ${query}`,
  };
}

function parseToolArgs(
  toolCall: OpenRouterToolCallState,
): ReturnType<typeof parseBufferedToolCallArgs> {
  return parseBufferedToolCallArgs(new Map(), toolCall.toolCallId, toolCall.argsText);
}

function toolIndexKey(choiceIndex: number | undefined, toolIndex: number | undefined): string {
  return `openrouter_tool_${choiceIndex ?? 0}_${toolIndex ?? 0}`;
}

export function missingOpenRouterApiKeyChunk(): AgentUXNormalizedAdapterChunk {
  return missingProviderApiKeyChunk({
    providerId: "openrouter",
    providerLabel: "OpenRouter",
    envVarName: "OPENROUTER_API_KEY",
  });
}

export function missingProviderApiKeyChunk(options: {
  providerId: string;
  providerLabel: string;
  envVarName: string;
}): AgentUXNormalizedAdapterChunk {
  return {
    type: "run.error",
    payload: {
      code: `${options.providerId.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_API_KEY_MISSING`,
      category: "auth",
      retryable: false,
      userMessage: `Set ${options.envVarName} on the local server before starting a run.`,
      developerMessage: `Missing ${options.envVarName} for ${options.providerLabel}.`,
    },
  };
}

export function invalidRunRequestChunk(message: string): AgentUXNormalizedAdapterChunk {
  return {
    type: "run.error",
    payload: {
      code: "INVALID_RUN_REQUEST",
      category: "parser",
      retryable: false,
      userMessage: message,
    },
  };
}

export function resumeBufferMissChunk(runId: string): AgentUXNormalizedAdapterChunk {
  return {
    type: "run.error",
    payload: {
      code: "RUN_REPLAY_BUFFER_MISS",
      category: "network",
      retryable: true,
      userMessage: "This run is no longer available in the local replay buffer.",
      developerMessage: `No in-memory replay buffer exists for runId ${runId}.`,
    },
  };
}

function openRouterErrorChunk(error: unknown): AgentUXNormalizedAdapterChunk {
  const streamError = isOpenRouterStreamError(error) ? error : undefined;
  const category = openRouterErrorCategory(error);
  return {
    type: "run.error",
    payload: normalizeAgentUXAdapterError(error, {
      code: streamError?.code === undefined ? undefined : String(streamError.code),
      category,
      retryable: isRetryableOpenRouterError(error),
      userMessage: openRouterUserMessage(error, category),
      raw: error,
    }),
  };
}

function runFinishedPayload(
  usage: OpenRouterUsage | undefined,
  options: OpenRouterAdapterOptions,
  finishState: OpenRouterRunFinishState,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.finished" }>["payload"] {
  const metadata = openRouterRunMetadata(options, finishState);
  if (!usage) {
    return Object.keys(metadata).length > 0 ? { metadata } : {};
  }

  return {
    usage: usageFromTokenCounts({
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      reasoningTokens: usage.completion_tokens_details?.reasoning_tokens,
      cacheReadInputTokens: usage.prompt_tokens_details?.cached_tokens,
      cachedInputTokens: usage.prompt_tokens_details?.cached_tokens,
      totalTokens: usage.total_tokens,
      cost: numberValue(usage.cost),
      currency: usage.cost_details?.currency,
      webSearchRequests: usage.server_tool_use?.web_search_requests,
    }),
    metadata,
  };
}

function updateOpenRouterFinishState(
  state: OpenRouterRunFinishState,
  chunk: OpenRouterChatCompletionChunk,
): void {
  state.model = chunk.model ?? state.model;
  state.provider = chunk.provider ?? state.provider;
  state.systemFingerprint = chunk.system_fingerprint ?? state.systemFingerprint;
  state.serviceTier = chunk.service_tier ?? state.serviceTier;
}

function updateOpenRouterChoiceFinishState(
  state: OpenRouterRunFinishState,
  choice: NonNullable<OpenRouterChatCompletionChunk["choices"]>[number],
): void {
  if (typeof choice.finish_reason === "string") {
    state.finishReason = choice.finish_reason;
  }
  if (typeof choice.native_finish_reason === "string") {
    state.nativeFinishReason = choice.native_finish_reason;
  }
}

function openRouterRunMetadata(
  options: OpenRouterAdapterOptions,
  finishState: OpenRouterRunFinishState,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const provider: Record<string, unknown> = {
    name: options.providerName ?? "openrouter",
    model: finishState.model ?? options.model,
  };
  if (finishState.provider !== undefined) {
    provider.provider = finishState.provider;
  }
  if (finishState.systemFingerprint !== undefined) {
    provider.systemFingerprint = finishState.systemFingerprint;
  }
  if (finishState.serviceTier !== undefined) {
    provider.serviceTier = finishState.serviceTier;
  }
  if (finishState.finishReason !== undefined) {
    provider.finishReason = finishState.finishReason;
  }
  if (finishState.nativeFinishReason !== undefined) {
    provider.nativeFinishReason = finishState.nativeFinishReason;
  }

  const metadata: Record<string, unknown> = {
    ...extra,
    provider,
  };
  if (finishState.finishReason === "length" && !isEmptyOutput(finishState.outputText)) {
    metadata.truncated = true;
  }

  return metadata;
}

function isEmptyOutput(outputText: string): boolean {
  return outputText.trim().length === 0;
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function openRouterErrorCategory(error: unknown): RunErrorCategory {
  const status = errorStatus(error);
  if (status === 401 || status === 403) {
    return "auth";
  }
  if (status === 429) {
    return "quota";
  }
  if (status !== undefined && status >= 500) {
    return "network";
  }

  const marker = errorMarker(error);
  if (marker.includes("auth") || marker.includes("key")) {
    return "auth";
  }
  if (marker.includes("rate") || marker.includes("quota")) {
    return "quota";
  }
  if (marker.includes("policy") || marker.includes("content")) {
    return "policy";
  }
  if (marker.includes("timeout") || marker.includes("network")) {
    return "network";
  }
  return "model";
}

function openRouterUserMessage(error: unknown, category: RunErrorCategory): string {
  if (category === "quota") {
    return "The selected provider is rate limited right now. Try again shortly, choose another model, or configure your own OpenRouter key.";
  }
  if (category === "auth") {
    return "The OpenRouter request is not authorized. Check the server API key before retrying.";
  }
  if (category === "network") {
    return "The provider connection failed. Try again in a moment.";
  }
  if (category === "policy") {
    return "The provider blocked this response because of a content policy.";
  }

  const streamError = isOpenRouterStreamError(error) ? error : undefined;
  return typeof streamError?.message === "string" && streamError.message.trim().length > 0
    ? "The provider returned an error before it could answer."
    : "The OpenRouter request failed.";
}

function isRetryableOpenRouterError(error: unknown): boolean {
  const category = openRouterErrorCategory(error);
  return category === "quota" || category === "network";
}

function errorMarker(error: unknown): string {
  if (isOpenRouterStreamError(error)) {
    return `${error.code ?? ""} ${error.type ?? ""} ${error.message ?? ""}`.toLowerCase();
  }

  if (error instanceof Error) {
    const status = "status" in error ? String((error as { status?: unknown }).status ?? "") : "";
    const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
    return `${status} ${code} ${error.message}`.toLowerCase();
  }

  return String(error ?? "").toLowerCase();
}

function errorStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || !("status" in error)) {
    return undefined;
  }

  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function isOpenRouterStreamError(value: unknown): value is OpenRouterStreamError {
  return typeof value === "object" && value !== null && (
    "code" in value ||
    "type" in value ||
    "message" in value
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
