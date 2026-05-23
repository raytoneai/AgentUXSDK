# 04. Model Adapters and Orchestration References

本文件描述 provider adapter。Adapter 的职责是把不同 LLM provider 的输出统一转换成 AgentUXEvent。

## 目标

Adapter 解决这些问题：

- 不同模型供应商的 streaming chunk 格式不同。
- 工具调用参数可能是 partial JSON。
- reasoning 暴露策略不同。
- 错误格式不同。
- usage、finish reason、tool call id、message id 命名不同。
- OpenAI-compatible proxy 可能改变错误 envelope 或缺省 top-level event type。

Adapter 输出只能是标准 AgentUXEvent。

## Adapter interface 草案

```ts
export type AgentUXAdapterInput =
  | AsyncIterable<unknown>
  | Iterable<unknown>
  | ReadableStream<unknown>
  | unknown;

export type AgentUXAdapterContext = {
  runId: string;
  threadId?: string;
  startingSeq?: number;
  now?: () => number;
  idFactory?: (prefix: string) => string;
  visibilityPolicy?: AgentUXVisibilityPolicy;
  reasoning?: ReasoningAdapterOptions;
};

export type AgentUXAdapter = {
  name: string;
  capabilities: AgentUXAdapterCapabilities;
  toAgentUXEvents(input: AgentUXAdapterInput, context: AgentUXAdapterContext): AsyncIterable<AgentUXEvent>;
};

export type AgentUXAdapterCapabilities = {
  textStreaming: boolean;
  toolCallStreaming: boolean;
  reasoningSummary: boolean;
  rawReasoning: boolean;
  encryptedReasoning: boolean;
  reasoning: ReasoningCapability;
  parallelToolCalls: boolean;
  structuredOutput: boolean;
  vision: boolean;
  audio: boolean;
};

export type ReasoningCapability = {
  emits: "none" | "status" | "summary" | "thinking" | "provider_raw" | "raw" | "encrypted";
  control: "none" | "effort" | "budget" | "effort-and-budget";
};

export type ReasoningRequestPolicy =
  | { mode: "off" }
  | {
      mode: "effort";
      effort: "minimal" | "low" | "medium" | "high" | { provider: string; value: string };
    }
  | {
      mode: "budget";
      budget: { maxReasoningTokens: number; reserveOutputTokens?: number };
    }
  | { mode: "auto" };

export type ReasoningAdapterOptions = {
  reasoning?: ReasoningRequestPolicy;
  capture?: ReasoningCapturePolicy;
  excludeReasoning?: boolean;
};
```

`ReasoningRequestPolicy` 属于 adapter/request API，不属于 `@agent-ux/protocol` 下行事件协议。请求拥有者必须在发 provider 请求前校验 policy 与 `ReasoningCapability.control` 是否匹配；不要静默降级。

最终 policy 必须拆成四层：

```ts
export type ReasoningCapturePolicy = {
  request: "off" | "status" | "summary" | "thinking";
  includeProviderRaw?: boolean;
  includeOpaqueContinuation?: boolean;
  persist?: "none" | "session" | "transcript";
};
```

- request/control：告诉 provider 是否启用 reasoning、effort、budget。
- capture/serialization：决定哪些 reasoning 字段能进入 canonical event stream。
- display：render-core 决定普通 UI 展示 status、summary、thinking 还是 debug。
- persistence：决定 reasoning 是否进入 transcript、durable logs、后续模型 history。

## Adapter 不该做什么

不要执行 UI 渲染。

不要把 provider 原始事件直接交给前端。

不要默认展示 raw chain-of-thought。

不要把 provider raw thinking 映射成普通 `reasoning.summary kind="summary"`。

不要把 provider-specific 错误直接作为 user-facing message。

不要依赖具体前端框架。

## 标准转换策略

### Text

Provider 的文本增量统一转换为：

```txt
text.started
text.delta
text.finished
```

如果 provider 没有明确 text started，则 adapter 在第一次 text delta 前合成 `text.started`。

如果 provider 没有明确 text finished，则 adapter 在 run finished 前合成 `text.finished`。

### Reasoning

v0.1 已实现输出：

```txt
reasoning.status
reasoning.summary
reasoning.finished
```

Streamed/private reasoning 事件：

```txt
reasoning.delta
reasoning.private
```

处理规则：

- provider-public summary：转成 `reasoning.summary kind="summary"`，或 `reasoning.delta kind="summary"`。
- provider-public streamed summary：转成 `reasoning.delta kind="summary"`。
- provider-sanctioned thinking / summarized thinking：转成 `reasoning.delta kind="thinking"` 或最终 summary，只有 display policy 允许时展示。
- provider raw thinking，例如 LM Studio/vLLM `delta.reasoning_content`：只有 `capture.includeProviderRaw === true` 时进入 canonical stream；必须标记为 `kind = "debug_raw"` / legacy `kind = "raw"` 并带 `providerRaw: true`；只允许 debug policy 展示。
- opaque continuation，例如 encrypted content、signature、redacted thinking：转成 `reasoning.private`；普通 UI 永不展示。
- provider 只表示正在推理：转成 `reasoning.status`。

### Tool calls

工具调用生命周期统一为：

```txt
tool.call.started
tool.call.args.delta
tool.call.awaiting_approval
tool.call.running
tool.call.progress
tool.call.result
tool.call.error
tool.call.finished
```

如果 provider streaming 只输出 function call args fragment，adapter 要按 `toolCallId` 聚合。

如果工具实际执行发生在 SDK 外部，adapter 只输出 started / args.delta / finished 或 awaiting_approval，不伪造 running/result。

