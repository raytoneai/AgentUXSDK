import { existsSync, readFileSync } from "node:fs";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  normalizeAgentUXAdapterChunks,
  type AgentUXAdapterContext,
  type AgentUXNormalizedAdapterChunk,
  type ReasoningRequestPolicy,
} from "@agent-ux/adapters-core";
import {
  agentUXEventBuilders,
  validateAgentUXUIArtifact,
  validateAgentUXClientEvent,
  type AgentUXClientEvent,
  type AgentUXEvent,
  type AgentUXUIArtifact,
} from "@agent-ux/protocol";
import { inspectAgentUXEvents } from "@agent-ux/diagnostics";
import {
  defaultAgentUXProviderConfigs,
  getAgentUXProviderConfig,
  validateAgentUXProviderApiKey,
  type AgentUXProviderConfig,
  type AgentUXProviderId,
} from "@agent-ux/provider-config";
import {
  createAgentUXSSEWriter,
  type AgentUXSSEWriter,
} from "@agent-ux/transport-sse";

import {
  type DemoOpenRouterToolResult,
  executeDemoOpenRouterTool,
  invalidRunRequestChunk,
  missingOpenRouterApiKeyChunk,
  missingProviderApiKeyChunk,
  resumeBufferMissChunk,
  toOpenRouterNormalizedAdapterChunks,
} from "./agentux-stream";
import {
  FAKE_TOOL_NAME,
  executeFakeWebSearch,
  runFakePreset,
  type FakePreset,
  type FakeRunOptions,
  type ReasoningScenario,
  type WorkbenchDebugTrace,
} from "./fake";
import {
  DEFAULT_LM_STUDIO_BASE_URL,
  DEFAULT_LM_STUDIO_MODEL,
  streamLMStudioOpenAICompatibleChatCompletions,
} from "./lmstudio";
import {
  DEMO_OPENROUTER_TOOL_CHOICE,
  DEMO_OPENROUTER_TOOL_NAME,
  DEMO_OPENROUTER_TOOLS,
  DEFAULT_OPENROUTER_MODEL,
  FALLBACK_OPENROUTER_MODELS,
  fetchOpenRouterModels,
  getOpenRouterApiKeyValidationError,
  streamOpenRouterChatCompletions,
  type OpenRouterChatMessage,
} from "./openrouter";

const envPath = resolve(dirname(fileURLToPath(import.meta.url)), "../.env");
const maxEventsPerRun = 200;
const maxDebugTracesPerRun = 600;
const maxSessions = 20;
const heartbeatMs = 10_000;
const clientEventDedupeWindowMs = 60_000;

export type RunRequestBody = {
  prompt?: unknown;
  provider?: unknown;
  model?: unknown;
  lmStudioBaseUrl?: unknown;
  runId?: unknown;
  afterSeq?: unknown;
  demoTool?: unknown;
  demoArtifact?: unknown;
  demoCapability?: unknown;
  reasoning?: unknown;
  excludeReasoning?: unknown;
  messages?: unknown;
  fakePreset?: unknown;
  reasoningScenario?: unknown;
  speedMultiplier?: unknown;
  providerEndpoint?: unknown;
  providerApiKey?: unknown;
  customEndpoint?: unknown;
  customApiKey?: unknown;
};

export type OpenRouterExampleEnv = {
  apiKey: string;
  model: string;
  referer?: string;
  appTitle?: string;
  reasoning?: ReasoningRequestPolicy;
  excludeReasoning?: boolean;
};

type ConfiguredProviderEnv = OpenRouterExampleEnv & {
  provider: AgentUXProviderConfig;
  envVarName: string;
};

type RunProvider = "fake" | "lmstudio" | "custom" | AgentUXProviderId;

type RunSubscriber = {
  writer: AgentUXSSEWriter;
  lastSeq: number;
  interval: ReturnType<typeof setInterval>;
  closed: boolean;
  close(): void;
};

type RunSession = {
  runId: string;
  events: AgentUXEvent[];
  subscribers: Set<RunSubscriber>;
  pendingToolApprovals: Map<string, PendingToolApproval>;
  pendingCapabilityAttachments: Map<string, PendingCapabilityAttachment>;
  openRouter?: OpenRouterContinuationConfig;
  terminal: boolean;
  started: boolean;
  abortController?: AbortController;
};

type OpenRouterContinuationConfig = {
  provider: AgentUXProviderConfig;
  apiKey: string;
  model: string;
  messages: OpenRouterChatMessage[];
  referer?: string;
  appTitle?: string;
  reasoning?: ReasoningRequestPolicy;
  excludeReasoning?: boolean;
};

type PendingToolApproval = {
  toolCallId: string;
  name: string;
  args?: unknown;
  argsText?: string;
};

type PendingCapabilityAttachment = {
  capabilityId: string;
};

type ClientEventResponseBody = {
  accepted: boolean;
  duplicate: boolean;
  correlationId?: string;
  runId?: string;
  lastSeq?: number;
  error?: string | {
    code: string;
    message: string;
  };
  errors?: unknown;
};

type ProcessedClientEvent = {
  createdAt: number;
  statusCode: number;
  body: ClientEventResponseBody;
};

const sessions = new Map<string, RunSession>();
// Example-local, in-memory idempotency cache. Production servers should use
// durable storage with TTL semantics, such as Redis or a database table.
const processedClientEvents = new Map<string, ProcessedClientEvent>();
const demoToolRegistry = new Map<string, typeof executeDemoOpenRouterTool>([
  [DEMO_OPENROUTER_TOOL_NAME, executeDemoOpenRouterTool],
  [FAKE_TOOL_NAME, executeFakeWebSearch],
]);

