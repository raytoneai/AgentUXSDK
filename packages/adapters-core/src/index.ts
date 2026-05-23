import {
  AGENT_UX_EVENT_TYPES,
  buildAgentUXEvent,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
  type AgentUXEventByType,
  type AgentUXEventType,
  type AgentUXPayloadByType,
  type AgentUXUsage,
  type AgentUXVisibility,
  type RunErrorCategory,
  type RunErrorPayload,
  type TextFormat,
  type ToolCallRunningPayload,
} from "@agent-ux/protocol";

export type AgentUXAdapterInput<T = unknown> =
  | AsyncIterable<T>
  | Iterable<T>
  | ReadableStream<T>
  | T;

export type AgentUXVisibilityPolicy = {
  defaultVisibility?: AgentUXVisibility;
  unknownChunkVisibility?: Extract<AgentUXVisibility, "debug" | "hidden">;
};

export type AgentUXAdapterContext = {
  runId: string;
  threadId?: string;
  startingSeq?: number;
  now?: () => number;
  idFactory?: (prefix: string) => string;
  visibilityPolicy?: AgentUXVisibilityPolicy;
  reasoning?: ReasoningAdapterOptions;
};

export type ReasoningRequestPolicy =
  | { mode: "off" }
  | {
      mode: "effort";
      effort: "minimal" | "low" | "medium" | "high" | { provider: string; value: string };
    }
  | {
      mode: "budget";
      budget: { maxReasoningTokens: number; reserveOutputTokens?: number };
    }
  | { mode: "auto" };

export type ReasoningAdapterOptions = {
  reasoning?: ReasoningRequestPolicy;
  capture?: ReasoningCapturePolicy;
  excludeReasoning?: boolean;
};

export type ReasoningCapability = {
  emits: "none" | "status" | "summary" | "thinking" | "provider_raw" | "raw" | "encrypted";
  control: "none" | "effort" | "budget" | "effort-and-budget";
};

export type ReasoningCapturePolicy = {
  request: "off" | "status" | "summary" | "thinking";
  includeProviderRaw?: boolean;
  includeOpaqueContinuation?: boolean;
  persist?: "none" | "session" | "transcript";
};

export type AgentUXAdapterCapabilities = {
  textStreaming: boolean;
  toolCallStreaming: boolean;
  reasoningSummary: boolean;
  rawReasoning: boolean;
  encryptedReasoning: boolean;
  reasoning: ReasoningCapability;
  parallelToolCalls: boolean;
  structuredOutput: boolean;
  vision: boolean;
  audio: boolean;
};

export const emptyAgentUXAdapterCapabilities: AgentUXAdapterCapabilities = {
  textStreaming: false,
  toolCallStreaming: false,
  reasoningSummary: false,
  rawReasoning: false,
  encryptedReasoning: false,
  reasoning: { emits: "none", control: "none" },
  parallelToolCalls: false,
  structuredOutput: false,
  vision: false,
  audio: false,
};

export type AgentUXAdapter<TInput = AgentUXAdapterInput> = {
  name: string;
  capabilities: AgentUXAdapterCapabilities;
  toAgentUXEvents(input: TInput, context: AgentUXAdapterContext): AsyncIterable<AgentUXEvent>;
};

