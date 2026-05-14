# 01. Protocol Events

本文件只描述标准事件协议。实现 SSE、reducer、UI 或 provider adapter 时，不要修改协议，除非当前任务明确要求修改协议。

## 设计目标

协议要表达 Agent 的用户体验状态，而不是复制某个 LLM 供应商的原始事件。

协议必须满足：

- 可 JSON 序列化。
- 可通过 SSE、WebSocket、HTTP NDJSON、文件 replay 传输。
- 可被 reducer 确定性消费。
- 可被 UI 渲染成自然语言输出、思考状态、工具状态、错误、代码块、artifact。
- 可断线恢复和去重。

## 基础结构

所有事件共享基础字段：

```ts
export type AgentUXVisibility = "user" | "developer" | "debug" | "hidden";

export type AgentUXEventBase<TType extends string, TPayload> = {
  protocol: "agent-ux";
  version: "0.1";
  id: string;
  runId: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  seq: number;
  type: TType;
  ts: number;
  visibility?: AgentUXVisibility;
  payload: TPayload;
};
```

字段含义：

| 字段 | 要求 |
|---|---|
| `protocol` | 固定为 `agent-ux` |
| `version` | 当前为 `0.1`，破坏性变更才升级 |
| `id` | 全局或 run 内唯一 event id |
| `runId` | 一次 Agent 执行的 id |
| `threadId` | 可选，会话/线程 id |
| `messageId` | 可选，归属的 assistant/user message id |
| `parentId` | 可选，用于关联 step、tool、artifact、message |
| `seq` | run 内单调递增整数。用于排序、去重、resume |
| `type` | 事件类型 |
| `ts` | Unix ms 时间戳 |
| `visibility` | UI 和日志可见性策略 |
| `payload` | 类型相关内容 |

## 事件命名规则

事件类型使用 dot case：

```txt
resource.action.phase
```

示例：

```txt
run.started
text.delta
tool.call.args.delta
artifact.finished
```

不要使用 provider 名称作为事件类型，例如不要出现 `openai.response.output_text.delta`。

## MVP 事件清单

```ts
export type AgentUXEvent =
  | RunStartedEvent
  | RunFinishedEvent
  | RunErrorEvent
  | StepStartedEvent
  | StepFinishedEvent
  | TextStartedEvent
  | TextDeltaEvent
  | TextFinishedEvent
  | ReasoningStatusEvent
  | ReasoningSummaryEvent
  | ReasoningFinishedEvent
  | ToolCallStartedEvent
  | ToolCallArgsDeltaEvent
  | ToolCallAwaitingApprovalEvent
  | ToolCallRunningEvent
  | ToolCallProgressEvent
  | ToolCallResultEvent
  | ToolCallErrorEvent
  | ToolCallFinishedEvent
  | StateSnapshotEvent
  | StatePatchEvent
  | ArtifactCreatedEvent
  | ArtifactDeltaEvent
  | ArtifactFinishedEvent
  | HeartbeatEvent;
```

## Run events

```ts
export type RunStartedEvent = AgentUXEventBase<"run.started", {
  input?: unknown;
  title?: string;
  metadata?: Record<string, unknown>;
}>;

export type RunFinishedEvent = AgentUXEventBase<"run.finished", {
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    totalTokens?: number;
  };
  metadata?: Record<string, unknown>;
}>;

export type RunErrorEvent = AgentUXEventBase<"run.error", {
  code: string;
  category: "model" | "tool" | "network" | "auth" | "quota" | "policy" | "parser" | "unknown";
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
}>;
```

## Step events

Step 表示一次 Agent 内部阶段，例如 planning、retrieval、tooling、writing、verification。

```ts
export type StepStartedEvent = AgentUXEventBase<"step.started", {
  stepId: string;
  label: string;
  kind?: "planning" | "retrieval" | "tooling" | "writing" | "verification" | "custom";
}>;

export type StepFinishedEvent = AgentUXEventBase<"step.finished", {
  stepId: string;
  status: "success" | "error" | "cancelled";
  summary?: string;
}>;
```

## Text events

Text events 是最终面向用户的自然语言输出，不包含隐藏思维链。

```ts
export type TextStartedEvent = AgentUXEventBase<"text.started", {
  textId: string;
  role: "assistant";
  format?: "markdown" | "plain";
}>;

export type TextDeltaEvent = AgentUXEventBase<"text.delta", {
  textId: string;
  delta: string;
}>;

export type TextFinishedEvent = AgentUXEventBase<"text.finished", {
  textId: string;
  finalText?: string;
}>;
```

## Reasoning events

不要暴露原始 chain-of-thought。只传达可展示的状态或摘要。

```ts
export type ReasoningStatusEvent = AgentUXEventBase<"reasoning.status", {
  reasoningId: string;
  status: "thinking" | "planning" | "checking" | "using_tools" | "summarizing" | "done";
  label?: string;
}>;

export type ReasoningSummaryEvent = AgentUXEventBase<"reasoning.summary", {
  reasoningId: string;
  summary: string;
  format?: "plain" | "markdown";
}>;

export type ReasoningFinishedEvent = AgentUXEventBase<"reasoning.finished", {
  reasoningId: string;
  collapsedByDefault?: boolean;
}>;
```

## Tool call events

Tool call 必须有稳定的 `toolCallId`。参数可能是流式 partial JSON，所以使用 delta 事件。

