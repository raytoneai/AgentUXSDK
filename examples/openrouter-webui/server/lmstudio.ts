import type {
  OpenRouterChatCompletionChunk,
  OpenRouterChatCompletionTool,
  OpenRouterChatMessage,
  OpenRouterToolChoice,
} from "./openrouter";

export const DEFAULT_LM_STUDIO_BASE_URL = "http://127.0.0.1:1234/v1";
export const DEFAULT_LM_STUDIO_MODEL = "local-model";
const DEFAULT_LM_STUDIO_MAX_TOKENS = 1024;

export type LMStudioChatStreamOptions = {
  baseUrl?: string;
  model: string;
  messages: OpenRouterChatMessage[];
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  tools?: OpenRouterChatCompletionTool[];
  toolChoice?: OpenRouterToolChoice | "required";
};

export class LMStudioRequestError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; code?: string; retryable?: boolean } = {}) {
    super(message);
    this.name = "LMStudioRequestError";
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable ?? false;
  }
}

export async function* streamLMStudioOpenAICompatibleChatCompletions(
  options: LMStudioChatStreamOptions,
): AsyncIterable<OpenRouterChatCompletionChunk> {
  const fetchImpl = options.fetchFn ?? fetch;
  const endpoint = `${normalizeLMStudioBaseUrl(options.baseUrl)}/chat/completions`;
  const body: Record<string, unknown> = {
    model: options.model,
    max_tokens: DEFAULT_LM_STUDIO_MAX_TOKENS,
    messages: options.messages,
    stream: true,
  };

  if (options.tools && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = options.toolChoice ?? "auto";
  }

  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    signal: options.signal,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new LMStudioRequestError(
      text || `LM Studio request failed with HTTP ${response.status}.`,
      {
        status: response.status,
        code: String(response.status),
        retryable: response.status >= 500,
      },
    );
  }

  if (!response.body) {
    throw new LMStudioRequestError("LM Studio response did not include a stream body.", {
      code: "LM_STUDIO_EMPTY_STREAM",
      retryable: true,
    });
  }

  yield* parseOpenAICompatibleSSE(decodeTextStream(response.body));
}

function normalizeLMStudioBaseUrl(baseUrl: string | undefined): string {
  const value = baseUrl?.trim() || DEFAULT_LM_STUDIO_BASE_URL;
  return value.replace(/\/+$/, "");
}

async function* parseOpenAICompatibleSSE(input: AsyncIterable<string>): AsyncIterable<OpenRouterChatCompletionChunk> {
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
      const parsed = dispatchSSELine(line, dataLines);
      dataLines = parsed.dataLines;

      if (parsed.done) {
        return;
      }
      if (parsed.chunk !== undefined) {
        yield parsed.chunk;
      }
    }
  }

  if (buffer.length > 0) {
    const parsed = dispatchSSELine(stripCarriageReturn(buffer), dataLines);
    dataLines = parsed.dataLines;
    if (parsed.done) {
      return;
    }
    if (parsed.chunk !== undefined) {
      yield parsed.chunk;
    }
  }

  if (dataLines.length > 0) {
    const parsed = parseSSEData(dataLines.join("\n"));
    if (!parsed.done && parsed.chunk !== undefined) {
      yield parsed.chunk;
    }
  }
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

function dispatchSSELine(
  line: string,
  dataLines: string[],
): {
  dataLines: string[];
  chunk?: OpenRouterChatCompletionChunk;
  done?: boolean;
} {
  if (line === "") {
    const data = dataLines.join("\n");
    const parsed = data.length === 0 ? {} : parseSSEData(data);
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

function parseSSEData(data: string): { chunk?: OpenRouterChatCompletionChunk; done?: boolean } {
  if (data === "[DONE]") {
    return { done: true };
  }

  return { chunk: JSON.parse(data) as OpenRouterChatCompletionChunk };
}

function stripCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}
