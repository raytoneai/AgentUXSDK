# 02. SSE Transport

本文件描述默认 transport：Server-Sent Events。SSE 是默认传输方式，不是协议本身。协议事件必须保持可迁移到 WebSocket、HTTP NDJSON 或文件 replay。

## 目标

实现一个可靠的 SSE transport runtime：

- 服务端可以发送标准 AgentUXEvent。
- 客户端可以解析标准 AgentUXEvent。
- 支持 heartbeat。
- 支持断线重连和 resume。
- 支持 stream stall 检测。
- 支持 abort/cancel。
- 不绑定 Next、Vercel、React 或任意具体服务端框架。

## SSE event 格式

每个标准事件使用 named event：

```txt
id: 42
event: agentux
data: {"protocol":"agent-ux","version":"0.1","id":"evt_42","runId":"run_1","seq":42,"type":"text.delta","ts":1760000000000,"payload":{"textId":"txt_1","delta":"hello"}}

```

规则：

- SSE `id` 使用事件的 `seq` 或 `id`。默认建议用 `seq`，便于 resume。
- SSE `event` 固定为 `agentux`。
- SSE `data` 是一行 JSON。不要把一个 JSON 对象拆成多行 data。
- 每个 event 后必须有空行。

## Heartbeat 格式

首选 comment heartbeat：

```txt
: heartbeat 1760000000000

```

也允许 JSON heartbeat event：

```txt
id: 43
event: agentux
data: {"protocol":"agent-ux","version":"0.1","id":"evt_43","runId":"run_1","seq":43,"type":"heartbeat","ts":1760000000000,"payload":{"serverTime":1760000000000}}

```

comment heartbeat 不进入 reducer，只更新 connection health。

JSON heartbeat 可以进入 reducer，也可以由 runtime 拦截。

## 服务端 helper API

建议提供 framework-neutral writer。

```ts
export type AgentUXSSEWriter = {
  send(event: AgentUXEvent): Promise<void> | void;
  heartbeat(): Promise<void> | void;
  close(): Promise<void> | void;
};

export function encodeSSEEvent(event: AgentUXEvent): string;
export function encodeSSEHeartbeat(now?: number): string;
```

服务端 helper 不应该知道 React、Next、Vercel。针对具体框架的 adapter 放到 examples 或单独 package。

## 客户端 helper API

```ts
export type AgentUXSSEClientOptions = {
  url: string;
  runId?: string;
  lastSeq?: number;
  headers?: Record<string, string>;
  withCredentials?: boolean;
  heartbeatTimeoutMs?: number;
  modelStallTimeoutMs?: number;
  reconnect?: {
    enabled: boolean;
    minDelayMs: number;
    maxDelayMs: number;
    maxAttempts?: number;
  };
  onEvent(event: AgentUXEvent): void;
  onConnectionChange?(state: AgentUXConnectionState): void;
  onError?(error: AgentUXTransportError): void;
  onReconnect?(request: AgentUXSSERequest): void;
};

export type AgentUXConnectionState = {
  status: "idle" | "connecting" | "open" | "stalled" | "reconnecting" | "closed" | "error";
  lastEventAt?: number;
  lastHeartbeatAt?: number;
  lastBusinessEventAt?: number;
  lastSeq?: number;
  reconnectAttempt?: number;
  gap?: {
    expectedSeq: number;
    receivedSeq: number;
  };
};
```

## Resume 设计

客户端记录最近成功处理的 `seq`。

重连时发送：

```txt
Last-Event-ID: <lastSeq>
```

或者 query：

```txt
/events?runId=run_1&afterSeq=42
```

Browser-native `EventSource` cannot send custom headers, so browser GET clients should use query resume metadata. Non-browser fetch/stream clients can still send both `Last-Event-ID` and query metadata.

服务端如果有 event log，就从 `afterSeq + 1` 继续发送。

服务端如果没有 event log，则发送 `run.error` 或一个明确的 resume failure event。不要静默从中间继续。

## 去重与乱序

