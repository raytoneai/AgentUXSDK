import {
  assertReasoningRequestPolicySupported,
  type ReasoningAdapterOptions,
  type ReasoningCapability,
  type ReasoningRequestPolicy,
} from "@agent-ux/adapters-core";

export const DEFAULT_OPENROUTER_MODEL = "deepseek/deepseek-v4-flash";

export type OpenRouterModelCapability =
  | "reasoning"
  | "vision"
  | "code"
  | "long-context"
  | "structured-output"
  | "tools"
  | "web-search";

export type OpenRouterModelOption = {
  id: string;
  name: string;
  family: string;
  contextLength: number;
  maxOutputTokens: number;
  contextLengthSource?: "api" | "estimated";
  maxOutputTokensSource?: "api" | "estimated" | "unknown";
  capabilities?: OpenRouterModelCapability[];
};

type RawOpenRouterModel = Record<string, unknown>;

export const FALLBACK_OPENROUTER_MODELS: OpenRouterModelOption[] = [
  {
    id: DEFAULT_OPENROUTER_MODEL,
    name: "DeepSeek V4 Flash",
    family: "DeepSeek",
    contextLength: 64000,
    maxOutputTokens: 8192,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["code", "tools"],
  },
  {
    id: "anthropic/claude-sonnet-4",
    name: "Claude Sonnet 4",
    family: "Anthropic",
    contextLength: 200000,
    maxOutputTokens: 8192,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["vision", "code", "long-context", "tools"],
  },
  {
    id: "anthropic/claude-3.5-sonnet",
    name: "Claude 3.5 Sonnet",
    family: "Anthropic",
    contextLength: 200000,
    maxOutputTokens: 8192,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["vision", "code", "long-context", "tools"],
  },
  {
    id: "openai/gpt-4o",
    name: "GPT-4o",
    family: "OpenAI",
    contextLength: 128000,
    maxOutputTokens: 16384,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["vision", "code", "long-context", "tools"],
  },
  {
    id: "openai/gpt-4o-mini",
    name: "GPT-4o Mini",
    family: "OpenAI",
    contextLength: 128000,
    maxOutputTokens: 16384,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["vision", "long-context", "tools"],
  },
  {
    id: "google/gemini-2.0-flash-exp:free",
    name: "Gemini 2.0 Flash (Free)",
    family: "Google",
    contextLength: 1000000,
    maxOutputTokens: 8192,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["vision", "long-context", "tools"],
  },
  {
    id: "google/gemini-pro-1.5",
    name: "Gemini Pro 1.5",
    family: "Google",
    contextLength: 2000000,
    maxOutputTokens: 8192,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["vision", "long-context", "tools"],
  },
  {
    id: "deepseek/deepseek-chat",
    name: "DeepSeek Chat",
    family: "DeepSeek",
    contextLength: 64000,
    maxOutputTokens: 8192,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["code", "tools"],
  },
  {
    id: "meta-llama/llama-3.1-70b-instruct",
    name: "Llama 3.1 70B",
    family: "Meta",
    contextLength: 131072,
    maxOutputTokens: 4096,
    contextLengthSource: "estimated",
    maxOutputTokensSource: "estimated",
    capabilities: ["code", "long-context", "tools"],
  },
];

export type OpenRouterChatMessage =
  | {
    role: "system" | "user";
    content: string;
  }
  | {
    role: "assistant";
    content: string | null;
    tool_calls?: OpenRouterChatMessageToolCall[];
  }
  | {
    role: "tool";
    content: string;
    tool_call_id: string;
    name?: string;
  };

export type OpenRouterChatMessageToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type OpenRouterChatCompletionTool = {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
};

export type OpenRouterToolChoice =
  | "auto"
  | "none"
  | {
      type: "function";
      function: { name: string };
    };

export const DEMO_OPENROUTER_TOOL_NAME = "lookup_agent_ux_note";

export const DEMO_OPENROUTER_TOOLS: OpenRouterChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: DEMO_OPENROUTER_TOOL_NAME,
      description: "Look up a short public note about Agent UX SDK event handling.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: {
            type: "string",
            description: "The Agent UX topic to look up.",
          },
        },
        required: ["query"],
      },
    },
  },
];

export const DEMO_OPENROUTER_TOOL_CHOICE: OpenRouterToolChoice = {
  type: "function",
  function: { name: DEMO_OPENROUTER_TOOL_NAME },
};

