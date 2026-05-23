import type { AgentUXValidationIssue } from "@agent-ux/protocol";

export type AgentUXProviderId = string;

export type AgentUXProviderHttpMethod = "GET" | "POST";

export type AgentUXProviderHttpRequest = {
  method: AgentUXProviderHttpMethod;
  url: string;
  headers: Record<string, string>;
  body?: string;
};

export type AgentUXProviderHttpResponse = {
  status: number;
  body: string;
  headers: Record<string, string>;
};

export type AgentUXProviderHttpTransport = (
  request: AgentUXProviderHttpRequest,
) => Promise<AgentUXProviderHttpResponse>;

export type AgentUXModelCapability =
  | "reasoning"
  | "vision"
  | "image-gen"
  | "code"
  | "long-context"
  | "structured-output"
  | "file-input"
  | "video"
  | "audio"
  | "realtime"
  | "tools"
  | "web-search";

export type AgentUXProviderAdapterRef = {
  packageName: string;
  name: string;
};

export type AgentUXProviderModelOption = {
  id: string;
  name: string;
  providerName: string;
  contextLength: number;
  maxOutputTokens: number;
  defaultTemperature: number;
  capabilities?: AgentUXModelCapability[];
};

export type AgentUXProviderApiKeyRule = {
  prefix?: string;
  label: string;
};

export type AgentUXProviderConfig = {
  id: AgentUXProviderId;
  name: string;
  displayName?: string;
  description?: string;
  chatCompletionsUrl: string;
  keyPrefix?: string;
  keyLink?: string;
  apiKeyRule?: AgentUXProviderApiKeyRule;
  adapter: AgentUXProviderAdapterRef;
  models: AgentUXProviderModelOption[];
  createTestRequest: (
    apiKey: string,
    provider: AgentUXProviderConfig,
  ) => AgentUXProviderHttpRequest;
};

export type AgentUXProviderModelRef = {
  providerId: AgentUXProviderId;
  modelId: string;
};

export type AgentUXProviderRuntimeParameters = {
  maxTokens: number;
  temperature: number;
};

export type AgentUXProviderSettings = {
  activeProviderId: AgentUXProviderId;
  selectedModels: AgentUXProviderModelRef[];
  activeModel: AgentUXProviderModelRef;
  parameters: AgentUXProviderRuntimeParameters;
  updatedAt: number;
};

export type AgentUXProviderSettingsDraft = {
  activeProviderId: AgentUXProviderId;
  selectedModels: AgentUXProviderModelRef[];
  activeModel: AgentUXProviderModelRef;
  parameters: AgentUXProviderRuntimeParameters;
  apiKeys?: Record<AgentUXProviderId, string | undefined>;
};

export type AgentUXProviderSettingsSaveResult =
  | { ok: true; settings: AgentUXProviderSettings }
  | { ok: false; errors: AgentUXValidationIssue[] };

export type AgentUXProviderSettingsStore = {
  load: () => Promise<AgentUXProviderSettings | undefined>;
  save: (settings: AgentUXProviderSettings) => Promise<void>;
};