// Workbench-only: sidecar debug traces keyed by runId. Not part of the SDK protocol.
const debugTraces = new Map<string, WorkbenchDebugTrace[]>();
const demoUIArtifact = {
  schemaVersion: "0.1",
  kind: "form",
  title: "Contact",
  description: "Collect a contact email before the agent continues.",
  fields: [
    {
      name: "email",
      label: "Email",
      type: "text",
      required: true,
      valueSchema: {
        type: "string",
        minLength: 3,
      },
    },
    {
      name: "notify",
      label: "Notify me",
      type: "boolean",
      defaultValue: true,
    },
  ],
  submitAction: {
    actionId: "submit_contact",
    label: "Submit",
    intent: "primary",
    payloadSchema: {
      type: "object",
      properties: {
        email: { type: "string" },
        notify: { type: "boolean" },
      },
      required: ["email"],
    },
  },
} satisfies AgentUXUIArtifact;

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://agent-ux.local");
  if (url.pathname === "/api/client-events" || url.pathname === "/agent-ux/client-events") {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return true;
    }

    await handleClientEventRequest(req, res);
    return true;
  }

  if (url.pathname === "/api/provider-status") {
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET" });
      res.end("Method Not Allowed");
      return true;
    }

    const provider = configuredProviderValue(url.searchParams.get("provider"));
    const env = loadConfiguredProviderEnv(provider.id);
    sendJSON(res, 200, {
      provider: provider.id,
      configured: getProviderApiKeyValidationError(provider, env.apiKey) === undefined,
      source: "server-env",
    });
    return true;
  }

  if (url.pathname === "/api/models") {
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET" });
      res.end("Method Not Allowed");
      return true;
    }

    await handleModelsRequest(res, configuredProviderValue(url.searchParams.get("provider")));
    return true;
  }

  if (url.pathname === "/api/provider-test") {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return true;
    }

    await handleProviderTestRequest(req, res);
    return true;
  }

  const debugTraceMatch = /^\/api\/runs\/([^/]+)\/debug$/.exec(url.pathname);
  if (debugTraceMatch) {
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET" });
      res.end("Method Not Allowed");
      return true;
    }
    const traces = debugTraces.get(debugTraceMatch[1] ?? "") ?? [];
    sendJSON(res, 200, traces);
    return true;
  }

  const inspectionMatch = /^\/api\/runs\/([^/]+)\/inspection$/.exec(url.pathname);
  if (inspectionMatch) {
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET" });
      res.end("Method Not Allowed");
      return true;
    }

    const runId = decodeURIComponent(inspectionMatch[1] ?? "");
    const session = sessions.get(runId);
    if (!session) {
      sendJSON(res, 404, {
        error: {
          code: "RUN_SESSION_NOT_FOUND",
          message: "Run session not found.",
        },
        runId,
      });
      return true;
    }

    // `viewModel` mirrors the workbench's human-readable debug policy, while
    // `debugViewModel` inside the bundle is always the full diagnostics view.
    sendJSON(res, 200, inspectAgentUXEvents(session.events, {
      runId,
      policy: {
        reasoning: { show: "thinking" },
        tool: { showArgs: "debug", showResult: "full" },
        error: { showDeveloperMessage: true, showRawError: false },
        visibility: { show: "debug" },
      },
    }));
    return true;
  }

  if (url.pathname !== "/api/runs") {
    return false;
  }

  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });
    res.end("Method Not Allowed");
    return true;
  }

  const body = await readRunRequestBody(req);
  const afterSeq = resolveAfterSeq(req.headers, url, body);
  const requestedRunId = stringValue(url.searchParams.get("runId")) ?? stringValue(body.runId);
  const prompt = stringValue(body.prompt);
  const provider = providerValue(body.provider);
  const requestedModel = stringValue(body.model);
  const lmStudioBaseUrl = stringValue(body.lmStudioBaseUrl) ?? DEFAULT_LM_STUDIO_BASE_URL;
  const rawProviderEndpoint = stringValue(body.providerEndpoint ?? body.customEndpoint);
  const providerEndpoint = normalizeOpenAICompatibleChatEndpoint(rawProviderEndpoint);
  const providerApiKey = stringValue(body.providerApiKey ?? body.customApiKey) ?? "";
  const demoTool = booleanValue(body.demoTool);
  const demoArtifact = booleanValue(body.demoArtifact);
  const demoCapability = booleanValue(body.demoCapability);
  const reasoning = reasoningRequestPolicyValue(body.reasoning);
  const excludeReasoning = booleanValue(body.excludeReasoning);
  const historyMessages = conversationMessagesValue(body.messages);

  if (requestedRunId && !prompt) {
    const session = sessions.get(requestedRunId);
    if (!session) {
      await sendOneShotEventStream(res, requestedRunId, afterSeq, [
        resumeBufferMissChunk(requestedRunId),
      ]);
      return true;
    }

    attachSubscriber(req, res, session, afterSeq);
    return true;
  }

  if (!prompt && provider !== "fake") {
    await sendOneShotEventStream(res, createRunId(), afterSeq, [
      invalidRunRequestChunk("Prompt is required."),
    ]);
    return true;
  }

  if (provider === "custom" || (rawProviderEndpoint !== undefined && providerEndpoint === undefined)) {
    const validationError = remoteProviderValidationError({
      provider,
      endpoint: providerEndpoint,
      rawEndpoint: rawProviderEndpoint,
      apiKey: providerApiKey,
      model: requestedModel,
    });
    if (validationError) {
      await sendOneShotEventStream(res, createRunId(), afterSeq, [
        invalidRunRequestChunk(validationError),
      ]);
      return true;
    }
  }

  const providerConfig = provider === "fake" || provider === "lmstudio"
    ? undefined
    : runtimeOpenAICompatibleProvider({
      provider,
      endpoint: providerEndpoint,
      model: requestedModel,
    });
  const env = providerConfig === undefined
    ? loadOpenRouterEnv()
    : runtimeProviderEnv(providerConfig, {
      provider,
      apiKey: providerApiKey,
      model: requestedModel,
    });
  const runId = createRunId();
  const session = createSession(runId);
  attachSubscriber(req, res, session, afterSeq);

  if (provider === "fake") {
    startFakeRun(session, {
      preset: fakePresetValue(body.fakePreset),
      reasoningScenario: reasoningScenarioValue(body.reasoningScenario),
      speedMultiplier: positiveNumberValue(body.speedMultiplier, 1),
    });
    return true;
  }

  if (demoCapability) {
    startDemoCapabilityRun(session);
    return true;
  }

  if (demoArtifact) {
    startDemoArtifactRun(session);
    return true;
  }

  const runMessages: OpenRouterChatMessage[] = historyMessages
    ? [...historyMessages, { role: "user", content: prompt ?? "" }]
    : [{ role: "user", content: prompt ?? "" }];

  if (provider === "lmstudio") {
    startLMStudioRun(session, {
      baseUrl: lmStudioBaseUrl,
      model: requestedModel || DEFAULT_LM_STUDIO_MODEL,
      messages: runMessages,
      demoTool,
    });
  } else {
    const model = requestedModel ?? env.model;
    startOpenRouterRun(session, {
      provider: providerConfig ?? configuredProviderValue("openrouter"),
      apiKey: env.apiKey,
      model,
      referer: env.referer,
      appTitle: env.appTitle,
      messages: runMessages,
      demoTool,
      reasoning,
      excludeReasoning,
    });
  }

  return true;
}

async function handleModelsRequest(
  res: ServerResponse,
  provider: AgentUXProviderConfig,
): Promise<void> {
  if (provider.id !== "openrouter") {
    sendJSON(res, 200, {
      provider: provider.id,
      source: "catalog",
      models: providerModels(provider),
    });
    return;
  }

  const env = loadConfiguredProviderEnv(provider.id);
  const keyError = getOpenRouterApiKeyValidationError(env.apiKey);
  if (keyError) {
    sendJSON(res, 200, {
      provider: provider.id,
      source: "fallback",
      warning: keyError,
      models: FALLBACK_OPENROUTER_MODELS,
    });
    return;
  }

  try {
    sendJSON(res, 200, {
      provider: provider.id,
      source: "remote",
      models: await fetchOpenRouterModels({ apiKey: env.apiKey }),
    });
  } catch (error) {
    sendJSON(res, 200, {
      provider: provider.id,
      source: "fallback",
      warning: error instanceof Error ? error.message : "Failed to fetch OpenRouter models.",
      models: FALLBACK_OPENROUTER_MODELS,
    });
  }
}