export type OpenRouterUsage = {
  prompt_tokens?: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
    [key: string]: unknown;
  };
  completion_tokens?: number;
  completion_tokens_details?: {
    reasoning_tokens?: number;
    [key: string]: unknown;
  };
  total_tokens?: number;
  cost?: number | string;
  cost_details?: {
    currency?: string;
    [key: string]: unknown;
  };
  server_tool_use?: {
    web_search_requests?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

export type OpenRouterStreamError = {
  code?: string | number;
  type?: string;
  message?: string;
};

export type OpenRouterChatCompletionChunk = {
  id?: string;
  model?: string;
  provider?: string;
  system_fingerprint?: string;
  service_tier?: string;
  choices?: Array<{
    index?: number;
    finish_reason?: string | null;
    native_finish_reason?: string | null;
    logprobs?: unknown;
    delta?: {
      role?: string;
      content?: string;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
      reasoning?: string;
      reasoning_content?: string;
      reasoning_details?: OpenRouterReasoningDetail[] | OpenRouterReasoningDetail | unknown;
      annotations?: unknown;
      images?: unknown;
      refusal?: string | null;
      audio?: unknown;
      logprobs?: unknown;
      [key: string]: unknown;
    };
  }>;
  usage?: OpenRouterUsage | null;
  error?: OpenRouterStreamError;
};

export type OpenRouterReasoningDetail = {
  type?: string;
  text?: string;
  summary?: string;
  data?: unknown;
  [key: string]: unknown;
};

export const openRouterReasoningCapability = {
  emits: "raw",
  control: "effort-and-budget",
} satisfies ReasoningCapability;

export type OpenRouterChatStreamOptions = ReasoningAdapterOptions & {
  apiKey: string;
  model: string;
  messages: OpenRouterChatMessage[];
  referer?: string;
  appTitle?: string;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  tools?: OpenRouterChatCompletionTool[];
  toolChoice?: OpenRouterToolChoice;
};

export function getOpenRouterApiKeyValidationError(apiKey: string): string | undefined {
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) {
    return "OPENROUTER_API_KEY is missing.";
  }
  if (!trimmed.startsWith("sk-or-")) {
    return "OPENROUTER_API_KEY should start with sk-or-.";
  }
  return undefined;
}

export async function fetchOpenRouterModels(options: {
  apiKey: string;
  fetchFn?: typeof fetch;
}): Promise<OpenRouterModelOption[]> {
  const keyError = getOpenRouterApiKeyValidationError(options.apiKey);
  if (keyError) {
    throw new OpenRouterRequestError(keyError, {
      code: "OPENROUTER_API_KEY_INVALID",
      retryable: false,
    });
  }

  const response = await (options.fetchFn ?? fetch)("https://openrouter.ai/api/v1/models", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new OpenRouterRequestError(
      `OpenRouter models request failed with HTTP ${response.status}.`,
      {
        status: response.status,
        code: String(response.status),
        retryable: response.status === 429 || response.status >= 500,
      },
    );
  }

  const data = await response.json() as unknown;
  const rawModels = readRawOpenRouterModels(data);
  return rawModels
    .map(normalizeOpenRouterModel)
    .filter((model): model is OpenRouterModelOption => model !== undefined)
    .sort((left, right) => {
      const family = left.family.localeCompare(right.family);
      return family === 0 ? left.name.localeCompare(right.name) : family;
    });
}

export class OpenRouterRequestError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; code?: string; retryable?: boolean } = {}) {
    super(message);
    this.name = "OpenRouterRequestError";
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable ?? false;
  }
}

export async function* streamOpenRouterChatCompletions(
  options: OpenRouterChatStreamOptions,
): AsyncIterable<OpenRouterChatCompletionChunk> {
  const fetchImpl = options.fetchFn ?? fetch;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
    "Content-Type": "application/json",
  };

  if (options.referer) {
    headers["HTTP-Referer"] = options.referer;
  }
  if (options.appTitle) {
    headers["X-OpenRouter-Title"] = options.appTitle;
  }

  const body: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    stream: true,
    stream_options: {
      include_usage: true,
    },
  };
  if (options.tools && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = options.toolChoice ?? "auto";
  }
  applyOpenRouterReasoningOptions(body, options);

  const response = await fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers,
    signal: options.signal,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new OpenRouterRequestError(
      text || `OpenRouter request failed with HTTP ${response.status}.`,
      {
        status: response.status,
        code: String(response.status),
        retryable: response.status === 429 || response.status >= 500,
      },
    );
  }

  if (!response.body) {
    throw new OpenRouterRequestError("OpenRouter response did not include a stream body.", {
      code: "OPENROUTER_EMPTY_STREAM",
      retryable: true,
    });
  }

  yield* parseOpenRouterChatCompletionSSE(decodeTextStream(response.body));
}

function readRawOpenRouterModels(data: unknown): RawOpenRouterModel[] {
  if (Array.isArray(data)) {
    return data.filter(isRecord);
  }
  if (!isRecord(data)) {
    return [];
  }
  if (Array.isArray(data.data)) {
    return data.data.filter(isRecord);
  }
  if (Array.isArray(data.models)) {
    return data.models.filter(isRecord);
  }
  return [];
}