```ts
export type ToolCallStartedEvent = AgentUXEventBase<"tool.call.started", {
  toolCallId: string;
  name: string;
  title?: string;
  description?: string;
  safety?: "safe" | "needs_approval" | "sensitive";
}>;

export type ToolCallArgsDeltaEvent = AgentUXEventBase<"tool.call.args.delta", {
  toolCallId: string;
  delta: string;
  format: "json-fragment" | "text";
}>;

export type ToolCallAwaitingApprovalEvent = AgentUXEventBase<"tool.call.awaiting_approval", {
  toolCallId: string;
  prompt: string;
  argsPreview?: unknown;
}>;

export type ToolCallRunningEvent = AgentUXEventBase<"tool.call.running", {
  toolCallId: string;
  args?: unknown;
}>;

export type ToolCallProgressEvent = AgentUXEventBase<"tool.call.progress", {
  toolCallId: string;
  label: string;
  current?: number;
  total?: number;
}>;

export type ToolCallResultEvent = AgentUXEventBase<"tool.call.result", {
  toolCallId: string;
  result: unknown;
  resultPreview?: string;
}>;

export type ToolCallErrorEvent = AgentUXEventBase<"tool.call.error", {
  toolCallId: string;
  code: string;
  retryable: boolean;
  userMessage: string;
  developerMessage?: string;
  raw?: unknown;
}>;

export type ToolCallFinishedEvent = AgentUXEventBase<"tool.call.finished", {
  toolCallId: string;
  status: "success" | "error" | "cancelled";
}>;
```

## State events

State events 用于同步结构化状态，例如 Agent 当前计划、表单状态、任务清单、图表数据。

```ts
export type StateSnapshotEvent = AgentUXEventBase<"state.snapshot", {
  state: unknown;
}>;

export type StatePatchEvent = AgentUXEventBase<"state.patch", {
  patch: unknown;
  format: "json-patch" | "merge-patch" | "custom";
}>;
```

## Artifact events

Artifact 是比普通文本更长期、更结构化的产物，例如文件、表格、代码、图表、生成式 UI intent。

```ts
export type ArtifactCreatedEvent = AgentUXEventBase<"artifact.created", {
  artifactId: string;
  kind: "file" | "code" | "table" | "chart" | "ui" | "custom";
  title?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
}>;

export type ArtifactDeltaEvent = AgentUXEventBase<"artifact.delta", {
  artifactId: string;
  delta: unknown;
  format?: "text" | "json" | "binary-ref" | "custom";
}>;

export type ArtifactFinishedEvent = AgentUXEventBase<"artifact.finished", {
  artifactId: string;
  status: "success" | "error" | "cancelled";
  uri?: string;
}>;
```

## Heartbeat event

Heartbeat 可以作为正常 JSON event，也可以在 SSE 中作为 comment line。客户端需要同时支持。

```ts
export type HeartbeatEvent = AgentUXEventBase<"heartbeat", {
  serverTime: number;
}>;
```

## 示例事件序列

```jsonl
{"protocol":"agent-ux","version":"0.1","id":"evt_1","runId":"run_1","seq":1,"type":"run.started","ts":1760000000000,"payload":{"title":"Demo"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_2","runId":"run_1","seq":2,"type":"reasoning.status","ts":1760000000100,"payload":{"reasoningId":"rsn_1","status":"thinking","label":"正在分析问题"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_3","runId":"run_1","seq":3,"type":"tool.call.started","ts":1760000000200,"payload":{"toolCallId":"tool_1","name":"search","title":"搜索资料"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_4","runId":"run_1","seq":4,"type":"tool.call.args.delta","ts":1760000000300,"payload":{"toolCallId":"tool_1","delta":"{\"query\":\"agent ux protocol\"}","format":"json-fragment"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_5","runId":"run_1","seq":5,"type":"tool.call.running","ts":1760000000400,"payload":{"toolCallId":"tool_1","args":{"query":"agent ux protocol"}}}
{"protocol":"agent-ux","version":"0.1","id":"evt_6","runId":"run_1","seq":6,"type":"tool.call.result","ts":1760000000500,"payload":{"toolCallId":"tool_1","resultPreview":"找到 3 条结果","result":[{"title":"Example"}]}}
{"protocol":"agent-ux","version":"0.1","id":"evt_7","runId":"run_1","seq":7,"type":"tool.call.finished","ts":1760000000600,"payload":{"toolCallId":"tool_1","status":"success"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_8","runId":"run_1","seq":8,"type":"text.started","ts":1760000000700,"payload":{"textId":"txt_1","role":"assistant","format":"markdown"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_9","runId":"run_1","seq":9,"type":"text.delta","ts":1760000000800,"payload":{"textId":"txt_1","delta":"可以这样设计："}}
{"protocol":"agent-ux","version":"0.1","id":"evt_10","runId":"run_1","seq":10,"type":"text.finished","ts":1760000000900,"payload":{"textId":"txt_1"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_11","runId":"run_1","seq":11,"type":"run.finished","ts":1760000001000,"payload":{}}
```

## Validator 要求

validator 至少检查：

- `protocol === "agent-ux"`
- `version` 是支持版本
- `runId` 非空
- `seq` 是非负整数
- `type` 在已知事件列表中
- `ts` 是数字
- `payload` 符合事件类型

validator 不负责检查 run 内 seq 单调，这由 runtime/orderer 检查。

validator 对未知事件类型严格拒绝；对已知事件上的额外字段保持宽松，以支持 `0.1` 阶段新增可选字段和旧客户端前向兼容。

## 版本兼容

`0.1` 阶段允许新增事件类型和 payload 可选字段。

不允许删除基础字段。

不允许改变现有字段语义。

如果 payload 发生破坏性变化，创建新事件类型，而不是悄悄改旧类型。

## 测试要求

实现本模块时，必须覆盖：

- 所有 MVP 事件可以 validate 通过。
- 缺少基础字段时 validate 失败。
- 未知事件类型 validate 失败，除非显式开启 passthrough mode。
- JSON stringify / parse 后事件不丢字段。
- fixture replay 中的事件全部通过 validate。