async function handleProviderTestRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const body = await readRunRequestBody(req);
  const provider = providerValue(body.provider);
  if (provider === "fake" || provider === "lmstudio") {
    sendJSON(res, 400, {
      provider,
      ok: false,
      source: "temporary",
      message: "Provider tests are only supported for remote OpenAI-compatible providers.",
    });
    return;
  }

  const rawEndpoint = stringValue(body.providerEndpoint ?? body.customEndpoint);
  const endpoint = normalizeOpenAICompatibleChatEndpoint(rawEndpoint);
  const providerConfig = runtimeOpenAICompatibleProvider({
    provider,
    endpoint,
    model: stringValue(body.model),
  });
  const env = runtimeProviderEnv(providerConfig, {
    provider,
    apiKey: stringValue(body.providerApiKey ?? body.customApiKey) ?? "",
    model: stringValue(body.model),
  });
  const validationError = remoteProviderValidationError({
    provider,
    endpoint: providerConfig.chatCompletionsUrl,
    rawEndpoint,
    apiKey: env.apiKey,
    model: env.model,
  });
  if (validationError) {
    sendJSON(res, 200, {
      provider,
      ok: false,
      source: "temporary",
      message: validationError,
    });
    return;
  }

  try {
    const response = await fetch(providerConfig.chatCompletionsUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.model,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 1,
        stream: false,
      }),
    });

    sendJSON(res, 200, {
      provider,
      ok: response.ok,
      source: "temporary",
      status: response.status,
      message: response.ok
        ? "Connection successful."
        : `${providerConfig.displayName ?? providerConfig.name} provider test failed with HTTP ${response.status}.`,
    });
  } catch (error) {
    sendJSON(res, 200, {
      provider,
      ok: false,
      source: "temporary",
      message: error instanceof Error ? error.message : "Provider test failed.",
    });
  }
}

export function resolveAfterSeq(
  headers: IncomingHttpHeaders,
  url: URL,
  body: RunRequestBody = {},
): number {
  const headerValue = Array.isArray(headers["last-event-id"])
    ? headers["last-event-id"][0]
    : headers["last-event-id"];
  return numericSeq(
    url.searchParams.get("afterSeq") ??
    headerValue ??
    body.afterSeq,
  );
}

export function replayEventsAfterSeq(events: AgentUXEvent[], afterSeq: number): AgentUXEvent[] {
  return events.filter((event) => event.seq > afterSeq);
}

export function hasReplayBufferMiss(events: AgentUXEvent[], afterSeq: number): boolean {
  const firstSeq = events[0]?.seq;
  return firstSeq !== undefined && afterSeq < firstSeq - 1;
}

export function loadOpenRouterEnv(): OpenRouterExampleEnv {
  const fileEnv = {
    ...readDotEnv(envPath),
    ...readDotEnv(optionalEnv(process.env.AGENT_UX_OPENROUTER_ENV_PATH)),
  };
  return {
    apiKey: process.env.OPENROUTER_API_KEY ?? fileEnv.OPENROUTER_API_KEY ?? "",
    model: process.env.OPENROUTER_MODEL ?? fileEnv.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL,
    referer: optionalEnv(process.env.OPENROUTER_HTTP_REFERER ?? fileEnv.OPENROUTER_HTTP_REFERER),
    appTitle: optionalEnv(process.env.OPENROUTER_APP_TITLE ?? fileEnv.OPENROUTER_APP_TITLE),
  };
}

function loadConfiguredProviderEnv(providerId: AgentUXProviderId): ConfiguredProviderEnv {
  const provider = configuredProviderValue(providerId);
  const fileEnv = {
    ...readDotEnv(envPath),
    ...readDotEnv(optionalEnv(process.env.AGENT_UX_OPENROUTER_ENV_PATH)),
  };
  const keyNames = providerApiKeyEnvVarNames(provider.id);
  const modelNames = providerModelEnvVarNames(provider.id);

  return {
    provider,
    apiKey: firstEnvValue(fileEnv, keyNames) ?? "",
    model: firstEnvValue(fileEnv, modelNames) ?? provider.models[0]?.id ?? DEFAULT_OPENROUTER_MODEL,
    referer: provider.id === "openrouter"
      ? optionalEnv(process.env.OPENROUTER_HTTP_REFERER ?? fileEnv.OPENROUTER_HTTP_REFERER)
      : undefined,
    appTitle: provider.id === "openrouter"
      ? optionalEnv(process.env.OPENROUTER_APP_TITLE ?? fileEnv.OPENROUTER_APP_TITLE)
      : undefined,
    envVarName: keyNames[0] ?? "PROVIDER_API_KEY",
  };
}

function firstEnvValue(
  fileEnv: Record<string, string>,
  names: readonly string[],
): string | undefined {
  for (const name of names) {
    const value = optionalEnv(process.env[name] ?? fileEnv[name]);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function providerApiKeyEnvVarNames(providerId: AgentUXProviderId): string[] {
  const envName = providerEnvName(providerId);
  const names = [`${envName}_API_KEY`, `AGENT_UX_${envName}_API_KEY`];
  if (providerId === "kimi") {
    names.push("MOONSHOT_API_KEY");
  }
  return names;
}

function providerModelEnvVarNames(providerId: AgentUXProviderId): string[] {
  const envName = providerEnvName(providerId);
  return [`${envName}_MODEL`, `AGENT_UX_${envName}_MODEL`];
}

function providerEnvName(providerId: AgentUXProviderId): string {
  return providerId.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

function getProviderApiKeyValidationError(
  provider: AgentUXProviderConfig,
  apiKey: string,
): string | undefined {
  if (provider.id === "openrouter") {
    return getOpenRouterApiKeyValidationError(apiKey);
  }
  const firstError = validateAgentUXProviderApiKey(provider, apiKey)[0];
  return firstError?.message;
}

function temporaryOpenAICompatibleProvider(
  endpoint: string,
  modelId: string,
): AgentUXProviderConfig {
  return {
    id: "custom",
    name: "Custom OpenAI-compatible",
    displayName: "Custom",
    description: "Temporary OpenAI-compatible provider.",
    chatCompletionsUrl: endpoint,
    adapter: {
      packageName: "@agent-ux/adapters-openai",
      name: "openai",
    },
    models: [{
      id: modelId,
      name: modelId,
      providerName: "Custom",
      contextLength: 128_000,
      maxOutputTokens: 8_192,
      defaultTemperature: 0.7,
      capabilities: ["tools"],
    }],
    createTestRequest: (apiKey) => ({
      method: "POST",
      url: endpoint,
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 1,
      }),
    }),
  };
}

function runtimeOpenAICompatibleProvider(options: {
  provider: RunProvider;
  endpoint?: string;
  model?: string;
}): AgentUXProviderConfig {
  if (options.provider === "custom") {
    return temporaryOpenAICompatibleProvider(options.endpoint ?? "", options.model ?? "custom-model");
  }

  const provider = configuredProviderValue(options.provider);
  return options.endpoint === undefined
    ? provider
    : { ...provider, chatCompletionsUrl: options.endpoint };
}

function runtimeProviderEnv(
  providerConfig: AgentUXProviderConfig,
  options: {
    provider: RunProvider;
    apiKey: string;
    model?: string;
  },
): ConfiguredProviderEnv {
  if (options.provider === "custom") {
    return {
      provider: providerConfig,
      apiKey: options.apiKey,
      model: options.model ?? providerConfig.models[0]?.id ?? "custom-model",
      envVarName: "providerApiKey",
    };
  }

  const env = loadConfiguredProviderEnv(providerConfig.id);
  return {
    ...env,
    provider: providerConfig,
    apiKey: options.apiKey.trim().length > 0 ? options.apiKey : env.apiKey,
    model: options.model ?? env.model,
    envVarName: options.apiKey.trim().length > 0 ? "providerApiKey" : env.envVarName,
  };
}

function remoteProviderValidationError(options: {
  provider: RunProvider;
  endpoint?: string;
  rawEndpoint?: string;
  apiKey: string;
  model?: string;
}): string | undefined {
  if (options.rawEndpoint !== undefined && !options.endpoint) {
    return "Remote provider endpoint must be an http(s) URL.";
  }
  if (options.provider === "custom" && !options.endpoint) {
    return "Remote provider endpoint is required.";
  }
  if (options.apiKey.trim().length === 0) {
    return "Remote provider API key is required.";
  }
  if (!options.model) {
    return "Remote provider model is required.";
  }
  return undefined;
}

function normalizeOpenAICompatibleChatEndpoint(value: unknown): string | undefined {
  const raw = stringValue(value);
  if (!raw) {
    return undefined;
  }

  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return undefined;
    }
    const path = url.pathname.replace(/\/+$/u, "");
    if (path === "/v1") {
      url.pathname = "/v1/chat/completions";
    }
    return url.href;
  } catch {
    return undefined;
  }
}