export type AgentUXAdapterEventChunk<TType extends AgentUXEventType = AgentUXEventType> = {
  type: TType;
  payload: AgentUXPayloadByType[TType];
  id?: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  ts?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXAdapterUnknownChunk = {
  type: "adapter.unknown";
  raw?: unknown;
  reason?: string;
  visibility?: Extract<AgentUXVisibility, "debug" | "hidden">;
};

export type AgentUXAdapterIgnoredChunk = {
  type: "adapter.ignored";
  raw?: unknown;
  reason?: string;
};

export type AgentUXAdapterEventChunks = {
  [TType in AgentUXEventType]: AgentUXAdapterEventChunk<TType>;
}[AgentUXEventType];

export type AgentUXNormalizedAdapterChunk =
  | AgentUXAdapterEventChunks
  | AgentUXAdapterUnknownChunk
  | AgentUXAdapterIgnoredChunk;

export type AgentUXAdapterEventOptions = {
  id?: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  ts?: number;
  visibility?: AgentUXVisibility;
};

export type AgentUXAdapterEventFactory = {
  nextSeq(): number;
  createMeta(prefix: string, options?: AgentUXAdapterEventOptions): AgentUXEventBuilderMeta;
  createEvent<TType extends AgentUXEventType>(
    type: TType,
    payload: AgentUXPayloadByType[TType],
    options?: AgentUXAdapterEventOptions,
  ): AgentUXEventByType<TType>;
};

export type ToolCallArgsParseResult =
  | { ok: true; value: unknown; raw: string }
  | { ok: false; raw: string; error?: unknown };

export type NormalizeAgentUXAdapterChunksOptions = {
  synthesizeRunStarted?: boolean;
  /**
   * @deprecated Use finishOpenTextOnRunTerminal. This legacy alias now applies to
   * both run.finished and run.error terminal chunks.
   */
  finishOpenTextOnRunFinished?: boolean;
  /**
   * When true, synthesized open text items are closed before run.finished or
   * run.error is emitted. Defaults to true.
   */
  finishOpenTextOnRunTerminal?: boolean;
  defaultTextFormat?: TextFormat;
  onUnknownChunk?: (chunk: AgentUXAdapterUnknownChunk) => void;
};

export type NormalizeAgentUXAdapterErrorOptions = {
  code?: string;
  category?: RunErrorCategory;
  retryable?: boolean;
  userMessage?: string;
  developerMessage?: string;
  raw?: unknown;
};

export class AgentUXReasoningPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentUXReasoningPolicyError";
  }
}

const AGENT_UX_EVENT_TYPE_SET = new Set<string>(AGENT_UX_EVENT_TYPES);

export function defineAgentUXAdapter<TInput>(adapter: AgentUXAdapter<TInput>): AgentUXAdapter<TInput> {
  return adapter;
}

export function isReasoningRequestPolicySupported(
  policy: ReasoningRequestPolicy | undefined,
  capability: ReasoningCapability,
): boolean {
  if (!policy || policy.mode === "auto" || policy.mode === "off") {
    return true;
  }

  if (policy.mode === "effort") {
    return capability.control === "effort" || capability.control === "effort-and-budget";
  }

  return capability.control === "budget" || capability.control === "effort-and-budget";
}

export function assertReasoningRequestPolicySupported(
  policy: ReasoningRequestPolicy | undefined,
  capability: ReasoningCapability,
): void {
  if (isReasoningRequestPolicySupported(policy, capability)) {
    return;
  }

  const requested = policy?.mode === "budget" ? "budget" : "effort";
  throw new AgentUXReasoningPolicyError(
    `Adapter does not support ${requested} reasoning control.`,
  );
}

export function shouldCaptureProviderRawReasoning(
  policy?: ReasoningCapturePolicy,
): boolean {
  return policy?.request === "thinking" && policy.includeProviderRaw === true;
}

export async function* normalizeAgentUXAdapterInput<T>(
  input: AgentUXAdapterInput<T>,
): AsyncIterable<T> {
  if (isAsyncIterable<T>(input)) {
    for await (const value of input) {
      yield value;
    }
    return;
  }

  if (isReadableStream<T>(input)) {
    const reader = input.getReader();
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) {
          break;
        }
        yield result.value;
      }
    } finally {
      reader.releaseLock();
    }
    return;
  }

  if (isIterable<T>(input)) {
    for (const value of input) {
      yield value;
    }
    return;
  }

  yield input as T;
}

export async function collectAgentUXAdapterEvents<T>(
  input: AgentUXAdapterInput<T>,
): Promise<T[]> {
  const values: T[] = [];
  for await (const value of normalizeAgentUXAdapterInput(input)) {
    values.push(value);
  }
  return values;
}