export type AgentUXProviderSecretStore = {
  get: (key: string) => Promise<string | undefined>;
  set: (key: string, value: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
};

export type AgentUXProviderApiTestResult =
  | { ok: true; stage: "request"; status: number; message: string }
  | { ok: false; stage: "validation"; errors: AgentUXValidationIssue[] }
  | { ok: false; stage: "request"; status?: number; message: string };

export type AgentUXProviderApiTesterOptions = {
  providers: readonly AgentUXProviderConfig[];
  http: AgentUXProviderHttpTransport;
};

export type AgentUXProviderApiTestInput = {
  providerId: AgentUXProviderId;
  apiKey: string;
};

export type AgentUXProviderSettingsServiceOptions = {
  providers: readonly AgentUXProviderConfig[];
  settingsStore: AgentUXProviderSettingsStore;
  secretStore: AgentUXProviderSecretStore;
  now?: () => number;
};

export type AgentUXProviderSettingsLoadResult = {
  settings: AgentUXProviderSettings | undefined;
  apiKeys: Record<AgentUXProviderId, string>;
};

const OPENAI_ADAPTER: AgentUXProviderAdapterRef = {
  packageName: "@agent-ux/adapters-openai",
  name: "openai",
};
const ANTHROPIC_ADAPTER: AgentUXProviderAdapterRef = {
  packageName: "@agent-ux/adapters-anthropic",
  name: "anthropic",
};
const GEMINI_ADAPTER: AgentUXProviderAdapterRef = {
  packageName: "@agent-ux/adapters-gemini",
  name: "gemini",
};

const wrongKeyHints: Array<{ prefix: string; label: string }> = [
  { prefix: "sk-ant-", label: "Anthropic" },
  { prefix: "sk-or-", label: "OpenRouter" },
  { prefix: "sk-rd", label: "Ruidong" },
  { prefix: "AIza", label: "Google AI Studio" },
  { prefix: "sk-kimi-", label: "Kimi/Moonshot" },
];

export const AGENT_UX_PROVIDER_API_KEY_SECRET_PREFIX = "agent-ux:provider-api-key:";

export const defaultAgentUXProviderConfigs: AgentUXProviderConfig[] = [
  {
    id: "ruidong",
    name: "Ruidong AI",
    displayName: "睿动AI",
    description: "OpenAI-compatible aggregate API for chat and code models.",
    chatCompletionsUrl: "https://iruidong.com/v1/chat/completions",
    keyPrefix: "sk-rd",
    keyLink: "https://iruidong.com/help/zh-CN#chat-api",
    apiKeyRule: { prefix: "sk-rd", label: "Ruidong" },
    adapter: OPENAI_ADAPTER,
    models: [
      model("qwen3-coder", "Qwen3 Coder", "Ruidong AI", 131_072, 8_192, 0.7, ["code", "long-context", "tools"]),
      model("deepseek-v3", "DeepSeek V3", "Ruidong AI", 64_000, 8_192, 0.7, ["code", "tools"]),
      model("qwen-vl", "Qwen VL", "Ruidong AI", 32_768, 8_192, 0.7, ["vision", "tools"]),
    ],
    createTestRequest: bearerGet("https://iruidong.com/v1/models"),
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    displayName: "OpenRouter",
    description: "Unified API gateway for many model vendors.",
    chatCompletionsUrl: "https://openrouter.ai/api/v1/chat/completions",
    keyPrefix: "sk-or-",
    keyLink: "https://openrouter.ai/keys",
    apiKeyRule: { prefix: "sk-or-", label: "OpenRouter" },
    adapter: OPENAI_ADAPTER,
    models: [
      model("deepseek/deepseek-v4-flash", "DeepSeek V4 Flash", "DeepSeek", 1_048_576, 16_384, 0.7, ["reasoning", "code", "long-context", "tools"]),
      model("anthropic/claude-sonnet-4.6", "Claude Sonnet 4.6", "Anthropic", 1_000_000, 128_000, 0.7, ["reasoning", "vision", "code", "long-context", "tools"]),
      model("openai/gpt-5.2", "GPT-5.2", "OpenAI", 400_000, 128_000, 1, ["reasoning", "vision", "code", "long-context", "tools"]),
      model("google/gemini-3.5-flash", "Gemini 3.5 Flash", "Google", 1_048_576, 65_536, 1, ["reasoning", "vision", "code", "long-context", "tools"]),
      model("qwen/qwen3.7-max", "Qwen3.7 Max", "Alibaba", 1_000_000, 65_536, 0.7, ["reasoning", "code", "long-context", "tools"]),
      model("minimax/minimax-m2.7", "MiniMax M2.7", "MiniMax", 204_800, 131_072, 1, ["reasoning", "code", "long-context", "tools"]),
      model("openai/gpt-4o", "GPT-4o", "OpenAI", 128_000, 16_384, 1, ["vision", "code", "long-context", "tools"]),
      model("openai/gpt-4o-mini", "GPT-4o Mini", "OpenAI", 128_000, 16_384, 1, ["vision", "long-context", "tools"]),
      model("meta-llama/llama-3.1-70b-instruct", "Llama 3.1 70B", "Meta", 131_072, 16_384, 0.7, ["code", "long-context", "tools"]),
    ],
    createTestRequest: bearerGet("https://openrouter.ai/api/v1/key"),
  },
  {
    id: "openai",
    name: "OpenAI",
    displayName: "OpenAI",
    description: "OpenAI GPT and o-series models.",
    chatCompletionsUrl: "https://api.openai.com/v1/chat/completions",
    keyPrefix: "sk-",
    keyLink: "https://platform.openai.com/api-keys",
    apiKeyRule: { prefix: "sk-", label: "OpenAI" },
    adapter: OPENAI_ADAPTER,
    models: [
      model("gpt-4o", "GPT-4o", "OpenAI", 128_000, 16_384, 1, ["vision", "code", "long-context", "tools"]),
      model("gpt-4o-mini", "GPT-4o Mini", "OpenAI", 128_000, 16_384, 1, ["vision", "long-context", "tools"]),
    ],
    createTestRequest: bearerGet("https://api.openai.com/v1/models"),
  },
  {
    id: "anthropic",
    name: "Anthropic",
    displayName: "Anthropic",
    description: "Claude models.",
    chatCompletionsUrl: "https://api.anthropic.com/v1/messages",
    keyPrefix: "sk-ant-",
    keyLink: "https://console.anthropic.com/settings/keys",
    apiKeyRule: { prefix: "sk-ant-", label: "Anthropic" },
    adapter: ANTHROPIC_ADAPTER,
    models: [
      model("claude-sonnet-4-20250514", "Claude Sonnet 4", "Anthropic", 200_000, 8_192, 0.7, ["vision", "code", "long-context", "tools"]),
      model("claude-3-haiku-20240307", "Claude 3 Haiku", "Anthropic", 200_000, 4_096, 0.7, ["vision", "long-context", "tools"]),
    ],
    createTestRequest: (apiKey) => jsonRequest({
      method: "POST",
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "x-api-key": apiKey.trim(),
        "anthropic-version": "2023-06-01",
      },
      body: {
        model: "claude-3-haiku-20240307",
        max_tokens: 1,
        messages: [{ role: "user", content: "hi" }],
      },
    }),
  },
  {
    id: "google",
    name: "Google AI",
    displayName: "Google AI",
    description: "Gemini models.",
    chatCompletionsUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    keyPrefix: "AIza",
    keyLink: "https://aistudio.google.com/app/apikey",
    apiKeyRule: { prefix: "AIza", label: "Google AI Studio" },
    adapter: GEMINI_ADAPTER,
    models: [
      model("gemini-2.5-flash", "Gemini 2.5 Flash", "Google", 1_000_000, 65_536, 1, ["reasoning", "vision", "long-context", "tools"]),
      model("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", "Google", 1_000_000, 65_536, 1, ["reasoning", "vision", "long-context", "tools"]),
      model("gemini-2.5-pro", "Gemini 2.5 Pro", "Google", 1_000_000, 65_536, 1, ["reasoning", "vision", "code", "long-context", "tools"]),
    ],
    createTestRequest: (apiKey) => jsonRequest({
      method: "GET",
      url: `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey.trim())}`,
    }),
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    displayName: "深度求索",
    description: "DeepSeek chat and reasoning models.",
    chatCompletionsUrl: "https://api.deepseek.com/chat/completions",
    keyPrefix: "sk-",
    keyLink: "https://platform.deepseek.com/api_keys",
    apiKeyRule: { prefix: "sk-", label: "DeepSeek" },
    adapter: OPENAI_ADAPTER,
    models: [
      model("deepseek-v4-flash", "DeepSeek V4 Flash", "DeepSeek", 1_000_000, 393_216, 1, ["reasoning", "code", "long-context", "structured-output", "tools"]),
      model("deepseek-v4-pro", "DeepSeek V4 Pro", "DeepSeek", 1_000_000, 393_216, 1, ["reasoning", "code", "long-context", "structured-output", "tools"]),
      model("deepseek-chat", "DeepSeek Chat", "DeepSeek", 1_000_000, 393_216, 1, ["code", "long-context", "structured-output", "tools"]),
      model("deepseek-reasoner", "DeepSeek Reasoner", "DeepSeek", 1_000_000, 393_216, 0.6, ["reasoning", "code", "long-context", "structured-output", "tools"]),
    ],
    createTestRequest: bearerGet("https://api.deepseek.com/models"),
  },
  {
    id: "zhipu",
    name: "Zhipu AI",
    displayName: "智谱AI",
    description: "GLM models.",
    chatCompletionsUrl: "https://api.z.ai/api/paas/v4/chat/completions",
    keyLink: "https://z.ai/manage-apikey/apikey-list",
    adapter: OPENAI_ADAPTER,
    models: [
      model("glm-5.1", "GLM-5.1", "Z.AI", 200_000, 131_072, 0.7, ["reasoning", "code", "long-context", "tools"]),
      model("glm-5", "GLM-5", "Z.AI", 200_000, 131_072, 0.7, ["reasoning", "code", "long-context", "tools"]),
      model("glm-4.7", "GLM-4.7", "Z.AI", 200_000, 131_072, 0.7, ["reasoning", "code", "long-context", "tools"]),
      model("glm-4.7-flash", "GLM-4.7 Flash", "Z.AI", 200_000, 131_072, 0.7, ["reasoning", "code", "long-context", "tools"]),
    ],
    createTestRequest: bearerGet("https://api.z.ai/api/paas/v4/models"),
  },
  {
    id: "kimi",
    name: "Moonshot",
    displayName: "Kimi",
    description: "Moonshot long-context models.",
    chatCompletionsUrl: "https://api.moonshot.cn/v1/chat/completions",
    keyPrefix: "sk-",
    keyLink: "https://platform.moonshot.cn/console/api-keys",
    apiKeyRule: { prefix: "sk-", label: "Kimi/Moonshot" },
    adapter: OPENAI_ADAPTER,
    models: [
      model("kimi-k2.6", "Kimi K2.6", "Kimi", 262_144, 32_768, 0.7, ["reasoning", "vision", "code", "long-context", "tools"]),
      model("kimi-k2.5", "Kimi K2.5", "Kimi", 262_144, 32_768, 0.7, ["reasoning", "vision", "code", "long-context", "tools"]),
      model("kimi-k2-thinking", "Kimi K2 Thinking", "Kimi", 262_144, 32_768, 0.7, ["reasoning", "code", "long-context", "tools"]),
      model("moonshot-v1-8k", "Moonshot v1 8K", "Moonshot", 8_192, 4_096, 0.7, ["tools", "web-search"]),
      model("moonshot-v1-32k", "Moonshot v1 32K", "Moonshot", 32_768, 4_096, 0.7, ["long-context", "tools", "web-search"]),
      model("moonshot-v1-128k", "Moonshot v1 128K", "Moonshot", 131_072, 4_096, 0.7, ["long-context", "tools", "web-search"]),
    ],
    createTestRequest: bearerGet("https://api.moonshot.cn/v1/models"),
  },
  {
    id: "minimax",
    name: "MiniMax",
    displayName: "MiniMax",
    description: "MiniMax chat models.",
    chatCompletionsUrl: "https://api.minimax.io/v1/chat/completions",
    keyLink: "https://platform.minimax.io/user-center/basic-information/interface-key",
    adapter: OPENAI_ADAPTER,
    models: [
      model("MiniMax-M2.7", "MiniMax M2.7", "MiniMax", 200_000, 2_048, 1, ["reasoning", "code", "long-context", "tools"]),
      model("MiniMax-M2.7-highspeed", "MiniMax M2.7 Highspeed", "MiniMax", 200_000, 2_048, 1, ["reasoning", "code", "long-context", "tools"]),
      model("MiniMax-M2.5", "MiniMax M2.5", "MiniMax", 200_000, 2_048, 1, ["reasoning", "code", "long-context", "tools"]),
      model("MiniMax-M2.1", "MiniMax M2.1", "MiniMax", 200_000, 2_048, 1, ["reasoning", "code", "long-context", "tools"]),
    ],
    createTestRequest: (apiKey) => jsonRequest({
      method: "POST",
      url: "https://api.minimax.io/v1/chat/completions",
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
      body: {
        model: "MiniMax-M2.7",
        messages: [{ role: "user", content: "hi" }],
        max_completion_tokens: 1,
      },
    }),
  },
  {
    id: "qwen",
    name: "Alibaba Cloud",
    displayName: "通义千问",
    description: "Qwen models through DashScope.",
    chatCompletionsUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    keyPrefix: "sk-",
    keyLink: "https://dashscope.console.aliyun.com/apiKey",
    apiKeyRule: { prefix: "sk-", label: "Qwen/DashScope" },
    adapter: OPENAI_ADAPTER,
    models: [
      model("qwen3.6-plus", "Qwen3.6 Plus", "Alibaba", 1_000_000, 65_536, 0.7, ["reasoning", "code", "long-context", "structured-output", "tools", "web-search"]),
      model("qwen3.6-flash", "Qwen3.6 Flash", "Alibaba", 1_000_000, 65_536, 0.7, ["reasoning", "code", "long-context", "structured-output", "tools", "web-search"]),
      model("qwen3-coder-plus", "Qwen3 Coder Plus", "Alibaba", 1_000_000, 65_536, 0.7, ["reasoning", "code", "long-context", "structured-output", "tools"]),
      model("qwen-plus", "Qwen Plus", "Alibaba", 1_000_000, 8_192, 0.7, ["reasoning", "long-context", "structured-output", "tools", "web-search"]),
      model("qwen-max", "Qwen Max", "Alibaba", 131_072, 8_192, 0.7, ["reasoning", "code", "structured-output", "tools", "web-search"]),
    ],
    createTestRequest: (apiKey) => jsonRequest({
      method: "POST",
      url: "https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation",
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
      body: {
        model: "qwen3.6-flash",
        input: { messages: [{ role: "user", content: "hi" }] },
        parameters: { max_tokens: 1 },
      },
    }),
  },
];

