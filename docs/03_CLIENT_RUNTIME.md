# 03. Client Runtime, Reducer, Smoother

本文件描述客户端运行时。它把 transport 收到的标准事件变成 UI 可消费的 headless state。

## 目标

Client runtime 的职责：

```txt
AgentUXEvent stream
→ validate
→ order/dedupe
→ reduce
→ derive UI state
→ smooth visual output
→ notify subscribers
```

Runtime 不关心事件来自 SSE、WebSocket 还是 replay 文件。

Runtime 不关心 UI 是 React、Vue、Svelte、CLI 还是 native。

## Public API 草案

```ts
export type AgentUXReducerPolicy = {
  collapseReasoningAfterFinish?: boolean;
};

export type AgentUXRuntimeOptions = {
  reducer?: AgentUXReducer;
  smoother?: AgentUXSmoother;
  reducerPolicy?: AgentUXReducerPolicy;
  now?: () => number;
};

export type AgentUXRuntime = {
  dispatch(event: AgentUXEvent): void;
  dispatchMany(events: AgentUXEvent[]): void;
  getState(): AgentUXState;
  subscribe(listener: (state: AgentUXState) => void): () => void;
  reset(): void;
  replay(events: AgentUXEvent[]): void;
};

export function createAgentUXRuntime(options?: AgentUXRuntimeOptions): AgentUXRuntime;
```

## State shape 草案

```ts
export type AgentUXState = {
  runs: Record<string, AgentUXRunState>;
  activeRunId?: string;
  connection?: AgentUXConnectionState;
};

export type AgentUXRunState = {
  runId: string;
  status: "idle" | "running" | "awaiting_input" | "cancelling" | "finished" | "error";
  title?: string;
  startedAt?: number;
  finishedAt?: number;
  lastSeq: number;
  assessment?: AgentUXAssessment;
  awaitingInput?: {
    reason: "verification_failed" | "max_iterations" | "stuck" | "external" | "budget_cap_reached";
    message?: string;
    metadata?: AgentUXPayloadMetadata;
    resume?: { allowed: boolean; prompt?: string };
    createdAt: number;
  };
  heartbeatContext?: {
    tokenEstimate?: number;
    contextWindow?: number;
    lastCompactedAt?: number;
    lastCompactionRemovedTurns?: number;
  };
  messages: Record<string, AgentUXMessageState>;
  steps: Record<string, AgentUXStepState>;
  reasoning: Record<string, AgentUXReasoningState>;
  tools: Record<string, AgentUXToolCallState>;
  artifacts: Record<string, AgentUXArtifactState>;
  errors: AgentUXErrorState[];
  state?: unknown;
};
```

## Message state

```ts
export type AgentUXMessageState = {
  messageId: string;
  role: "assistant" | "user" | "system";
  status: "streaming" | "finished" | "error";
  text: string;
  visibleText: string;
  format: "markdown" | "plain";
  textIds: string[];
  createdAt: number;
  updatedAt: number;
};
```

`text` 是完整已接收文本。

`visibleText` 是经过 visual smoother 后当前应该显示的文本。

如果没有启用 smoother，`visibleText === text`。

## Tool state

```ts
export type AgentUXToolCallState = {
  toolCallId: string;
  name: string;
  title?: string;
  status: "created" | "args_streaming" | "awaiting_approval" | "running" | "success" | "error" | "cancelled";
  argsText: string;
  args?: unknown;
  progress?: {
    label: string;
    current?: number;
    total?: number;
  };
  result?: unknown;
  resultPreview?: string;
  error?: AgentUXErrorState;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
};
```

## Reasoning state

Runtime 保存 reasoning 文本语义、provider raw 标记和 private continuation。Provider-sanctioned thinking、debug raw 和 opaque continuation 必须保持边界清晰。

```ts
export type AgentUXReasoningState = {
  reasoningId: string;
  status: "thinking" | "planning" | "checking" | "using_tools" | "summarizing" | "done";
  label?: string;
  summary?: string;
  summaryKind?: "summary" | "thinking" | "debug_raw" | "raw" | "encrypted";
  providerRaw?: boolean;
  hasPublicSignal?: boolean;
  privateContinuations?: Array<{
    kind: "encrypted" | "signature" | "redacted";
    value: string;
    provider?: string;
    createdAt: number;
  }>;
  collapsed: boolean;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
};
```

Runtime 默认策略：reasoning 运行中展开，finished 后根据 policy 自动折叠。

Runtime 必须把 user-visible reasoning 和 opaque continuation 分开保存。Provider raw/debug reasoning 可以存在于 debug state，但默认不能进入普通 view model、transcript、durable logs 或后续模型 history。Encrypted/signature/redacted continuation 应作为 private continuation state 处理，永不渲染。`hasPublicSignal` 只由 `reasoning.status` / `reasoning.summary` / `reasoning.delta` 这类公开 reasoning 事件置为 true；单独的 `reasoning.private` 记录必须保持 non-public，供 render-core 从普通 view model 中整体过滤。