function configuredProviderValue(value: unknown): AgentUXProviderConfig {
  if (typeof value === "string") {
    const provider = getAgentUXProviderConfig(defaultAgentUXProviderConfigs, value);
    if (provider) {
      return provider;
    }
  }
  const fallback = getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "openrouter");
  if (!fallback) {
    throw new Error("OpenRouter provider config is missing.");
  }
  return fallback;
}

function providerModels(provider: AgentUXProviderConfig) {
  return provider.models.map((model) => ({
    id: model.id,
    name: model.name,
    family: model.providerName,
    contextLength: model.contextLength,
    maxOutputTokens: model.maxOutputTokens,
    contextLengthSource: "estimated" as const,
    maxOutputTokensSource: "estimated" as const,
    ...(model.capabilities !== undefined ? { capabilities: model.capabilities } : {}),
  }));
}

function createSession(runId: string): RunSession {
  const session: RunSession = {
    runId,
    events: [],
    subscribers: new Set(),
    pendingToolApprovals: new Map(),
    pendingCapabilityAttachments: new Map(),
    terminal: false,
    started: false,
  };
  sessions.set(runId, session);
  pruneSessions();
  return session;
}

function attachSubscriber(
  req: IncomingMessage,
  res: ServerResponse,
  session: RunSession,
  afterSeq: number,
): void {
  prepareSSEHeaders(res);

  const writer = createAgentUXSSEWriter({
    write: (chunk) => {
      if (!res.destroyed && !res.writableEnded) {
        res.write(chunk);
      }
    },
    close: () => {
      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    },
  });

  const interval = setInterval(() => {
    void writer.heartbeat();
  }, heartbeatMs);
  interval.unref?.();

  const subscriber: RunSubscriber = {
    writer,
    lastSeq: afterSeq,
    interval,
    closed: false,
    close() {
      closeSubscriber(session, subscriber, { abortIfIdle: false, closeWriter: true });
    },
  };

  req.on("close", () => {
    closeSubscriber(session, subscriber, { abortIfIdle: true, closeWriter: false });
  });

  session.subscribers.add(subscriber);
  void writer.heartbeat();

  if (hasReplayBufferMiss(session.events, afterSeq)) {
    void sendReplayBufferMiss(subscriber, session, afterSeq);
    return;
  }

  for (const event of replayEventsAfterSeq(session.events, afterSeq)) {
    sendToSubscriber(subscriber, event);
  }

  if (session.terminal) {
    subscriber.close();
  }
}

async function sendReplayBufferMiss(
  subscriber: RunSubscriber,
  session: RunSession,
  afterSeq: number,
): Promise<void> {
  const events = normalizeAgentUXAdapterChunks(
    [resumeBufferMissChunk(session.runId)],
    {
      runId: session.runId,
      startingSeq: afterSeq,
      now: Date.now,
    },
    { synthesizeRunStarted: false },
  );

  for await (const event of events) {
    sendToSubscriber(subscriber, event);
  }

  subscriber.close();
}

function startOpenRouterRun(
  session: RunSession,
  options: {
    provider: AgentUXProviderConfig;
    apiKey: string;
    model: string;
    messages: OpenRouterChatMessage[];
    referer?: string;
    appTitle?: string;
    demoTool?: boolean;
    reasoning?: ReasoningRequestPolicy;
    excludeReasoning?: boolean;
  },
): void {
  if (session.started) {
    return;
  }
  session.started = true;
  session.openRouter = {
    provider: options.provider,
    apiKey: options.apiKey,
    model: options.model,
    messages: options.messages,
    referer: options.referer,
    appTitle: options.appTitle,
    reasoning: options.reasoning,
    excludeReasoning: options.excludeReasoning,
  };

  void (async () => {
    const abortController = options.apiKey.trim().length === 0 ? undefined : new AbortController();
    session.abortController = abortController;
    const context: AgentUXAdapterContext = {
      runId: session.runId,
      now: Date.now,
    };

    const providerTraceName = options.provider.id;
    const chunks = options.apiKey.trim().length === 0
      ? traceAdapterNormalizedChunks(session, [
        options.provider.id === "openrouter"
          ? missingOpenRouterApiKeyChunk()
          : missingProviderApiKeyChunk({
            providerId: options.provider.id,
            providerLabel: options.provider.displayName ?? options.provider.name,
            envVarName: providerApiKeyEnvVarNames(options.provider.id)[0] ?? "PROVIDER_API_KEY",
          }),
      ], providerTraceName)
      : traceAdapterNormalizedChunks(
        session,
        toOpenRouterNormalizedAdapterChunks(
          traceProviderRawChunks(
            session,
            streamOpenRouterChatCompletions({
              apiKey: options.apiKey,
              model: options.model,
              messages: options.messages,
              chatCompletionsUrl: options.provider.chatCompletionsUrl,
              providerLabel: options.provider.displayName ?? options.provider.name,
              referer: options.referer,
              appTitle: options.appTitle,
              signal: abortController?.signal,
              tools: options.demoTool ? DEMO_OPENROUTER_TOOLS : undefined,
              toolChoice: options.demoTool ? DEMO_OPENROUTER_TOOL_CHOICE : undefined,
              reasoning: options.reasoning,
              excludeReasoning: options.excludeReasoning,
            }),
            providerTraceName,
          ),
          {
            model: options.model,
            providerName: providerTraceName,
            title: `${options.provider.displayName ?? options.provider.name} chat`,
            executeDemoTools: false,
          },
        ),
        providerTraceName,
      );
    const events = normalizeAgentUXAdapterChunks(chunks, context);

    for await (const event of events) {
      publishTracedEvent(session, event);
    }

    session.abortController = undefined;
    if (session.pendingToolApprovals.size === 0) {
      closeSession(session);
    }
  })();
}