function normalizeOpenRouterModel(rawModel: RawOpenRouterModel): OpenRouterModelOption | undefined {
  const id = typeof rawModel.id === "string" ? rawModel.id : undefined;
  if (!id) {
    return undefined;
  }

  const name = typeof rawModel.name === "string" && rawModel.name.length > 0 ? rawModel.name : id;
  const apiContextLength = readModelContext(rawModel);
  const apiMaxOutputTokens = readModelOutputLimit(rawModel);
  const contextLength = apiContextLength ?? inferContextLengthFromId(id);
  const maxOutputTokens = apiMaxOutputTokens ?? 0;
  const capabilities = inferModelCapabilities(rawModel, id, name, contextLength);

  return {
    id,
    name,
    family: familyFromModelId(id),
    contextLength,
    maxOutputTokens,
    contextLengthSource: apiContextLength ? "api" : "estimated",
    maxOutputTokensSource: apiMaxOutputTokens ? "api" : "unknown",
    capabilities: capabilities.length > 0 ? capabilities : undefined,
  };
}

function readModelContext(rawModel: RawOpenRouterModel): number | undefined {
  const topProvider = isRecord(rawModel.top_provider) ? rawModel.top_provider : undefined;
  return readPositiveNumber(rawModel.context_length)
    ?? readPositiveNumber(rawModel.contextLength)
    ?? readPositiveNumber(rawModel.context_window)
    ?? readPositiveNumber(rawModel.contextWindow)
    ?? readPositiveNumber(rawModel.max_context_length)
    ?? readPositiveNumber(rawModel.maxContextLength)
    ?? readPositiveNumber(topProvider?.context_length);
}

function readModelOutputLimit(rawModel: RawOpenRouterModel): number | undefined {
  const topProvider = isRecord(rawModel.top_provider) ? rawModel.top_provider : undefined;
  return readPositiveNumber(rawModel.max_output_tokens)
    ?? readPositiveNumber(rawModel.maxOutputTokens)
    ?? readPositiveNumber(rawModel.max_completion_tokens)
    ?? readPositiveNumber(rawModel.maxCompletionTokens)
    ?? readPositiveNumber(topProvider?.max_completion_tokens);
}

function readPositiveNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return undefined;
}

function inferContextLengthFromId(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes("1m") || lower.includes("1000k")) return 1_000_000;
  if (lower.includes("256k")) return 262_144;
  if (lower.includes("200k") || lower.includes("claude")) return 200_000;
  if (lower.includes("128k") || lower.includes("qwen") || lower.includes("gemini")) return 131_072;
  if (lower.includes("64k") || lower.includes("deepseek")) return 64_000;
  if (lower.includes("32k")) return 32_000;
  return 32_768;
}