export function getAgentUXProviderConfig(
  providers: readonly AgentUXProviderConfig[],
  providerId: AgentUXProviderId,
): AgentUXProviderConfig | undefined {
  return providers.find((provider) => provider.id === providerId);
}

export function validateAgentUXProviderApiKey(
  provider: AgentUXProviderConfig,
  rawKey: string,
): AgentUXValidationIssue[] {
  const key = rawKey.trim();
  if (!key) {
    return [{ path: "$.apiKey", message: "API key is required." }];
  }

  const rule = provider.apiKeyRule;
  if (!rule?.prefix) {
    return [];
  }

  const wrongProvider = inferWrongProvider(key);
  if (wrongProvider && wrongProvider !== rule.label) {
    return [{
      path: "$.apiKey",
      message: `${rule.label} API key should start with ${rule.prefix}. The current key looks like a ${wrongProvider} key.`,
    }];
  }

  if (!key.startsWith(rule.prefix)) {
    return [{ path: "$.apiKey", message: `${rule.label} API key should start with ${rule.prefix}.` }];
  }

  return [];
}

export function createAgentUXFetchProviderHttpTransport(
  fetchImpl: typeof fetch = fetch,
): AgentUXProviderHttpTransport {
  return async (request) => {
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
    });

    return {
      status: response.status,
      body: await response.text(),
      headers: Object.fromEntries(response.headers.entries()),
    };
  };
}