function startLMStudioRun(
  session: RunSession,
  options: {
    baseUrl: string;
    model: string;
    messages: OpenRouterChatMessage[];
    demoTool?: boolean;
  },
): void {
  if (session.started) {
    return;
  }
  session.started = true;

  void (async () => {
    const abortController = new AbortController();
    session.abortController = abortController;
    const context: AgentUXAdapterContext = {
      runId: session.runId,
      now: Date.now,
    };

    try {
      const rawChunks = traceProviderRawChunks(
        session,
        streamLMStudioOpenAICompatibleChatCompletions({
          baseUrl: options.baseUrl,
          model: options.model,
          messages: options.messages,
          signal: abortController.signal,
          tools: options.demoTool ? DEMO_OPENROUTER_TOOLS : undefined,
          toolChoice: options.demoTool ? "required" : undefined,
        }),
        "lmstudio",
      );
      const normalizedChunks = appendLMStudioRunFinishedChunk(
        toOpenRouterNormalizedAdapterChunks(rawChunks, {
          model: options.model,
          providerName: "lmstudio",
          title: "LM Studio chat",
          executeDemoTools: options.demoTool,
          demoToolExecutor: executeDemoOpenRouterTool,
        }),
        options,
      );
      const events = normalizeAgentUXAdapterChunks(
        traceAdapterNormalizedChunks(session, normalizedChunks, "lmstudio"),
        context,
      );

      for await (const event of events) {
        publishTracedEvent(session, event);
      }
    } catch (error) {
      if (!session.terminal) {
        publishTracedEvent(session, agentUXEventBuilders.runError(nextEventMeta(session), {
          code: "LM_STUDIO_REQUEST_ERROR",
          category: "network",
          retryable: true,
          userMessage: "The LM Studio request failed.",
          developerMessage: error instanceof Error ? error.message : String(error),
          raw: error instanceof Error ? { name: error.name, message: error.message } : error,
        }));
      }
    } finally {
      session.abortController = undefined;
      closeSession(session);
    }
  })();
}

async function* appendLMStudioRunFinishedChunk(
  chunks: AsyncIterable<AgentUXNormalizedAdapterChunk>,
  options: {
    baseUrl: string;
    model: string;
  },
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  let terminal = false;
  for await (const chunk of chunks) {
    if (chunk.type === "run.finished" || chunk.type === "run.error") {
      terminal = true;
    }
    yield chunk;
  }

  if (!terminal) {
    yield {
      type: "run.finished",
      payload: {
        metadata: {
          provider: {
            name: "lmstudio",
            model: options.model,
            baseUrl: options.baseUrl,
            compatibility: "openai",
          },
        },
      },
    };
  }
}

async function* traceProviderRawChunks<TChunk>(
  session: RunSession,
  chunks: AsyncIterable<TChunk> | Iterable<TChunk>,
  provider: RunProvider,
): AsyncIterable<TChunk> {
  for await (const chunk of chunks) {
    appendDebugTrace(session, "provider.raw", { provider, chunk });
    yield chunk;
  }
}

async function* traceAdapterNormalizedChunks(
  session: RunSession,
  chunks: AsyncIterable<AgentUXNormalizedAdapterChunk> | Iterable<AgentUXNormalizedAdapterChunk>,
  provider: RunProvider,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  for await (const chunk of chunks) {
    appendDebugTrace(session, "adapter.normalized", { provider, chunk });
    yield chunk;
  }
}

function publishTracedEvent(session: RunSession, event: AgentUXEvent): void {
  appendDebugTrace(session, "canonical.event", event, event.seq);
  publishEvent(session, event);
}

function appendDebugTrace(
  session: RunSession,
  stage: WorkbenchDebugTrace["stage"],
  payload: unknown,
  seq?: number,
): void {
  const traces = getDebugTraceBuffer(session.runId);
  traces.push({
    traceId: randomUUID(),
    runId: session.runId,
    seq,
    stage,
    ts: Date.now(),
    enabledBy: "workbench-debug",
    payload,
  });
  if (traces.length > maxDebugTracesPerRun) {
    traces.splice(0, traces.length - maxDebugTracesPerRun);
  }
}

function getDebugTraceBuffer(runId: string): WorkbenchDebugTrace[] {
  const existing = debugTraces.get(runId);
  if (existing) {
    return existing;
  }

  const traces: WorkbenchDebugTrace[] = [];
  debugTraces.set(runId, traces);
  return traces;
}

function startFakeRun(session: RunSession, options: FakeRunOptions): void {
  if (session.started) return;
  session.started = true;

  const runId = session.runId;
  const traces: WorkbenchDebugTrace[] = [];
  // Set the live array before the async block so a GET /debug arriving after
  // the terminal SSE event (but before finally) always sees the array.
  debugTraces.set(runId, traces);

  const abortController = new AbortController();
  session.abortController = abortController;

  void (async () => {
    try {
      await runFakePreset(options, {
        runId,
        publish: (event) => publishEvent(session, event),
        meta: () => nextEventMeta(session),
        addDebugTraces: (newTraces) => {
          const relatedSeq = session.events.at(-1)?.seq;
          for (const t of newTraces) {
            traces.push(relatedSeq !== undefined ? { ...t, seq: relatedSeq } : t);
          }
        },
        signal: abortController.signal,
      });
    } finally {
      session.abortController = undefined;
      if (session.pendingToolApprovals.size === 0 && !session.terminal) {
        closeSession(session);
      }
    }
  })();
}

function startDemoArtifactRun(session: RunSession): void {
  if (session.started) {
    return;
  }
  session.started = true;

  const validation = validateAgentUXUIArtifact(demoUIArtifact);
  if (!validation.ok) {
    publishEvent(session, agentUXEventBuilders.runStarted(nextEventMeta(session), {
      title: "UI artifact demo",
    }));
    publishEvent(session, agentUXEventBuilders.runError(nextEventMeta(session), {
      code: "INVALID_DEMO_UI_ARTIFACT",
      category: "parser",
      retryable: false,
      userMessage: "The demo UI artifact is invalid.",
      developerMessage: JSON.stringify(validation.errors),
    }));
    closeSession(session);
    return;
  }

  publishEvent(session, agentUXEventBuilders.runStarted(nextEventMeta(session), {
    title: "UI artifact demo",
  }));
  publishEvent(session, agentUXEventBuilders.artifactCreated(nextEventMeta(session), {
    artifactId: "art_contact",
    kind: "ui",
    title: "Contact form",
    mimeType: "application/vnd.agent-ux.ui+json",
  }));
  publishEvent(session, agentUXEventBuilders.artifactDelta(nextEventMeta(session), {
    artifactId: "art_contact",
    format: "json",
    delta: validation.artifact,
  }));
  publishEvent(session, agentUXEventBuilders.artifactFinished(nextEventMeta(session), {
    artifactId: "art_contact",
    status: "success",
    uri: "memory://art_contact",
  }));
  publishEvent(session, agentUXEventBuilders.runFinished(nextEventMeta(session), {}));
  closeSession(session);
}

