# 07. Implementation Plan for AI Coding

本文件用于把项目拆成适合 AI coding agent 执行的小任务。每个任务都应该能在有限上下文内完成，并且有明确测试。

## 总体顺序

不要从 UI 组件开始。按下面顺序：

```txt
M0 repo scaffold
M1 protocol
M2 SSE transport
M3 client runtime
M4 render core
M5 adapters
M6 examples
M7 polish and docs
```

## 当前后续顺序

M0-M7 的 SDK kernel 已完成。clear context 后不要从 M0-M7 重新开始。当前下一步是先做 dogfood，再做生态桥接，再回到发布硬化：

```txt
D1 examples/agent-run-inspector
D1.5 @agent-ux/diagnostics bundle
D2 examples/ag-ui-bridge or @agent-ux/bridge-ag-ui spike
D3 research workflow console dogfood app
M28 release hardening
```

### D1. Agent Run Inspector

读取：`handover.md` + `docs/03_CLIENT_RUNTIME.md` + `docs/05_RENDERING_UX_POLICY.md`

任务：

- 创建 `examples/agent-run-inspector`，作为 SDK 自测工具而不是营销 demo。
- 支持 fixture JSONL replay 和粘贴 event stream。
- 可选支持输入 live SSE URL。
- 展示 canonical event table、runtime state summary、render-core timeline、scoped step tree。
- 展示 `awaiting_input`、`assessment`、`heartbeat.context`、state snapshot/patch preview。
- 展示 reasoning privacy audit，证明 `reasoning.private` 的 value 和 private-only `reasoningId` 不从普通 view model 泄露。
- 展示 React wrapper `{ historical, active }` message split。

验收：

- 能加载 `fixtures/events/reasoning-policy.events.jsonl` 和 `fixtures/events/pause-assessment.events.jsonl`。
- 能消费 `scripts/anthropic-pause-assessment-e2e.mjs` 的输出或其保存的 JSONL。
- 不为 AG-UI `ACTIVITY_*` 或 generic activity 先扩协议；把缺口记录成 Inspector findings。
- 核心包不新增 React/Vite/browser 依赖。

Codex 指令：

```txt
Read AGENTS.md, handover.md, docs/03_CLIENT_RUNTIME.md, and docs/05_RENDERING_UX_POLICY.md. Build examples/agent-run-inspector as a dogfood app over the existing protocol/runtime/render-core/React wrapper APIs. It should replay JSONL fixtures, show raw canonical events, timeline, scoped step grouping, awaiting_input, assessment, heartbeat.context, state patches, and a reasoning privacy audit. Do not add protocol events or AG-UI bridge code in this goal.
```

### D1.5. Diagnostics Bundle

读取：D1 Inspector findings + `docs/03_CLIENT_RUNTIME.md` + `docs/05_RENDERING_UX_POLICY.md`

任务：

- Promote inspector replay inspection into `@agent-ux/diagnostics`.
- Keep diagnostics framework-neutral.
- Produce typed findings.
- Migrate examples to reuse diagnostics instead of duplicating inspection logic.

验收：

- `inspectAgentUXEvents` returns state, viewModel, debugViewModel, event rows, run summary, scoped timeline, state preview, privacy audit, message split, and typed findings.
- No React/Vue/Svelte/provider dependency enters `@agent-ux/diagnostics`.
- Examples reuse diagnostics.

### D2. AG-UI Bridge Spike

读取：`docs/12_ORCHESTRATION_EVENT_AUDIT.md` + Inspector findings。

任务：

- Map AG-UI text/tool/state/reasoning/encrypted/custom surfaces into AgentUX canonical events.
- Map AgentUX canonical events back into enough AG-UI events for assistant-ui/CopilotKit compatibility.
- Decide from Inspector evidence whether AG-UI `ACTIVITY_*` maps to `step.* + state.patch + artifact.*` or needs a future AgentUX surface.

验收：

- Bridge tests cover text, tool calls, state snapshot/delta, reasoning private/encrypted, and activity mapping.
- No raw/provider reasoning is mapped into safe summary.
- No core package depends on AG-UI packages unless a dedicated bridge package is created.

