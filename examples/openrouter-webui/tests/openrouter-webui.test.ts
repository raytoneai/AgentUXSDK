import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeAgentUXAdapterChunks } from "@agent-ux/adapters-core";
import {
  agentUXClientEventBuilders,
  type AgentUXEvent,
  validateAgentUXEvent,
} from "@agent-ux/protocol";
import {
  defaultAgentUXProviderConfigs,
  getAgentUXProviderConfig,
} from "@agent-ux/provider-config";
import { createAgentUXViewModel } from "@agent-ux/render-core";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import {
  encodeSSEEvent,
  encodeSSEHeartbeat,
  parseSSEStream,
} from "@agent-ux/transport-sse";
import { createServer as createViteServer, type ViteDevServer } from "vite";
import { describe, expect, it } from "vitest";

import {
  missingOpenRouterApiKeyChunk,
  streamOpenRouterAgentUXEvents,
  toOpenRouterNormalizedAdapterChunks,
} from "../server/agentux-stream";
import {
  handleApiRequest,
  hasReplayBufferMiss,
  loadOpenRouterEnv,
  replayEventsAfterSeq,
  resolveAfterSeq,
} from "../server/index";
import {
  DEMO_OPENROUTER_TOOL_CHOICE,
  DEMO_OPENROUTER_TOOLS,
  DEFAULT_OPENROUTER_MODEL,
  parseOpenRouterChatCompletionSSE,
  streamOpenRouterChatCompletions,
  type OpenRouterChatCompletionChunk,
  stringToAsyncChunks,
} from "../server/openrouter";
import { isOpenRouterApiPath } from "../vite.config";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-basic.sse",
);
const toolFixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-tool-call.sse",
);
const contentFilterFixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-content-filter.sse",
);
const toolContinuationFixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-tool-continuation.sse",
);
const lmStudioToolFixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/lmstudio-tool-call.sse",
);
const lmStudioReasoningContentFixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/lmstudio-reasoning-content.sse",
);
const exampleRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const finalToolContinuationAnswer = "Agent UX tool events are normalized before the UI updates.";
const browserE2EExecutable = findChromiumExecutable();
const browserE2EUnavailableReason = typeof WebSocket === "undefined"
  ? "Node global WebSocket is unavailable."
  : browserE2EExecutable === undefined
    ? "No Chromium-compatible browser executable was found."
    : undefined;
const browserE2EIt = browserE2EUnavailableReason ? it.skip : it;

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

async function loadToolFixtureChunks() {
  return collect(parseOpenRouterChatCompletionSSE(
    stringToAsyncChunks(readFileSync(toolFixturePath, "utf8")),
  ));
}

async function loadLMStudioReasoningContentFixtureChunks() {
  return collect(parseOpenRouterChatCompletionSSE(
    stringToAsyncChunks(readFileSync(lmStudioReasoningContentFixturePath, "utf8")),
  ));
}

async function loadContentFilterFixtureChunks() {
  return collect(parseOpenRouterChatCompletionSSE(
    stringToAsyncChunks(readFileSync(contentFilterFixturePath, "utf8")),
  ));
}