export function createAgentUXProviderApiTester(options: AgentUXProviderApiTesterOptions) {
  return {
    buildTestRequest(input: AgentUXProviderApiTestInput): AgentUXProviderHttpRequest {
      const provider = requireProvider(options.providers, input.providerId);
      const errors = validateAgentUXProviderApiKey(provider, input.apiKey);
      if (errors.length > 0) {
        throw new AgentUXProviderConfigError(errors[0]?.message ?? "Invalid provider API key.", errors);
      }

      return provider.createTestRequest(input.apiKey.trim(), provider);
    },

    async testProvider(input: AgentUXProviderApiTestInput): Promise<AgentUXProviderApiTestResult> {
      const provider = getAgentUXProviderConfig(options.providers, input.providerId);
      if (!provider) {
        return {
          ok: false,
          stage: "validation",
          errors: [{ path: "$.providerId", message: `Unknown Agent UX provider: ${input.providerId}.` }],
        };
      }

      const errors = validateAgentUXProviderApiKey(provider, input.apiKey);
      if (errors.length > 0) {
        return { ok: false, stage: "validation", errors };
      }

      try {
        const response = await options.http(provider.createTestRequest(input.apiKey.trim(), provider));
        if (response.status >= 200 && response.status < 300) {
          return {
            ok: true,
            stage: "request",
            status: response.status,
            message: "Connection successful.",
          };
        }

        return {
          ok: false,
          stage: "request",
          status: response.status,
          message: `Connection failed with HTTP ${response.status}.`,
        };
      } catch (error) {
        return {
          ok: false,
          stage: "request",
          message: error instanceof Error ? error.message : "Connection failed.",
        };
      }
    },
  };
}

