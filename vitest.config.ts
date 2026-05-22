import { defineConfig } from "vitest/config";

const packageAliases = {
  "@agent-ux/adapters-anthropic": new URL(
    "./packages/adapters-anthropic/src/index.ts",
    import.meta.url,
  ).pathname,
  "@agent-ux/adapters-core": new URL("./packages/adapters-core/src/index.ts", import.meta.url)
    .pathname,
  "@agent-ux/adapters-gemini": new URL("./packages/adapters-gemini/src/index.ts", import.meta.url)
    .pathname,
  "@agent-ux/adapters-openai": new URL("./packages/adapters-openai/src/index.ts", import.meta.url)
    .pathname,
  "@agent-ux/diagnostics": new URL("./packages/diagnostics/src/index.ts", import.meta.url)
    .pathname,
  "@agent-ux/protocol": new URL("./packages/protocol/src/index.ts", import.meta.url).pathname,
  "@agent-ux/provider-config": new URL("./packages/provider-config/src/index.ts", import.meta.url)
    .pathname,
  "@agent-ux/react": new URL("./packages/react/src/index.ts", import.meta.url).pathname,
  "@agent-ux/render-core": new URL("./packages/render-core/src/index.ts", import.meta.url).pathname,
  "@agent-ux/runtime": new URL("./packages/runtime/src/index.ts", import.meta.url).pathname,
  "@agent-ux/svelte": new URL("./packages/svelte/src/index.ts", import.meta.url).pathname,
  "@agent-ux/transport-sse": new URL("./packages/transport-sse/src/index.ts", import.meta.url)
    .pathname,
  "@agent-ux/vue": new URL("./packages/vue/src/index.ts", import.meta.url).pathname,
} satisfies Record<string, string>;

export default defineConfig({
  resolve: {
    alias: packageAliases,
  },
  test: {
    include: [
      "examples/*/tests/**/*.test.ts",
      "tests/**/*.test.ts",
      "packages/*/tests/**/*.test.ts"
    ]
  }
});
