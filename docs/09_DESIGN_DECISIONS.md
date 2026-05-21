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

## Decision 5: Reasoning 是一等语义，但 raw CoT 不是默认用户内容

结论：协议可以表达 reasoning 状态、公开摘要、provider-sanctioned thinking、opaque continuation 和 debug raw thinking；普通 UX 默认只展示 status 或 safe summary。

原因：OpenAI / Anthropic / Gemini / AG-UI / Vercel AI SDK / vLLM / LM Studio 对 reasoning 的返回形态不同。把所有内容都叫 summary 会泄漏 raw CoT；完全丢弃 reasoning 又会削弱调试、本地模型和多轮 continuation 能力。

影响：必须拆分 request、capture、display、persistence 四层策略。adapter 可以处理 raw-ish provider 字段，但必须标记为 debug/providerRaw，并且默认不进入普通 view model、transcript、持久化日志或后续模型 history。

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

## Decision 11: 上行 client 事件独立于下行 AgentUXEvent

结论：用户输入、审批和 artifact action 使用独立 `AgentUXClientEvent` 类型，不并入下行 `AgentUXEvent` union。

原因：下行事件是可 replay 的 Agent -> UI 时间线，依赖 run 内 `seq` 单调、reducer deterministic 和 resume/dedupe 语义。用户点击或输入不属于 Agent 的 `seq` 时间线，混入会让 replay 时是否重放用户操作变得不明确。

影响：P0 上行默认走单事件 HTTP POST。SSE 继续只承载下行事件。协议 validator 必须分别校验两个 plane，不能让 `input.submit` 被下行 validator 接受，也不能让 `text.delta` 被 client-event validator 接受。

## Decision 12: correlationId 通过 payload metadata 反向贯穿

结论：`correlationId` 是上行 `AgentUXClientEvent` 的 base 字段；它传播到后续下行事件时放在 `payload.metadata.correlationId`，不放到下行 base event。

原因：下行 base event 字段承担身份、排序、resume 和 replay 语义。把 correlation 放进 payload metadata 可以表达因果链，同时不改变下行事件身份和排序模型。

影响：所有下行 payload 类型都默认允许可选 `metadata`，即使某些事件当前不会使用 correlation。validator 对 `metadata.correlationId` 做轻量类型检查，render/runtime 不应依赖它决定事件排序。

## Decision 13: UI artifact P0 只支持 markdown / card / form

结论：P0 的 `artifact.kind = "ui"` 只标准化 `markdown`、`card` 和 `form` 三种 JSON schema，不实现完整 A2UI 组件树。

原因：完整声明式组件树会把 MVP 拉向组件协议设计，增加 renderer 绑定和安全校验成本。P0 要先证明 action/form 交互闭环。

影响：复杂 UI 仍使用 `artifact.kind = "custom"` 或产品自定义 renderer。标准 form 的 `payloadSchema` / `valueSchema` 只是客户端提示，服务端仍必须权威校验提交 payload。

## Decision 14: LangChain/LangGraph 是参照，不是 provider adapter

结论：不把 LangChain/LangGraph 当成 provider，也不把 `adapters-langchain` 作为自然的下一步。它们只作为 agent orchestration / UI event flow 的对照样本。

原因：本 SDK 的 adapter 层服务主流 LLM provider 形状，例如 OpenAI、Anthropic、Gemini 和 OpenAI-compatible provider。LangChain/LangGraph 是更上层的 framework/runtime；直接把它当 provider 会把 SDK 路线拉向某个 agent framework，并造成不必要依赖。

影响：看到 LangChain 的 `messages/tools/lifecycle/values/updates/custom` stream channel 时，应先做 canonical protocol 审计。若发现缺口，补通用 `AgentUXEvent` 语义或字段；不要新增 `langchain.*` 事件族。即使仓库存在历史 `adapters-langchain` 占位包，也不要把它当成下一阶段目标；本 SDK 不做 LangChain/LangGraph runtime adapter。

## Decision 15: 默认 UI 是可选 starter，不是核心协议

结论：SDK 可以提供一套还不错的默认 Agent chat UI，但它必须作为 example / optional wrapper / renderer starter 存在，不能把核心 SDK 重新拉回组件库路线。

原因：本项目的主要价值仍然是 provider-neutral event protocol、transport、deterministic runtime 和 render-core view model。但用户需要一个足够好的默认 UI 来测试 UX，也可能直接复制后改字号、图标和文案。如果默认 UI 太像调试台，会削弱 SDK 的真实使用价值；如果默认 UI 反向污染 protocol，则会破坏 framework-agnostic。

影响：

- 左侧 primary surface 应设计成 ChatGPT-like AI chat：header、scrollable messages、bounded composer。
- 右侧 observability 保留给 events/state/view model/transport，不和主聊天体验混在一起。
- reasoning/tool/artifact/error 的视觉形态从 view model 派生，不新增纯视觉 protocol 字段。
- composer autosize、button press、card expand、status pulse、thinking shimmer 等都属于 UI 层策略。
- 默认 UI 可以借鉴产品体系视觉 token，但核心包不依赖 Tailwind、Motion、React 或具体图标库。

## Decision 16: Chat surface 和 SDK observability 必须分离

结论：示例 workbench 的左侧是正常用户聊天 UI，右侧是 SDK debug 和功能预览台。错误、reasoning、tool、artifact 都可以出现在左侧聊天 timeline，但左侧只展示用户可读状态；raw provider/debug 数据只能进入右侧 observability。

原因：这个示例既要证明 SDK 可以支撑真实 Agent chat UX，也要让用户或 AI coding agent 快速查明 SDK 做了什么。如果把 debug form、raw provider error、长 JSON 或 absolute error overlay 放进左侧，会破坏聊天体验；如果完全隐藏 debug，又无法解释 canonical events、runtime state、render view model 和 transport 行为。

影响：

- 左侧错误必须是普通 chat/timeline item，不能覆盖 transcript 或 composer。
- 左侧错误默认用 `userMessage`，不展示 provider raw JSON、developerMessage、user id、headers 或完整错误对象。
- 右侧必须保留足够的可查信息：Run context、requested model、provider resolved model、runId、seq、event list、state、view model、transport 和 endpoint。
- OpenRouter 等 provider 把模型 alias 解析为带日期的具体模型时，右侧应标记为 resolved model；只有非 alias 解析才提示 mismatch。
- 这些都是 example / renderer starter 行为，不新增协议字段，不改变 reducer state shape。

## 修改决策的流程

如果要推翻以上决策，必须先回答：

1. 是否会破坏 framework-agnostic？
2. 是否会破坏 provider-agnostic？
3. 是否会破坏 replay/dedupe/resume？
4. 是否会让 UI 直接依赖 provider stream？
5. 是否会让测试更难？

如果答案里有任何一个“是”，优先不要改。