如果 adapter 同时负责执行工具，必须把工具执行错误规范化成 `tool.call.error`。

### Errors

Provider error 统一为：

```txt
run.error
```

或工具相关错误：

```txt
tool.call.error
```

错误 payload 必须包含：

```ts
{
  code: string;
  category: "model" | "tool" | "network" | "auth" | "quota" | "policy" | "parser" | "unknown";
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
}
```

## Capability detection

每个 adapter 暴露 capabilities。

UI 可以根据 capabilities 决定是否显示 reasoning、工具流式参数、parallel tool cards 等。

不要在 UI 中 hardcode provider 名称来决定能力。

## Provider-specific notes

这些是设计参考，不是要求一次全部实现。

### OpenAI adapter

关注点：

- Responses API 可能输出多种 event item。
- 文本 delta、tool call、reasoning summary、usage 需要分流。
- raw reasoning tokens 不应该展示。
- 多轮工具调用时要保留必要 opaque continuation，但不要把 hidden/debug reasoning 交给普通 UI。

MVP 策略：先用 mock OpenAI chunks 测试 normalization，再接真实 SDK。

### Anthropic adapter

关注点：

- content block 有不同类型。
- thinking / signature / tool_use / text delta 需要分流。
- tool input 可能是 partial JSON。

MVP 策略：把 text_delta 映射到 text.delta；把 input_json_delta 映射到 tool.call.args.delta；把可展示 thinking summary 映射到 reasoning.summary 或 reasoning.status。后续把 signature / redacted thinking 放进 `reasoning.private`，把 provider-sanctioned thinking 和 provider raw thinking 分开标记。

### Gemini adapter

关注点：

- function call 可能通过 step delta 或 model stream 分块出现。
- function args 需要聚合。
- 部分工具调用可能由 SDK 自动执行。

MVP 策略：先支持 text + function call args normalization。

### LangChain / LangGraph 只作为参照

LangChain / LangGraph 不是本 SDK 的 provider，也不是 adapter 目标。它们的价值是作为 agent orchestration 和 UI event flow 的对照样本，用来审计 Agent UX canonical events 是否覆盖主流 agent UI 场景。

可借鉴的维度：

- messages / content blocks：对照 `text.*`、`reasoning.*`、`tool.call.*` 是否足够表达。
- tools channel：对照 `tool.call.running/progress/result/error/finished`。
- lifecycle channel：对照 `run.*` 和 `step.*`。
- values / updates：对照 `state.snapshot` 和 `state.patch`。
- interrupts / human-in-the-loop：对照 upstream `AgentUXClientEvent`、approval、capability attach 和未来通用 resume 语义。

不要因为 LangChain 有独立 stream channel 就新增 `langchain.*` 事件族。缺口应优先补 canonical protocol 的通用字段或事件。

不要为 LangChain/LangGraph 设计单独 runtime adapter。本 SDK 的 adapter 层服务 LLM provider 和 OpenAI-compatible provider；LangChain/LangGraph 只用于审计 canonical event 语义是否覆盖通用 agent UI/UX 场景。

## Adapter 内部 seq 生成

Adapter 必须保证输出事件 seq 单调递增。

```ts
let seq = context.startingSeq ?? 0;
function nextSeq() {
  seq += 1;
  return seq;
}
```

不要让 provider event id 直接成为 `seq`。

Provider id 可以放进 payload metadata 或 event id。

## Tool args 聚合

Adapter 应维护每个 `toolCallId` 的 args buffer。

```ts
const toolArgsTextById = new Map<string, string>();
```

收到 args delta：

1. 追加到 buffer。
2. 产出 `tool.call.args.delta`。
3. 如果可以 parse JSON，后续 `tool.call.running` 可以带完整 args。
4. 如果无法 parse，不要报错，除非 provider 明确表示 args 已结束。

## 测试要求

每个 adapter 必须有 recorded chunk fixture 或 mock chunk fixture。

必须覆盖：

1. 文本流转成 text events。
2. 工具参数 partial JSON 被正确拼接。
3. 工具调用 id 稳定。
4. provider error 被规范化。
5. reasoning 不把 provider raw thinking 映射成普通 summary；debug raw 只有 explicit capture opt-in 才进入 canonical stream。
6. usage 映射到 run.finished；如果 provider 区分 cache creation 和 cache read，adapter 必须同时填 `cacheCreationInputTokens`、`cacheReadInputTokens` 和 aggregate convenience 字段 `cachedInputTokens`。如果 provider 返回 `cost` / `currency`，adapter 可以原样透传；adapter 不应根据静态价表自行计算价格。
7. seq 单调递增。
8. unknown provider chunk 不让 adapter 崩溃，进入 debug 或 ignored path。

## 建议的 adapter 测试形式

```ts
const chunks = loadFixture("openai-basic-tool-call.chunks.jsonl");
const events = await collect(adapter.toAgentUXEvents(chunks, { runId: "run_test" }));
expect(events.map(e => e.type)).toEqual([
  "run.started",
  "text.started",
  "text.delta",
  "tool.call.started",
  "tool.call.args.delta",
  "tool.call.running",
  "tool.call.result",
  "tool.call.finished",
  "text.delta",
  "text.finished",
  "run.finished",
]);
```

## 不要为了 adapter 牺牲协议

如果某个 provider 事件格式很怪，优先在 adapter 内部解决。

不要往标准协议里加入 provider-only 字段。

确实需要保留原始信息时，放到：

```ts
payload.metadata.provider
```

或 debug-only event，但不要让 renderer 依赖它。