function inferModelCapabilities(
  rawModel: RawOpenRouterModel,
  id: string,
  name: string,
  contextLength: number,
): OpenRouterModelCapability[] {
  const lower = `${id} ${name}`.toLowerCase();
  const supportedParameters = readStringArray(rawModel.supported_parameters).map((item) => item.toLowerCase());
  const capabilities: OpenRouterModelCapability[] = [];

  if (
    lower.includes("o1") ||
    lower.includes("o3") ||
    lower.includes("reasoner") ||
    lower.includes("r1") ||
    lower.includes("thinking") ||
    supportedParameters.includes("reasoning") ||
    supportedParameters.includes("reasoning_effort")
  ) {
    capabilities.push("reasoning");
  }
  if (
    lower.includes("vision") ||
    lower.includes("gpt-4o") ||
    lower.includes("claude-3") ||
    lower.includes("claude-sonnet") ||
    lower.includes("gemini") ||
    lower.includes("vl")
  ) {
    capabilities.push("vision");
  }
  if (lower.includes("coder") || lower.includes("code") || lower.includes("deepseek-v")) {
    capabilities.push("code");
  }
  if (contextLength > 100000) {
    capabilities.push("long-context");
  }
  if (supportedParameters.includes("structured_outputs") || lower.includes("json")) {
    capabilities.push("structured-output");
  }
  if (supportedParameters.includes("tools") || supportedParameters.includes("tool_choice")) {
    capabilities.push("tools");
  }
  if (supportedParameters.includes("web_search_options") || lower.includes("search")) {
    capabilities.push("web-search");
  }

  return capabilities;
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function familyFromModelId(id: string): string {
  const prefix = id.split("/")[0]?.toLowerCase() ?? "";
  switch (prefix) {
    case "anthropic":
      return "Anthropic";
    case "openai":
      return "OpenAI";
    case "google":
      return "Google";
    case "deepseek":
      return "DeepSeek";
    case "meta":
    case "meta-llama":
      return "Meta";
    default:
      return prefix.length > 0 ? prefix[0].toUpperCase() + prefix.slice(1) : "Other";
  }
}

function isRecord(value: unknown): value is RawOpenRouterModel {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function* parseOpenRouterChatCompletionSSE(
  input: AsyncIterable<string>,
): AsyncIterable<OpenRouterChatCompletionChunk> {
  let buffer = "";
  let dataLines: string[] = [];

  for await (const chunk of input) {
    buffer += chunk;

    while (true) {
      const lineEnd = buffer.indexOf("\n");
      if (lineEnd === -1) {
        break;
      }

      const line = stripCarriageReturn(buffer.slice(0, lineEnd));
      buffer = buffer.slice(lineEnd + 1);
      const parsed = dispatchOpenRouterSSELine(line, dataLines);
      dataLines = parsed.dataLines;

      if (parsed.done) {
        return;
      }
      if (parsed.chunk) {
        yield parsed.chunk;
      }
    }
  }

  if (buffer.length > 0) {
    const parsed = dispatchOpenRouterSSELine(stripCarriageReturn(buffer), dataLines);
    dataLines = parsed.dataLines;
    if (parsed.done) {
      return;
    }
    if (parsed.chunk) {
      yield parsed.chunk;
    }
  }

  if (dataLines.length > 0) {
    const parsed = parseOpenRouterSSEData(dataLines.join("\n"));
    if (parsed.done) {
      return;
    }
    if (parsed.chunk) {
      yield parsed.chunk;
    }
  }
}

export async function* stringToAsyncChunks(input: string): AsyncIterable<string> {
  yield input;
}

async function* decodeTextStream(stream: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();

  try {
    while (true) {
      const result = await reader.read();
      if (result.done) {
        break;
      }
      yield decoder.decode(result.value, { stream: true });
    }

    const tail = decoder.decode();
    if (tail.length > 0) {
      yield tail;
    }
  } finally {
    reader.releaseLock();
  }
}

function dispatchOpenRouterSSELine(
  line: string,
  dataLines: string[],
): {
  dataLines: string[];
  chunk?: OpenRouterChatCompletionChunk;
  done?: boolean;
} {
  if (line === "") {
    const data = dataLines.join("\n");
    const parsed = data.length === 0 ? {} : parseOpenRouterSSEData(data);
    return { ...parsed, dataLines: [] };
  }

  if (line.startsWith(":")) {
    return { dataLines };
  }

  const separator = line.indexOf(":");
  const field = separator === -1 ? line : line.slice(0, separator);
  let value = separator === -1 ? "" : line.slice(separator + 1);
  if (value.startsWith(" ")) {
    value = value.slice(1);
  }

  if (field === "data") {
    return { dataLines: [...dataLines, value] };
  }

  return { dataLines };
}

function parseOpenRouterSSEData(data: string): {
  chunk?: OpenRouterChatCompletionChunk;
  done?: boolean;
} {
  if (data === "[DONE]") {
    return { done: true };
  }

  return { chunk: JSON.parse(data) as OpenRouterChatCompletionChunk };
}

function stripCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

function applyOpenRouterReasoningOptions(
  body: Record<string, unknown>,
  options: ReasoningAdapterOptions,
): void {
  assertReasoningRequestPolicySupported(options.reasoning, openRouterReasoningCapability);

  const reasoning: Record<string, unknown> = {};
  const policy = options.reasoning;

  if (policy?.mode === "off") {
    reasoning.enabled = false;
  } else if (policy?.mode === "effort") {
    reasoning.effort = openRouterEffort(policy.effort);
  } else if (policy?.mode === "budget") {
    reasoning.max_tokens = policy.budget.maxReasoningTokens;
    if (policy.budget.reserveOutputTokens !== undefined) {
      reasoning.reserve_output_tokens = policy.budget.reserveOutputTokens;
    }
  }

  if (options.excludeReasoning) {
    reasoning.exclude = true;
  }

  if (Object.keys(reasoning).length > 0) {
    body.reasoning = reasoning;
  }
}

function openRouterEffort(
  effort: Extract<ReasoningRequestPolicy, { mode: "effort" }>["effort"],
): string {
  if (typeof effort === "string") {
    return effort;
  }

  if (effort.provider !== "openrouter") {
    throw new OpenRouterRequestError(
      `Reasoning effort override for provider ${effort.provider} cannot be sent to OpenRouter.`,
      { code: "UNSUPPORTED_REASONING_EFFORT_PROVIDER", retryable: false },
    );
  }

  return effort.value;
}