## Pause and assessment state

`run.awaiting_input` sets `AgentUXRunState.status = "awaiting_input"` and stores the latest `assessment` plus resumability metadata. Budget cap pauses use `reason: "budget_cap_reached"` and keep `{ budget, observed, dimension }` on `awaitingInput.metadata` for UI and caller decisions. The status is non-terminal; `run.finished` and `run.error` remain the only terminal run statuses.

Reducer rules:

- Only an explicit `run.awaiting_input` event can set `awaiting_input`.
- Any later non-heartbeat event resumes the run by switching `awaiting_input` back to `running`; no `run.resumed` event is required.
- `run.finished.assessment`, `run.awaiting_input.assessment`, and `step.finished.assessment` all update the latest `run.assessment` in event order. `step.finished.assessment` is also stored on that step, but it never changes run status by itself.
- `heartbeat.context` stores the latest token estimate and compaction snapshot without creating new observation event families.

## Reducer 要求

Reducer 必须是纯函数或接近纯函数。相同事件序列得到相同 state。

```ts
export type AgentUXReducer = (state: AgentUXState, event: AgentUXEvent) => AgentUXState;
```

Reducer 不应该：

- 发网络请求。
- 访问 DOM。
- 调用真实时间，除非通过 injected `now()`。
- 解析 provider 原始事件。
- 处理 SSE reconnect。

## Ordering / dedupe

Runtime dispatch 前检查：

```txt
if event.seq <= run.lastSeq: drop as duplicate/old
if event.seq == run.lastSeq + 1: apply
if event.seq > run.lastSeq + 1: buffer or mark gap
```

MVP 可以先只实现去重和 warning。后续再实现 gap buffer。

## Visual smoother

Visual smoother 解决的是 token burst 造成的视觉不流畅，不改变真实事件顺序，不影响 replay。

输入：完整 text delta。

输出：逐步推进的 visibleText。

```ts
export type AgentUXSmootherOptions = {
  mode: "none" | "char" | "word" | "sentence" | "cjk";
  tickMs: number;
  minChunkChars?: number;
  maxChunkChars?: number;
  maxDelayMs?: number;
};

export type AgentUXSmoother = {
  enqueue(textId: string, delta: string): void;
  flush(textId?: string): void;
  tick(now: number): AgentUXSmoothPatch[];
};
```

Runtime 可以把 smoother patch 转成内部状态更新，不需要创建新的 AgentUXEvent。

## Network buffer 和 Visual buffer 必须分离

Network buffer：

- 负责事件顺序、去重、恢复。
- 尽快保存真实数据。
- 不延迟业务事件处理。

Visual buffer：

- 负责显示节奏。
- 只影响 `visibleText`。
- 不影响 `text`、工具状态、错误状态。

不要把 smoother 放在 SSE 层。

## Code block segmentation

MVP 可以先让 markdown 原样流式显示。

第二阶段建议增加 incremental markdown segmenter：

```txt
text.delta
→ markdown segmenter
→ plain text segment / code block segment
```

策略：

- 未闭合代码块用 plain monospace 显示。
- 代码块结束后再做语法高亮。
- 不要每个 token 都重跑完整 markdown parser。

如果实现 code segmentation，应该放在 render-core 或 runtime derived state，不放在 protocol 层。

## Derived UI state

Renderer 最好消费 derived state，而不是原始 state。

```ts
export type AgentUXViewModel = {
  runStatus: AgentUXRunState["status"];
  assessment?: AgentUXAssessment;
  timeline: AgentUXTimelineItem[];
  activeTools: AgentUXToolCallState[];
  visibleMessages: AgentUXMessageState[];
  errors: AgentUXErrorState[];
};
```

Timeline item 示例：

```ts
export type AgentUXTimelineItem =
  | { kind: "reasoning"; reasoning: AgentUXReasoningState }
  | { kind: "tool"; tool: AgentUXToolCallState }
  | { kind: "message"; message: AgentUXMessageState }
  | { kind: "artifact"; artifact: AgentUXArtifactState }
  | { kind: "error"; error: AgentUXErrorState };
```

## Runtime 测试要求

必须覆盖：

1. 同一 fixture replay 两次，得到相同 final state。
2. 重复 seq 被丢弃。
3. `text.delta` 正确追加到 message text。
4. smoother 开启时，`text` 立即完整，`visibleText` 分 tick 推进。
5. `tool.call.args.delta` 正确拼接。
6. `tool.call.result` 正确更新 tool state。
7. `reasoning.finished` 后根据 policy 折叠。
8. `run.error` 把 run status 改为 error。
9. `run.finished` 后后续 delta 不应破坏 final state，至少要 warning。
10. `state.snapshot` 与 `state.patch` 更新结构化 state。

## 不要做的事

不要让 runtime import React。

不要在 reducer 中执行工具。

不要在 reducer 中直接解析真实 provider chunk。

不要为了 smoother 延迟保存真实 text。

不要把错误吞掉。parser、validator、reducer error 都要进入 error channel。
