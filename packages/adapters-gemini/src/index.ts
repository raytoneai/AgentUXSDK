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

type GeminiUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
};

type GeminiError = {
  code?: string | number;
  status?: string;
  message?: string;
  details?: unknown[];
};

type GeminiProxyError = {
  error: GeminiError;
  raw: unknown;
};

type GeminiFunctionCall = {
  id?: string;
  name?: string;
  args?: unknown;
};

type GeminiPart = {
  text?: string;
  functionCall?: GeminiFunctionCall;
};

type GeminiCandidate = {
  content?: {
    parts?: GeminiPart[];
  };
  finishReason?: string;
};

type GeminiGenerateContentResponseChunk = {
  candidates?: GeminiCandidate[];
  usageMetadata?: GeminiUsageMetadata;
  responseId?: string;
  modelVersion?: string;
};

export const geminiAdapterCapabilities: AgentUXAdapterCapabilities = {
  ...emptyAgentUXAdapterCapabilities,
  textStreaming: true,
  toolCallStreaming: true,
  reasoning: { emits: "none", control: "none" },
  parallelToolCalls: true,
  structuredOutput: true,
};

export const geminiAdapter = defineAgentUXAdapter<AgentUXAdapterInput<unknown>>({
  name: "gemini",
  capabilities: geminiAdapterCapabilities,
  async *toAgentUXEvents(input, context) {
    yield* normalizeAgentUXAdapterChunks(toGeminiNormalizedAdapterChunks(input), context);
  },
});

export async function* toGeminiNormalizedAdapterChunks(
  input: AgentUXAdapterInput<unknown>,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  const toolArgsById = new Map<string, string>();
  const startedToolCalls = new Set<string>();
  const finishedToolCalls = new Set<string>();
  let responseId: string | undefined;
  let model: string | undefined;
  let usageMetadata: GeminiUsageMetadata | undefined;
  let finishReason: string | undefined;
  let runStarted = false;
  let runFinished = false;

  const mergeUsage = (usage: GeminiUsageMetadata | undefined) => {
    if (usage === undefined) {
      return;
    }
    usageMetadata = {
      ...usageMetadata,
      ...definedUsageFields(usage),
    };
  };

  for await (const rawChunk of normalizeAgentUXAdapterInput(input)) {
    const proxyError = geminiProxyError(rawChunk);
    if (proxyError) {
      yield geminiRunErrorChunk(proxyError.error, proxyError.raw);
      continue;
    }

    if (!isRecord(rawChunk)) {
      yield {
        type: "adapter.unknown",
        raw: rawChunk,
        reason: "Gemini stream chunk must be an object",
      };
      continue;
    }

    if (!isGeminiGenerateContentResponseChunk(rawChunk)) {
      yield {
        type: "adapter.unknown",
        raw: "raw" in rawChunk ? rawChunk.raw : rawChunk,
        reason:
          typeof rawChunk.type === "string"
            ? `Unsupported Gemini stream chunk: ${rawChunk.type}`
            : "Unsupported Gemini stream chunk shape",
      };
      continue;
    }

    const chunk = rawChunk;
    responseId = chunk.responseId ?? responseId;
    model = chunk.modelVersion ?? model;

    if (!runStarted && (responseId !== undefined || model !== undefined)) {
      runStarted = true;
      yield {
        type: "run.started",
        payload: runStartedPayload(responseId, model),
      };
    }

    mergeUsage(chunk.usageMetadata);
    const candidateFinishReason = finishReasonFromCandidates(chunk.candidates);
    if (candidateFinishReason !== undefined) {
      finishReason = candidateFinishReason;
    }

    yield* candidateChunks(chunk.candidates, {
      responseId,
      toolArgsById,
      startedToolCalls,
      finishedToolCalls,
    });

    if (!runFinished && isTerminalGenerateContentChunk(chunk, candidateFinishReason)) {
      runFinished = true;
      yield {
        type: "run.finished",
        payload: runFinishedPayload(usageMetadata, finishReason),
      };
    }
  }
}