export function createAgentUXAdapterEventFactory(
  context: AgentUXAdapterContext,
): AgentUXAdapterEventFactory {
  let seq = context.startingSeq ?? 0;
  let idCounter = 0;
  const now = context.now ?? Date.now;
  const idFactory =
    context.idFactory ??
    ((prefix: string) => {
      idCounter += 1;
      return `${prefix}_${idCounter}`;
    });

  const nextSeq = () => {
    seq += 1;
    return seq;
  };

  const createMeta = (
    prefix: string,
    options: AgentUXAdapterEventOptions = {},
  ): AgentUXEventBuilderMeta => {
    const meta: AgentUXEventBuilderMeta = {
      id: options.id ?? idFactory(prefix),
      runId: context.runId,
      seq: nextSeq(),
      ts: options.ts ?? now(),
    };
    const threadId = options.threadId ?? context.threadId;
    const visibility = options.visibility ?? context.visibilityPolicy?.defaultVisibility;

    if (threadId !== undefined) {
      meta.threadId = threadId;
    }
    if (options.messageId !== undefined) {
      meta.messageId = options.messageId;
    }
    if (options.parentId !== undefined) {
      meta.parentId = options.parentId;
    }
    if (visibility !== undefined) {
      meta.visibility = visibility;
    }

    return meta;
  };

  return {
    nextSeq,
    createMeta,
    createEvent<TType extends AgentUXEventType>(
      type: TType,
      payload: AgentUXPayloadByType[TType],
      options: AgentUXAdapterEventOptions = {},
    ): AgentUXEventByType<TType> {
      return buildAgentUXEvent(type, createMeta(eventIdPrefix(type), options), payload);
    },
  };
}