SSE 通常有序，但客户端仍必须防御：

- `seq <= lastAppliedSeq`：丢弃。
- `seq === lastAppliedSeq + 1`：立即处理。
- `seq > lastAppliedSeq + 1`：进入 pending buffer，并触发 gap 状态。

出现 gap 时，客户端用最后一个 contiguous `seq` 发起 resume。缺失事件补齐后，按 seq 顺序 drain pending buffer。

## Stall 分类

Transport 层只负责检测 transport stall 和 model stall，不负责视觉 smoothing。

### Transport stall

连接未关闭，但超过 `heartbeatTimeoutMs` 没收到任何 SSE 数据，包括 heartbeat。

UI 状态建议：连接不稳定、正在恢复。

默认阈值建议：15s 到 30s。测试中使用 fake timers，不写死真实等待。

### Model stall

连接正常，heartbeat 正常，但超过 `modelStallTimeoutMs` 没收到业务事件，例如 text/tool/reasoning delta。

UI 状态建议：模型仍在处理、工具仍在运行。

默认阈值建议：8s 到 20s，按产品可配置。

如果最新业务事件明确表示系统正在等待用户操作，例如 `tool.call.awaiting_approval` 或 `capability.suggested`，客户端应暂停 model stall 计时。后续收到 `tool.call.running`、text delta 或其他业务进展后再恢复计时。

### Visual stall

视觉层 token 输出不均匀，不属于 SSE transport。由 `docs/03_CLIENT_RUNTIME.md` 的 visual smoother 解决。

## Abort / Cancel

SSE 是单向 server-to-client，下行只传 `AgentUXEvent`。取消、审批、表单提交等 UI -> Agent 操作不能直接通过同一条 SSE 发回服务端。

P0 上行默认使用单事件 HTTP POST 承载 `AgentUXClientEvent`，例如：

```txt
POST /api/client-events
```

服务端必须按 `(clientId, clientSeq)` 做有界幂等去重，并把 `correlationId` 传播到后续下行事件的 `payload.metadata.correlationId`。

取消操作可以提供单独的 cancel endpoint 或 callback：

```ts
export type AgentUXAbortController = {
  abort(reason?: string): Promise<void>;
};
```

Client runtime 中 abort 后应立即进入 cancelling 状态，并等待服务端返回：

```txt
run.error category=network/tool/model retryable=true
```

或：

```txt
run.finished / step.finished status=cancelled
```

## Event log

为了 resume 和 replay，服务端建议保存 NDJSON：

```txt
run_123.events.ndjson
```

每行一个 AgentUXEvent JSON。comment heartbeat 不需要保存。

## Edge cases

必须处理：

- SSE data 不是合法 JSON。
- 收到未知 event name。
- 收到合法 JSON 但不是 AgentUXEvent。
- 连接打开后长时间没有任何 event。
- heartbeat 正常但业务事件长时间没有推进。
- 重连后收到重复 seq。
- run.finished 后又收到 text.delta。
- 网络关闭但没有 run.finished。

## 测试要求

必须有这些测试：

1. `encodeSSEEvent` 输出符合 SSE 格式。
2. `encodeSSEHeartbeat` 输出 comment heartbeat。
3. 客户端能解析多个连续 event。
4. 客户端能忽略 heartbeat comment，但更新时间。
5. 客户端能去重重复 seq。
6. fake timer 触发 transport stall。
7. fake timer 触发 model stall。
8. reconnect 时带上 lastSeq。
9. invalid JSON 触发 parser error，不让 runtime 崩溃。
10. run.finished 后关闭连接。
11. Browser EventSource message payload 不需要 raw SSE framing。
12. gap recovery 不允许跳过缺失 seq。
13. transport stall 或 connection error 可以触发 bounded reconnect。

## 不要做的事

不要把 EventSource polyfill 绑定进核心协议包。

不要把 SSE client 写死为浏览器-only。Node 测试环境要能 mock。

不要在 transport 层做 markdown 解析。

不要在 transport 层做 provider event normalization。
