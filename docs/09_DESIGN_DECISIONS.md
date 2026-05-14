# 09. Design Decisions

本文件记录关键设计选择。AI coding agent 修改架构前，应先读本文件，避免反复走回头路。

## Decision 1: SDK 不是 UI 组件库

结论：核心 SDK 是 protocol + runtime + adapter + render-core。UI wrapper 只是薄层。

原因：如果从组件库开始，会快速绑定 React/Vue/Svelte/CSS 框架，无法服务不同产品线。

影响：核心包不允许依赖前端框架。

## Decision 2: 标准事件表达 UX 状态，不表达 provider 原始事件

结论：标准事件叫 `text.delta`、`tool.call.started`、`reasoning.status`，不叫 provider event name。

原因：LLM provider 事件格式变化很快，直接暴露会污染 UI。

影响：必须有 adapter 层。

## Decision 3: SSE 是默认 transport，但协议不绑定 SSE

结论：MVP 实现 SSE，因为它简单、适合单向流式输出、易部署。协议仍保持 transport-agnostic。

原因：未来可能需要 WebSocket、HTTP NDJSON、native stream、file replay。

影响：`@agent-ux/protocol` 不能依赖 SSE。

## Decision 4: Network buffer 和 Visual buffer 分离

结论：真实事件尽快处理，视觉文本可以平滑延迟。

原因：如果为了视觉平滑而延迟真实事件，会破坏工具状态、错误状态、replay 和调试。

影响：runtime state 需要区分 `text` 和 `visibleText`。

## Decision 5: 不展示 raw chain-of-thought

结论：只展示 reasoning status 或 reasoning summary。

原因：不同模型对 reasoning 暴露策略不同；raw CoT 不是稳定、通用、安全的 UI 输出。

影响：adapter 必须过滤或隐藏 raw reasoning。

## Decision 6: 每个事件必须有 seq

结论：同一个 run 内每个事件都有单调递增 `seq`。

原因：resume、dedupe、replay、debug 都依赖 seq。

影响：adapter 和 fake generator 都必须生成 seq。

## Decision 7: Reducer 必须 deterministic

结论：相同 event log 产出相同 final state。

原因：这是测试、replay、debug 的基础。

影响：reducer 不直接访问真实时间，不发网络请求，不执行工具。

## Decision 8: Adapter 先 mock，后真实 provider

结论：MVP adapter 使用 mock/recorded chunks，不调用真实 API。

原因：真实 provider API 会引入网络不稳定、密钥管理和 CI 不确定性。

影响：真实 provider integration 放到后续 example 或 optional adapter。

## Decision 9: Artifact 独立于 message text

结论：artifact 用独立事件和独立 timeline item，不塞进普通 markdown。

原因：artifact 可能是文件、表格、图表、UI intent、代码产物。它们需要生命周期和元数据。

影响：runtime state 需要 artifacts map。

## Decision 10: Provider capability 由 adapter 暴露，不由 UI 猜

结论：UI 不根据 provider 名称判断是否支持 reasoning/tool streaming/vision。

原因：同一个 provider 不同模型能力不同，同一模型也可能因配置不同变化。

影响：adapter 暴露 capabilities。

## 修改决策的流程

如果要推翻以上决策，必须先回答：

1. 是否会破坏 framework-agnostic？
2. 是否会破坏 provider-agnostic？
3. 是否会破坏 replay/dedupe/resume？
4. 是否会让 UI 直接依赖 provider stream？
5. 是否会让测试更难？

如果答案里有任何一个“是”，优先不要改。