### D3. Research Workflow Console

读取：Inspector findings + current example APIs.

任务：

- Build a research/workflow console that naturally stresses long-running tool progress, artifacts, nested verification steps, pauses, and assessment.
- Prefer this over support triage because support triage can devolve into plain chat and may not exercise scoped steps.

验收：

- Exercises `step.scope.parentStepId`, `tool.call.progress`, `artifact.*`, `run.awaiting_input`, and assessment checks in a realistic flow.
- Records any render-core/runtime gaps before M28 release hardening.

## M0. Repo scaffold

读取：`docs/08_PACKAGE_STRUCTURE.md`

任务：

- 创建 monorepo 或多包结构。
- 创建基础测试框架。
- 创建 fixtures 目录。
- 创建核心包占位。
- 不实现业务逻辑。

验收：

- tests 可以运行。
- typecheck 可以运行。
- 每个包有入口文件。
- 没有 React/Vue/Next/Vercel 依赖进入核心包。

适合给 Codex 的指令：

```txt
Read Agent.md and docs/08_PACKAGE_STRUCTURE.md only. Scaffold the repository for a framework-agnostic Agent UX SDK. Create package folders, test setup, fixture folders, and empty public entrypoints. Do not implement protocol logic yet. Add a smoke test that imports every package entrypoint.
```

## M1. Protocol package

读取：`docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md`

任务：

- 定义 AgentUXEvent 类型。
- 定义 schema 或 validator。
- 实现 event builders。
- 创建 basic fixtures。
- 测试 validate / serialize / parse。

验收：

- 所有 MVP events 有类型和 builder。
- invalid event 会失败。
- fixture replay 前的 validation 通过。

Codex 指令：

```txt
Read Agent.md, docs/01_PROTOCOL_EVENTS.md, and docs/06_TESTING_FIXTURES.md. Implement the protocol package only: event types, event builders, validation, JSON parse/stringify helpers, and basic event fixtures. Add tests for all MVP event types and invalid events. Do not implement SSE or runtime.
```

## M2. SSE transport

读取：`docs/02_SSE_TRANSPORT.md` + `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md`

任务：

- `encodeSSEEvent`。
- `encodeSSEHeartbeat`。
- SSE parser。
- Client helper 状态机。
- reconnect metadata。
- stall 检测。

验收：

- 可以解析 SSE fixture。
- heartbeat 不进入 reducer。
- fake timer 可以触发 stall。
- 重复 seq 被 transport 或 runtime 去重。

Codex 指令：

```txt
Read Agent.md, docs/02_SSE_TRANSPORT.md, docs/01_PROTOCOL_EVENTS.md, and docs/06_TESTING_FIXTURES.md. Implement the SSE transport package only. Include SSE encoding, heartbeat encoding, parsing, a framework-neutral client state machine, reconnect metadata, and fake-timer tests for transport stall and model stall. Do not implement UI rendering.
```

## M3. Client runtime

读取：`docs/03_CLIENT_RUNTIME.md` + `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md`

任务：

- create runtime。
- reducer。
- state shape。
- subscribe / dispatch / replay。
- dedupe。
- visual smoother。

验收：

- basic text fixture replay 成正确 state。
- tool fixture replay 成正确 tool state。
- smoother 只影响 visibleText。
- replay deterministic。

Codex 指令：

```txt
Read Agent.md, docs/03_CLIENT_RUNTIME.md, docs/01_PROTOCOL_EVENTS.md, and docs/06_TESTING_FIXTURES.md. Implement the client runtime package only: deterministic reducer, state shape, dispatch/replay/subscribe, seq dedupe, and visual smoother. Add fixture replay tests. Do not implement provider adapters or framework UI.
```

## M4. Render core

读取：`docs/05_RENDERING_UX_POLICY.md` + `docs/03_CLIENT_RUNTIME.md`

任务：

- render policy。
- state -> view model selector。
- reasoning collapse policy。
- tool card view model。
- error view model。
- basic code fence segmenter。