function startDemoCapabilityRun(session: RunSession): void {
  if (session.started) {
    return;
  }
  session.started = true;

  session.pendingCapabilityAttachments.set("cap_mcp_github", {
    capabilityId: "cap_mcp_github",
  });

  publishEvent(session, agentUXEventBuilders.runStarted(nextEventMeta(session), {
    title: "Capability demo",
  }));
  publishEvent(session, agentUXEventBuilders.capabilityAttached(nextEventMeta(session), {
    capabilityId: "cap_mcp_filesystem",
    kind: "bundle",
    source: { kind: "mcp", vendor: "mcp", name: "filesystem" },
    title: "Filesystem",
    description: "Filesystem tools and allowed-root descriptors available to this run.",
    items: [
      {
        kind: "resource",
        name: "allowed_directories",
        title: "Allowed directories",
      },
      {
        kind: "tool",
        name: "read_text_file",
        title: "Read text file",
      },
    ],
  }));
  publishEvent(session, agentUXEventBuilders.capabilitySuggested(nextEventMeta(session), {
    capabilityId: "cap_mcp_github",
    kind: "bundle",
    source: { kind: "mcp", vendor: "mcp", name: "github" },
    title: "GitHub",
    description: "GitHub repository, issue, pull request, file, and search tools.",
    reason: "The demo can attach a GitHub capability without calling OpenRouter.",
    metadata: { auth: "required" },
    items: [
      {
        kind: "tool",
        name: "create_issue",
        title: "Create issue",
      },
    ],
  }));
}

async function handleClientEventRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const body = await readJsonBody(req);
  const validation = validateAgentUXClientEvent(body);

  if (!validation.ok) {
    sendJSON(res, 400, {
      accepted: false,
      duplicate: false,
      error: "Invalid Agent UX client event.",
      errors: validation.errors,
    });
    return;
  }

  pruneProcessedClientEvents();
  const event = validation.event;
  const dedupeKey = clientEventDedupeKey(event);
  const previous = processedClientEvents.get(dedupeKey);
  if (previous) {
    sendJSON(res, previous.statusCode, {
      ...previous.body,
      duplicate: true,
    });
    return;
  }

  const processed = processClientEvent(event);
  processedClientEvents.set(dedupeKey, {
    createdAt: Date.now(),
    statusCode: processed.statusCode,
    body: processed.body,
  });
  sendJSON(res, processed.statusCode, processed.body);
}

function processClientEvent(event: AgentUXClientEvent): Omit<ProcessedClientEvent, "createdAt"> {
  if (event.type === "tool.call.approval.submitted") {
    return processToolApprovalClientEvent(event);
  }
  if (event.type === "capability.attach.requested") {
    return processCapabilityAttachClientEvent(event);
  }

  return {
    statusCode: 202,
    body: {
      accepted: true,
      duplicate: false,
      correlationId: event.correlationId,
    },
  };
}

function processCapabilityAttachClientEvent(
  event: Extract<AgentUXClientEvent, { type: "capability.attach.requested" }>,
): Omit<ProcessedClientEvent, "createdAt"> {
  if (event.target.kind !== "capability") {
    return {
      statusCode: 400,
      body: {
        accepted: false,
        duplicate: false,
        correlationId: event.correlationId,
        error: {
          code: "INVALID_CAPABILITY_TARGET",
          message: "Capability attach events must target a capability.",
        },
      },
    };
  }

  const session = findSessionWithPendingCapability(event.target.id);
  const pending = session?.pendingCapabilityAttachments.get(event.target.id);
  if (!session || !pending) {
    return {
      statusCode: 404,
      body: {
        accepted: false,
        duplicate: false,
        correlationId: event.correlationId,
        error: {
          code: "CAPABILITY_ATTACHMENT_NOT_FOUND",
          message: "No pending capability attachment found.",
        },
      },
    };
  }

  session.pendingCapabilityAttachments.delete(pending.capabilityId);
  publishEvent(session, agentUXEventBuilders.capabilityAttached(nextEventMeta(session), {
    capabilityId: pending.capabilityId,
    kind: "bundle",
    source: { kind: "mcp", vendor: "mcp", name: "github" },
    title: "GitHub",
    description: "GitHub repository, issue, pull request, file, and search tools.",
    metadata: { correlationId: event.correlationId },
    items: [
      {
        kind: "tool",
        name: "create_issue",
        title: "Create issue",
      },
    ],
  }));
  publishEvent(session, agentUXEventBuilders.capabilityDetached(nextEventMeta(session), {
    capabilityId: "cap_mcp_filesystem",
    reason: "unavailable",
    message: "Filesystem capability disconnected after the demo attach.",
    metadata: { correlationId: event.correlationId },
  }));
  publishEvent(session, agentUXEventBuilders.runFinished(nextEventMeta(session), {
    metadata: { correlationId: event.correlationId },
  }));
  closeSession(session);
  return clientEventAcceptedResponse(session, event);
}

function processToolApprovalClientEvent(
  event: Extract<AgentUXClientEvent, { type: "tool.call.approval.submitted" }>,
): Omit<ProcessedClientEvent, "createdAt"> {
  if (event.target.kind !== "tool") {
    return {
      statusCode: 400,
      body: {
        accepted: false,
        duplicate: false,
        correlationId: event.correlationId,
        error: "Tool approval events must target a tool.",
      },
    };
  }

  const session = findSessionWithPendingTool(event.target.id);
  const pending = session?.pendingToolApprovals.get(event.target.id);
  if (!session || !pending) {
    return {
      statusCode: 404,
      body: {
        accepted: false,
        duplicate: false,
        correlationId: event.correlationId,
        error: "No pending tool approval found.",
      },
    };
  }

  if (!event.payload.approved) {
    publishEvent(session, agentUXEventBuilders.toolCallFinished(nextEventMeta(session), {
      toolCallId: pending.toolCallId,
      status: "cancelled",
      metadata: { correlationId: event.correlationId },
    }));
    finishRunIfNoPendingApprovals(session, event.correlationId);
    return clientEventAcceptedResponse(session, event);
  }

  try {
    const toolExecutor = demoToolRegistry.get(pending.name);
    if (!toolExecutor) {
      publishEvent(session, agentUXEventBuilders.toolCallError(nextEventMeta(session), {
        toolCallId: pending.toolCallId,
        code: "UNSUPPORTED_TOOL",
        retryable: false,
        userMessage: "This local example does not know how to execute the approved tool.",
        developerMessage: `No demo tool registered for ${pending.name}.`,
        metadata: { correlationId: event.correlationId },
      }));
      publishEvent(session, agentUXEventBuilders.toolCallFinished(nextEventMeta(session), {
        toolCallId: pending.toolCallId,
        status: "error",
        metadata: { correlationId: event.correlationId },
      }));
      finishRunIfNoPendingApprovals(session, event.correlationId);
      return clientEventAcceptedResponse(session, event);
    }

    publishEvent(session, agentUXEventBuilders.toolCallRunning(nextEventMeta(session), {
      toolCallId: pending.toolCallId,
      args: pending.args,
      metadata: { correlationId: event.correlationId },
    }));

    const result = toolExecutor(pending.args);
    publishEvent(session, agentUXEventBuilders.toolCallResult(nextEventMeta(session), {
      toolCallId: pending.toolCallId,
      result: result.result,
      resultPreview: result.resultPreview,
      metadata: { correlationId: event.correlationId },
    }));
    publishEvent(session, agentUXEventBuilders.toolCallFinished(nextEventMeta(session), {
      toolCallId: pending.toolCallId,
      status: "success",
      metadata: { correlationId: event.correlationId },
    }));
    if (startOpenRouterToolContinuation(session, pending, result, event.correlationId)) {
      return clientEventAcceptedResponse(session, event);
    }
  } catch (error) {
    const developerMessage = error instanceof Error ? error.message : String(error);
    publishEvent(session, agentUXEventBuilders.toolCallError(nextEventMeta(session), {
      toolCallId: pending.toolCallId,
      code: "DEMO_TOOL_ERROR",
      retryable: false,
      userMessage: "The demo tool failed.",
      developerMessage,
      raw: error instanceof Error ? { name: error.name, message: error.message } : error,
      metadata: { correlationId: event.correlationId },
    }));
    publishEvent(session, agentUXEventBuilders.toolCallFinished(nextEventMeta(session), {
      toolCallId: pending.toolCallId,
      status: "error",
      metadata: { correlationId: event.correlationId },
    }));
  }

  finishRunIfNoPendingApprovals(session, event.correlationId);
  return clientEventAcceptedResponse(session, event);
}

