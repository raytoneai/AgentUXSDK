# 05. Rendering UX Policy

本文件描述视觉策略和 headless renderer。核心原则：UI 组件是薄层，状态和策略在 SDK core 中。

## 目标

统一 Agent 输出的视觉体验：

- 自然语言流式输出平滑。
- reasoning 运行中可见，完成后可自动折叠。
- 工具调用有清晰生命周期。
- 错误信息分用户视角和开发者视角。
- 代码块在流式过程中不闪烁。
- artifact 有稳定展示入口。
- 不绑定 React/Vue/Svelte。

## Render policy

当前实现的 reasoning `show` 支持 `"never" | "status" | "summary" | "thinking" | "debug"`，并用 `showProviderRaw` 控制 debug raw provider thinking 是否可见。

```ts
export type AgentUXRenderPolicy = {
  reasoning: {
    show: "never" | "status" | "summary" | "thinking" | "debug";
    showProviderRaw: boolean;
    defaultOpenWhileRunning: boolean;
    collapseWhenDone: boolean;
    collapseDelayMs?: number;
  };
  tool: {
    showArgs: "never" | "safe" | "debug";
    showResult: "summary" | "full" | "custom";
    defaultOpenWhileRunning: boolean;
    collapseWhenDone: boolean;
    requireApprovalFor?: string[];
  };
  text: {
    smoothing: "none" | "char" | "word" | "sentence" | "cjk";
    minDelayMs?: number;
    maxDelayMs?: number;
  };
  code: {
    detectFence: boolean;
    streamInsideCodeBlock: boolean;
    syntaxHighlightWhenStable: boolean;
  };
  error: {
    showDeveloperMessage: boolean;
    showRawError: boolean;
  };
};
```

默认 policy：

```ts
export const defaultRenderPolicy: AgentUXRenderPolicy = {
  reasoning: {
    show: "status",
    showProviderRaw: false,
    defaultOpenWhileRunning: true,
    collapseWhenDone: true,
    collapseDelayMs: 800,
  },
  tool: {
    showArgs: "safe",
    showResult: "summary",
    defaultOpenWhileRunning: true,
    collapseWhenDone: false,
  },
  text: {
    smoothing: "word",
    minDelayMs: 16,
    maxDelayMs: 120,
  },
  code: {
    detectFence: true,
    streamInsideCodeBlock: true,
    syntaxHighlightWhenStable: true,
  },
  error: {
    showDeveloperMessage: false,
    showRawError: false,
  },
};
```

## View model

Renderer wrapper 应消费 view model，不直接消费 runtime raw state。

```ts
export type AgentUXViewModel = {
  status: "idle" | "running" | "awaiting_input" | "stalled" | "finished" | "error";
  assessment?: AgentUXAssessment;
  awaitingInput?: {
    reason: "verification_failed" | "max_iterations" | "stuck" | "external";
    message?: string;
    resume?: { allowed: boolean; prompt?: string };
  };
  timeline: AgentUXTimelineItem[];
  composer?: AgentUXComposerState;
  connection?: AgentUXConnectionView;
};
```

Timeline item：

```ts
export type AgentUXTimelineItem =
  | { kind: "message"; id: string; text: string; format: "markdown" | "plain"; streaming: boolean }
  | { kind: "reasoning"; id: string; label?: string; summary?: string; open: boolean; status: string }
  | { kind: "step"; id: string; label: string; status: string; scope?: AgentUXStepScope; assessment?: AgentUXAssessment }
  | { kind: "tool"; id: string; title: string; status: string; preview?: string; open: boolean }
  | { kind: "artifact"; id: string; title?: string; kind: string; status: string }
  | { kind: "error"; id: string; message: string; retryable: boolean };
```

`groupTimelineByScope(timeline)` can nest step timeline items by `step.scope.parentStepId`. This keeps loop iteration, verification, and compaction display as renderer structure rather than protocol event families.

`awaiting_input` should be displayed as a paused/resumable run state, not as a terminal error. The view model surfaces the latest `assessment` so UIs can show required failed checks separately from optional soft warnings.

## Reasoning UX

默认表现：