export function agentUXProviderApiKeySecretName(providerId: AgentUXProviderId): string {
  return `${AGENT_UX_PROVIDER_API_KEY_SECRET_PREFIX}${providerId}`;
}

export function createAgentUXProviderSettingsService(
  options: AgentUXProviderSettingsServiceOptions,
) {
  const now = options.now ?? Date.now;

  return {
    async load(): Promise<AgentUXProviderSettingsLoadResult> {
      const settings = await options.settingsStore.load();
      const apiKeys: Record<AgentUXProviderId, string> = {};

      for (const provider of options.providers) {
        const value = await options.secretStore.get(agentUXProviderApiKeySecretName(provider.id));
        if (value) {
          apiKeys[provider.id] = value;
        }
      }

      return { settings, apiKeys };
    },

    async save(
      draft: AgentUXProviderSettingsDraft,
    ): Promise<AgentUXProviderSettingsSaveResult> {
      const errors = validateAgentUXProviderSettingsDraft(draft, options.providers);
      if (errors.length > 0) {
        return { ok: false, errors };
      }

      for (const [providerId, rawKey] of Object.entries(draft.apiKeys ?? {})) {
        const trimmed = rawKey?.trim() ?? "";
        const secretName = agentUXProviderApiKeySecretName(providerId);
        if (trimmed) {
          await options.secretStore.set(secretName, trimmed);
        } else {
          await options.secretStore.delete(secretName);
        }
      }

      const settings: AgentUXProviderSettings = {
        activeProviderId: draft.activeProviderId,
        selectedModels: draft.selectedModels,
        activeModel: draft.activeModel,
        parameters: draft.parameters,
        updatedAt: now(),
      };

      await options.settingsStore.save(settings);
      return { ok: true, settings };
    },
  };
}

