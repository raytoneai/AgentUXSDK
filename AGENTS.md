# Agent UX SDK 项目总说明

这是给 AI coding agent 阅读的入口文件。不要一次性读取全部文档。先读本文件，然后只读取当前任务需要的 1 到 2 个细分文档。

## 项目目标

构建一套不绑定具体前端框架、不绑定具体 LLM 供应商的 Agent UX SDK。它的核心不是组件库，而是统一的事件协议、流式传输运行时、模型适配层、前端 headless 状态机和渲染策略。

最终效果：任何 Agent 只要输出标准事件流，就可以快速获得稳定的 UI/UX，包括流式自然语言输出、思考状态、工具执行状态、错误信息、代码块、artifact、用户确认、断线恢复、stall 提示和视觉平滑。

## 非目标

不要把项目做成某个框架专属组件库。

不要把协议设计成某个供应商原始 event 的转发器。

不要默认展示模型的原始思维链。只展示可公开的 reasoning status 或 reasoning summary。

不要让 UI 直接消费 provider stream。UI 只能消费 SDK reducer 产出的稳定状态。

## 推荐实现默认值

协议必须是 JSON-first，可以被任意语言实现。

如果需要选择默认代码语言，优先 TypeScript，因为 SDK、schema、前端 runtime、示例和测试更容易组合。但所有文档里的 TypeScript 类型都代表协议形状，不代表协议只能用 TypeScript。

默认 transport 使用 SSE，但协议保持 transport-agnostic。后续可以接 WebSocket、HTTP NDJSON、webhook replay、native stream。

## 分层架构

```txt
Agent / LLM / Agent Harness
        ↓
Provider Adapter
        ↓
Canonical Agent UX Events
        ↓
Transport Runtime: SSE / WebSocket / HTTP NDJSON
        ↓
Client Runtime
  - parse
  - validate
  - order
  - dedupe
  - replay
  - smooth
        ↓
Headless State Store
        ↓
Renderer Adapter
  - React
  - Vue
  - Svelte
  - CLI
  - Native
```

## 文档读取规则

| 当前任务 | 只读这些文档 |
|---|---|
| 定义事件、schema、事件版本 | `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md` |
| 实现 SSE 服务端/客户端、心跳、断线恢复 | `docs/02_SSE_TRANSPORT.md` + `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md` |
| 实现 client runtime、reducer、状态机、visual smoother | `docs/03_CLIENT_RUNTIME.md` + `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md` |
| 实现 OpenAI/Anthropic/Gemini 等 provider adapter | `docs/04_MODEL_ADAPTERS.md` + `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md` |
| 对照 LangChain/LangGraph 等 agent framework 的事件流 | `docs/12_ORCHESTRATION_EVENT_AUDIT.md` + `docs/01_PROTOCOL_EVENTS.md` |
| 实现视觉策略、headless renderer、React/Vue wrapper | `docs/05_RENDERING_UX_POLICY.md` + `docs/03_CLIENT_RUNTIME.md` |
| 搭项目结构、包拆分、公共 API | `docs/08_PACKAGE_STRUCTURE.md` + `docs/07_IMPLEMENTATION_PLAN.md` |
| 写测试、fixture replay、CI 验收 | `docs/06_TESTING_FIXTURES.md` |
| 拆任务给 AI coding agent | `docs/07_IMPLEMENTATION_PLAN.md` |

## MVP 范围

第一阶段只实现这些事件：

```txt
run.started
run.finished
run.error
step.started
step.finished
text.started
text.delta
text.finished
reasoning.status
reasoning.summary
reasoning.finished
tool.call.started
tool.call.args.delta
tool.call.awaiting_approval
tool.call.running
tool.call.progress
tool.call.result
tool.call.error
tool.call.finished
state.snapshot
state.patch
artifact.created
artifact.delta
artifact.finished
heartbeat
```

第一阶段只做一个最小可用链路：

```txt
fake agent event generator
→ SSE server helper
→ SSE client
→ event validator
→ reducer
→ visual smoother
→ headless state
→ one minimal UI example
```

## 不可破坏的约束

每个事件必须有 `runId`、`seq`、`type`、`ts`。

同一个 run 内，`seq` 必须单调递增。

客户端必须能根据 `seq` 去重、排序、恢复。

事件必须可序列化为 JSON。

服务端必须能发送 heartbeat。

客户端必须区分三类 stall：transport stall、model stall、visual stall。

reducer 必须是确定性的。相同事件序列必须得到相同状态。

renderer 不能直接依赖 SSE，也不能直接依赖模型供应商事件。

adapter 不能把原始 provider 事件直接暴露给 UI。

## 基础事件字段

```ts
type AgentUXEventBase = {
  protocol: "agent-ux";
  version: "0.1";
  id: string;
  runId: string;
  threadId?: string;
  messageId?: string;
  parentId?: string;
  seq: number;
  type: string;
  ts: number;
  visibility?: "user" | "developer" | "debug" | "hidden";
  payload: Record<string, unknown>;
};
```

## 开发原则

先协议，后组件。

先 deterministic reducer，后视觉动效。

先 fake agent 和 fixture replay，后真实模型 adapter。

先 headless store，后 React/Vue/Svelte wrapper。

先测试 stream 边界情况，后优化 UI 外观。

## 每个 PR 的最低验收

新增或修改事件类型时，必须更新 schema、fixture、reducer 测试。

新增 transport 行为时，必须有 fake timer 测试或 mock stream 测试。

新增 adapter 时，必须用 recorded provider chunks 测试 normalization。

新增 renderer 行为时，必须证明它只依赖 headless state，不依赖 provider stream。

## 推荐开发顺序

1. `@agent-ux/protocol`：事件类型、schema、validator、fixtures。
2. `@agent-ux/transport-sse`：SSE encode/decode、server helper、client helper、heartbeat、resume。
3. `@agent-ux/runtime`：event reducer、state store、dedupe、replay、visual smoother。
4. `@agent-ux/render-core`：render policy、derived UI state、code block segmentation。
5. `@agent-ux/adapters-*`：主流 LLM provider adapter，优先 OpenAI / Anthropic / Gemini 及 OpenAI-compatible provider。
6. `examples/*`：最小 demo，不让示例污染核心包。

## 给 AI coding agent 的执行方式

一次只实现一个模块。不要跨多个包同时大改。

开始编码前，先写或更新测试 fixture。

不要删除协议字段来简化实现。

遇到不确定的 provider 原始事件格式时，不要硬编码猜测；先做 adapter interface 和 mock provider event，真实 provider adapter 放到后续任务。

不要把 LangChain/LangGraph 当成 provider 或 adapter 目标。它们可以作为 agent orchestration / UI event flow 的设计参照，用来审计 canonical events 是否覆盖 message、tool、state、lifecycle、interrupt 等通用 UX 场景；但本 SDK 的集成方向是 LLM provider 与 provider-neutral UI/UX 字段，不做 LangChain/LangGraph runtime 集成，不实现 `adapters-langchain`。

如果当前任务需要引入第三方依赖，先确认它是否会把核心包绑定到某个前端框架。核心包不允许依赖 React、Vue、Svelte、Next、Vercel runtime。
