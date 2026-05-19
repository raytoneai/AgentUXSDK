# 06. Testing and Fixtures

本项目必须测试优先。Agent UX 的难点不是 happy path，而是 stream 边界、断线、乱序、重复、stall、partial JSON、未闭合 markdown。

## 测试原则

先用 fake event generator 和 fixture replay 验证协议，再接真实模型。

CI 不调用真实 LLM provider。

所有 adapter 都用 recorded chunks 或 mock chunks 测试。

所有时间相关测试都用 fake timers。

所有 reducer 测试必须 deterministic。

## 推荐测试分层

```txt
protocol tests
  validate schema and event shape

transport tests
  encode/decode SSE, heartbeat, reconnect, stall

runtime tests
  reducer, dedupe, replay, smoother

adapter tests
  provider chunks -> AgentUXEvent

render-core tests
  state -> view model

example smoke tests
  fake agent -> SSE -> client runtime -> view model
```

## Fixture 类型

建议维护这些 fixture：

```txt
fixtures/
  events/
    basic-text.events.jsonl
    tool-call.events.jsonl
    reasoning-summary.events.jsonl
    error-run.events.jsonl
    partial-json-tool-args.events.jsonl
    code-block-stream.events.jsonl
    duplicate-seq.events.jsonl
    missing-seq-gap.events.jsonl
    reasoning-policy.events.jsonl
    pause-assessment.events.jsonl
  client-events/
    tool-approval-submitted.json
  ui-artifacts/
    contact-form.json
  provider-chunks/
    openai-basic.chunks.jsonl
    anthropic-tool.chunks.jsonl
    gemini-function-call.chunks.jsonl
    orchestration-updates.chunks.jsonl
```

如果暂时不想创建真实 fixture 文件，可以先把样例写在测试内，但一旦超过 20 行，应移动到 fixture。

## Golden event fixture 示例

`basic-text.events.jsonl`：

```jsonl
{"protocol":"agent-ux","version":"0.1","id":"evt_1","runId":"run_basic","seq":1,"type":"run.started","ts":1760000000000,"payload":{"title":"Basic"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_2","runId":"run_basic","messageId":"msg_1","seq":2,"type":"text.started","ts":1760000000100,"payload":{"textId":"txt_1","role":"assistant","format":"markdown"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_3","runId":"run_basic","messageId":"msg_1","seq":3,"type":"text.delta","ts":1760000000200,"payload":{"textId":"txt_1","delta":"Hello"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_4","runId":"run_basic","messageId":"msg_1","seq":4,"type":"text.delta","ts":1760000000300,"payload":{"textId":"txt_1","delta":" world"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_5","runId":"run_basic","messageId":"msg_1","seq":5,"type":"text.finished","ts":1760000000400,"payload":{"textId":"txt_1"}}
{"protocol":"agent-ux","version":"0.1","id":"evt_6","runId":"run_basic","seq":6,"type":"run.finished","ts":1760000000500,"payload":{}}
```

期望 final state：

```json
{
  "runId": "run_basic",
  "status": "finished",
  "messageText": "Hello world",
  "lastSeq": 6
}
```

## SSE fixture 示例

```txt
id: 1
event: agentux
data: {"protocol":"agent-ux","version":"0.1","id":"evt_1","runId":"run_1","seq":1,"type":"run.started","ts":1760000000000,"payload":{}}

: heartbeat 1760000000100

id: 2
event: agentux
data: {"protocol":"agent-ux","version":"0.1","id":"evt_2","runId":"run_1","seq":2,"type":"run.finished","ts":1760000000200,"payload":{}}

```

## 必测场景

### Protocol

- valid event 通过。
- missing runId 失败。
- missing seq 失败。
- unknown type 失败。
- payload 类型错误失败。
- upstream client event validate、parse、stringify 通过。
- client event 缺少 `clientId`、`clientSeq`、`correlationId` 时失败。
- client event 的 `target` 必须是 `{ kind, id }`，不能是裸 string。
- UI artifact 只接受 P0 的 `markdown`、`card`、`form` schema。
- UI artifact action 必须有稳定 `actionId`。

### SSE

- 多 event 连续解析。
- heartbeat comment 更新 lastHeartbeatAt。
- invalid JSON 触发 parser error。
- 重复 seq 不重复 apply。
- reconnect 带 lastSeq。
- transport stall。
- model stall。

### Runtime

- replay deterministic。
- text delta append。
- smoother tick。
- tool args delta append。
- tool result update。
- reasoning auto collapse。
- `run.awaiting_input` sets a resumable paused status, and a later non-heartbeat event resumes to `running`。
- `step.finished.assessment` soft warnings do not invent paused or terminal run status。
- `heartbeat.context` stores token estimate and compaction telemetry。
- run error。
- run finished 后 late delta。

### Adapter

- text chunk normalization。
- partial tool args normalization。
- tool id stable。
- reasoning 不泄露 raw CoT：`summary` mode 不显示 `debug_raw` / legacy `raw`。
- provider-sanctioned thinking 可在 `thinking` mode 显示，但 provider raw 仍需 debug opt-in。
- opaque continuation fixture 不进入 view model。
- LM Studio/vLLM `reasoning_content` fixture 只有 capture/includeProviderRaw 开启时进入 canonical debug reasoning。
- provider error normalization。
- usage mapping。

### Render core

- reasoning view model。
- tool view model。
- approval view model。
- error view model。
- code fence incomplete。
- awaiting_input view model status and assessment。
- scoped step grouping by `step.scope.parentStepId`。
- wrapper `{ historical, active }` message split stability while active streaming text changes。

## Fake timers

不要在测试中真实等待 15 秒。

所有 stall、smoother、collapse delay 都必须用 fake timer。

测试示例：

```ts
clock.tick(heartbeatTimeoutMs + 1);
expect(client.connection.status).toBe("stalled");
```

## Deterministic replay

同一个 event fixture 必须满足：

```ts
const state1 = replay(events);
const state2 = replay(events);
expect(state1).toEqual(state2);
```

如果 state 包含 current time，要通过 injected `now()` 固定。

## Snapshot testing

可以对 view model 做 snapshot。

不要对完整 DOM 做过多 snapshot，因为 UI wrapper 不是核心价值。

## CI 约束

CI 必须运行：

```txt
unit tests
fixture replay tests
type checks
lint or static checks
```

CI 不应运行：

```txt
真实 provider API 调用
真实网络 SSE 服务长时间等待
依赖外部网站的测试
```

## 验收标准

一个模块完成不等于代码能跑，而是：

- 有 public API。
- 有单元测试。
- 有至少一个 fixture。
- happy path 和至少两个 edge case 通过。
- 没有引入不必要的 framework dependency。
