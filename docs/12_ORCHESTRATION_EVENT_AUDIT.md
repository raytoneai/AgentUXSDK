# 12. Orchestration Event Audit

本文件用于对照 LangChain/LangGraph、agent harness、multi-step agent runtime 等上层编排系统的事件流，审计 Agent UX canonical events 是否覆盖主流 UI/UX 需求。

## 核心结论

LangChain/LangGraph 不是本项目的 provider，也不是 adapter 目标。

本 SDK 优先服务主流 LLM provider 形状：

```txt
OpenAI / OpenAI-compatible
Anthropic
Gemini
```

LangChain/LangGraph 可以作为参考，因为它们把 agent 运行时 UI 关注点拆成 message、tool、state、lifecycle、custom、interrupt 等维度。但这些维度应该映射回 Agent UX 的 provider-neutral canonical events，而不是新增 `langchain.*` 协议族。

## 对照维度

| Orchestration concept | Agent UX canonical surface |
|---|---|
| run lifecycle | `run.started` / `run.finished` / `run.error` |
| graph node or agent step | `step.started` / `step.finished` |
| streamed assistant text | `text.started` / `text.delta` / `text.finished` |
| reasoning status or public summary | `reasoning.status` / `reasoning.summary` / `reasoning.finished` |
| streamed reasoning / thinking parts | `reasoning.delta` with kind `summary` / `thinking` / `debug_raw` |
| encrypted/signature/redacted continuation | `reasoning.private`, never rendered |
| tool call request | `tool.call.started` / `tool.call.args.delta` / `tool.call.awaiting_approval` |
| tool execution | `tool.call.running` / `tool.call.progress` / `tool.call.result` / `tool.call.error` / `tool.call.finished` |
| full state projection | `state.snapshot` |
| incremental state update | `state.patch` |
| generated UI or non-text output | `artifact.created` / `artifact.delta` / `artifact.finished` |
| user approval or UI action | `AgentUXClientEvent`, e.g. `tool.call.approval.submitted` |
| capability attachment | `capability.suggested` / `capability.attached` / `capability.detached` plus `capability.attach.requested` |

## 审计规则

先问 canonical protocol 是否缺表达能力，再考虑实现 adapter。

不要因为某个 framework 有独立 channel，就把 channel 名字复制到 Agent UX 协议里。例如不要新增：

```txt
langchain.messages
langgraph.tools
framework.lifecycle
```

如果需要保留来源信息，把它放进 `payload.metadata.provider`、`payload.metadata.source` 或未来通用 scope 字段，而不是改变事件类型。

## 可能的通用缺口

这些是未来可评估的通用能力，不是 LangChain 专属功能：

- 更明确的 node / scope / subgraph metadata，用于并行 agent step 和嵌套运行。**Addressed in `handover.md` Pause + Assessment plan via `step.started.scope = { kind, index, parentStepId }` + `render-core.groupTimelineByScope()`.**
- 更通用的人类介入 interrupt / resume 语义，覆盖 tool approval 之外的暂停点。**Addressed in `handover.md` Pause + Assessment plan via `run.awaiting_input { reason, assessment?, resume? }` + reducer implicit resume rule.**
- state update 到用户可读 progress 的推荐映射策略。
- custom framework payload 到 `artifact.*`、`state.*` 或 product-defined renderer 的边界。

## AG-UI 对照后的执行顺序

AG-UI 已经覆盖 text/tool/state/activity/reasoning/encrypted/custom 等互通面，并且被 assistant-ui、CopilotKit、Microsoft Agent Framework 等前端/agent 框架采用。Agent UX SDK 不抢 AG-UI 的生态入口；差异化应保持在更严谨的 canonical UX event、deterministic replay、provider-neutral normalization、隐私边界和 headless render policy。

因此 AG-UI bridge 不应作为下一步第一件事。先做 `examples/agent-run-inspector`，用现有 canonical fixtures 和真实 dogfood stream 验证 AgentUX 自己的 runtime/render-core surface：

- `reasoning-policy.events.jsonl`
- `pause-assessment.events.jsonl`
- Anthropic pause/assessment e2e 输出
- 后续 live SSE streams

Inspector 跑出 evidence 之后，再做 AG-UI bridge。特别是 AG-UI `ACTIVITY_SNAPSHOT` / `ACTIVITY_DELTA` 应该映射为 `step.* + state.patch + artifact.*`，还是需要未来 AgentUX activity surface，必须由 Inspector findings 和真实 UI 消费压力决定，不能先按 AG-UI 形状扩协议。

## 不要做

不要实现 `@agent-ux/adapters-langchain`。

不要在核心包里引入 LangChain/LangGraph dependency。

不要把 LangChain 当成 OpenAI、Anthropic、Gemini 同级 provider。

不要为了匹配 LangChain channel 而新增 provider/framework-specific event type。

不要设计 LangChain/LangGraph framework adapter。Agent UX SDK 的集成方向是 LLM provider 与 provider-neutral UI/UX 字段；LangChain/LangGraph 仅作为事件语义审计参考。