function startOpenRouterToolContinuation(
  session: RunSession,
  pending: PendingToolApproval,
  result: DemoOpenRouterToolResult,
  correlationId: string,
): boolean {
  const config = session.openRouter;
  // This demo continuation handles one approved tool call at a time. A real
  // multi-tool path must collect every tool result because OpenRouter expects
  // a matching tool reply for each assistant tool_call entry.
  if (!config || config.apiKey.trim().length === 0 || session.pendingToolApprovals.size > 0) {
    return false;
  }

  void (async () => {
    const abortController = new AbortController();
    session.abortController = abortController;
    const context: AgentUXAdapterContext = {
      runId: session.runId,
      startingSeq: session.events.at(-1)?.seq ?? 0,
      now: Date.now,
    };

    try {
      const rawChunks = traceProviderRawChunks(
        session,
        streamOpenRouterChatCompletions({
          apiKey: config.apiKey,
          model: config.model,
          messages: buildOpenRouterToolContinuationMessages(config.messages, pending, result),
          chatCompletionsUrl: config.provider.chatCompletionsUrl,
          providerLabel: config.provider.displayName ?? config.provider.name,
          referer: config.referer,
          appTitle: config.appTitle,
          signal: abortController.signal,
          reasoning: config.reasoning,
          excludeReasoning: config.excludeReasoning,
        }),
        config.provider.id,
      );
      const chunks = traceAdapterNormalizedChunks(
        session,
        skipRunStartedChunks(toOpenRouterNormalizedAdapterChunks(rawChunks, {
          model: config.model,
          providerName: config.provider.id,
        })),
        config.provider.id,
      );
      const events = normalizeAgentUXAdapterChunks(chunks, context, {
        synthesizeRunStarted: false,
      });

      for await (const event of events) {
        const continuationEvent = event.type === "run.error"
          ? asOpenRouterContinuationError(event)
          : event;
        publishTracedEvent(session, withCorrelationMetadata(continuationEvent, correlationId));
      }
    } catch (error) {
      if (!session.terminal) {
        publishTracedEvent(session, agentUXEventBuilders.runError(nextEventMeta(session), {
          code: "OPENROUTER_CONTINUATION_ERROR",
          category: "unknown",
          retryable: false,
          userMessage: "The OpenRouter continuation request failed.",
          developerMessage: error instanceof Error ? error.message : String(error),
          raw: error instanceof Error ? { name: error.name, message: error.message } : error,
          metadata: { correlationId },
        }));
      }
    } finally {
      session.abortController = undefined;
      closeSession(session);
    }
  })();

  return true;
}

function asOpenRouterContinuationError(
  event: Extract<AgentUXEvent, { type: "run.error" }>,
): AgentUXEvent {
  return {
    ...event,
    payload: {
      ...event.payload,
      code: "OPENROUTER_CONTINUATION_ERROR",
      category: "unknown",
      retryable: false,
      userMessage: "The OpenRouter continuation request failed.",
    },
  };
}

function buildOpenRouterToolContinuationMessages(
  messages: OpenRouterChatMessage[],
  pending: PendingToolApproval,
  result: DemoOpenRouterToolResult,
): OpenRouterChatMessage[] {
  return [
    ...messages,
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: pending.toolCallId,
          type: "function",
          function: {
            name: pending.name,
            arguments: pending.argsText ?? stringifyOpenRouterToolPayload(pending.args ?? {}),
          },
        },
      ],
    },
    {
      role: "tool",
      tool_call_id: pending.toolCallId,
      name: pending.name,
      content: stringifyOpenRouterToolPayload(result.result),
    },
  ];
}

async function* skipRunStartedChunks(
  chunks: AsyncIterable<AgentUXNormalizedAdapterChunk>,
): AsyncIterable<AgentUXNormalizedAdapterChunk> {
  for await (const chunk of chunks) {
    if (chunk.type !== "run.started") {
      yield chunk;
    }
  }
}

function withCorrelationMetadata(event: AgentUXEvent, correlationId: string): AgentUXEvent {
  return {
    ...event,
    payload: {
      ...event.payload,
      metadata: {
        ...event.payload.metadata,
        correlationId,
      },
    },
  } as AgentUXEvent;
}

function stringifyOpenRouterToolPayload(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ value: String(value) });
  }
}

function clientEventAcceptedResponse(
  session: RunSession,
  event: AgentUXClientEvent,
): Omit<ProcessedClientEvent, "createdAt"> {
  return {
    statusCode: 202,
    body: {
      accepted: true,
      duplicate: false,
      correlationId: event.correlationId,
      runId: session.runId,
      lastSeq: session.events.at(-1)?.seq,
    },
  };
}

function finishRunIfNoPendingApprovals(session: RunSession, correlationId: string): void {
  if (session.pendingToolApprovals.size > 0 || session.terminal) {
    return;
  }

  publishEvent(session, agentUXEventBuilders.runFinished(nextEventMeta(session), {
    metadata: { correlationId },
  }));
  closeSession(session);
}

async function sendOneShotEventStream(
  res: ServerResponse,
  runId: string,
  afterSeq: number,
  chunks: Parameters<typeof normalizeAgentUXAdapterChunks>[0],
): Promise<void> {
  prepareSSEHeaders(res);
  const writer = createAgentUXSSEWriter({
    write: (chunk) => {
      if (!res.destroyed && !res.writableEnded) {
        res.write(chunk);
      }
    },
    close: () => {
      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    },
  });
  await writer.heartbeat();

  const events = normalizeAgentUXAdapterChunks(chunks, {
    runId,
    startingSeq: afterSeq,
    now: Date.now,
  });

  for await (const event of events) {
    await writer.send(event);
  }
  await writer.close();
}