export async function* normalizeAgentUXAdapterChunks(
  input: AgentUXAdapterInput<AgentUXNormalizedAdapterChunk>,
  context: AgentUXAdapterContext,
  options: NormalizeAgentUXAdapterChunksOptions = {},
): AsyncIterable<AgentUXEvent> {
  const factory = createAgentUXAdapterEventFactory(context);
  const synthesizeRunStarted = options.synthesizeRunStarted ?? true;
  const finishOpenTextOnRunTerminal =
    options.finishOpenTextOnRunTerminal ?? options.finishOpenTextOnRunFinished ?? true;
  const defaultTextFormat = options.defaultTextFormat ?? "markdown";
  const toolArgsById = new Map<string, string>();
  const defaultMessageIdByVisibility = new Map<string, string>();
  const openTexts = new Map<
    string,
    {
      messageId?: string;
      parentId?: string;
      visibility?: AgentUXVisibility;
    }
  >();
  let runStarted = false;

  const ensureRunStarted = function* (): Iterable<AgentUXEvent> {
    if (!runStarted && synthesizeRunStarted) {
      runStarted = true;
      yield factory.createEvent("run.started", {});
    }
  };

  for await (const chunk of normalizeAgentUXAdapterInput(input)) {
    if (!isRecord(chunk) || typeof chunk.type !== "string") {
      options.onUnknownChunk?.({
        type: "adapter.unknown",
        raw: chunk,
        reason: "chunk does not use the normalized adapter contract",
      });
      continue;
    }

    if (chunk.type === "adapter.ignored") {
      continue;
    }

    if (chunk.type === "adapter.unknown" || !AGENT_UX_EVENT_TYPE_SET.has(chunk.type)) {
      options.onUnknownChunk?.({
        type: "adapter.unknown",
        raw: "raw" in chunk ? chunk.raw : chunk,
        reason: "reason" in chunk && typeof chunk.reason === "string" ? chunk.reason : undefined,
        visibility:
          "visibility" in chunk && (chunk.visibility === "debug" || chunk.visibility === "hidden")
            ? chunk.visibility
            : context.visibilityPolicy?.unknownChunkVisibility,
      });
      continue;
    }

    const eventChunk = chunk as AgentUXAdapterEventChunks;

    if (eventChunk.type === "run.started") {
      runStarted = true;
      yield factory.createEvent("run.started", eventChunk.payload, eventOptions(eventChunk));
      continue;
    }

    yield* ensureRunStarted();

    if (eventChunk.type === "text.delta") {
      const textId = eventChunk.payload.textId;
      let textMeta = openTexts.get(textId);
      if (!textMeta) {
        textMeta = {
          messageId:
            eventChunk.messageId ??
            defaultMessageIdForVisibility(
              eventChunk.visibility ?? context.visibilityPolicy?.defaultVisibility ?? "user",
              defaultMessageIdByVisibility,
              context,
            ),
          parentId: eventChunk.parentId,
          visibility: eventChunk.visibility ?? context.visibilityPolicy?.defaultVisibility,
        };
        openTexts.set(textId, textMeta);
        yield factory.createEvent(
          "text.started",
          { textId, role: "assistant", format: defaultTextFormat },
          textEventOptions(eventChunk, textMeta),
        );
      }

      yield factory.createEvent(
        "text.delta",
        eventChunk.payload,
        textEventOptions(eventChunk, textMeta),
      );
      continue;
    }

    if (eventChunk.type === "text.finished") {
      const textMeta = openTexts.get(eventChunk.payload.textId);
      openTexts.delete(eventChunk.payload.textId);
      yield factory.createEvent(
        "text.finished",
        eventChunk.payload,
        textEventOptions(eventChunk, textMeta),
      );
      continue;
    }

    if (eventChunk.type === "tool.call.args.delta") {
      if (eventChunk.payload.format === "json-fragment") {
        parseBufferedToolCallArgs(
          toolArgsById,
          eventChunk.payload.toolCallId,
          eventChunk.payload.delta,
        );
      }
      yield factory.createEvent(eventChunk.type, eventChunk.payload, eventOptions(eventChunk));
      continue;
    }

    if (eventChunk.type === "tool.call.running") {
      const payload = withParsedToolArgs(eventChunk.payload, toolArgsById);
      yield factory.createEvent(eventChunk.type, payload, eventOptions(eventChunk));
      continue;
    }

    if (isTerminalRunChunk(eventChunk) && finishOpenTextOnRunTerminal) {
      for (const [textId, textMeta] of openTexts) {
        yield factory.createEvent(
          "text.finished",
          { textId },
          {
            messageId: textMeta.messageId,
            parentId: textMeta.parentId,
            visibility: textMeta.visibility,
          },
        );
      }
      openTexts.clear();
    }

    yield factory.createEvent(
      eventChunk.type,
      eventChunk.payload as AgentUXPayloadByType[typeof eventChunk.type],
      eventOptions(eventChunk),
    );
  }
}

export function parseBufferedToolCallArgs(
  buffers: Map<string, string>,
  toolCallId: string,
  delta = "",
): ToolCallArgsParseResult {
  const raw = `${buffers.get(toolCallId) ?? ""}${delta}`;
  buffers.set(toolCallId, raw);

  try {
    return { ok: true, value: JSON.parse(raw), raw };
  } catch {
    return { ok: false, raw };
  }
}

export function normalizeAgentUXAdapterError(
  error: unknown,
  options: NormalizeAgentUXAdapterErrorOptions = {},
): RunErrorPayload {
  const payload: RunErrorPayload = {
    code: options.code ?? extractStringField(error, "code") ?? "ADAPTER_ERROR",
    category: options.category ?? "unknown",
    retryable: options.retryable ?? false,
    userMessage: options.userMessage ?? "The model request failed.",
  };
  const developerMessage = options.developerMessage ?? extractDeveloperMessage(error);
  const raw = options.raw ?? error;

  if (developerMessage !== undefined) {
    payload.developerMessage = developerMessage;
  }
  if (raw !== undefined) {
    payload.raw = raw;
  }

  return payload;
}