export function validateAgentUXProviderSettingsDraft(
  draft: AgentUXProviderSettingsDraft,
  providers: readonly AgentUXProviderConfig[],
): AgentUXValidationIssue[] {
  const errors: AgentUXValidationIssue[] = [];
  const activeProvider = getAgentUXProviderConfig(providers, draft.activeProviderId);

  if (!activeProvider) {
    errors.push({
      path: "$.activeProviderId",
      message: `Unknown Agent UX provider: ${draft.activeProviderId}.`,
    });
  }

  if (draft.selectedModels.length === 0) {
    errors.push({ path: "$.selectedModels", message: "At least one model must be selected." });
  }

  const activeSelected = draft.selectedModels.some(
    (modelRef) =>
      modelRef.providerId === draft.activeModel.providerId &&
      modelRef.modelId === draft.activeModel.modelId,
  );
  if (!activeSelected) {
    errors.push({ path: "$.activeModel", message: "Active model must be included in selected models." });
  }

  if (draft.parameters.maxTokens <= 0 || !Number.isFinite(draft.parameters.maxTokens)) {
    errors.push({ path: "$.parameters.maxTokens", message: "Max tokens must be a positive number." });
  }
  if (
    draft.parameters.temperature < 0 ||
    draft.parameters.temperature > 2 ||
    !Number.isFinite(draft.parameters.temperature)
  ) {
    errors.push({ path: "$.parameters.temperature", message: "Temperature must be between 0 and 2." });
  }

  for (const [providerId, rawKey] of Object.entries(draft.apiKeys ?? {})) {
    const trimmed = rawKey?.trim() ?? "";
    if (!trimmed) {
      continue;
    }

    const provider = getAgentUXProviderConfig(providers, providerId);
    if (!provider) {
      errors.push({ path: `$.apiKeys.${providerId}`, message: `Unknown Agent UX provider: ${providerId}.` });
      continue;
    }

    for (const error of validateAgentUXProviderApiKey(provider, trimmed)) {
      errors.push({ path: `$.apiKeys.${providerId}`, message: error.message });
    }
  }

  return errors;
}