describe("openrouter-webui example", () => {
  it("loads OpenRouter env values from an override env file", async () => {
    const originalEnvPath = process.env.AGENT_UX_OPENROUTER_ENV_PATH;
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalModel = process.env.OPENROUTER_MODEL;
    const dir = await mkdtemp(join(tmpdir(), "agent-ux-openrouter-env-"));
    const envPath = join(dir, ".env");

    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    process.env.AGENT_UX_OPENROUTER_ENV_PATH = envPath;
    await writeFile(envPath, [
      "OPENROUTER_API_KEY=override-key",
      "OPENROUTER_MODEL=override/model",
      "OPENROUTER_HTTP_REFERER=https://example.test",
      "OPENROUTER_APP_TITLE=Override Title",
    ].join("\n"));

    try {
      expect(loadOpenRouterEnv()).toEqual({
        apiKey: "override-key",
        model: "override/model",
        referer: "https://example.test",
        appTitle: "Override Title",
      });
    } finally {
      if (originalEnvPath === undefined) {
        delete process.env.AGENT_UX_OPENROUTER_ENV_PATH;
      } else {
        process.env.AGENT_UX_OPENROUTER_ENV_PATH = originalEnvPath;
      }
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      if (originalModel === undefined) {
        delete process.env.OPENROUTER_MODEL;
      } else {
        process.env.OPENROUTER_MODEL = originalModel;
      }
      await rm(dir, { force: true, recursive: true });
    }
  });

  it("routes run and client event API paths through the Vite middleware", () => {
    expect(isOpenRouterApiPath("/api/runs")).toBe(true);
    expect(isOpenRouterApiPath("/api/runs?afterSeq=3")).toBe(true);
    expect(isOpenRouterApiPath("/api/models")).toBe(true);
    expect(isOpenRouterApiPath("/api/provider-status")).toBe(true);
    expect(isOpenRouterApiPath("/api/provider-test")).toBe(true);
    expect(isOpenRouterApiPath("/api/client-events")).toBe(true);
    expect(isOpenRouterApiPath("/agent-ux/client-events")).toBe(true);
    expect(isOpenRouterApiPath("/api/runs/run_test/inspection")).toBe(true);
    expect(isOpenRouterApiPath("/src/main.ts")).toBe(false);
  });

  it("returns an inspection bundle for a finished fake run", async () => {
    const runResponse = new FakeResponse();
    await handleApiRequest(
      new FakeRequest({
        provider: "fake",
        fakePreset: "text-only",
        speedMultiplier: 100,
      }) as unknown as Parameters<typeof handleApiRequest>[0],
      runResponse as unknown as Parameters<typeof handleApiRequest>[1],
    );

    await waitFor(() => eventsFromSSE(runResponse.chunks.join("")).length > 0);
    const runId = eventsFromSSE(runResponse.chunks.join(""))[0]?.runId;
    expect(runId).toEqual(expect.any(String));

    let bundle: {
      schemaVersion?: string;
      runSummary?: {
        runId?: string;
        status?: string;
        lastSeq?: number;
      };
      findings?: unknown;
    } | undefined;

    await waitFor(() => {
      const inspectionResponse = new FakeResponse();
      void handleApiRequest(
        new FakeRequest(undefined, `/api/runs/${encodeURIComponent(runId ?? "")}/inspection`, "GET") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        inspectionResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      bundle = jsonFromResponse<typeof bundle>(inspectionResponse);
      return bundle?.runSummary?.status === "finished";
    }, 1_000);

    expect(bundle?.schemaVersion).toBe("0.1");
    expect(bundle?.runSummary?.runId).toBe(runId);
    expect(bundle?.runSummary?.lastSeq).toBeGreaterThan(0);
    expect(Array.isArray(bundle?.findings)).toBe(true);
  });

  it("uses index.html as the Agent UX Workbench entry point", () => {
    const indexHtml = readFileSync(resolve(exampleRoot, "index.html"), "utf8");
    const mainSource = readFileSync(resolve(exampleRoot, "src/main.ts"), "utf8");

    expect(indexHtml).toContain("Agent UX Workbench");
    expect(indexHtml).toContain('id="chat-transcript"');
    expect(indexHtml).toContain('id="event-stream"');
    expect(indexHtml).toContain('id="diagnostic-summary"');
    expect(indexHtml).toContain('/src/main.ts"');
    expect(indexHtml).toContain("Provider raw capture appears here after a run emits provider chunks.");
    expect(indexHtml).not.toContain("Provider raw capture available in Fake mode");
    expect(mainSource).toContain("void fetchAndRenderDebugTraces(event.runId)");
    expect(mainSource).not.toContain('submittedProvider === "fake" && event.runId');
    expect(mainSource).toContain("Provider raw capture appears here after a run emits provider chunks.");
    expect(mainSource).not.toContain("Provider raw capture available in Fake mode");
    expect(mainSource).toContain("Cache hit ratio");
    expect(mainSource).toContain("usage.cacheHitRatio");
    expect(indexHtml).toContain('<option value="kimi">Kimi</option>');
    expect(indexHtml).toContain('data-source-tab="custom"');
    expect(indexHtml).toContain('id="provider-endpoint-input"');
    expect(indexHtml).toContain('id="provider-api-key-input"');
    expect(indexHtml).toContain('id="provider-model-input"');
    expect(indexHtml).toContain('id="provider-test-button"');
    expect(mainSource).toContain("/api/models?provider=");
    expect(mainSource).toContain("providerEndpoint");
    expect(mainSource).toContain("providerApiKey");
    expect(existsSync(resolve(exampleRoot, "uiux-test.html"))).toBe(false);
  });

  it("reports OpenRouter provider status from server env without exposing the key", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = "sk-or-test-secret";
    const response = new FakeResponse();

    try {
      await handleApiRequest(
        new FakeRequest(undefined, "/api/provider-status", "GET") as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const body = jsonFromResponse<{
        provider: string;
        configured: boolean;
        source: string;
      }>(response);

      expect(response.statusCode).toBe(200);
      expect(body).toEqual({
        provider: "openrouter",
        configured: true,
        source: "server-env",
      });
      expect(JSON.stringify(body)).not.toContain("sk-or-test-secret");
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
    }
  });

  it("returns fallback OpenRouter models when the server key is missing", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    process.env.OPENROUTER_API_KEY = "";
    globalThis.fetch = (async () => {
      throw new Error("Missing-key model fallback must not call OpenRouter.");
    }) as typeof fetch;
    const response = new FakeResponse();

    try {
      await handleApiRequest(
        new FakeRequest(undefined, "/api/models", "GET") as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const body = jsonFromResponse<{
        provider: string;
        source: string;
        warning?: string;
        models: Array<{
          id: string;
          name: string;
          family: string;
          contextLength: number;
          maxOutputTokens: number;
          contextLengthSource?: string;
          maxOutputTokensSource?: string;
        }>;
      }>(response);
      const openRouterConfig = getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "openrouter");

      expect(response.statusCode).toBe(200);
      expect(body.provider).toBe("openrouter");
      expect(body.source).toBe("fallback");
      expect(body.warning).toContain("OPENROUTER_API_KEY");
      expect(body.models.map((model) => model.id)).toEqual(openRouterConfig?.models.map((model) => model.id));
      expect(body.models.map((model) => model.id)).toContain(DEFAULT_OPENROUTER_MODEL);
      expect(body.models.map((model) => model.id)).toContain("anthropic/claude-sonnet-4.6");
      expect(body.models[0]).toMatchObject({
        family: openRouterConfig?.models[0]?.providerName,
        contextLengthSource: "estimated",
        maxOutputTokensSource: "estimated",
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("returns catalog models for configured OpenAI-compatible providers", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error("Catalog-backed provider model fallback must not call a remote provider.");
    }) as typeof fetch;
    const response = new FakeResponse();

    try {
      await handleApiRequest(
        new FakeRequest(undefined, "/api/models?provider=kimi", "GET") as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const body = jsonFromResponse<{
        provider: string;
        source: string;
        models: Array<{
          id: string;
          name: string;
          family: string;
          contextLength: number;
          maxOutputTokens: number;
          contextLengthSource?: string;
          maxOutputTokensSource?: string;
        }>;
      }>(response);
      const kimiConfig = getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "kimi");

      expect(response.statusCode).toBe(200);
      expect(body.provider).toBe("kimi");
      expect(body.source).toBe("catalog");
      expect(body.models.map((model) => model.id)).toEqual(kimiConfig?.models.map((model) => model.id));
      expect(body.models[0]).toMatchObject({
        family: kimiConfig?.models[0]?.providerName,
        contextLengthSource: "estimated",
        maxOutputTokensSource: "estimated",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("tests a remote OpenAI-compatible provider with temporary request body credentials", async () => {
    const originalFetch = globalThis.fetch;
    const requests: Array<{
      url: string;
      authorization?: string;
      body: Record<string, unknown>;
    }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (url === "https://api.moonshot.cn/v1/chat/completions") {
        requests.push({
          url,
          authorization: headerValue(init?.headers, "Authorization"),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ id: "chatcmpl_test" }), { status: 200 });
      }
      throw new Error(`Unexpected fetch to ${url}`);
    }) as typeof fetch;

    try {
      const response = new FakeResponse();
      await handleApiRequest(
        new FakeRequest({
          provider: "kimi",
          providerEndpoint: "https://api.moonshot.cn/v1/chat/completions",
          providerApiKey: "sk-kimi-ui-test",
          model: "kimi-k2.6",
        }, "/api/provider-test", "POST") as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const body = jsonFromResponse<{
        provider: string;
        ok: boolean;
        source: string;
        status?: number;
        message: string;
      }>(response);

      expect(response.statusCode).toBe(200);
      expect(body).toEqual({
        provider: "kimi",
        ok: true,
        source: "temporary",
        status: 200,
        message: "Connection successful.",
      });
      expect(JSON.stringify(body)).not.toContain("sk-kimi-ui-test");
      expect(requests).toEqual([
        expect.objectContaining({
          url: "https://api.moonshot.cn/v1/chat/completions",
          authorization: "Bearer sk-kimi-ui-test",
          body: expect.objectContaining({
            model: "kimi-k2.6",
            stream: false,
            max_tokens: 1,
          }),
        }),
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("fetches OpenRouter models through the server and returns only public metadata", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; authorization?: string }> = [];
    process.env.OPENROUTER_API_KEY = "sk-or-server-secret";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      calls.push({
        url,
        authorization: init?.headers instanceof Headers
          ? init.headers.get("Authorization") ?? undefined
          : (init?.headers as Record<string, string> | undefined)?.Authorization,
      });

      return Response.json({
        data: [
          {
            id: "openai/gpt-4o",
            name: "GPT-4o",
            context_length: 128000,
            top_provider: { max_completion_tokens: 16384 },
            supported_parameters: ["tools", "reasoning"],
          },
        ],
      });
    }) as typeof fetch;
    const response = new FakeResponse();

    try {
      await handleApiRequest(
        new FakeRequest(undefined, "/api/models", "GET") as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const body = jsonFromResponse<{
        provider: string;
        source: string;
        models: Array<{
          id: string;
          name: string;
          family: string;
          contextLength: number;
          maxOutputTokens: number;
          capabilities?: string[];
        }>;
      }>(response);

      expect(response.statusCode).toBe(200);
      expect(calls).toEqual([{
        url: "https://openrouter.ai/api/v1/models",
        authorization: "Bearer sk-or-server-secret",
      }]);
      expect(body).toEqual({
        provider: "openrouter",
        source: "remote",
        models: [{
          id: "openai/gpt-4o",
          name: "GPT-4o",
          family: "OpenAI",
          contextLength: 128000,
          maxOutputTokens: 16384,
          contextLengthSource: "api",
          maxOutputTokensSource: "api",
          capabilities: ["reasoning", "vision", "long-context", "tools"],
        }],
      });
      expect(JSON.stringify(body)).not.toContain("sk-or-server-secret");
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("streams LM Studio OpenAI-compatible chunks through the SDK adapter path", async () => {
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      provider: "lmstudio",
      prompt: "local chat",
      model: "loaded-local-model",
      lmStudioBaseUrl: "http://127.0.0.1:1234/v1",
    });
    const response = new FakeResponse();
    let requestUrl: string | undefined;
    let requestBody: unknown;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestUrl = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      requestBody = JSON.parse(String(init?.body ?? "{}"));

      return new Response([
        'data: {"id":"chatcmpl_local","object":"chat.completion.chunk","model":"google/gemma-4-31b","choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}',
        'data: {"id":"chatcmpl_local","object":"chat.completion.chunk","model":"google/gemma-4-31b","choices":[{"index":0,"delta":{"content":"Local "},"finish_reason":null}]}',
        'data: {"id":"chatcmpl_local","object":"chat.completion.chunk","model":"google/gemma-4-31b","choices":[{"index":0,"delta":{"content":"answer."},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":4,"total_tokens":16}}',
        "data: [DONE]",
        "",
      ].join("\n\n"), { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => response.writableEnded);

      const events = eventsFromSSE(response.chunks.join(""));
      const runtime = createAgentUXRuntime();
      runtime.dispatchMany(events);
      const viewModel = createAgentUXViewModel(runtime.getState());

      expect(requestUrl).toBe("http://127.0.0.1:1234/v1/chat/completions");
      expect(requestBody).toMatchObject({
        model: "loaded-local-model",
        max_tokens: 1024,
        stream: true,
        messages: [{ role: "user", content: "local chat" }],
      });
      expect(events.map((event) => event.type)).toEqual([
        "run.started",
        "text.started",
        "text.delta",
        "text.delta",
        "text.finished",
        "run.finished",
      ]);
      expect(viewModel.status).toBe("finished");
      expect(viewModel.visibleMessages[0].text).toBe("Local answer.");

      const runId = events[0]?.runId;
      const debugResponse = new FakeResponse();
      await handleApiRequest(
        new FakeRequest(undefined, `/api/runs/${encodeURIComponent(runId ?? "")}/debug`, "GET") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        debugResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      const traces = jsonFromResponse<Array<{ stage: string; payload: unknown; seq?: number }>>(debugResponse);
      expect(traces.map((trace) => trace.stage)).toEqual(expect.arrayContaining([
        "provider.raw",
        "adapter.normalized",
        "canonical.event",
      ]));
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "provider.raw",
        payload: expect.objectContaining({ provider: "lmstudio" }),
      }));
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "adapter.normalized",
        payload: expect.objectContaining({
          provider: "lmstudio",
          chunk: expect.objectContaining({ type: "text.delta" }),
        }),
      }));
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "canonical.event",
        seq: expect.any(Number),
        payload: expect.objectContaining({ type: "text.delta" }),
      }));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("captures OpenRouter provider raw and adapter normalized traces for real provider runs", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    process.env.OPENROUTER_API_KEY = "sk-or-trace-test";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (url === "https://openrouter.ai/api/v1/chat/completions") {
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }
      return originalFetch(input);
    }) as typeof fetch;

    try {
      const response = new FakeResponse();
      await handleApiRequest(
        new FakeRequest({
          provider: "openrouter",
          prompt: "trace the provider stream",
          model: DEFAULT_OPENROUTER_MODEL,
        }) as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => response.writableEnded);

      const events = eventsFromSSE(response.chunks.join(""));
      const runId = events[0]?.runId;
      const debugResponse = new FakeResponse();
      await handleApiRequest(
        new FakeRequest(undefined, `/api/runs/${encodeURIComponent(runId ?? "")}/debug`, "GET") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        debugResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const traces = jsonFromResponse<Array<{ stage: string; payload: unknown; seq?: number }>>(debugResponse);
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "provider.raw",
        payload: expect.objectContaining({
          provider: "openrouter",
          chunk: expect.objectContaining({ id: expect.any(String) }),
        }),
      }));
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "adapter.normalized",
        payload: expect.objectContaining({
          provider: "openrouter",
          chunk: expect.objectContaining({ type: "run.started" }),
        }),
      }));
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "canonical.event",
        seq: expect.any(Number),
        payload: expect.objectContaining({ type: "run.started" }),
      }));
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("runs Kimi through provider-config as an OpenAI-compatible provider", async () => {
    const originalKimiKey = process.env.KIMI_API_KEY;
    const originalMoonshotKey = process.env.MOONSHOT_API_KEY;
    const originalFetch = globalThis.fetch;
    const requests: Array<{
      url: string;
      authorization?: string;
      body: Record<string, unknown>;
    }> = [];
    process.env.KIMI_API_KEY = "sk-kimi-trace-test";
    delete process.env.MOONSHOT_API_KEY;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (url === "https://api.moonshot.cn/v1/chat/completions") {
        requests.push({
          url,
          authorization: headerValue(init?.headers, "Authorization"),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const response = new FakeResponse();
      await handleApiRequest(
        new FakeRequest({
          provider: "kimi",
          prompt: "trace the Kimi provider stream",
          model: "kimi-k2.6",
        }) as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => response.writableEnded);

      const events = eventsFromSSE(response.chunks.join(""));
      const runId = events[0]?.runId;
      const debugResponse = new FakeResponse();
      await handleApiRequest(
        new FakeRequest(undefined, `/api/runs/${encodeURIComponent(runId ?? "")}/debug`, "GET") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        debugResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const traces = jsonFromResponse<Array<{ stage: string; payload: unknown; seq?: number }>>(debugResponse);
      expect(requests).toEqual([
        expect.objectContaining({
          url: "https://api.moonshot.cn/v1/chat/completions",
          authorization: "Bearer sk-kimi-trace-test",
          body: expect.objectContaining({
            model: "kimi-k2.6",
            stream: true,
            stream_options: { include_usage: true },
          }),
        }),
      ]);
      expect(events.some((event) => event.type === "run.finished")).toBe(true);
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "provider.raw",
        payload: expect.objectContaining({
          provider: "kimi",
          chunk: expect.objectContaining({ id: expect.any(String) }),
        }),
      }));
      expect(traces).toContainEqual(expect.objectContaining({
        stage: "adapter.normalized",
        payload: expect.objectContaining({
          provider: "kimi",
          chunk: expect.objectContaining({ type: "run.started" }),
        }),
      }));
    } finally {
      if (originalKimiKey === undefined) {
        delete process.env.KIMI_API_KEY;
      } else {
        process.env.KIMI_API_KEY = originalKimiKey;
      }
      if (originalMoonshotKey === undefined) {
        delete process.env.MOONSHOT_API_KEY;
      } else {
        process.env.MOONSHOT_API_KEY = originalMoonshotKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("runs configured remote providers with temporary request body credentials before env fallback", async () => {
    const originalKimiKey = process.env.KIMI_API_KEY;
    const originalMoonshotKey = process.env.MOONSHOT_API_KEY;
    const originalFetch = globalThis.fetch;
    const requests: Array<{
      url: string;
      authorization?: string;
      body: Record<string, unknown>;
    }> = [];
    process.env.KIMI_API_KEY = "sk-env-should-not-be-used";
    delete process.env.MOONSHOT_API_KEY;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (url === "https://api.moonshot.cn/v1/chat/completions") {
        requests.push({
          url,
          authorization: headerValue(init?.headers, "Authorization"),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const response = new FakeResponse();
      await handleApiRequest(
        new FakeRequest({
          provider: "kimi",
          prompt: "trace the Kimi provider stream",
          model: "kimi-k2.6",
          providerEndpoint: "https://api.moonshot.cn/v1/chat/completions",
          providerApiKey: "sk-kimi-ui-run",
        }) as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => response.writableEnded);

      const stream = response.chunks.join("");
      const events = eventsFromSSE(stream);

      expect(requests).toEqual([
        expect.objectContaining({
          url: "https://api.moonshot.cn/v1/chat/completions",
          authorization: "Bearer sk-kimi-ui-run",
          body: expect.objectContaining({
            model: "kimi-k2.6",
            stream: true,
            stream_options: { include_usage: true },
          }),
        }),
      ]);
      expect(events.some((event) => event.type === "run.finished")).toBe(true);
      expect(stream).not.toContain("sk-kimi-ui-run");
      expect(stream).not.toContain("sk-env-should-not-be-used");
    } finally {
      if (originalKimiKey === undefined) {
        delete process.env.KIMI_API_KEY;
      } else {
        process.env.KIMI_API_KEY = originalKimiKey;
      }
      if (originalMoonshotKey === undefined) {
        delete process.env.MOONSHOT_API_KEY;
      } else {
        process.env.MOONSHOT_API_KEY = originalMoonshotKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("runs a temporary custom OpenAI-compatible provider from request body settings", async () => {
    const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const requests: Array<{
      url: string;
      authorization?: string;
      body: Record<string, unknown>;
    }> = [];
    delete process.env.OPENROUTER_API_KEY;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (url === "https://custom.example/v1/chat/completions") {
        requests.push({
          url,
          authorization: headerValue(init?.headers, "Authorization"),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }
      throw new Error(`Unexpected fetch to ${url}`);
    }) as typeof fetch;

    try {
      const response = new FakeResponse();
      await handleApiRequest(
        new FakeRequest({
          provider: "custom",
          prompt: "trace the custom provider stream",
          model: "custom-chat-model",
          providerEndpoint: "https://custom.example/v1/chat/completions",
          providerApiKey: "sk-custom-secret",
        }) as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => response.writableEnded);

      const stream = response.chunks.join("");
      const events = eventsFromSSE(stream);

      expect(requests).toEqual([
        expect.objectContaining({
          url: "https://custom.example/v1/chat/completions",
          authorization: "Bearer sk-custom-secret",
          body: expect.objectContaining({
            model: "custom-chat-model",
            stream: true,
            stream_options: { include_usage: true },
          }),
        }),
      ]);
      expect(events.some((event) => event.type === "run.finished")).toBe(true);
      expect(events.find((event) => event.type === "run.started")?.payload).toMatchObject({
        metadata: {
          provider: {
            name: "custom",
            model: "custom-chat-model",
          },
        },
      });
      expect(stream).not.toContain("sk-custom-secret");
    } finally {
      if (originalOpenRouterKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("streams LM Studio OpenAI-compatible tool calls through the SDK adapter path", async () => {
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      provider: "lmstudio",
      prompt: "use the demo tool",
      model: "local-model",
      lmStudioBaseUrl: "http://127.0.0.1:1234/v1",
      demoTool: true,
    });
    const response = new FakeResponse();
    let requestBody: Record<string, unknown> | undefined;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body ?? "{}"));

      return new Response(readFileSync(lmStudioToolFixturePath, "utf8"), { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => response.writableEnded);

      const events = eventsFromSSE(response.chunks.join(""));
      expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
      expect(requestBody).toMatchObject({
        model: "local-model",
        tool_choice: "required",
      });
      expect(Array.isArray(requestBody?.tools)).toBe(true);
      expect(events.map((event) => event.type)).toEqual([
        "run.started",
        "tool.call.started",
        "tool.call.args.delta",
        "tool.call.running",
        "tool.call.result",
        "tool.call.finished",
        "run.finished",
      ]);
      expect(events.find((event) => event.type === "tool.call.running")?.payload)
        .toEqual({
          toolCallId: "call_local",
          args: { query: "streaming" },
        });
      expect(events.find((event) => event.type === "tool.call.result")?.payload)
        .toMatchObject({
          toolCallId: "call_local",
          result: {
            query: "streaming",
          },
          resultPreview: "Demo note for streaming",
        });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("maps OpenRouter chat stream chunks into normalized adapter chunks", async () => {
    const chunks = await loadFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "reasoning.status",
      "text.delta",
      "text.delta",
      "reasoning.finished",
      "run.finished",
    ]);
    expect(JSON.stringify(normalized)).not.toContain("hidden reasoning");
    expect(JSON.stringify(normalized)).not.toContain("reasoning_details");
  });

  it("maps OpenRouter reasoning details without leaking raw reasoning by default", async () => {
    const chunks: OpenRouterChatCompletionChunk[] = [
      {
        id: "chatcmpl_reasoning",
        model: DEFAULT_OPENROUTER_MODEL,
        choices: [{ index: 0, delta: { reasoning: "private raw trace" }, finish_reason: null }],
      },
      {
        id: "chatcmpl_reasoning",
        choices: [{
          index: 0,
          delta: {
            reasoning_details: [
              { type: "reasoning.summary", text: "Public summary." },
              { type: "reasoning.encrypted", data: "opaque encrypted reasoning" },
            ],
          },
          finish_reason: null,
        }],
      },
      {
        id: "chatcmpl_reasoning",
        choices: [{ index: 0, delta: { content: "Final answer." }, finish_reason: "stop" }],
      },
    ];

    const events = await collect(streamOpenRouterAgentUXEvents(chunks, {
      runId: "run_openrouter_reasoning",
      now: () => 1760000200000,
      idFactory: (prefix) => `${prefix}_fixed`,
    }, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));
    const runtime = createAgentUXRuntime();
    runtime.dispatchMany(events);

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "reasoning.summary",
      "text.started",
      "text.delta",
      "reasoning.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(JSON.stringify(events)).not.toContain("private raw trace");
    expect(JSON.stringify(events)).not.toContain("opaque encrypted reasoning");
    expect(events.find((event) => event.type === "reasoning.summary")?.payload).toEqual({
      reasoningId: "rsn_openrouter",
      summary: "Public summary.",
      kind: "summary",
      format: "markdown",
    });
    expect(createAgentUXViewModel(runtime.getState()).timeline).toEqual([
      expect.objectContaining({ kind: "reasoning", summary: undefined }),
      expect.objectContaining({ kind: "message", text: "Final answer." }),
    ]);
    expect(createAgentUXViewModel(runtime.getState(), {
      policy: { reasoning: { show: "summary" } },
    }).timeline[0]).toMatchObject({
      kind: "reasoning",
      summary: "Public summary.",
    });
  });

  it("maps workbench OpenAI-compatible reasoning_content without leaking raw reasoning", async () => {
    const chunks = await loadLMStudioReasoningContentFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: "local-model",
      providerName: "lmstudio",
      title: "LM Studio chat",
    }));
    const events = await collect(streamOpenRouterAgentUXEvents(chunks, {
      runId: "run_lmstudio_reasoning",
      now: () => 1760000200000,
    }, {
      model: "local-model",
      providerName: "lmstudio",
      title: "LM Studio chat",
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "reasoning.status",
      "text.delta",
      "reasoning.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "reasoning.status",
      "text.started",
      "text.delta",
      "reasoning.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(JSON.stringify(normalized)).not.toContain("workbench raw reasoning_content fragment");
    expect(JSON.stringify(normalized)).not.toContain("reasoning_content");
    expect(JSON.stringify(events)).not.toContain("workbench raw reasoning_content fragment");
    expect(JSON.stringify(events)).not.toContain("reasoning_content");
    expect(events.find((event) => event.type === "reasoning.status")?.payload).toEqual({
      reasoningId: "rsn_openrouter",
      status: "thinking",
      label: "Reasoning",
    });
    expect(events.find((event) => event.type === "text.delta")?.payload).toEqual({
      textId: "openrouter_text",
      delta: "Local safe answer.",
    });
  });

  it("plumbs OpenRouter usage extras and provider finish metadata into run.finished", async () => {
    const chunks: OpenRouterChatCompletionChunk[] = [
      {
        id: "chatcmpl_usage",
        model: DEFAULT_OPENROUTER_MODEL,
        provider: "test-provider",
        system_fingerprint: "fp_123",
        service_tier: "auto",
        choices: [{
          index: 0,
          delta: { content: "Answer" },
          finish_reason: "stop",
          native_finish_reason: "stop",
        }],
        usage: {
          prompt_tokens: 10,
          prompt_tokens_details: { cached_tokens: 4 },
          completion_tokens: 6,
          completion_tokens_details: { reasoning_tokens: 3 },
          total_tokens: 16,
          cost: "0.00042",
          cost_details: { currency: "USD" },
          server_tool_use: { web_search_requests: 2 },
        },
      },
    ];

    const events = await collect(streamOpenRouterAgentUXEvents(chunks, {
      runId: "run_openrouter_usage",
      now: () => 1760000200000,
    }, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));

    expect(events.at(-1)).toMatchObject({
      type: "run.finished",
      payload: {
        usage: {
          inputTokens: 10,
          outputTokens: 6,
          reasoningTokens: 3,
          cacheReadInputTokens: 4,
          cachedInputTokens: 4,
          totalTokens: 16,
          cost: 0.00042,
          currency: "USD",
          webSearchRequests: 2,
        },
        metadata: {
          provider: {
            name: "openrouter",
            model: DEFAULT_OPENROUTER_MODEL,
            provider: "test-provider",
            systemFingerprint: "fp_123",
            serviceTier: "auto",
            finishReason: "stop",
            nativeFinishReason: "stop",
          },
        },
      },
    });
  });

  it("treats empty length finishes as model errors and non-empty length finishes as truncated success", async () => {
    const emptyLengthEvents = await collect(streamOpenRouterAgentUXEvents([
      {
        id: "chatcmpl_empty_length",
        choices: [{ index: 0, delta: {}, finish_reason: "length" }],
      },
    ], {
      runId: "run_empty_length",
      now: () => 1760000200000,
    }, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));
    const partialLengthEvents = await collect(streamOpenRouterAgentUXEvents([
      {
        id: "chatcmpl_partial_length",
        choices: [{ index: 0, delta: { content: "Partial answer" }, finish_reason: "length" }],
      },
    ], {
      runId: "run_partial_length",
      now: () => 1760000200000,
    }, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));

    expect(emptyLengthEvents.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(emptyLengthEvents.at(-1)?.payload).toMatchObject({
      code: "MODEL_OUTPUT_TRUNCATED",
      category: "model",
      retryable: false,
      userMessage: "The model output was truncated before producing a usable answer.",
    });
    expect(partialLengthEvents.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.finished",
      "run.finished",
    ]);
    expect(partialLengthEvents.at(-1)?.payload).toMatchObject({
      metadata: {
        truncated: true,
        provider: {
          finishReason: "length",
        },
      },
    });
  });

  it("treats content-filter finishes as safe policy errors without raw provider details", async () => {
    const events = await collect(streamOpenRouterAgentUXEvents(
      await loadContentFilterFixtureChunks(),
      {
        runId: "run_content_filter",
        now: () => 1760000200000,
      },
      {
        model: DEFAULT_OPENROUTER_MODEL,
      },
    ));
    const runtime = createAgentUXRuntime();
    runtime.dispatchMany(events);
    const viewModel = createAgentUXViewModel(runtime.getState());

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.finished",
      "run.error",
    ]);
    expect(events.at(-1)?.payload).toMatchObject({
      code: "MODEL_OUTPUT_FILTERED",
      category: "policy",
      retryable: false,
      userMessage: "The model response was blocked by a content policy.",
      developerMessage: "OpenRouter returned finish_reason=content_filter.",
      metadata: {
        provider: {
          name: "openrouter",
          model: DEFAULT_OPENROUTER_MODEL,
          finishReason: "content_filter",
        },
      },
    });
    expect(JSON.stringify(events)).not.toContain("provider raw moderation detail");
    expect(JSON.stringify(events)).not.toContain("safety:secret_policy_code");
    expect(JSON.stringify(runtime.getState())).not.toContain("provider raw moderation detail");
    expect(JSON.stringify(runtime.getState())).not.toContain("safety:secret_policy_code");
    expect(JSON.stringify(viewModel)).not.toContain("safety:secret_policy_code");
    expect(viewModel.errors[0]).toMatchObject({
      kind: "error",
      message: "The model response was blocked by a content policy.",
      code: "MODEL_OUTPUT_FILTERED",
    });
  });

  it("maps OpenRouter tool calls into canonical tool events", async () => {
    const chunks = await loadToolFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
      executeDemoTools: true,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.result",
      "tool.call.finished",
      "run.finished",
    ]);
    expect(normalized.find((chunk) => chunk.type === "tool.call.started")?.payload).toMatchObject({
      toolCallId: "call_demo_lookup",
      name: "lookup_agent_ux_note",
      title: "lookup_agent_ux_note",
    });
    expect(normalized.find((chunk) => chunk.type === "tool.call.running")?.payload).toEqual({
      toolCallId: "call_demo_lookup",
      args: { query: "tool events" },
    });
    expect(normalized.find((chunk) => chunk.type === "tool.call.result")?.payload).toMatchObject({
      toolCallId: "call_demo_lookup",
      resultPreview: "Demo note for tool events",
    });
  });

  it("maps unsupported OpenRouter tool calls into awaiting approval", async () => {
    const chunks = await loadToolFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
      executeDemoTools: false,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
    ]);
    expect(normalized.find((chunk) => chunk.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "call_demo_lookup",
        prompt: "Tool call is ready for application execution.",
        argsPreview: { query: "tool events" },
      });
    expect(normalized.some((chunk) => chunk.type === "tool.call.running")).toBe(false);
    expect(normalized.some((chunk) => chunk.type === "tool.call.result")).toBe(false);
    expect(normalized.some((chunk) => chunk.type === "tool.call.finished")).toBe(false);
    expect(normalized.some((chunk) => chunk.type === "run.finished")).toBe(false);
  });

  it("emits canonical tool errors when the demo tool executor fails", async () => {
    const chunks = await loadToolFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
      executeDemoTools: true,
      demoToolExecutor: () => {
        throw new Error("demo executor failed");
      },
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.error",
      "tool.call.finished",
      "run.finished",
    ]);
    expect(normalized.find((chunk) => chunk.type === "tool.call.error")?.payload)
      .toMatchObject({
        toolCallId: "call_demo_lookup",
        code: "DEMO_TOOL_ERROR",
        retryable: false,
        userMessage: "The demo tool failed.",
        developerMessage: "demo executor failed",
      });
    expect(normalized.find((chunk) => chunk.type === "tool.call.finished")?.payload).toEqual({
      toolCallId: "call_demo_lookup",
      status: "error",
    });
  });

  it("sends the demo tool schema to OpenRouter when tools are enabled", async () => {
    let requestBody: unknown;
    const chunks = await collect(streamOpenRouterChatCompletions({
      apiKey: "test-key",
      model: DEFAULT_OPENROUTER_MODEL,
      messages: [{ role: "user", content: "use the demo tool" }],
      tools: DEMO_OPENROUTER_TOOLS,
      toolChoice: DEMO_OPENROUTER_TOOL_CHOICE,
      fetchFn: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response("data: [DONE]\n\n", { status: 200 });
      }) as typeof fetch,
    }));

    expect(chunks).toEqual([]);
    expect(requestBody).toMatchObject({
      model: DEFAULT_OPENROUTER_MODEL,
      tools: DEMO_OPENROUTER_TOOLS,
      tool_choice: DEMO_OPENROUTER_TOOL_CHOICE,
    });
  });

  it("maps reasoning request policy into the OpenRouter request body", async () => {
    let requestBody: unknown;
    const chunks = await collect(streamOpenRouterChatCompletions({
      apiKey: "test-key",
      model: DEFAULT_OPENROUTER_MODEL,
      messages: [{ role: "user", content: "think briefly" }],
      reasoning: { mode: "effort", effort: "high" },
      excludeReasoning: true,
      fetchFn: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response("data: [DONE]\n\n", { status: 200 });
      }) as typeof fetch,
    }));

    expect(chunks).toEqual([]);
    expect(requestBody).toMatchObject({
      model: DEFAULT_OPENROUTER_MODEL,
      reasoning: {
        effort: "high",
        exclude: true,
      },
    });
  });

  it("passes the demo tool flag from the API request into the OpenRouter request", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "use the demo tool",
      model: DEFAULT_OPENROUTER_MODEL,
      demoTool: true,
    });
    const response = new FakeResponse();
    let requestBody: unknown;
    let resolveFetchCalled: () => void = () => {};
    const fetchCalled = new Promise<void>((resolve) => {
      resolveFetchCalled = resolve;
    });

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body ?? "{}"));
      resolveFetchCalled();
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await fetchCalled;

      expect(requestBody).toMatchObject({
        model: DEFAULT_OPENROUTER_MODEL,
        tools: DEMO_OPENROUTER_TOOLS,
        tool_choice: DEMO_OPENROUTER_TOOL_CHOICE,
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("passes reasoning policy from the API request into the OpenRouter request", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "think within budget",
      model: DEFAULT_OPENROUTER_MODEL,
      reasoning: {
        mode: "budget",
        budget: { maxReasoningTokens: 256, reserveOutputTokens: 128 },
      },
      excludeReasoning: true,
    });
    const response = new FakeResponse();
    let requestBody: unknown;
    let resolveFetchCalled: () => void = () => {};
    const fetchCalled = new Promise<void>((resolve) => {
      resolveFetchCalled = resolve;
    });

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body ?? "{}"));
      resolveFetchCalled();
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await fetchCalled;

      expect(requestBody).toMatchObject({
        model: DEFAULT_OPENROUTER_MODEL,
        reasoning: {
          max_tokens: 256,
          reserve_output_tokens: 128,
          exclude: true,
        },
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("continues with OpenRouter after an approved demo tool result", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const runRequest = new FakeRequest({
      prompt: "use the demo tool",
      model: DEFAULT_OPENROUTER_MODEL,
      demoTool: true,
    });
    const runResponse = new FakeResponse();
    const requestBodies: Array<Record<string, unknown>> = [];

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      const fixture = requestBodies.length === 1
        ? toolFixturePath
        : toolContinuationFixturePath;
      return new Response(readFileSync(fixture, "utf8"), { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        runRequest as unknown as Parameters<typeof handleApiRequest>[0],
        runResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      await waitFor(() => runResponse.chunks.join("").includes("tool.call.awaiting_approval"));
      const beforeApproval = eventTypesFromSSE(runResponse.chunks.join(""));

      expect(beforeApproval).toEqual([
        "run.started",
        "tool.call.started",
        "tool.call.args.delta",
        "tool.call.args.delta",
        "tool.call.awaiting_approval",
      ]);
      expect(runResponse.writableEnded).toBe(false);

      const approvalEvent = agentUXClientEventBuilders.toolCallApprovalSubmitted({
        id: "client_evt_approval_1",
        clientId: "client_browser_approval",
        clientSeq: 1,
        ts: 1760000100001,
        target: { kind: "tool", id: "call_demo_lookup" },
        correlationId: "corr_approval_1",
      }, {
        approved: true,
      });
      const approvalRequest = new FakeRequest(approvalEvent, "/api/client-events");
      const approvalResponse = new FakeResponse();

      await handleApiRequest(
        approvalRequest as unknown as Parameters<typeof handleApiRequest>[0],
        approvalResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.writableEnded);

      expect(approvalResponse.statusCode).toBe(202);
      expect(JSON.parse(approvalResponse.chunks.join(""))).toMatchObject({
        accepted: true,
        duplicate: false,
        correlationId: "corr_approval_1",
      });

      const eventsAfterApproval = eventsFromSSE(runResponse.chunks.join(""));
      expect(eventsAfterApproval.map((event) => event.type)).toEqual([
        "run.started",
        "tool.call.started",
        "tool.call.args.delta",
        "tool.call.args.delta",
        "tool.call.awaiting_approval",
        "tool.call.running",
        "tool.call.result",
        "tool.call.finished",
        "text.started",
        "text.delta",
        "text.delta",
        "text.finished",
        "run.finished",
      ]);
      expect(eventsAfterApproval.map((event) => event.seq)).toEqual(
        eventsAfterApproval.map((_event, index) => index + 1),
      );
      expect(eventsAfterApproval.slice(5).every(
        (event) => event.payload.metadata?.correlationId === "corr_approval_1",
      )).toBe(true);

      expect(requestBodies).toHaveLength(2);
      expect(requestBodies[0]).toMatchObject({
        tools: DEMO_OPENROUTER_TOOLS,
        tool_choice: DEMO_OPENROUTER_TOOL_CHOICE,
      });
      expect(requestBodies[1].tools).toBeUndefined();
      expect(requestBodies[1].tool_choice).toBeUndefined();
      expect(requestBodies[1].messages).toEqual([
        { role: "user", content: "use the demo tool" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_demo_lookup",
              type: "function",
              function: {
                name: "lookup_agent_ux_note",
                arguments: "{\"query\":\"tool events\"}",
              },
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "call_demo_lookup",
          name: "lookup_agent_ux_note",
          content: JSON.stringify({
            query: "tool events",
            note: "Agent UX maps provider tool calls into canonical tool.call.* events before UI state updates.",
          }),
        },
      ]);

      const runtime = createAgentUXRuntime();
      for (const event of eventsAfterApproval) {
        runtime.dispatch(event);
      }
      expect(createAgentUXViewModel(runtime.getState()).visibleMessages.at(-1)?.text)
        .toBe("Agent UX tool events are normalized before the UI updates.");

      const duplicateResponse = new FakeResponse();
      await handleApiRequest(
        new FakeRequest(approvalEvent, "/api/client-events") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        duplicateResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      expect(duplicateResponse.statusCode).toBe(202);
      expect(JSON.parse(duplicateResponse.chunks.join(""))).toMatchObject({
        accepted: true,
        duplicate: true,
        correlationId: "corr_approval_1",
      });
      expect(eventsFromSSE(runResponse.chunks.join("")).map((event) => event.type)).toEqual(
        eventsAfterApproval.map((event) => event.type),
      );
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("preserves raw tool arguments when approved tool args do not parse", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const runRequest = new FakeRequest({
      prompt: "use malformed tool args",
      model: DEFAULT_OPENROUTER_MODEL,
      demoTool: true,
    });
    const runResponse = new FakeResponse();
    const requestBodies: Array<Record<string, unknown>> = [];
    const malformedToolArgsSSE = [
      'data: {"id":"chatcmpl_malformed_tool","model":"deepseek/deepseek-v4-flash","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"call_demo_lookup","type":"function","function":{"name":"lookup_agent_ux_note","arguments":""}}]},"finish_reason":null}]}',
      'data: {"id":"chatcmpl_malformed_tool","model":"deepseek/deepseek-v4-flash","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"query\\":"}}]},"finish_reason":"tool_calls"}]}',
      "data: [DONE]",
    ].join("\n\n");

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(
        requestBodies.length === 1
          ? malformedToolArgsSSE
          : readFileSync(toolContinuationFixturePath, "utf8"),
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      await handleApiRequest(
        runRequest as unknown as Parameters<typeof handleApiRequest>[0],
        runResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.chunks.join("").includes("tool.call.awaiting_approval"));

      const approvalEvent = agentUXClientEventBuilders.toolCallApprovalSubmitted({
        id: "client_evt_approval_malformed_args",
        clientId: "client_browser_approval",
        clientSeq: 3,
        ts: 1760000100003,
        target: { kind: "tool", id: "call_demo_lookup" },
        correlationId: "corr_approval_malformed_args",
      }, {
        approved: true,
      });

      await handleApiRequest(
        new FakeRequest(approvalEvent, "/api/client-events") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        new FakeResponse() as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.writableEnded);

      expect(requestBodies).toHaveLength(2);
      expect(requestBodies[1].messages).toEqual([
        { role: "user", content: "use malformed tool args" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_demo_lookup",
              type: "function",
              function: {
                name: "lookup_agent_ux_note",
                arguments: "{\"query\":",
              },
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "call_demo_lookup",
          name: "lookup_agent_ux_note",
          content: JSON.stringify({
            query: "Agent UX",
            note: "Agent UX maps provider tool calls into canonical tool.call.* events before UI state updates.",
          }),
        },
      ]);
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("emits a correlated run error when OpenRouter tool continuation fails", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const runRequest = new FakeRequest({
      prompt: "use the demo tool",
      model: DEFAULT_OPENROUTER_MODEL,
      demoTool: true,
    });
    const runResponse = new FakeResponse();
    const requestBodies: Array<Record<string, unknown>> = [];

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      if (requestBodies.length === 1) {
        return new Response(readFileSync(toolFixturePath, "utf8"), { status: 200 });
      }
      throw new Error("continuation boom");
    }) as typeof fetch;

    try {
      await handleApiRequest(
        runRequest as unknown as Parameters<typeof handleApiRequest>[0],
        runResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.chunks.join("").includes("tool.call.awaiting_approval"));

      const approvalEvent = agentUXClientEventBuilders.toolCallApprovalSubmitted({
        id: "client_evt_approval_continuation_error",
        clientId: "client_browser_approval",
        clientSeq: 4,
        ts: 1760000100004,
        target: { kind: "tool", id: "call_demo_lookup" },
        correlationId: "corr_approval_continuation_error",
      }, {
        approved: true,
      });
      const approvalResponse = new FakeResponse();

      await handleApiRequest(
        new FakeRequest(approvalEvent, "/api/client-events") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        approvalResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.writableEnded);

      expect(approvalResponse.statusCode).toBe(202);
      expect(requestBodies).toHaveLength(2);
      const events = eventsFromSSE(runResponse.chunks.join(""));
      expect(events.map((event) => event.type)).toEqual([
        "run.started",
        "tool.call.started",
        "tool.call.args.delta",
        "tool.call.args.delta",
        "tool.call.awaiting_approval",
        "tool.call.running",
        "tool.call.result",
        "tool.call.finished",
        "run.error",
      ]);
      expect(events.at(-1)?.payload).toMatchObject({
        code: "OPENROUTER_CONTINUATION_ERROR",
        category: "unknown",
        retryable: false,
        userMessage: "The OpenRouter continuation request failed.",
        developerMessage: "continuation boom",
        metadata: { correlationId: "corr_approval_continuation_error" },
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  browserE2EIt("drives browser demo tool approval and renders the OpenRouter continuation answer", async () => {
    if (!browserE2EExecutable) {
      throw new Error(browserE2EUnavailableReason ?? "Browser E2E test was not enabled.");
    }

    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const requestBodies: Array<Record<string, unknown>> = [];
    let server: (ViteDevServer & { url: string }) | undefined;
    let browser: ChromiumE2ESession | undefined;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

      if (url === "https://openrouter.ai/api/v1/chat/completions") {
        requestBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(readFileSync(
          requestBodies.length === 1 ? toolFixturePath : toolContinuationFixturePath,
          "utf8",
        ), { status: 200 });
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      server = await startOpenRouterExampleServer();
      browser = await ChromiumE2ESession.launch(browserE2EExecutable);
      await browser.open(server.url);
      await browser.selectProvider("openrouter");

      await browser.evaluate(`
        (() => {
          const prompt = document.querySelector("#prompt-input");
          const demoTool = document.querySelector("#demo-tool-input");
          if (!(prompt instanceof HTMLTextAreaElement) || !(demoTool instanceof HTMLInputElement)) {
            throw new Error("OpenRouter WebUI form controls were not found.");
          }
          prompt.value = "use the demo tool";
          demoTool.checked = true;
          document.querySelector("#run-form").requestSubmit();
        })()
      `);

      await browser.waitForExpression(`
        Array.from(document.querySelectorAll(".tool-approve-btn"))
          .some((button) => button.textContent === "Approve")
      `);
      await browser.evaluate(`
        (() => {
          const approve = Array.from(document.querySelectorAll(".tool-approve-btn"))
            .find((button) => button.textContent === "Approve");
          if (!(approve instanceof HTMLButtonElement)) {
            throw new Error("Approve button was not found.");
          }
          approve.click();
        })()
      `);

      const finalState = await browser.waitForExpression<{
        runStatus: string | null;
        timelineText: string | null;
        toolText: string | null;
        errorText: string | null;
      }>(`
        (() => {
          const state = {
            runStatus: document.querySelector("#run-status")?.textContent,
            timelineText: document.querySelector("#chat-transcript")?.textContent,
            toolText: document.querySelector("#chat-transcript")?.textContent,
            errorText: document.querySelector("#error-area")?.textContent,
          };
          return state.timelineText?.includes(${JSON.stringify(finalToolContinuationAnswer)})
            ? state
            : false;
        })()
      `);

      expect(finalState.runStatus).toBe("finished");
      expect(finalState.timelineText).toContain(finalToolContinuationAnswer);
      expect(finalState.toolText).toContain("lookup_agent_ux_note");
      expect(finalState.errorText).toBe("");
      expect(requestBodies).toHaveLength(2);
      expect(requestBodies[0]).toMatchObject({
        tools: DEMO_OPENROUTER_TOOLS,
        tool_choice: DEMO_OPENROUTER_TOOL_CHOICE,
      });
      expect(requestBodies[1].messages).toEqual([
        { role: "user", content: "use the demo tool" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_demo_lookup",
              type: "function",
              function: {
                name: "lookup_agent_ux_note",
                arguments: "{\"query\":\"tool events\"}",
              },
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "call_demo_lookup",
          name: "lookup_agent_ux_note",
          content: JSON.stringify({
            query: "tool events",
            note: "Agent UX maps provider tool calls into canonical tool.call.* events before UI state updates.",
          }),
        },
      ]);
    } finally {
      await browser?.close();
      await server?.close();
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  }, 30_000);

  browserE2EIt("loads server-side OpenRouter model settings and submits the selected model", async () => {
    if (!browserE2EExecutable) {
      throw new Error(browserE2EUnavailableReason ?? "Browser E2E test was not enabled.");
    }

    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const chatRequests: Array<Record<string, unknown>> = [];
    let modelFetches = 0;
    let server: (ViteDevServer & { url: string }) | undefined;
    let browser: ChromiumE2ESession | undefined;

    process.env.OPENROUTER_API_KEY = "sk-or-browser-test-key";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

      if (url === "https://openrouter.ai/api/v1/models") {
        modelFetches += 1;
        return Response.json({
          data: [
            {
              id: "openai/gpt-4o",
              name: "GPT-4o",
              context_length: 128000,
              top_provider: { max_completion_tokens: 16384 },
              supported_parameters: ["tools", "reasoning"],
            },
            {
              id: DEFAULT_OPENROUTER_MODEL,
              name: "DeepSeek V4 Flash",
              context_length: 64000,
              top_provider: { max_completion_tokens: 8192 },
              supported_parameters: ["tools"],
            },
          ],
        });
      }

      if (url === "https://openrouter.ai/api/v1/chat/completions") {
        chatRequests.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      server = await startOpenRouterExampleServer();
      browser = await ChromiumE2ESession.launch(browserE2EExecutable);
      await browser.open(server.url);
      await browser.selectProvider("openrouter", { dispatchChange: true });

      const loaded = await browser.waitForExpression<{
        model: string;
      }>(`
        (() => {
          const input = document.querySelector("#provider-model-input");
          if (!(input instanceof HTMLInputElement)) return false;
          return input.value.length > 0
            ? { model: input.value }
            : false;
        })()
      `, 10_000);

      await browser.evaluate(`
        (() => {
          const prompt = document.querySelector("#prompt-input");
          const model = document.querySelector("#provider-model-input");
          if (!(prompt instanceof HTMLTextAreaElement) || !(model instanceof HTMLInputElement)) {
            throw new Error("OpenRouter WebUI model settings controls were not found.");
          }
          prompt.value = "use selected model";
          model.value = "openai/gpt-4o";
          model.dispatchEvent(new Event("input", { bubbles: true }));
          document.querySelector("#run-form").requestSubmit();
        })()
      `);

      await browser.waitForExpression(`
        document.querySelector("#run-status")?.textContent === "finished"
      `, 10_000);

      expect(loaded.model).toBe(DEFAULT_OPENROUTER_MODEL);
      expect(modelFetches).toBe(1);
      expect(chatRequests[0]).toMatchObject({
        model: "openai/gpt-4o",
        messages: [{ role: "user", content: "use selected model" }],
      });
    } finally {
      await browser?.close();
      await server?.close();
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  }, 30_000);

  browserE2EIt("drives the UI/UX test workbench with chat bubbles and canonical event observability", async () => {
    if (!browserE2EExecutable) {
      throw new Error(browserE2EUnavailableReason ?? "Browser E2E test was not enabled.");
    }

    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const chatRequests: Array<Record<string, unknown>> = [];
    let server: (ViteDevServer & { url: string }) | undefined;
    let browser: ChromiumE2ESession | undefined;

    process.env.OPENROUTER_API_KEY = "sk-or-browser-test-key";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

      if (url === "https://openrouter.ai/api/v1/chat/completions") {
        chatRequests.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      server = await startOpenRouterExampleServer();
      browser = await ChromiumE2ESession.launch(browserE2EExecutable);
      await browser.open(server.url);
      await browser.selectProvider("openrouter");

      const loaded = await browser.waitForExpression<{
        title: string | null;
        eventTabs: string[];
        providerOptions: string[];
      }>(`
        (() => {
          const title = document.querySelector("#workbench-title")?.textContent ?? null;
          const eventTabs = Array.from(document.querySelectorAll("[data-debug-tab]"))
            .map((node) => node.textContent ?? "");
          const provider = document.querySelector("#provider-select");
          const providerOptions = provider instanceof HTMLSelectElement
            ? Array.from(provider.options).map((option) => option.value)
            : [];
          return title?.includes("Agent UX Workbench") &&
            eventTabs.includes("Canonical events") &&
            eventTabs.includes("Render model") &&
            providerOptions.includes("openrouter")
            ? { title, eventTabs, providerOptions }
            : false;
        })()
      `, 10_000);

      await browser.evaluate(`
        (() => {
          const prompt = document.querySelector("#prompt-input");
          if (!(prompt instanceof HTMLTextAreaElement)) {
            throw new Error("Workbench prompt input was not found.");
          }
          prompt.value = "show the canonical stream";
          document.querySelector("#run-form").requestSubmit();
        })()
      `);

      const finalState = await browser.waitForExpression<{
        runStatus: string | null;
        userBubble: string | null;
        assistantBubble: string | null;
        eventTypes: string[];
        pipeline: string | null;
        diagnostic: string | null;
        viewModelText: string | null;
      }>(`
        (() => {
          const eventTypes = Array.from(document.querySelectorAll("#event-stream [data-event-type]"))
            .map((node) => node.getAttribute("data-event-type") ?? "");
          const state = {
            runStatus: document.querySelector("#run-status")?.textContent,
            userBubble: document.querySelector("#chat-transcript .chat-bubble.user")?.textContent ?? null,
            assistantBubble: document.querySelector("#chat-transcript .chat-bubble.assistant")?.textContent ?? null,
            eventTypes,
            pipeline: document.querySelector("#pipeline-view")?.textContent ?? null,
            diagnostic: document.querySelector("#diagnostic-summary")?.textContent ?? null,
            viewModelText: document.querySelector("#viewmodel-panel")?.textContent ?? null,
          };
          return state.runStatus === "finished" &&
            state.userBubble?.includes("show the canonical stream") &&
            state.assistantBubble?.includes("Hello from OpenRouter.") &&
            eventTypes.includes("run.started") &&
            eventTypes.includes("text.delta") &&
            eventTypes.includes("run.finished") &&
            state.pipeline?.includes("Provider") &&
            state.pipeline?.includes("Adapter") &&
            state.pipeline?.includes("Runtime") &&
            state.diagnostic?.includes("finished") &&
            state.viewModelText?.includes("visibleMessages")
            ? state
            : false;
        })()
      `, 10_000);

      expect(loaded.title).toContain("Agent UX Workbench");
      expect(loaded.eventTabs).toEqual(expect.arrayContaining([
        "Canonical events",
        "Runtime state",
        "Render model",
        "Transport",
      ]));
      expect(loaded.providerOptions).toContain("lmstudio");
      expect(finalState.assistantBubble).toContain("Hello from OpenRouter.");
      expect(finalState.diagnostic).toContain("SDK event stream reached finished");
      expect(chatRequests[0]).toMatchObject({
        messages: [{ role: "user", content: "show the canonical stream" }],
      });
    } finally {
      await browser?.close();
      await server?.close();
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  }, 30_000);

  browserE2EIt("drives browser capability attach and renders the final tray state", async () => {
    if (!browserE2EExecutable) {
      throw new Error(browserE2EUnavailableReason ?? "Browser E2E test was not enabled.");
    }

    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const openRouterRequests: Array<Record<string, unknown>> = [];
    let server: (ViteDevServer & { url: string }) | undefined;
    let browser: ChromiumE2ESession | undefined;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

      if (url === "https://openrouter.ai/api/v1/chat/completions") {
        openRouterRequests.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        throw new Error("Capability browser E2E must stay local-only.");
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      server = await startOpenRouterExampleServer();
      browser = await ChromiumE2ESession.launch(browserE2EExecutable);
      await browser.open(server.url);
      await browser.selectProvider("openrouter");

      await browser.evaluate(`
        (() => {
          window.__agentUxCapabilityClientEvents = [];
          const originalFetch = window.fetch.bind(window);
          window.fetch = async (input, init) => {
            const response = await originalFetch(input, init);
            const rawUrl = typeof input === "string"
              ? input
              : input instanceof URL
                ? input.href
                : input.url;
            const url = new URL(rawUrl, window.location.href);

            if (url.pathname === "/api/client-events") {
              const requestBody = typeof init?.body === "string"
                ? JSON.parse(init.body)
                : null;
              const responseBody = await response.clone().json().catch(async () =>
                response.clone().text()
              );
              window.__agentUxCapabilityClientEvents.push({
                request: requestBody,
                response: {
                  status: response.status,
                  ok: response.ok,
                  body: responseBody,
                },
              });
            }

            return response;
          };
        })()
      `);

      await browser.evaluate(`
        (() => {
          const prompt = document.querySelector("#prompt-input");
          const demoTool = document.querySelector("#demo-tool-input");
          const demoArtifact = document.querySelector("#demo-artifact-input");
          const demoCapability = document.querySelector("#demo-capability-input");
          if (
            !(prompt instanceof HTMLTextAreaElement) ||
            !(demoTool instanceof HTMLInputElement) ||
            !(demoArtifact instanceof HTMLInputElement) ||
            !(demoCapability instanceof HTMLInputElement)
          ) {
            throw new Error("OpenRouter WebUI capability form controls were not found.");
          }
          prompt.value = "show capabilities";
          demoTool.checked = false;
          demoArtifact.checked = false;
          demoCapability.checked = true;
          document.querySelector("#run-form").requestSubmit();
        })()
      `);

      await browser.waitForExpression(`
        (() => {
          const cards = Array.from(document.querySelectorAll("#capability-state .capability-card"));
          const github = cards.find((card) => card.textContent?.includes("GitHub: suggested"));
          const filesystem = cards.find((card) => card.textContent?.includes("Filesystem: attached"));
          return Boolean(
            filesystem &&
            github &&
            Array.from(github.querySelectorAll("button"))
              .some((button) => button.textContent === "Attach")
          );
        })()
      `);

      await browser.evaluate(`
        (() => {
          const github = Array.from(document.querySelectorAll("#capability-state .capability-card"))
            .find((card) => card.textContent?.includes("GitHub: suggested"));
          const attach = github
            ? Array.from(github.querySelectorAll("button"))
              .find((button) => button.textContent === "Attach")
            : undefined;
          if (!(attach instanceof HTMLButtonElement)) {
            throw new Error("GitHub capability Attach button was not found.");
          }
          attach.click();
        })()
      `);

      const finalState = await browser.waitForExpression<{
        runStatus: string | null;
        cards: Array<{ status: string | null; text: string | null }>;
        errorText: string | null;
        eventLog: string;
        clientEvents: Array<{
          request: Record<string, unknown> | null;
          response: {
            status: number;
            ok: boolean;
            body: unknown;
          };
        }>;
      }>(`
        (() => {
          const cards = Array.from(document.querySelectorAll("#capability-state .capability-card"))
            .map((card) => ({
              status: card.getAttribute("data-status"),
              text: card.textContent,
            }));
          const state = {
            runStatus: document.querySelector("#run-status")?.textContent,
            cards,
            errorText: document.querySelector("#error-area")?.textContent,
            eventLog: document.querySelector("#event-log")?.textContent ?? "",
            clientEvents: window.__agentUxCapabilityClientEvents ?? [],
          };
          const githubAttached = cards.some((card) =>
            card.status === "attached" && card.text?.includes("GitHub: attached")
          );
          const filesystemDetached = cards.some((card) =>
            card.status === "detached" &&
            card.text?.includes("Filesystem: detached") &&
            card.text?.includes("Filesystem capability disconnected after the demo attach.")
          );
          const attachAccepted = state.clientEvents.some((entry) =>
            entry.request?.type === "capability.attach.requested" &&
            entry.response.status === 202 &&
            entry.response.ok === true &&
            entry.response.body?.accepted === true
          );

          return state.runStatus === "finished" &&
            githubAttached &&
            filesystemDetached &&
            attachAccepted
            ? state
            : false;
        })()
      `, 10_000);

      const attachExchange = finalState.clientEvents.find((entry) =>
        entry.request?.type === "capability.attach.requested"
      );
      const correlationId = attachExchange?.request?.correlationId;

      expect(openRouterRequests).toHaveLength(0);
      expect(finalState.runStatus).toBe("finished");
      expect(finalState.cards).toEqual([
        expect.objectContaining({
          status: "detached",
          text: expect.stringContaining("Filesystem: detached"),
        }),
        expect.objectContaining({
          status: "attached",
          text: expect.stringContaining("GitHub: attached"),
        }),
      ]);
      expect(finalState.errorText).toBe("");
      expect(attachExchange).toMatchObject({
        request: {
          type: "capability.attach.requested",
          target: { kind: "capability", id: "cap_mcp_github" },
        },
        response: {
          status: 202,
          ok: true,
          body: {
            accepted: true,
            duplicate: false,
            runId: expect.any(String),
            lastSeq: 6,
          },
        },
      });
      expect(typeof correlationId).toBe("string");
      expect((correlationId as string).length).toBeGreaterThan(0);
      expect((attachExchange?.response.body as { correlationId?: unknown }).correlationId)
        .toBe(correlationId);

      const loggedEvents = eventsFromBrowserEventLog(finalState.eventLog);
      expect(loggedEvents.map((event) => event.type)).toEqual([
        "run.started",
        "capability.attached",
        "capability.suggested",
        "capability.attached",
        "capability.detached",
        "run.finished",
      ]);
      expect(loggedEvents.slice(3).map((event) => event.payload.metadata)).toEqual([
        { correlationId },
        { correlationId },
        { correlationId },
      ]);
    } finally {
      await browser?.close();
      await server?.close();
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  }, 30_000);

  it("streams the demo P0 UI artifact without calling OpenRouter", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "show a form artifact",
      model: DEFAULT_OPENROUTER_MODEL,
      demoArtifact: true,
    });
    const response = new FakeResponse();
    let fetchCalled = false;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const events = eventsFromSSE(response.chunks.join(""));
      expect(fetchCalled).toBe(false);
      expect(events.map((event) => event.type)).toEqual([
        "run.started",
        "artifact.created",
        "artifact.delta",
        "artifact.finished",
        "run.finished",
      ]);
      expect(events.find((event) => event.type === "artifact.created")?.payload)
        .toMatchObject({
          artifactId: "art_contact",
          kind: "ui",
          title: "Contact form",
        });
      expect(events.find((event) => event.type === "artifact.delta")?.payload)
        .toMatchObject({
          artifactId: "art_contact",
          format: "json",
          delta: {
            schemaVersion: "0.1",
            kind: "form",
            title: "Contact",
          },
        });

      const runtime = createAgentUXRuntime();
      for (const event of events) {
        runtime.dispatch(event);
      }
      const artifact = createAgentUXViewModel(runtime.getState()).timeline.find(
        (item) => item.kind === "artifact",
      );
      expect(artifact).toMatchObject({
        kind: "artifact",
        artifactKind: "ui",
        data: {
          kind: "form",
          submitAction: {
            actionId: "submit_contact",
          },
        },
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("streams demo capabilities and attaches a suggested capability by client event", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const runRequest = new FakeRequest({
      prompt: "show capabilities",
      model: DEFAULT_OPENROUTER_MODEL,
      demoCapability: true,
    });
    const runResponse = new FakeResponse();
    let fetchCalled = false;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        runRequest as unknown as Parameters<typeof handleApiRequest>[0],
        runResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      await waitFor(() => runResponse.chunks.join("").includes("capability.suggested"));
      const beforeAttach = eventsFromSSE(runResponse.chunks.join(""));

      expect(fetchCalled).toBe(false);
      expect(beforeAttach.map((event) => event.type)).toEqual([
        "run.started",
        "capability.attached",
        "capability.suggested",
      ]);

      const runtime = createAgentUXRuntime();
      for (const event of beforeAttach) {
        runtime.dispatch(event);
      }
      expect(createAgentUXViewModel(runtime.getState()).capabilities).toEqual([
        expect.objectContaining({ id: "cap_mcp_filesystem", status: "attached" }),
        expect.objectContaining({ id: "cap_mcp_github", status: "suggested" }),
      ]);

      const attachEvent = agentUXClientEventBuilders.capabilityAttachRequested({
        id: "client_evt_cap_attach_1",
        clientId: "client_browser_capability",
        clientSeq: 1,
        ts: 1760000100002,
        target: { kind: "capability", id: "cap_mcp_github" },
        correlationId: "corr_capability_1",
      });
      const attachResponse = new FakeResponse();

      await handleApiRequest(
        new FakeRequest(attachEvent, "/api/client-events") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        attachResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.writableEnded);

      expect(attachResponse.statusCode).toBe(202);
      expect(JSON.parse(attachResponse.chunks.join(""))).toMatchObject({
        accepted: true,
        duplicate: false,
        correlationId: "corr_capability_1",
      });

      const eventsAfterAttach = eventsFromSSE(runResponse.chunks.join(""));
      expect(eventsAfterAttach.map((event) => event.type)).toEqual([
        "run.started",
        "capability.attached",
        "capability.suggested",
        "capability.attached",
        "capability.detached",
        "run.finished",
      ]);
      expect(eventsAfterAttach.slice(3).map((event) => event.payload.metadata)).toEqual([
        { correlationId: "corr_capability_1" },
        { correlationId: "corr_capability_1" },
        { correlationId: "corr_capability_1" },
      ]);

      const finalRuntime = createAgentUXRuntime();
      for (const event of eventsAfterAttach) {
        finalRuntime.dispatch(event);
      }
      expect(createAgentUXViewModel(finalRuntime.getState()).capabilities).toEqual([
        expect.objectContaining({ id: "cap_mcp_filesystem", status: "detached" }),
        expect.objectContaining({ id: "cap_mcp_github", status: "attached" }),
      ]);
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects capability attach requests for invalid targets and missing pending suggestions", async () => {
    const wrongTargetEvent = agentUXClientEventBuilders.capabilityAttachRequested({
      id: "client_evt_cap_attach_wrong_target",
      clientId: "client_browser_capability_sad",
      clientSeq: 1,
      ts: 1760000100010,
      target: { kind: "tool", id: "cap_mcp_github" },
      correlationId: "corr_capability_wrong_target",
    });
    const wrongTargetResponse = new FakeResponse();

    await handleApiRequest(
      new FakeRequest(wrongTargetEvent, "/api/client-events") as unknown as Parameters<
        typeof handleApiRequest
      >[0],
      wrongTargetResponse as unknown as Parameters<typeof handleApiRequest>[1],
    );

    expect(wrongTargetResponse.statusCode).toBe(400);
    expect(JSON.parse(wrongTargetResponse.chunks.join(""))).toMatchObject({
      accepted: false,
      duplicate: false,
      correlationId: "corr_capability_wrong_target",
      error: {
        code: "INVALID_CAPABILITY_TARGET",
        message: "Capability attach events must target a capability.",
      },
    });

    const missingPendingEvent = agentUXClientEventBuilders.capabilityAttachRequested({
      id: "client_evt_cap_attach_missing_pending",
      clientId: "client_browser_capability_sad",
      clientSeq: 2,
      ts: 1760000100011,
      target: { kind: "capability", id: "cap_missing" },
      correlationId: "corr_capability_missing_pending",
    });
    const missingPendingResponse = new FakeResponse();

    await handleApiRequest(
      new FakeRequest(missingPendingEvent, "/api/client-events") as unknown as Parameters<
        typeof handleApiRequest
      >[0],
      missingPendingResponse as unknown as Parameters<typeof handleApiRequest>[1],
    );

    expect(missingPendingResponse.statusCode).toBe(404);
    expect(JSON.parse(missingPendingResponse.chunks.join(""))).toMatchObject({
      accepted: false,
      duplicate: false,
      correlationId: "corr_capability_missing_pending",
      error: {
        code: "CAPABILITY_ATTACHMENT_NOT_FOUND",
        message: "No pending capability attachment found.",
      },
    });
  });

  it("rejects invalid upstream client events at the example server boundary", async () => {
    const response = new FakeResponse();

    await handleApiRequest(
      new FakeRequest({
        protocol: "agent-ux",
        version: "0.1",
        id: "client_evt_invalid",
        type: "tool.call.approval.submitted",
        ts: 1760000100001,
        target: { kind: "tool", id: "call_demo_lookup" },
        payload: { approved: true },
      }, "/api/client-events") as unknown as Parameters<typeof handleApiRequest>[0],
      response as unknown as Parameters<typeof handleApiRequest>[1],
    );

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.chunks.join(""))).toMatchObject({
      accepted: false,
      duplicate: false,
      error: "Invalid Agent UX client event.",
      errors: expect.arrayContaining([
        { path: "$.clientId", message: "clientId must be a non-empty string." },
        { path: "$.clientSeq", message: "clientSeq must be a non-negative integer." },
        { path: "$.correlationId", message: "correlationId must be a non-empty string." },
      ]),
    });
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
      "reasoning.status",
      "text.started",
      "text.delta",
      "text.delta",
      "reasoning.finished",
      "text.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(JSON.stringify(events)).not.toContain("hidden reasoning");
    expect(JSON.stringify(events)).not.toContain("reasoning_details");
    expect(events.at(-1)?.payload).toMatchObject({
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

  it("streams OpenRouter tool calls through SSE into runtime and render-core view model", async () => {
    const chunks = await loadToolFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_openrouter_tool_fixture",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL, executeDemoTools: true },
    ));

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.result",
      "tool.call.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);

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
    expect(viewModel.timeline.map((item) => `${item.kind}:${item.id}`)).toContain(
      "tool:call_demo_lookup",
    );
    expect(viewModel.timeline.find((item) => item.kind === "tool")).toMatchObject({
      status: "success",
      preview: "Demo note for tool events",
    });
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
    expect(replayEventsAfterSeq(events, afterSeq).map((event) => event.seq)).toEqual([4, 5, 6, 7, 8]);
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

function eventsFromSSE(input: string) {
  return parseSSEStream(input)
    .flatMap((record) => record.kind === "event" ? [record.event] : []);
}

function eventsFromBrowserEventLog(input: string): AgentUXEvent[] {
  if (input.trim().length === 0) {
    return [];
  }

  return input.split(/\n\n(?=\{)/)
    .filter((chunk) => chunk.trim().length > 0)
    .map((chunk) => JSON.parse(chunk) as AgentUXEvent);
}

function eventTypesFromSSE(input: string): string[] {
  return eventsFromSSE(input).map((event) => event.type);
}

function jsonFromResponse<T>(response: FakeResponse): T {
  return JSON.parse(response.chunks.join("")) as T;
}

function headerValue(headers: HeadersInit | undefined, name: string): string | undefined {
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const entry = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return entry?.[1];
  }
  return headers?.[name] ?? headers?.[name.toLowerCase()];
}

async function waitFor(predicate: () => boolean, timeoutMs = 500): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition.");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function startOpenRouterExampleServer(): Promise<ViteDevServer & { url: string }> {
  const server = await createViteServer({
    configFile: resolve(exampleRoot, "vite.config.ts"),
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
    },
  });
  await server.listen();

  const url = server.resolvedUrls?.local[0];
  if (!url) {
    await server.close();
    throw new Error("Vite did not expose a local URL for the OpenRouter WebUI example.");
  }

  return Object.assign(server, { url });
}

class ChromiumE2ESession {
  private constructor(
    private readonly process: ChildProcess,
    private readonly userDataDir: string,
    private readonly ws: WebSocket,
  ) {
    this.ws.addEventListener("message", (event) => {
      this.handleMessage(event.data);
    });
  }

  private nextCommandId = 1;
  private readonly pending = new Map<number, {
    resolve: (value: CDPCommandResult) => void;
    reject: (error: Error) => void;
  }>();

  static async launch(executable: string): Promise<ChromiumE2ESession> {
    const port = await getFreePort();
    const userDataDir = await mkdtemp(join(tmpdir(), "agent-ux-openrouter-e2e-"));
    const process = spawn(executable, [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-gpu",
      "--disable-sync",
      "--no-default-browser-check",
      "--no-first-run",
      "about:blank",
    ], { stdio: ["ignore", "pipe", "pipe"] });

    process.stderr?.setEncoding("utf8");
    process.stdout?.resume();
    process.stderr?.resume();

    try {
      await waitForAsync(async () => {
        const response = await fetch(`http://127.0.0.1:${port}/json/version`).catch(() => undefined);
        return response?.ok === true;
      }, 10_000, "Timed out waiting for Chromium remote debugging.");

      const target = await fetch(`http://127.0.0.1:${port}/json/new`, {
        method: "PUT",
      }).then((response) => response.json()) as { webSocketDebuggerUrl?: string };

      if (!target.webSocketDebuggerUrl) {
        throw new Error("Chromium did not create a debuggable page target.");
      }

      const ws = await openWebSocket(target.webSocketDebuggerUrl);
      const session = new ChromiumE2ESession(process, userDataDir, ws);
      await session.command("Page.enable");
      await session.command("Runtime.enable");
      return session;
    } catch (error) {
      process.kill("SIGTERM");
      await rm(userDataDir, { force: true, recursive: true });
      throw error;
    }
  }

  async open(url: string): Promise<void> {
    await this.command("Page.navigate", { url });
    await this.waitForExpression(`
      document.readyState === "complete" && Boolean(document.querySelector("#run-form"))
    `, 10_000);
  }

  async selectProvider(
    provider: "fake" | "openrouter" | "lmstudio",
    options: { dispatchChange?: boolean } = {},
  ): Promise<void> {
    await this.evaluate(`
      (() => {
        const select = document.querySelector("#provider-select");
        if (!(select instanceof HTMLSelectElement)) {
          throw new Error("Provider selector was not found.");
        }
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
        setter?.call(select, ${JSON.stringify(provider)});
        if (${JSON.stringify(options.dispatchChange === true)}) {
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
      })()
    `);
    await this.waitForExpression(`
      document.querySelector("#provider-select")?.value === ${JSON.stringify(provider)}
    `);
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const response = await this.command("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (response.exceptionDetails) {
      throw new Error(`Browser evaluation failed: ${formatExceptionDetails(response.exceptionDetails)}`);
    }
    return response.result?.value as T;
  }

  async waitForExpression<T = true>(
    expression: string,
    timeoutMs = 5_000,
  ): Promise<T> {
    let lastError: unknown;
    const started = Date.now();

    while (Date.now() - started <= timeoutMs) {
      try {
        const value = await this.evaluate<T | false>(expression);
        if (value) {
          return value;
        }
      } catch (error) {
        lastError = error;
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    if (lastError) {
      throw lastError;
    }
    throw new Error("Timed out waiting for browser expression.");
  }

  async close(): Promise<void> {
    this.ws.close();
    for (const { reject } of this.pending.values()) {
      reject(new Error("Browser session closed."));
    }
    this.pending.clear();

    if (!this.process.killed) {
      this.process.kill("SIGTERM");
    }
    await waitForProcessExit(this.process);
    await rm(this.userDataDir, { force: true, recursive: true });
  }

  private command(method: string, params?: Record<string, unknown>): Promise<CDPCommandResult> {
    const id = this.nextCommandId++;
    const payload = JSON.stringify({ id, method, params });

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(payload);
    });
  }

  private handleMessage(data: unknown): void {
    const message = JSON.parse(typeof data === "string" ? data : String(data)) as CDPMessage;
    if (message.id === undefined) {
      return;
    }

    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);

    if (message.error) {
      pending.reject(new Error(`${message.error.code}: ${message.error.message}`));
      return;
    }

    pending.resolve(message.result ?? {});
  }
}

type CDPMessage = {
  id?: number;
  result?: CDPCommandResult;
  error?: {
    code: number;
    message: string;
  };
};

type CDPCommandResult = {
  result?: {
    value?: unknown;
    description?: string;
  };
  exceptionDetails?: {
    text?: string;
    exception?: {
      description?: string;
      value?: unknown;
    };
  };
  [key: string]: unknown;
};

function findChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.AGENT_UX_E2E_BROWSER,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];

  const executable = candidates.find((candidate): candidate is string =>
    typeof candidate === "string" && candidate.length > 0 && existsSync(candidate)
  );
  return executable;
}

async function getFreePort(): Promise<number> {
  const server = createNetServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolvePromise);
  });

  const address = server.address() as AddressInfo | null;
  if (!address) {
    server.close();
    throw new Error("Could not allocate a local debugging port.");
  }

  const port = address.port;
  await new Promise<void>((resolvePromise, reject) => {
    server.close((error) => error ? reject(error) : resolvePromise());
  });
  return port;
}

async function openWebSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolvePromise, reject) => {
    ws.addEventListener("open", () => resolvePromise(), { once: true });
    ws.addEventListener("error", () => reject(new Error("Failed to connect to Chromium.")), {
      once: true,
    });
  });
  return ws;
}

async function waitForAsync(
  predicate: () => Promise<boolean>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started <= timeoutMs) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(timeoutMessage);
}

async function waitForProcessExit(process: ChildProcess): Promise<void> {
  if (process.exitCode !== null || process.signalCode !== null) {
    return;
  }

  await Promise.race([
    new Promise<void>((resolvePromise) => process.once("exit", () => resolvePromise())),
    new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 1_000)),
  ]);
}

function formatExceptionDetails(details: NonNullable<CDPCommandResult["exceptionDetails"]>): string {
  if (details.exception?.description) {
    return details.exception.description;
  }
  if (details.exception?.value) {
    return String(details.exception.value);
  }
  return details.text ?? "Unknown browser exception.";
}

class FakeRequest implements AsyncIterable<Buffer> {
  readonly method: string;
  readonly url: string;
  readonly headers = {};
  private readonly body: string;
  private readonly closeListeners = new Set<() => void>();

  constructor(body: unknown, url = "/api/runs", method = "POST") {
    this.body = body === undefined ? "" : JSON.stringify(body);
    this.url = url;
    this.method = method;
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