export function usageFromTokenCounts(input: {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
  cachedInputTokens?: number;
  totalTokens?: number;
  cost?: number;
  currency?: string;
  webSearchRequests?: number;
}): AgentUXUsage {
  const usage: AgentUXUsage = {};

  if (input.inputTokens !== undefined) {
    usage.inputTokens = input.inputTokens;
  }
  if (input.outputTokens !== undefined) {
    usage.outputTokens = input.outputTokens;
  }
  if (input.reasoningTokens !== undefined) {
    usage.reasoningTokens = input.reasoningTokens;
  }
  if (input.cacheCreationInputTokens !== undefined) {
    usage.cacheCreationInputTokens = input.cacheCreationInputTokens;
  }
  if (input.cacheReadInputTokens !== undefined) {
    usage.cacheReadInputTokens = input.cacheReadInputTokens;
  }
  if (input.cachedInputTokens !== undefined) {
    usage.cachedInputTokens = input.cachedInputTokens;
  }
  if (input.totalTokens !== undefined) {
    usage.totalTokens = input.totalTokens;
  }
  if (input.cost !== undefined) {
    usage.cost = input.cost;
  }
  if (input.currency !== undefined) {
    usage.currency = input.currency;
  }
  if (input.webSearchRequests !== undefined) {
    usage.webSearchRequests = input.webSearchRequests;
  }

  return usage;
}

function withParsedToolArgs(
  payload: ToolCallRunningPayload,
  buffers: Map<string, string>,
): ToolCallRunningPayload {
  if (payload.args !== undefined) {
    return payload;
  }

  const parsed = parseBufferedToolCallArgs(buffers, payload.toolCallId);
  if (!parsed.ok) {
    return payload;
  }

  return { ...payload, args: parsed.value };
}

function eventOptions(chunk: AgentUXAdapterEventChunk): AgentUXAdapterEventOptions {
  return {
    id: chunk.id,
    threadId: chunk.threadId,
    messageId: chunk.messageId,
    parentId: chunk.parentId,
    ts: chunk.ts,
    visibility: chunk.visibility,
  };
}

function textEventOptions(
  chunk: AgentUXAdapterEventChunk,
  textMeta:
    | {
        messageId?: string;
        parentId?: string;
        visibility?: AgentUXVisibility;
      }
    | undefined,
): AgentUXAdapterEventOptions {
  return {
    id: chunk.id,
    threadId: chunk.threadId,
    messageId: chunk.messageId ?? textMeta?.messageId,
    parentId: chunk.parentId ?? textMeta?.parentId,
    ts: chunk.ts,
    visibility: chunk.visibility ?? textMeta?.visibility,
  };
}

function defaultMessageIdForVisibility(
  visibility: AgentUXVisibility,
  ids: Map<string, string>,
  context: AgentUXAdapterContext,
): string {
  const existing = ids.get(visibility);
  if (existing) {
    return existing;
  }

  const generatedId = context.idFactory?.(`msg_${visibility}`);
  const id = generatedId === undefined ? `msg_${visibility}` : `${generatedId}_${visibility}`;
  ids.set(visibility, id);
  return id;
}

function isTerminalRunChunk(
  chunk: AgentUXAdapterEventChunks,
): chunk is Extract<AgentUXAdapterEventChunks, { type: "run.finished" | "run.error" }> {
  return chunk.type === "run.finished" || chunk.type === "run.error";
}

function eventIdPrefix(type: AgentUXEventType): string {
  return `evt_${type.replaceAll(".", "_")}`;
}

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return isRecord(value) && Symbol.asyncIterator in value;
}

function isIterable<T>(value: unknown): value is Iterable<T> {
  return typeof value !== "string" && isRecord(value) && Symbol.iterator in value;
}

function isReadableStream<T>(value: unknown): value is ReadableStream<T> {
  return isRecord(value) && typeof value.getReader === "function";
}

function isRecord(value: unknown): value is Record<string | symbol, unknown> {
  return typeof value === "object" && value !== null;
}

function extractDeveloperMessage(error: unknown): string | undefined {
  if (error instanceof Error) {
    return error.message;
  }

  return extractStringField(error, "message");
}

function extractStringField(value: unknown, field: string): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const fieldValue = value[field];
  return typeof fieldValue === "string" ? fieldValue : undefined;
}
