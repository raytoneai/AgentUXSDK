import { describe, expect, it, vi } from "vitest";

import {
  createAgentUXProviderApiTester,
  createAgentUXProviderSettingsService,
  createInMemoryAgentUXProviderSecretStore,
  createInMemoryAgentUXProviderSettingsStore,
  defaultAgentUXProviderConfigs,
  getAgentUXProviderConfig,
  type AgentUXProviderHttpTransport,
} from "@agent-ux/provider-config";

describe("@agent-ux/provider-config", () => {
  it("validates provider API keys before sending test requests", async () => {
    const http: AgentUXProviderHttpTransport = vi.fn(async () => ({
      status: 200,
      body: "{}",
      headers: {},
    }));
    const tester = createAgentUXProviderApiTester({
      providers: defaultAgentUXProviderConfigs,
      http,
    });

    const result = await tester.testProvider({
      providerId: "anthropic",
      apiKey: "sk-or-wrong",
    });

    expect(result).toEqual({
      ok: false,
      stage: "validation",
      errors: [
        {
          path: "$.apiKey",
          message: expect.stringContaining("Anthropic"),
        },
      ],
    });
    expect(http).not.toHaveBeenCalled();
  });

  it("builds provider-specific API test requests through an injected transport", async () => {
    const http = vi.fn(async (request: Parameters<AgentUXProviderHttpTransport>[0]) => ({
      status: request.url.includes("anthropic") ? 200 : 401,
      body: "{}",
      headers: {},
    })) satisfies AgentUXProviderHttpTransport;
    const tester = createAgentUXProviderApiTester({
      providers: defaultAgentUXProviderConfigs,
      http,
    });

    const result = await tester.testProvider({
      providerId: "anthropic",
      apiKey: "sk-ant-test",
    });

    expect(result).toEqual({
      ok: true,
      stage: "request",
      status: 200,
      message: "Connection successful.",
    });
    expect(http).toHaveBeenCalledWith({
      method: "POST",
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": "sk-ant-test",
      },
      body: JSON.stringify({
        model: "claude-3-haiku-20240307",
        max_tokens: 1,
        messages: [{ role: "user", content: "hi" }],
      }),
    });
  });

  it("keeps durable provider settings separate from API key secrets", async () => {
    const settingsStore = createInMemoryAgentUXProviderSettingsStore();
    const secretStore = createInMemoryAgentUXProviderSecretStore();
    const service = createAgentUXProviderSettingsService({
      providers: defaultAgentUXProviderConfigs,
      settingsStore,
      secretStore,
      now: () => 123,
    });

    const result = await service.save({
      activeProviderId: "ruidong",
      apiKeys: {
        ruidong: " sk-rd-123 ",
        openai: "",
      },
      selectedModels: [{ providerId: "ruidong", modelId: "qwen3-coder" }],
      activeModel: { providerId: "ruidong", modelId: "qwen3-coder" },
      parameters: { maxTokens: 8192, temperature: 0.4 },
    });

    expect(result.ok).toBe(true);
    expect(await settingsStore.load()).toEqual({
      activeProviderId: "ruidong",
      selectedModels: [{ providerId: "ruidong", modelId: "qwen3-coder" }],
      activeModel: { providerId: "ruidong", modelId: "qwen3-coder" },
      parameters: { maxTokens: 8192, temperature: 0.4 },
      updatedAt: 123,
    });
    expect(await secretStore.get("agent-ux:provider-api-key:ruidong")).toBe("sk-rd-123");
    expect(await secretStore.get("agent-ux:provider-api-key:openai")).toBeUndefined();
  });

  it("maps configured providers to Agent UX adapter packages", () => {
    expect(getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "openrouter")?.adapter).toEqual({
      packageName: "@agent-ux/adapters-openai",
      name: "openai",
    });
    expect(getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "google")?.adapter).toEqual({
      packageName: "@agent-ux/adapters-gemini",
      name: "gemini",
    });
    expect(getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "kimi")?.models.map((model) => model.id))
      .toContain("kimi-k2.6");
  });

  it("keeps provider catalog defaults on currently callable model ids", () => {
    const modelIds = (providerId: string) =>
      getAgentUXProviderConfig(defaultAgentUXProviderConfigs, providerId)?.models.map((model) => model.id) ?? [];

    expect(modelIds("kimi")).toEqual(expect.arrayContaining([
      "kimi-k2.6",
      "moonshot-v1-8k",
      "moonshot-v1-32k",
      "moonshot-v1-128k",
    ]));
    expect(modelIds("kimi")).not.toContain("moonshot-v1");

    expect(modelIds("openrouter")).toEqual(expect.arrayContaining([
      "deepseek/deepseek-v4-flash",
      "anthropic/claude-sonnet-4.6",
      "openai/gpt-5.2",
      "google/gemini-3.5-flash",
    ]));
    expect(modelIds("openrouter")).not.toContain("google/gemini-2.0-flash-exp:free");
    expect(modelIds("openrouter")).not.toContain("deepseek/deepseek-chat");

    expect(modelIds("deepseek").slice(0, 2)).toEqual([
      "deepseek-v4-flash",
      "deepseek-v4-pro",
    ]);

    expect(modelIds("google").slice(0, 3)).toEqual([
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.5-pro",
    ]);
    expect(modelIds("google")).not.toContain("gemini-2.0-flash-exp");
    expect(getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "google")?.apiKeyRule?.prefix).toBe("AIza");

    const minimax = getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "minimax");
    expect(minimax?.chatCompletionsUrl).toBe("https://api.minimax.io/v1/chat/completions");
    expect(modelIds("minimax").slice(0, 3)).toEqual([
      "MiniMax-M2.7",
      "MiniMax-M2.7-highspeed",
      "MiniMax-M2.5",
    ]);

    const zhipu = getAgentUXProviderConfig(defaultAgentUXProviderConfigs, "zhipu");
    expect(zhipu?.chatCompletionsUrl).toBe("https://api.z.ai/api/paas/v4/chat/completions");
    expect(modelIds("zhipu").slice(0, 3)).toEqual([
      "glm-5.1",
      "glm-5",
      "glm-4.7",
    ]);

    expect(modelIds("qwen").slice(0, 3)).toEqual([
      "qwen3.6-plus",
      "qwen3.6-flash",
      "qwen3-coder-plus",
    ]);
  });
});