export function createInMemoryAgentUXProviderSettingsStore(
  initial?: AgentUXProviderSettings,
): AgentUXProviderSettingsStore {
  let state = initial;
  return {
    async load() {
      return state;
    },
    async save(settings) {
      state = settings;
    },
  };
}

export function createInMemoryAgentUXProviderSecretStore(
  initial?: Record<string, string>,
): AgentUXProviderSecretStore {
  const state = new Map(Object.entries(initial ?? {}));
  return {
    async get(key) {
      return state.get(key);
    },
    async set(key, value) {
      state.set(key, value);
    },
    async delete(key) {
      state.delete(key);
    },
  };
}

export class AgentUXProviderConfigError extends Error {
  readonly errors: AgentUXValidationIssue[];

  constructor(message: string, errors: AgentUXValidationIssue[]) {
    super(message);
    this.name = "AgentUXProviderConfigError";
    this.errors = errors;
  }
}

function requireProvider(
  providers: readonly AgentUXProviderConfig[],
  providerId: AgentUXProviderId,
): AgentUXProviderConfig {
  const provider = getAgentUXProviderConfig(providers, providerId);
  if (!provider) {
    throw new AgentUXProviderConfigError(
      `Unknown Agent UX provider: ${providerId}.`,
      [{ path: "$.providerId", message: `Unknown Agent UX provider: ${providerId}.` }],
    );
  }
  return provider;
}

function model(
  id: string,
  name: string,
  providerName: string,
  contextLength: number,
  maxOutputTokens: number,
  defaultTemperature: number,
  capabilities?: AgentUXModelCapability[],
): AgentUXProviderModelOption {
  return { id, name, providerName, contextLength, maxOutputTokens, defaultTemperature, capabilities };
}

function jsonRequest(input: {
  method: AgentUXProviderHttpMethod;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}): AgentUXProviderHttpRequest {
  return {
    method: input.method,
    url: input.url,
    headers: {
      "Content-Type": "application/json",
      ...(input.headers ?? {}),
    },
    ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
  };
}

function bearerGet(url: string) {
  return (apiKey: string) => jsonRequest({
    method: "GET",
    url,
    headers: { Authorization: `Bearer ${apiKey.trim()}` },
  });
}

function inferWrongProvider(key: string): string | undefined {
  return wrongKeyHints.find((hint) => key.startsWith(hint.prefix))?.label;
}