function publishEvent(session: RunSession, event: AgentUXEvent): void {
  session.events.push(event);
  if (session.events.length > maxEventsPerRun) {
    session.events.splice(0, session.events.length - maxEventsPerRun);
  }

  if (event.type === "run.finished" || event.type === "run.error") {
    session.terminal = true;
  }

  if (event.type === "tool.call.awaiting_approval") {
    session.pendingToolApprovals.set(event.payload.toolCallId, {
      toolCallId: event.payload.toolCallId,
      name: findToolName(session, event.payload.toolCallId),
      args: event.payload.argsPreview,
      argsText: findToolArgsText(session, event.payload.toolCallId),
    });
  }

  if (event.type === "tool.call.finished") {
    session.pendingToolApprovals.delete(event.payload.toolCallId);
  }

  for (const subscriber of [...session.subscribers]) {
    sendToSubscriber(subscriber, event);
  }
}

function findToolName(session: RunSession, toolCallId: string): string {
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index];
    if (event.type === "tool.call.started" && event.payload.toolCallId === toolCallId) {
      return event.payload.name;
    }
  }

  return "tool_call";
}

function findToolArgsText(session: RunSession, toolCallId: string): string | undefined {
  let argsText = "";
  for (const event of session.events) {
    if (event.type === "tool.call.args.delta" && event.payload.toolCallId === toolCallId) {
      argsText += event.payload.delta;
    }
  }

  return argsText.length > 0 ? argsText : undefined;
}

function findSessionWithPendingTool(toolCallId: string): RunSession | undefined {
  for (const session of sessions.values()) {
    if (session.pendingToolApprovals.has(toolCallId)) {
      return session;
    }
  }

  return undefined;
}

function findSessionWithPendingCapability(capabilityId: string): RunSession | undefined {
  for (const session of sessions.values()) {
    if (session.pendingCapabilityAttachments.has(capabilityId)) {
      return session;
    }
  }

  return undefined;
}

function nextEventMeta(session: RunSession): Parameters<typeof agentUXEventBuilders.runFinished>[0] {
  const seq = (session.events.at(-1)?.seq ?? 0) + 1;
  return {
    id: `evt_${session.runId}_${seq}`,
    runId: session.runId,
    seq,
    ts: Date.now(),
  };
}

function sendToSubscriber(subscriber: RunSubscriber, event: AgentUXEvent): void {
  if (event.seq <= subscriber.lastSeq) {
    return;
  }

  subscriber.lastSeq = event.seq;
  void subscriber.writer.send(event);
}

function closeSession(session: RunSession): void {
  session.terminal = true;
  session.abortController?.abort("Agent UX run stream closed.");
  session.abortController = undefined;
  for (const subscriber of [...session.subscribers]) {
    subscriber.close();
  }
}

function closeSubscriber(
  session: RunSession,
  subscriber: RunSubscriber,
  options: { abortIfIdle: boolean; closeWriter: boolean },
): void {
  if (subscriber.closed) {
    return;
  }

  subscriber.closed = true;
  clearInterval(subscriber.interval);
  session.subscribers.delete(subscriber);

  if (options.closeWriter) {
    void subscriber.writer.close();
  }

  if (options.abortIfIdle && !session.terminal && session.subscribers.size === 0) {
    session.abortController?.abort("Agent UX client disconnected.");
  }
}

function prepareSSEHeaders(res: ServerResponse): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
}

async function readRunRequestBody(req: IncomingMessage): Promise<RunRequestBody> {
  const body = await readJsonBody(req);
  return isRecord(body) ? body as RunRequestBody : {};
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) {
    raw += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    if (raw.length > 64_000) {
      return {};
    }
  }

  if (raw.trim().length === 0) {
    return {};
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

function sendJSON(res: ServerResponse, statusCode: number, body: unknown): void {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache",
  });
  res.end(JSON.stringify(body));
}

function readDotEnv(path: string | undefined): Record<string, string> {
  if (!path || !existsSync(path)) {
    return {};
  }

  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        if (separator === -1) {
          return [line, ""];
        }
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function numericSeq(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= 0 ? number : 0;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function providerValue(value: unknown): RunProvider {
  if (value === "lmstudio") return "lmstudio";
  if (value === "fake") return "fake";
  if (value === "custom") return "custom";
  if (typeof value === "string" && getAgentUXProviderConfig(defaultAgentUXProviderConfigs, value)) {
    return value;
  }
  return "openrouter";
}

function fakePresetValue(value: unknown): FakePreset {
  const valid: FakePreset[] = ["text-only", "reasoning-text", "tool-call", "artifact", "run-error"];
  return valid.includes(value as FakePreset) ? (value as FakePreset) : "text-only";
}

function reasoningScenarioValue(value: unknown): ReasoningScenario {
  const valid: ReasoningScenario[] = ["none", "status", "summary", "status+summary", "synthetic"];
  return valid.includes(value as ReasoningScenario) ? (value as ReasoningScenario) : "none";
}

function positiveNumberValue(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function booleanValue(value: unknown): boolean {
  return value === true || value === "true";
}

function conversationMessagesValue(value: unknown): OpenRouterChatMessage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: OpenRouterChatMessage[] = [];
  for (const item of value) {
    if (!isRecord(item)) return undefined;
    const role = item.role;
    const content = item.content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return undefined;
    out.push({ role, content });
  }
  return out.length > 0 ? out : undefined;
}

function reasoningRequestPolicyValue(value: unknown): ReasoningRequestPolicy | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  switch (value.mode) {
    case "off":
      return { mode: "off" };
    case "auto":
      return { mode: "auto" };
    case "effort": {
      if (value.effort === "minimal" || value.effort === "low" ||
        value.effort === "medium" || value.effort === "high") {
        return { mode: "effort", effort: value.effort };
      }
      if (
        isRecord(value.effort) &&
        typeof value.effort.provider === "string" &&
        typeof value.effort.value === "string"
      ) {
        return {
          mode: "effort",
          effort: { provider: value.effort.provider, value: value.effort.value },
        };
      }
      return undefined;
    }
    case "budget": {
      if (!isRecord(value.budget) || typeof value.budget.maxReasoningTokens !== "number") {
        return undefined;
      }
      const budget: Extract<ReasoningRequestPolicy, { mode: "budget" }>["budget"] = {
        maxReasoningTokens: value.budget.maxReasoningTokens,
      };
      if (typeof value.budget.reserveOutputTokens === "number") {
        budget.reserveOutputTokens = value.budget.reserveOutputTokens;
      }
      return { mode: "budget", budget };
    }
    default:
      return undefined;
  }
}

function optionalEnv(value: string | undefined): string | undefined {
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function createRunId(): string {
  return `run_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function pruneSessions(): void {
  while (sessions.size > maxSessions) {
    const first = sessions.keys().next().value;
    if (first === undefined) {
      return;
    }
    sessions.delete(first);
    debugTraces.delete(first);
  }
}

function clientEventDedupeKey(event: AgentUXClientEvent): string {
  return `${event.clientId}:${event.clientSeq}`;
}

function pruneProcessedClientEvents(now = Date.now()): void {
  for (const [key, value] of processedClientEvents) {
    if (now - value.createdAt > clientEventDedupeWindowMs) {
      processedClientEvents.delete(key);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
