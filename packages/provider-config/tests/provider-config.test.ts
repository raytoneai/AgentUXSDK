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
});
