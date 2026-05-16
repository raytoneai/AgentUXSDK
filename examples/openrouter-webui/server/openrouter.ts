import {
  assertReasoningRequestPolicySupported,
  type ReasoningAdapterOptions,
  type ReasoningCapability,
  type ReasoningRequestPolicy,
} from "@agent-ux/adapters-core";

export const DEFAULT_OPENROUTER_MODEL = "deepseek/deepseek-v4-flash";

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