验收：

- view model 不依赖 transport。
- view model 不依赖 provider adapter。
- policy 改变会改变 derived view。
- code fence 未闭合时稳定。

Codex 指令：

```txt
Read Agent.md, docs/05_RENDERING_UX_POLICY.md, and docs/03_CLIENT_RUNTIME.md. Implement render-core only: default render policy, selectors from runtime state to view model, reasoning/tool/error view models, and a lightweight code fence segmenter. Add tests. Do not create React components yet.
```

## M5. Provider adapters

读取：`docs/04_MODEL_ADAPTERS.md` + `docs/01_PROTOCOL_EVENTS.md` + `docs/06_TESTING_FIXTURES.md`

任务：

- Adapter interface。
- Mock adapter。
- OpenAI adapter scaffold。
- Anthropic adapter scaffold。
- Gemini adapter scaffold。
- provider chunks fixture。
- provider-neutral orchestration audit notes。

MVP 不要求真实 API 调用。

验收：

- mock chunks 可以转成标准 AgentUXEvent。
- partial JSON tool args 可以聚合。
- raw reasoning 不输出 user visibility。
- local/vLLM/LM Studio `reasoning_content` 只在 explicit debug capture 下输出，并标记 provider raw。
- encrypted/signature/redacted reasoning 不进入普通 view model。
- provider error 规范化。

Codex 指令：

```txt
Read Agent.md, docs/04_MODEL_ADAPTERS.md, docs/01_PROTOCOL_EVENTS.md, and docs/06_TESTING_FIXTURES.md. Implement adapter interfaces and mock provider adapters using fixtures. Do not call real provider APIs. Focus on OpenAI, Anthropic, Gemini, and OpenAI-compatible normalization to AgentUXEvent, tool args aggregation, seq generation, and error normalization. Do not add a LangChain adapter.
```

## M6. Examples

读取：`Agent.md` + 已完成模块对应文档。

任务：

- fake agent server。
- SSE demo。
- minimal headless client。
- 可选 React wrapper 示例。

验收：

- fake agent 输出 event stream。
- client 能显示 view model。
- demo 只作为 example，不污染核心包依赖。

Codex 指令：

```txt
Read Agent.md and the package APIs. Build a minimal example app that uses a fake agent event generator, SSE transport, client runtime, and render-core view model. If adding React, keep it in examples only. Do not add React as a dependency of core packages.
```

## M7. Polish

任务：

- API 文档。
- edge case tests。
- event log replay CLI。
- debug inspector。
- typed examples。

验收：

- 新用户只读 Agent.md 能知道从哪里开始。
- 每个包有 README。
- 每个包有 public API 列表。

## 开发时常见错误

错误：一次性实现协议、SSE、runtime、UI。

修正：一次只做一个包，先测试再集成。

错误：UI 直接消费 SSE event。

修正：UI 只能消费 runtime state 或 render-core view model。

错误：为了快，把 provider chunk 当成协议 event。

修正：provider chunk 必须通过 adapter normalization。

错误：smoother 延迟真实 text 保存。

修正：真实 text 立即保存，visibleText 慢慢显示。

错误：把 raw reasoning 当作普通 summary 展示出来。

修正：拆分 request/capture/display/persistence；普通 UI 只展示 status、provider-public summary 或显式允许的 provider-sanctioned thinking。Provider raw thinking 只允许 debug opt-in，opaque continuation 永不渲染。

错误：看到 LangChain/LangGraph stream docs 后，把它当成下一个 provider adapter 目标。

修正：LangChain/LangGraph 只用于 orchestration event audit。先检查 canonical events 是否覆盖 message、tool、state、lifecycle、interrupt 等通用 UX 语义；不要新增 `langchain.*` 协议，也不要实现 `adapters-langchain`。

## 最小成功路径

最小成功不是有漂亮 UI，而是：

```txt
fixture events
→ validate
→ replay into runtime
→ derive view model
→ snapshot pass
```

完成这条链路后，再接 SSE。

接完 SSE 后，再接 provider adapter。

最后才做组件和视觉细节。
