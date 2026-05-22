# 08. Package Structure

本文件给出推荐项目结构。它偏 TypeScript monorepo，但协议本身不绑定 TypeScript。实现者可以替换工具链，但不要改变分层关系。

## 推荐目录

```txt
agent-ux-sdk/
  Agent.md
  AGENTS.md
  package.json
  pnpm-workspace.yaml
  tsconfig.base.json
  vitest.config.ts
  fixtures/
    events/
    provider-chunks/
    sse/
  packages/
    protocol/
      src/
        index.ts
        events.ts
        client-events.ts
        ui-artifacts.ts
        builders.ts
        validate.ts
        parse.ts
      tests/
    transport-sse/
      src/
        index.ts
        encode.ts
        parse.ts
        client.ts
        heartbeat.ts
        errors.ts
      tests/
    runtime/
      src/
        index.ts
        createRuntime.ts
        reducer.ts
        state.ts
        smoother.ts
        replay.ts
      tests/
    render-core/
      src/
        index.ts
        policy.ts
        selectors.ts
        timeline.ts
        codeFence.ts
      tests/
    diagnostics/
      src/
        index.ts
      tests/
    provider-config/
      src/
        index.ts
      tests/
    adapters-core/
      src/
        index.ts
        adapter.ts
        capabilities.ts
        errors.ts
        toolArgs.ts
      tests/
    adapters-openai/
      src/
        index.ts
      tests/
    adapters-anthropic/
      src/
        index.ts
      tests/
    adapters-gemini/
      src/
        index.ts
      tests/
    react/
      src/
        index.ts
      tests/
    vue/
      src/
        index.ts
      tests/
    svelte/
      src/
        index.ts
      tests/
  examples/
    fake-agent-sse/
    minimal-headless/
    react-demo/
```

## Package 职责

### `@agent-ux/protocol`

负责：

- event types。
- upstream client event types。
- minimal UI artifact schema types。
- event builders。
- validation。
- parse/stringify helpers。

不能依赖：

- transport。
- runtime。
- renderer。
- provider SDK。
- frontend framework。

### `@agent-ux/transport-sse`

负责：

- SSE encode/decode。
- heartbeat。
- client connection state。
- reconnect metadata。
- stall detection。

依赖：

- `@agent-ux/protocol`

不能依赖：

- runtime。
- renderer。
- provider SDK。
- frontend framework。

### `@agent-ux/runtime`

负责：

- dispatch。
- reducer。
- state store。
- replay。
- dedupe。
- smoother。

依赖：

- `@agent-ux/protocol`

可选依赖：

- 无。

不能依赖：

- SSE transport。
- renderer wrapper。
- provider SDK。

### `@agent-ux/render-core`

负责：

- render policy。
- state selectors。
- timeline view model。
- code fence segmentation。

依赖：

- `@agent-ux/protocol`
- `@agent-ux/runtime`

不能依赖：

- React/Vue/Svelte。
- SSE transport。
- provider SDK。

### `@agent-ux/diagnostics`

负责：

- JSONL/SSE replay inspection。
- runtime summary and ordering findings。
- debug render policy projection。
- reasoning privacy audit。
- AI-readable inspection bundle serialization。

依赖：

- `@agent-ux/protocol`
- `@agent-ux/runtime`
- `@agent-ux/render-core`
- `@agent-ux/transport-sse`

不能依赖：

- React/Vue/Svelte。
- provider SDK。
- browser DOM。

### `@agent-ux/provider-config`

负责：

- pre-run provider catalog。
- model metadata。
- API key validation。
- provider API test request construction。
- selected provider/model settings types。
- secret-safe settings store interfaces。

依赖：

- `@agent-ux/protocol`

不能依赖：

- runtime。
- renderer。
- transport。
- provider adapters。
- provider SDK。
- frontend framework。
- raw provider stream。

`provider-config` 不进入 runtime、adapter、render-core 或 framework wrapper 的运行链路。真实 provider stream normalization 仍然属于 `@agent-ux/adapters-*`；本包只描述 run 开始前的配置和校验。

### `@agent-ux/adapters-core`

负责：

- adapter interface。
- capability types。
- common error normalization。
- tool args aggregation helpers。

依赖：

- `@agent-ux/protocol`

不能依赖：

- runtime。
- renderer。
- frontend framework。

### Provider adapters

`@agent-ux/adapters-openai`、`@agent-ux/adapters-anthropic`、`@agent-ux/adapters-gemini`，以及后续明确需要的 OpenAI-compatible provider adapter。

负责：

- provider chunks -> AgentUXEvent。
- provider error normalization。
- tool args aggregation。

可以依赖：

- `@agent-ux/protocol`
- `@agent-ux/adapters-core`
- 对应 provider SDK，最好作为 peer dependency 或 optional dependency。

不能依赖：

- renderer。
- frontend framework。

不要新增或继续实现 `@agent-ux/adapters-langchain`。仓库不保留 LangChain/LangGraph adapter 占位包，避免它看起来像默认路线或下一阶段目标。LangChain/LangGraph 是 agent framework / orchestration 参照，不是 LLM provider；相关工作仅限协议审计或 example/harness 语义对照，不进入 provider adapter 默认包结构。

