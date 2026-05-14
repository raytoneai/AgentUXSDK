import {
  normalizeAgentUXAdapterChunks,
  normalizeAgentUXAdapterError,
  normalizeAgentUXAdapterInput,
  usageFromTokenCounts,
  type AgentUXAdapterContext,
  type AgentUXNormalizedAdapterChunk,
} from "@agent-ux/adapters-core";
import type { AgentUXEvent, RunErrorCategory } from "@agent-ux/protocol";

import type {
  OpenRouterChatCompletionChunk,
  OpenRouterStreamError,
  OpenRouterUsage,
} from "./openrouter";

export const OPENROUTER_TEXT_ID = "openrouter_text";
export const OPENROUTER_MESSAGE_ID = "openrouter_message";

export type OpenRouterAdapterOptions = {
  model: string;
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
      }
    }

    yield {
      type: "run.finished",
      payload: runFinishedPayload(usage),
    };
  } catch (error) {
    yield openRouterErrorChunk(error);
  }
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
