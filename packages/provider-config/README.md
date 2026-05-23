# @agent-ux/provider-config

Provider catalog, API key validation, API test requests, and secret-safe settings helpers for Agent UX apps.

## Install

```sh
npm install @agent-ux/provider-config
```

## Usage

```ts
import {
  createAgentUXProviderApiTester,
  createAgentUXProviderSettingsService,
  defaultAgentUXProviderConfigs,
} from "@agent-ux/provider-config";

const tester = createAgentUXProviderApiTester({
  providers: defaultAgentUXProviderConfigs,
  http,
});

const testResult = await tester.testProvider({
  providerId: "openrouter",
  apiKey: "sk-or-...",
});

const settingsService = createAgentUXProviderSettingsService({
  providers: defaultAgentUXProviderConfigs,
  settingsStore,
  secretStore,
});
```

## Catalog Freshness

`defaultAgentUXProviderConfigs` is a runnable seed catalog for setup screens and fallback model choices, not a live model registry. Host apps that need the freshest model list should call the provider's Models API when available and treat this package as the fallback shape and validation source.

## Package Boundary

Owns durable provider configuration before a run starts: provider catalogs, model metadata, key validation, API test request construction, selected model settings, and secret-safe persistence interfaces. It may depend on protocol types, but not runtime, renderers, transport, frontend frameworks, provider SDKs, or raw provider streams.

Runtime stream normalization still belongs in `@agent-ux/adapters-*`.