function* candidateChunks(
  candidates: GeminiCandidate[] | undefined,
  context: {
    responseId: string | undefined;
    toolArgsById: Map<string, string>;
    startedToolCalls: Set<string>;
    finishedToolCalls: Set<string>;
  },
): Iterable<AgentUXNormalizedAdapterChunk> {
  if (candidates === undefined) {
    yield { type: "adapter.ignored", reason: "Gemini chunk missing candidates" };
    return;
  }

  for (const [candidateIndex, candidate] of candidates.entries()) {
    const parts = candidate.content?.parts;
    if (parts === undefined) {
      continue;
    }

    for (const [partIndex, part] of parts.entries()) {
      if (typeof part.text === "string" && part.text.length > 0) {
        yield {
          type: "text.delta",
          messageId: messageIdFromResponse(context.responseId),
          payload: {
            textId: textIdFromResponse(context.responseId, candidateIndex),
            delta: part.text,
          },
        };
      }

      if (part.functionCall !== undefined) {
        yield* functionCallChunks(part.functionCall, candidateIndex, partIndex, context);
      }
    }
  }
}

function* functionCallChunks(
  functionCall: GeminiFunctionCall,
  candidateIndex: number,
  partIndex: number,
  context: {
    toolArgsById: Map<string, string>;
    startedToolCalls: Set<string>;
    finishedToolCalls: Set<string>;
  },
): Iterable<AgentUXNormalizedAdapterChunk> {
  const toolCallId = toolCallIdFromFunctionCall(functionCall, candidateIndex, partIndex);
  const name = functionCall.name ?? "gemini_tool";

  if (!context.startedToolCalls.has(toolCallId)) {
    context.startedToolCalls.add(toolCallId);
    yield {
      type: "tool.call.started",
      payload: {
        toolCallId,
        name,
        title: name,
        safety: "safe",
      },
    };
  }

  const argsDelta = functionCallArgsDelta(functionCall);
  if (argsDelta !== undefined) {
    parseBufferedToolCallArgs(context.toolArgsById, toolCallId, argsDelta);
    yield {
      type: "tool.call.args.delta",
      payload: {
        toolCallId,
        delta: argsDelta,
        format: "json-fragment",
      },
    };
  }

  if (isFunctionCallFinished(functionCall) && !context.finishedToolCalls.has(toolCallId)) {
    context.finishedToolCalls.add(toolCallId);
    yield toolAwaitingApprovalChunk(toolCallId, context.toolArgsById);
  }
}

function geminiRunErrorChunk(
  error: GeminiError | undefined,
  raw: unknown = error,
): AgentUXNormalizedAdapterChunk {
  return {
    type: "run.error",
    payload: normalizeAgentUXAdapterError(error, {
      code: geminiErrorCode(error),
      category: geminiErrorCategory(error, raw),
      retryable: isRetryableGeminiError(error, raw),
      userMessage: "The Gemini request failed.",
      raw,
    }),
  };
}

