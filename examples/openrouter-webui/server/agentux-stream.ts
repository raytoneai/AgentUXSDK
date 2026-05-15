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
  type OpenRouterStreamError,
  type OpenRouterUsage,
} from "./openrouter";

export const OPENROUTER_TEXT_ID = "openrouter_text";
export const OPENROUTER_MESSAGE_ID = "openrouter_message";

export type OpenRouterAdapterOptions = {
  model: string;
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
  const toolCalls = new Map<string, OpenRouterToolCallState>();

  yield {
    type: "run.started",
    payload: {
      title: "OpenRouter chat",
      metadata: {
        provider: {
          name: "openrouter",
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

      for (const choice of chunk.choices ?? []) {
        const content = choice.delta?.content;
        if (typeof content === "string" && content.length > 0) {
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

    if (!awaitingApproval) {
      yield {
        type: "run.finished",
        payload: runFinishedPayload(usage),
      };
    }
  } catch (error) {
    yield openRouterErrorChunk(error);
  }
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
  return {
    type: "run.error",
    payload: {
      code: "OPENROUTER_API_KEY_MISSING",
      category: "auth",
      retryable: false,
      userMessage: "Set OPENROUTER_API_KEY on the local server before starting a run.",
      developerMessage: "Missing OPENROUTER_API_KEY.",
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
  return {
    type: "run.error",
    payload: normalizeAgentUXAdapterError(error, {
      code: streamError?.code === undefined ? undefined : String(streamError.code),
      category: openRouterErrorCategory(error),
      retryable: isRetryableOpenRouterError(error),
      userMessage: "The OpenRouter request failed.",
      raw: error,
    }),
  };
}

function runFinishedPayload(
  usage: OpenRouterUsage | undefined,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.finished" }>["payload"] {
  if (!usage) {
    return {};
  }

  return {
    usage: usageFromTokenCounts({
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
    }),
  };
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