- 运行中显示一行状态，例如“正在分析问题”。
- 有 summary 时显示 summary。
- `show = "thinking"` 可以展示 provider-sanctioned thinking 或 summarized thinking，但仍不展示 provider raw。
- finished 后自动折叠。
- 不默认展示 raw chain-of-thought。
- debug mode 只有在 `showProviderRaw = true` 且事件被标记为 provider raw/debug raw 时，才可以显示 LM Studio/vLLM 等本地模型返回的 raw-ish reasoning。
- opaque continuation，例如 encrypted reasoning content、signature、redacted thinking，永远不进入普通 timeline。
- 仅由 `reasoning.private` 创建的 runtime reasoning 记录不是公开 reasoning 信号，普通 view model 必须整体省略它，不能泄露 `reasoningId`。

Policy 边界：

- UI display policy 不能让未捕获的 raw thinking “重新出现”；capture 是 server/adapter 边界。
- `summary` 模式只展示 provider-public summary。
- `thinking` 模式可以展示 provider-sanctioned thinking。
- `debug` 模式可以展示 developer/debug 信息；provider raw 还需要 `showProviderRaw = true`。

## Tool UX

工具卡片至少有这些状态：

```txt
created
args_streaming
awaiting_approval
running
success
error
cancelled
```

默认文案建议：

| 状态 | UI 文案 |
|---|---|
| `created` | 准备调用工具 |
| `args_streaming` | 正在准备参数 |
| `awaiting_approval` | 等待你确认 |
| `running` | 正在执行工具 |
| `success` | 工具执行完成 |
| `error` | 工具执行失败 |
| `cancelled` | 工具已取消 |

工具参数展示策略：

- `never`：永不展示。
- `safe`：只展示 adapter 标记为安全的 args preview。
- `debug`：展示完整 argsText 和 parsed args。

## Error UX

错误 payload 有 userMessage 和 developerMessage。

普通 UI 只展示 userMessage。

开发者面板可以展示 developerMessage、code、category、raw。

不要把 provider raw error 直接展示给普通用户。

## Code block UX

代码块流式输出容易闪烁。建议分两阶段：

1. streaming 阶段：轻量 plain code block，不做昂贵高亮。
2. stable 阶段：代码块结束后再做 syntax highlight。

Fence 检测规则：

```txt
```language
...
```
```

如果 fence 未闭合，保持 streaming code block。

不要因为 markdown 尚未闭合就让整个消息布局崩掉。

## Artifact UX

Artifact 不应该塞进普通 message text。

Artifact 应作为独立 timeline item 或 side panel item。

常见 artifact：

- 文件。
- 代码。
- 表格。
- 图表。
- 生成式 UI intent。

## Framework wrapper 原则

React/Vue/Svelte wrapper 只能做：

- subscribe runtime state。
- render view model。
- 绑定用户操作，例如 retry、approve、cancel。
- split `{ historical, active }` messages for memoization so a streaming active message does not force consumers to rerender stable history.

Wrapper 不应该做：

- provider event normalization。
- SSE parsing。
- reducer 逻辑。
- tool args 聚合。

## Accessibility

至少保证：

- streaming 文本区域不要每个 token 都强制打断屏幕阅读器。
- tool/error 状态变化可以用 polite live region。
- loading spinner 需要有文本替代。
- 折叠区域有明确 expanded/collapsed 状态。

## 测试要求

必须覆盖：

1. reasoning running 时 open，finished 后按 policy collapse。
2. tool running 时显示 running 状态。
3. awaiting approval 时 view model 包含 approval action。
4. error 普通模式只显示 userMessage。
5. debug 模式可以显示 developerMessage。
6. code fence 未闭合时不破坏 view model。
7. wrapper 不 import provider adapter。
8. wrapper 不 import SSE transport，除非是 example app。
9. `awaiting_input` view model status and assessment are surfaced without creating an error item。
10. scoped steps can be grouped by `parentStepId`。

## 不要做的事

不要在核心 renderer 中写死 CSS 框架。

不要把“转圈”作为协议字段。转圈是 view policy 的结果。

不要让 UI 组件直接接收 provider chunk。

不要默认展开所有工具参数。