function runStartedPayload(
  responseId: string | undefined,
  model: string | undefined,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.started" }>["payload"] {
  const provider: Record<string, unknown> = {
    name: "gemini",
  };

  if (responseId !== undefined) {
    provider.responseId = responseId;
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

function runFinishedPayload(
  usage: GeminiUsageMetadata | undefined,
  finishReason: string | undefined,
): Extract<AgentUXNormalizedAdapterChunk, { type: "run.finished" }>["payload"] {
  const payload: Extract<
    AgentUXNormalizedAdapterChunk,
    { type: "run.finished" }
  >["payload"] = {
    metadata: {
      provider: providerFinishedMetadata(finishReason),
    },
  };

  const usagePayload = usageFromTokenCounts({
    inputTokens: usage?.promptTokenCount,
    outputTokens: usage?.candidatesTokenCount,
    reasoningTokens: usage?.thoughtsTokenCount,
    totalTokens: usage?.totalTokenCount,
  });

  if (Object.keys(usagePayload).length > 0) {
    payload.usage = usagePayload;
  }

  return payload;
}

function providerFinishedMetadata(finishReason: string | undefined): Record<string, unknown> {
  const provider: Record<string, unknown> = {
    name: "gemini",
  };

  if (finishReason !== undefined) {
    provider.finishReason = finishReason;
  }

  return provider;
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

function functionCallArgsDelta(functionCall: GeminiFunctionCall): string | undefined {
  if (functionCall.args !== undefined) {
    return JSON.stringify(functionCall.args);
  }
  return undefined;
}

function isFunctionCallFinished(functionCall: GeminiFunctionCall): boolean {
  return functionCall.args !== undefined;
}

function toolCallIdFromFunctionCall(
  functionCall: GeminiFunctionCall,
  candidateIndex: number,
  partIndex: number,
): string {
  if (functionCall.id !== undefined) {
    return functionCall.id;
  }
  if (functionCall.name !== undefined) {
    return `gemini_tool_${functionCall.name}_${candidateIndex}_${partIndex}`;
  }
  return `gemini_tool_call_${candidateIndex}_${partIndex}`;
}

function messageIdFromResponse(responseId: string | undefined): string {
  return `msg_${stableResponsePart(responseId)}`;
}

function textIdFromResponse(responseId: string | undefined, candidateIndex: number): string {
  return `txt_${stableResponsePart(responseId)}_${candidateIndex}`;
}

function stableResponsePart(responseId: string | undefined): string {
  return responseId ?? "gemini_response";
}

function definedUsageFields(usage: GeminiUsageMetadata): GeminiUsageMetadata {
  const defined: GeminiUsageMetadata = {};

  if (usage.promptTokenCount !== undefined) {
    defined.promptTokenCount = usage.promptTokenCount;
  }
  if (usage.candidatesTokenCount !== undefined) {
    defined.candidatesTokenCount = usage.candidatesTokenCount;
  }
  if (usage.thoughtsTokenCount !== undefined) {
    defined.thoughtsTokenCount = usage.thoughtsTokenCount;
  }
  if (usage.totalTokenCount !== undefined) {
    defined.totalTokenCount = usage.totalTokenCount;
  }

  return defined;
}

function finishReasonFromCandidates(candidates: GeminiCandidate[] | undefined): string | undefined {
  return candidates?.find((candidate) => typeof candidate.finishReason === "string")?.finishReason;
}

function isTerminalGenerateContentChunk(
  _chunk: GeminiGenerateContentResponseChunk,
  candidateFinishReason: string | undefined,
): boolean {
  return candidateFinishReason !== undefined;
}

function geminiErrorCode(error: GeminiError | undefined): string | undefined {
  const reason = geminiErrorDetailsReason(error);
  if (reason !== undefined) {
    return reason;
  }
  if (typeof error?.code === "string") {
    return error.code;
  }
  return error?.status ?? statusCode(error?.code);
}

function geminiErrorCategory(error: GeminiError | undefined, raw?: unknown): RunErrorCategory {
  const googleStatusCategory = googleErrorCategory(
    geminiErrorDetailsReason(error) ?? error?.status,
  );
  if (googleStatusCategory !== undefined) {
    return googleStatusCategory;
  }

  const status = numericField(raw, "status") ?? numericErrorCode(error);
  if (status === 401 || status === 403) {
    return "auth";
  }
  if (status === 429) {
    return "quota";
  }
  if (status !== undefined && status >= 500) {
    return "network";
  }

  const marker = `${error?.code ?? ""} ${error?.status ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (marker.includes("resource_exhausted") || /\brate(?:_| |-)limit\b/.test(marker) || marker.includes("quota")) {
    return "quota";
  }
  if (
    marker.includes("unauthenticated") ||
    marker.includes("permission") ||
    marker.includes("api_key") ||
    marker.includes("api key") ||
    marker.includes("auth")
  ) {
    return "auth";
  }
  if (marker.includes("policy") || marker.includes("safety") || marker.includes("content")) {
    return "policy";
  }
  if (
    marker.includes("unavailable") ||
    marker.includes("internal") ||
    marker.includes("deadline") ||
    marker.includes("timeout") ||
    marker.includes("network")
  ) {
    return "network";
  }
  return "model";
}

function googleErrorCategory(statusOrReason: string | undefined): RunErrorCategory | undefined {
  switch (statusOrReason) {
    case "UNAUTHENTICATED":
    case "PERMISSION_DENIED":
    case "API_KEY_INVALID":
      return "auth";
    case "RESOURCE_EXHAUSTED":
      return "quota";
    case "UNAVAILABLE":
    case "DEADLINE_EXCEEDED":
    case "INTERNAL":
      return "network";
    case "NOT_FOUND":
    case "INVALID_ARGUMENT":
      return "model";
    default:
      return undefined;
  }
}

function geminiErrorDetailsReason(error: GeminiError | undefined): string | undefined {
  for (const detail of error?.details ?? []) {
    if (isRecord(detail) && typeof detail.reason === "string") {
      return detail.reason;
    }
  }

  return undefined;
}

function numericErrorCode(error: GeminiError | undefined): number | undefined {
  return typeof error?.code === "number" ? error.code : undefined;
}

function isRetryableGeminiError(error: GeminiError | undefined, raw?: unknown): boolean {
  const category = geminiErrorCategory(error, raw);
  return category === "network" || category === "quota";
}

function geminiProxyError(value: unknown): GeminiProxyError | undefined {
  if (!isRecord(value) || typeof value.type === "string") {
    return undefined;
  }

  const error = geminiErrorFromValue(value.error) ?? geminiErrorFromProxyFields(value);
  if (error === undefined) {
    return undefined;
  }

  return {
    error,
    raw: value,
  };
}

function geminiErrorFromValue(value: unknown): GeminiError | undefined {
  if (isRecord(value)) {
    const code = stringOrNumberField(value, "code");
    const status = stringField(value, "status");
    const message = stringField(value, "message");
    const details = Array.isArray(value.details) ? value.details : undefined;
    if (code !== undefined || status !== undefined || message !== undefined || details !== undefined) {
      return { code, status, message, details };
    }
    return undefined;
  }

  if (typeof value === "string" && value.length > 0) {
    return { message: value };
  }

  return undefined;
}

function geminiErrorFromProxyFields(value: Record<string, unknown>): GeminiError | undefined {
  const message =
    stringField(value, "message") ??
    (typeof value.error === "string" ? value.error : undefined);

  if (message === undefined) {
    return undefined;
  }

  return {
    code: stringOrNumberField(value, "code") ?? statusCode(value.status),
    status: stringField(value, "status"),
    message,
  };
}

function isGeminiGenerateContentResponseChunk(
  value: Record<string, unknown>,
): value is GeminiGenerateContentResponseChunk {
  return (
    Array.isArray(value.candidates) ||
    isGeminiUsageMetadata(value.usageMetadata) ||
    typeof value.responseId === "string" ||
    typeof value.modelVersion === "string"
  );
}

function isGeminiUsageMetadata(value: unknown): value is GeminiUsageMetadata {
  return (
    isRecord(value) &&
    (typeof value.promptTokenCount === "number" ||
      typeof value.candidatesTokenCount === "number" ||
      typeof value.thoughtsTokenCount === "number" ||
      typeof value.totalTokenCount === "number")
  );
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

function stringOrNumberField(value: unknown, field: string): string | number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const fieldValue = value[field];
  return typeof fieldValue === "string" || typeof fieldValue === "number"
    ? fieldValue
    : undefined;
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