### `@agent-ux/react`

负责：

- React hooks for runtime ownership, runtime subscription, replay, and render-core view model projection.
- framework proof that renderer wrappers consume stable runtime/render-core state instead of transport or provider streams.

依赖：

- `@agent-ux/protocol`
- `@agent-ux/runtime`
- `@agent-ux/render-core`

peer dependency：

- `react`

不能依赖：

- SSE transport。
- provider adapters。
- examples。
- Next/Vercel/runtime-specific framework APIs。

### `@agent-ux/vue`

负责：

- Vue composables for runtime ownership, runtime subscription, replay, and render-core view model projection.
- framework proof that renderer wrappers consume stable runtime/render-core state instead of transport or provider streams.

依赖：

- `@agent-ux/protocol`
- `@agent-ux/runtime`
- `@agent-ux/render-core`

peer dependency：

- `vue`

不能依赖：

- SSE transport。
- provider adapters。
- examples。
- Nuxt/Vercel/runtime-specific framework APIs。

### `@agent-ux/svelte`

负责：

- Svelte stores for runtime ownership, runtime subscription, replay, and render-core view model projection.
- framework proof that renderer wrappers consume stable runtime/render-core state instead of transport or provider streams.

依赖：

- `@agent-ux/protocol`
- `@agent-ux/runtime`
- `@agent-ux/render-core`

peer dependency：

- `svelte`

不能依赖：

- SSE transport。
- provider adapters。
- examples。
- SvelteKit/Vercel/runtime-specific framework APIs。

## Dependency rule

依赖方向只能向下：

```txt
provider adapters → adapters-core → protocol
provider-config → protocol
transport-sse → protocol
runtime → protocol
render-core → runtime + protocol
diagnostics → transport-sse + render-core + runtime + protocol
react → render-core + runtime + protocol
vue → render-core + runtime + protocol
svelte → render-core + runtime + protocol
examples → any package
```

禁止：

```txt
protocol → anything
runtime → transport-sse
runtime → provider adapters
runtime → provider-config
render-core → transport-sse
render-core → provider adapters
render-core → provider-config
provider adapters → provider-config
diagnostics → React/Vue/Svelte
diagnostics → provider adapters
diagnostics → browser DOM
react → transport-sse
react → provider adapters
vue → transport-sse
vue → provider adapters
svelte → transport-sse
svelte → provider adapters
core packages → examples
```

## Public API 规则

每个包只从 `src/index.ts` 导出公共 API。

内部文件可以被测试引用，但不作为外部稳定 API。

示例：

```ts
// packages/protocol/src/index.ts
export * from "./events";
export * from "./builders";
export * from "./validate";
export * from "./parse";
```

## Tooling 建议

如果使用 TypeScript：

- package manager：pnpm。
- test：vitest。
- build：tsup 或 tsc。
- schema：zod、valibot、typebox、arktype 均可，但不要让 schema 过度复杂。

如果实现者选择其他语言，也必须保留：

- JSON event protocol。
- fixture replay。
- deterministic reducer。
- transport/runtime/renderer/adapter 分层。

## 版本策略

所有包可以先共用版本 `0.1.0`。

协议 version 是事件协议版本，不等于 npm package version。

不要因为 npm patch 升级就修改 event `version`。

## Release metadata

Every publishable package must carry enough npm metadata to stand alone on the registry:

- `license: "MIT"` and a package-level `LICENSE`.
- `repository.type`, `repository.url`, and package-specific `repository.directory`.
- `files: ["dist", "README.md", "LICENSE"]`.
- A package-level `README.md` that names the package, shows the install command, and states the package boundary.

The root README can explain the whole SDK, but npm package pages must not depend on it for package-specific context.

## 示例约束

examples 可以使用具体技术栈。

例如：

- `examples/react-demo` 可以依赖 React。
- `examples/fake-agent-sse` 可以依赖某个 Node server 框架。

但核心包不能反向依赖 examples。

## 最小 package smoke test

M0 阶段建议写一个 smoke test：

```ts
import * as protocol from "@agent-ux/protocol";
import * as sse from "@agent-ux/transport-sse";
import * as runtime from "@agent-ux/runtime";
import * as renderCore from "@agent-ux/render-core";
import * as diagnostics from "@agent-ux/diagnostics";
import * as adaptersCore from "@agent-ux/adapters-core";

test("packages expose public API", () => {
  expect(protocol).toBeDefined();
  expect(sse).toBeDefined();
  expect(runtime).toBeDefined();
  expect(renderCore).toBeDefined();
  expect(diagnostics).toBeDefined();
  expect(adaptersCore).toBeDefined();
});
```

## 不要做的事

不要把所有代码塞进一个巨大的 `src/index.ts`。

不要让 package 循环依赖。

不要为了 demo 方便，把核心包绑定到 React 或 Next。

不要把 fixture 放在某个 package 私有目录导致其他包无法复用。
