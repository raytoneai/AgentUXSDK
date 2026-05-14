import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeAgentUXAdapterChunks } from "@agent-ux/adapters-core";
import { validateAgentUXEvent } from "@agent-ux/protocol";
import { createAgentUXViewModel } from "@agent-ux/render-core";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import {
  encodeSSEEvent,
  encodeSSEHeartbeat,
  parseSSEStream,
} from "@agent-ux/transport-sse";
import { describe, expect, it } from "vitest";

import {
  missingOpenRouterApiKeyChunk,
  streamOpenRouterAgentUXEvents,
  toOpenRouterNormalizedAdapterChunks,
} from "../server/agentux-stream";
import {
  handleApiRequest,
  hasReplayBufferMiss,
  replayEventsAfterSeq,
  resolveAfterSeq,
} from "../server/index";
import {
  DEFAULT_OPENROUTER_MODEL,
  parseOpenRouterChatCompletionSSE,
  stringToAsyncChunks,
} from "../server/openrouter";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-basic.sse",
);

async function collect<T>(input: AsyncIterable<T> | Iterable<T>): Promise<T[]> {
  const values: T[] = [];
  for await (const value of input) {
    values.push(value);
  }
  return values;
}

async function loadFixtureChunks() {
  return collect(parseOpenRouterChatCompletionSSE(
    stringToAsyncChunks(readFileSync(fixturePath, "utf8")),
  ));
}

describe("openrouter-webui example", () => {
  it("maps OpenRouter chat stream chunks into normalized adapter chunks", async () => {
    const chunks = await loadFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "text.delta",
      "text.delta",
      "run.finished",
    ]);
    expect(JSON.stringify(normalized)).not.toContain("hidden reasoning");
    expect(JSON.stringify(normalized)).not.toContain("reasoning_details");
  });

  it("streams canonical events through SSE into runtime and render-core view model", async () => {
    const chunks = await loadFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_openrouter_fixture",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL },
    ));

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.delta",
      "text.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(JSON.stringify(events)).not.toContain("hidden reasoning");
    expect(JSON.stringify(events)).not.toContain("reasoning_details");
    expect(events.at(-1)?.payload).toEqual({
      usage: {
        inputTokens: 5,
        outputTokens: 7,
        totalTokens: 12,
      },
    });

    const sse = `${encodeSSEHeartbeat(1760000080000)}${events.map(encodeSSEEvent).join("")}`;
    const records = parseSSEStream(sse);
    const runtime = createAgentUXRuntime();

    for (const record of records) {
      if (record.kind === "event") {
        runtime.dispatch(record.event);
      }
    }

    const viewModel = createAgentUXViewModel(runtime.getState());
    expect(viewModel.status).toBe("finished");
    expect(viewModel.visibleMessages).toHaveLength(1);
    expect(viewModel.visibleMessages[0].text).toBe("Hello from OpenRouter.");
  });

  it("emits a canonical auth error when OPENROUTER_API_KEY is missing", async () => {
    const events = await collect(normalizeAgentUXAdapterChunks(
      [missingOpenRouterApiKeyChunk()],
      {
        runId: "run_missing_key",
        now: () => 1760000080000,
      },
    ));

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events[1].payload).toMatchObject({
      code: "OPENROUTER_API_KEY_MISSING",
      category: "auth",
      retryable: false,
    });
    expect(validateAgentUXEvent(events[1]).ok).toBe(true);
  });

  it("uses Last-Event-ID to replay only canonical events after the requested seq", async () => {
    const chunks = await loadFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_replay",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL },
    ));
    const afterSeq = resolveAfterSeq(
      { "last-event-id": "3" },
      new URL("http://agent-ux.local/api/runs"),
      {},
    );

    expect(afterSeq).toBe(3);
    expect(replayEventsAfterSeq(events, afterSeq).map((event) => event.seq)).toEqual([4, 5, 6]);
  });

  it("detects when requested resume seq is older than the replay buffer", async () => {
    const chunks = await loadFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_truncated_replay",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL },
    ));
    const truncatedEvents = events.slice(3);

    expect(truncatedEvents[0].seq).toBe(4);
    expect(hasReplayBufferMiss(truncatedEvents, 1)).toBe(true);
    expect(hasReplayBufferMiss(truncatedEvents, 3)).toBe(false);
  });

  it("aborts the upstream OpenRouter stream when the SSE client disconnects", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "hello",
      model: DEFAULT_OPENROUTER_MODEL,
    });
    const response = new FakeResponse();
    let capturedSignal: AbortSignal | undefined;
    let resolveFetchCalled: () => void = () => {};
    const fetchCalled = new Promise<void>((resolve) => {
      resolveFetchCalled = resolve;
    });

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      resolveFetchCalled();

      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          capturedSignal?.addEventListener("abort", () => {
            controller.error(new DOMException("Aborted", "AbortError"));
          }, { once: true });
        },
      }), { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await fetchCalled;

      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);

      request.emitClose();

      expect(capturedSignal?.aborted).toBe(true);
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });
});

class FakeRequest implements AsyncIterable<Buffer> {
  readonly method = "POST";
  readonly url = "/api/runs";
  readonly headers = {};
  private readonly body: string;
  private readonly closeListeners = new Set<() => void>();

  constructor(body: unknown) {
    this.body = JSON.stringify(body);
  }

  on(event: string, listener: () => void): this {
    if (event === "close") {
      this.closeListeners.add(listener);
    }
    return this;
  }

  emitClose(): void {
    for (const listener of this.closeListeners) {
      listener();
    }
  }

  async *[Symbol.asyncIterator](): AsyncIterableIterator<Buffer> {
    yield Buffer.from(this.body, "utf8");
  }
}

class FakeResponse {
  destroyed = false;
  writableEnded = false;
  headersSent = false;
  readonly chunks: string[] = [];
  statusCode = 200;

  writeHead(statusCode: number): this {
    this.statusCode = statusCode;
    this.headersSent = true;
    return this;
  }

  setHeader(): this {
    this.headersSent = true;
    return this;
  }

  flushHeaders(): void {
    this.headersSent = true;
  }

  write(chunk: string): boolean {
    this.chunks.push(chunk);
    return true;
  }

  end(chunk?: string): this {
    if (chunk) {
      this.chunks.push(chunk);
    }
    this.writableEnded = true;
    return this;
  }
}
