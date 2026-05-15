# 11. Capability Protocol Draft

本文件是 P1 草案，只定义边界和事件形状，不要求立即实现协议代码。

Capability 表达的是：在一次 run 中，Agent/Harness 对 UI 声明了哪些可见能力、哪些能力被建议启用、哪些能力失效。它不是能力发现、权限、加载、执行或全局 registry。

## Terminology

| 角色 | 本 spec 中的含义 | 现实例子 |
|---|---|---|
| SDK | 本项目。只提供事件协议、validator、runtime、render-core 和薄 wrapper。 | `@agent-ux/protocol`、`@agent-ux/runtime` |
| Agent | 在 Harness 上运行的 LLM 逻辑、agent framework 或脚本。决定何时使用、展示或建议能力。 | LLM + tool-use loop、LangGraph node |
| Harness | 真正连接 MCP server、加载 skill、维护 tool registry、做 auth、执行工具的宿主进程。 | Claude Code、Codex CLI、Cursor agent runner |

项目已有的 `Agent / LLM / Agent Framework -> Provider Adapter -> Canonical Events` 分层里，Harness 是运行 Agent 的外部宿主，不是 SDK 包。不要把 Harness 能力管理逻辑放进 `@agent-ux/*` core packages。

## Goals

- 给 UI 一个结构化的 capability tray / capability status surface。
- 统一表达 MCP server、tool registry、Skills、rules 等能力来源。
- 保持 provider/framework agnostic，不新增 `mcp.*`、`skill.*`、`cursor.*` 事件族。
- 保持调用生命周期复用 `tool.call.*`，不新增 `capability.invocation.*`。
- 保护 resource 内容、prompt 正文、skill/rule instruction 正文不进入 event log。

## Non-Goals

SDK 不做：

- 发现 MCP server。
- 加载或卸载 Skills / Cursor Rules。
- 存储全局 capability registry。
- 做用户权限、OAuth、secret、workspace policy 判断。
- 执行工具。
- 管理跨 run / thread / global capability state。
- 把 prompt、resource、skill、rule 的正文写入 replayable event log。

P1 不做 thread/global scope。所有 capability event 都是 run-scoped，因为下行 `AgentUXEvent` 必须有 `runId` 和 run-local `seq`。

## Relationship To Existing Surfaces

`AgentUXAdapterCapabilities` 表示 provider/adapter 的静态能力，例如是否支持 text streaming、tool call streaming、vision/audio。

`capability.*` 表示当前 run 中可见的 runtime capability，例如某个 MCP server descriptor、某个 skill descriptor、某条 rule descriptor。两者不要混用：

```txt
AgentUXAdapterCapabilities = provider 能做什么
capability.* = 这次 run 当前挂了什么能力
```

工具调用继续使用：

```txt
tool.call.started
tool.call.args.delta
tool.call.running
tool.call.result
tool.call.error
tool.call.finished
```

如果需要把一次工具调用关联到能力来源，只在 `tool.call.started` payload 上预留：

```ts
capabilityId?: string;
```

不要新增 `capability.invocation.*`。

## Downstream Events

这些是 Agent/Harness -> UI 的下行事件，属于 replayable `AgentUXEvent`。

### `capability.attached`

表示一个能力在当前 run 中已经可见。它不表示 SDK 加载了能力，也不表示 UI 可以绕过 Harness 直接调用能力。

```ts
type CapabilityAttachedPayload = {
  capabilityId: string;
  kind: "tool" | "resource" | "prompt" | "bundle" | "custom";
  source: CapabilitySource;
  title: string;
  description?: string;
  items?: CapabilityItem[];
  metadata?: AgentUXPayloadMetadata;
};
```

### `capability.detached`

表示一个之前可见的能力在当前 run 中失效或被撤销。

```ts
type CapabilityDetachedPayload = {
  capabilityId: string;
  reason:
    | "completed"
    | "revoked"
    | "unavailable"
    | "expired"
    | "error"
    | "replaced"
    | "hidden"
    | "custom";
  message?: string;
  metadata?: AgentUXPayloadMetadata;
};
```

运行中 MCP server 断开、skill 被 Harness policy 撤销、workspace 规则失效，都应发 `capability.detached`。如果能力从未 attach，不要伪造 detach。

### `capability.suggested`

表示 Harness/Agent 建议用户启用某个能力。它是展示态，没有副作用。

```ts
type CapabilitySuggestedPayload = {
  capabilityId: string;
  kind: "tool" | "resource" | "prompt" | "bundle" | "custom";
  source: CapabilitySource;
  title: string;
  description?: string;
  reason?: string;
  items?: CapabilityItem[];
  metadata?: AgentUXPayloadMetadata;
};
```

用户接受建议时，必须走上行 `capability.attach.requested`。服务端是否真的 attach，要等后续 `capability.attached` 或上行 response 表达。

## Shared Descriptor Types

`kind` 表示 capability 的形状，不表示来源。

`source.kind` 表示来源生态，但仍是通用分类，不是事件类型命名。

```ts
type CapabilitySource = {
  kind: "mcp" | "skill" | "rule" | "registry" | "custom";
  vendor?: string;
  name?: string;
};

type CapabilityItem = {
  kind: "tool" | "resource" | "prompt" | "rule" | "custom";
  name?: string;
  title?: string;
  description?: string;
  schema?: AgentUXJSONSchemaSubset;
  metadata?: AgentUXPayloadMetadata;
};
```

Descriptor 只能暴露足够 UI 展示和用户判断的信息。不要传 resource 内容、prompt 模板正文、skill instruction 正文、rule 正文。

`schema` 复用 UI artifact 已定义的 `AgentUXJSONSchemaSubset`，只表达公开 input/output descriptor。Harness 从 MCP、Skill、Rule 或自有 registry 映射 descriptor 时，必须丢弃或降级该子集之外的 schema keyword；不要把 raw provider schema 原样塞进 event log。

## Upstream Client Event

P1 需要扩展上行 client event：

```txt
capability.attach.requested
```

并扩展 `AgentUXClientEventTarget.kind`：

```ts
target: { kind: "tool" | "artifact" | "run" | "capability"; id: string }
```

形状：

```ts
type CapabilityAttachRequestedEvent = AgentUXClientEventBase<"capability.attach.requested", {
  metadata?: AgentUXPayloadMetadata;
}>;
```

语义：

- 上行 request 不是 attach 成功。
- Harness 必须校验权限、workspace policy、server availability、user consent。
- 如果接受并完成 attach，后续发 `capability.attached`，并在 payload metadata 中传播 `correlationId`。
- 如果拒绝，HTTP response 表达拒绝；不需要伪造下行 attached/detached。

P1 暂不定义 `capability.detach.requested`。用户主动卸载能力是否需要标准化，留到能力 tray 实际产品化后再定。

## Failure Modes

| 情况 | P1 处理 |
|---|---|
| 用户请求 attach，但 Harness auth/policy 拒绝 | `capability.attach.requested` 的 HTTP response 返回 4xx 或 `{ accepted: false, error }`。不进入下行 event log。 |
| Harness 尝试 attach，但 MCP server 连接失败 | 如果请求是同步处理，直接用上行 response 表达失败。若失败导致 run 不能继续，才发 `run.error`。 |
| 已 attached 的 MCP server / skill / rule 中途失效 | 发 `capability.detached`，`reason` 用 `unavailable`、`revoked`、`expired`、`error` 等标准值。 |
| 用户接受 suggestion 后 attach 成功 | 上行 response 表示 request accepted，后续下行 `capability.attached` 带同一个 `metadata.correlationId`。 |
| 用户接受 suggestion 后 attach 被拒 | 上行 response 表达拒绝；除非 run 本身失败，否则不发 `run.error`。 |

P1 应避免“先 202 accepted，稍后才发现 attach 完全失败”的异步 attach 模型。若 Harness 必须异步处理，需要在实现前重新设计显式失败事件，不能临时复用 `capability.suggested`。

## Internal-State Seepage Rules

Capability event 会进入 replay、debug log、telemetry 和 UI。因此：

- `source.name` 是显示用短名或稳定公共 slug，不是文件路径、server URL、internal id。
- `source.vendor` 是生态名，例如 `mcp`、`claude-code`、`codex`、`cursor`，不是精确版本号。
- 不要把安装路径、workspace 绝对路径、license、secret、OAuth token、prompt 正文、resource 内容放进 descriptor。
- 如果确实需要诊断信息，放在 `metadata`，并将整个 event 的 `visibility` 设置为 `developer` 或 `debug`。
- `schema` 只能是公开 input/output descriptor，不得嵌入样例 secret 或 private resource 内容。

Bad:

```json
{
  "source": {
    "kind": "skill",
    "name": "/Users/alice/.claude/skills/pdf/SKILL.md",
    "vendor": "claude-code-v1.0.2"
  }
}
```

Better:

```json
{
  "source": {
    "kind": "skill",
    "vendor": "claude-code",
    "name": "pdf"
  },
  "title": "PDF"
}
```

## Harness Responsibilities

Harness 是能力事实来源。它必须：

- 在每个 run 开始时，发当前可见 capability 的 `capability.attached` 快照。
- 在能力失效时，发 `capability.detached`。
- 处理 `capability.attach.requested`，并做权限、auth、availability 校验。
- 不把 SDK 当作能力 registry。
- 不在 run 中段补发本应在 run 开始时已可见的能力，除非能力确实是中途 attach。
- 对上行 `(clientId, clientSeq)` 做幂等处理。

SDK 只消费和展示这些事件。SDK 不负责重放跨 run 的 capability 状态；Harness 必须在新 run 中重新声明当前可见能力。

## Paper Mappings

### MCP Server

```ts
capability.attached {
  capabilityId: "cap_mcp_github",
  kind: "bundle",
  source: { kind: "mcp", vendor: "mcp", name: "github" },
  title: "GitHub",
  description: "GitHub tools and descriptors available to this run.",
  items: [
    {
      kind: "tool",
      name: "create_issue",
      title: "Create issue",
      schema: publicInputSchema
    },
    {
      kind: "resource",
      name: "repo",
      title: "Repository descriptor"
    },
    {
      kind: "prompt",
      name: "triage_issue",
      title: "Issue triage prompt"
    }
  ]
}
```

Notes:

- `resource` item is a descriptor only; it does not include repository contents.
- `prompt` item is a descriptor only; it does not include prompt template body.
- A tool call from this bundle may set `tool.call.started.payload.capabilityId = "cap_mcp_github"`.

### Claude Code / Codex Skill

```ts
capability.attached {
  capabilityId: "cap_skill_pdf",
  kind: "bundle",
  source: { kind: "skill", vendor: "codex", name: "pdf" },
  title: "PDF",
  description: "Read, render, and modify PDF files.",
  items: [
    {
      kind: "tool",
      name: "pdf_renderer",
      title: "PDF renderer"
    },
    {
      kind: "prompt",
      name: "skill_instructions",
      title: "Skill instructions"
    }
  ]
}
```

Notes:

- `skill_instructions` is a descriptor. It must not include the SKILL.md body.
- Vendor can be `claude-code`, `codex`, or another public ecosystem name.
- Sub-agent definitions inside a skill can be represented as `kind: "tool"` or `kind: "custom"` descriptors only if the Harness exposes them as user-visible capabilities.

### Cursor Rule

```ts
capability.attached {
  capabilityId: "cap_rule_frontend",
  kind: "prompt",
  source: { kind: "rule", vendor: "cursor", name: "frontend-rules" },
  title: "Frontend rules",
  description: "Project-specific frontend implementation guidance.",
  items: [
    {
      kind: "rule",
      name: "frontend-rules",
      title: "Frontend rules",
      metadata: {
        scopeGlob: "src/**/*.tsx"
      }
    }
  ]
}
```

Notes:

- The rule body is not included.
- `scopeGlob` is descriptor metadata; it helps UI explain applicability without exposing hidden rule text.

### Suggested Capability

```ts
capability.suggested {
  capabilityId: "cap_skill_pdf",
  kind: "bundle",
  source: { kind: "skill", vendor: "codex", name: "pdf" },
  title: "PDF",
  description: "Useful for reading the attached PDF.",
  reason: "The current task references a PDF attachment."
}
```

Accepting this suggestion sends:

```ts
capability.attach.requested {
  target: { kind: "capability", id: "cap_skill_pdf" },
  correlationId: "corr_123",
  payload: {}
}
```

If Harness accepts and attaches:

```ts
capability.attached {
  capabilityId: "cap_skill_pdf",
  kind: "bundle",
  source: { kind: "skill", vendor: "codex", name: "pdf" },
  title: "PDF",
  metadata: { correlationId: "corr_123" }
}
```

## P1 Decisions

These decisions paper-map two concrete MCP servers into `CapabilityAttachedPayload` before protocol implementation:

- `@modelcontextprotocol/server-filesystem` from `modelcontextprotocol/servers/src/filesystem`: exposes filesystem tools such as `read_text_file`, `write_file`, `edit_file`, `directory_tree`, and `list_allowed_directories`; it also uses MCP Roots, where each root has a `uri` that may be `file://...`, to derive allowed directories.
- `@modelcontextprotocol/server-github` from `modelcontextprotocol/servers-archived/src/github`: exposes many GitHub tools through `ListToolsRequestSchema`, with each `inputSchema` produced by `zodToJsonSchema(...)`; the package is now deprecated in favor of `github/github-mcp-server`, whose local setup requires `GITHUB_PERSONAL_ACCESS_TOKEN`.

### Paper-Mapped `@modelcontextprotocol/server-filesystem`

```ts
capability.attached {
  capabilityId: "cap_mcp_filesystem",
  kind: "bundle",
  source: { kind: "mcp", vendor: "mcp", name: "filesystem" },
  title: "Filesystem",
  description: "Filesystem tools and allowed-root descriptors available to this run.",
  items: [
    {
      kind: "resource",
      name: "allowed_directories",
      title: "Allowed directories",
      description: "Directories accepted from CLI args or MCP Roots.",
      metadata: {
        uriSchemes: ["file"],
        uriTemplate: "file://{absolutePath}"
      }
    },
    {
      kind: "tool",
      name: "read_text_file",
      title: "Read text file",
      schema: {
        type: "object",
        properties: {
          path: { type: "string" },
          head: { type: "number" },
          tail: { type: "number" }
        },
        required: ["path"],
        additionalProperties: false
      }
    },
    {
      kind: "tool",
      name: "list_allowed_directories",
      title: "List allowed directories",
      schema: {
        type: "object",
        properties: {},
        additionalProperties: false
      }
    }
  ]
}
```

This mapping exposes root/path descriptors, not file contents. `path` remains a tool argument that the Harness validates against current allowed directories.

### Paper-Mapped `@modelcontextprotocol/server-github`

```ts
capability.attached {
  capabilityId: "cap_mcp_github",
  kind: "bundle",
  source: { kind: "mcp", vendor: "mcp", name: "github" },
  title: "GitHub",
  description: "GitHub repository, issue, pull request, file, and search tools available to this run.",
  items: [
    {
      kind: "tool",
      name: "create_issue",
      title: "Create issue",
      schema: {
        type: "object",
        properties: {
          owner: { type: "string" },
          repo: { type: "string" },
          title: { type: "string" },
          body: { type: "string" },
          assignees: { type: "array", items: { type: "string" } },
          milestone: { type: "number" },
          labels: { type: "array", items: { type: "string" } }
        },
        required: ["owner", "repo", "title"],
        additionalProperties: false
      }
    },
    {
      kind: "tool",
      name: "create_pull_request_review",
      title: "Create pull request review",
      schema: {
        type: "object",
        properties: {
          owner: { type: "string" },
          repo: { type: "string" },
          pull_number: { type: "number" },
          commit_id: { type: "string" },
          body: { type: "string" },
          event: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES", "COMMENT"] },
          comments: { type: "array" }
        },
        required: ["owner", "repo", "pull_number", "body", "event"],
        additionalProperties: false
      }
    }
  ],
  metadata: {
    auth: "required"
  }
}
```

`comments` is intentionally degraded to `type: "array"` here because the archived GitHub server models it as a Zod union of two object shapes. P1 descriptor schema does not need to preserve every source-schema keyword; the Harness remains the execution authority.

### Q1. `tool.call.started.payload.capabilityId` Cardinality

Q: Should `tool.call.started.payload.capabilityId` be a single string or array for tools exposed by multiple bundles?

A: Keep it as one optional string in P1.

依据: Both mapped servers expose tool calls through a concrete selected server descriptor. Filesystem has one `read_text_file` item inside `cap_mcp_filesystem`; GitHub has one `create_issue` item inside `cap_mcp_github`. Even if two bundles expose the same tool name, the Harness must resolve one executable source before emitting `tool.call.started`.

Blast radius: `ToolCallStartedPayload` gets `capabilityId?: string`; validator accepts a non-empty string and rejects arrays; reducer/render-core may display the association but does not need multi-source state. Capability aliases, duplicate names, or cross-bundle grouping stay in `CapabilityItem.metadata`, not in the tool-call lifecycle.

测试形状: Fixture with two attached bundles that both expose `search`; emit `tool.call.started` with `capabilityId: "cap_mcp_github"` and assert accepted. Emit the same event with `capabilityId: ["cap_mcp_github", "cap_skill_search"]` and assert validator rejection.

### Q2. `CapabilityItem.schema` Shape

Q: Should `schema` be constrained to JSON Schema subset in P1, or remain `unknown` until MCP descriptor mapping is implemented?

A: Constrain `CapabilityItem.schema` to `AgentUXJSONSchemaSubset` in P1.

依据: Filesystem tool definitions are simple Zod object shapes (`path`, `head`, `tail`, `paths`, `excludePatterns`) that map cleanly to object/properties/required/items. Archived GitHub maps Zod schemas to JSON Schema for `inputSchema`; common issue fields (`owner`, `repo`, `title`, `labels`, `state` enum) fit the existing subset. The complex GitHub review `comments` union proves why P1 should degrade unsupported keywords instead of storing raw `unknown`.

Blast radius: `CapabilityItem.schema` changes from `unknown` to `AgentUXJSONSchemaSubset`; capability validators must reuse the UI artifact schema-subset validator; descriptor mappers must strip or simplify unsupported keywords such as `oneOf`, `anyOf`, `$ref`, nested unions, and source-specific annotations. No renderer should depend on raw MCP schema fidelity.

测试形状: Validate a filesystem `read_text_file` capability with required `path`; validate a GitHub `create_issue` capability with arrays and enum fields; reject a capability item whose schema contains `oneOf` unless the mapper has already degraded it to a supported subset.

### Q3. Attach Failure Channel

Q: Should attach failure ever become a downstream event, or should P1 require synchronous attach request responses?

A: P1 requires synchronous `capability.attach.requested` responses for attach failure. Do not add `capability.attach.error` in P1, and do not reuse `run.error` unless the run itself fails.

依据: GitHub auth is the natural failure case: the archived server only sends an Authorization header when `GITHUB_PERSONAL_ACCESS_TOKEN` exists, and the successor `github/github-mcp-server` requires a PAT for local setup. If the user accepts a suggested GitHub capability without usable auth, the Harness can know that before attaching and should return `401` or `403` with `accepted: false`.

Blast radius: No new downstream event type; no reducer timeline state for failed attach; no new validator branch for `capability.attach.error`. The upstream HTTP response body must carry structured failure, for example `{ accepted: false, error: { code: "GITHUB_AUTH_REQUIRED", message: "GitHub auth is required." } }`. `run.error` remains reserved for run-level failure, not a denied optional capability. P1 assumes attach failure visibility is limited to the client that sent the request; multi-subscriber capability tray consistency is out of scope, and a future version may revisit a downstream `capability.attach.failed` event if that consistency becomes required.

测试形状: Exercise three logs for the GitHub missing-token case: (1) hypothetical `capability.attach.error` would create replayable UI state but requires new event/reducer/render support; (2) `run.error` would incorrectly mark the run failed for an optional capability; (3) chosen P1 response returns `401/403 accepted: false` and emits no downstream event, with no `seq` gap.

### Q4. `capability.detached.reason = "hidden"` Semantics

Q: Should `capability.detached.reason = "hidden"` mean hidden from UI only, or unavailable to Agent too?

A: `hidden` is UI-only. It removes the capability from user-facing capability surfaces but does not imply the Agent or Harness lost execution access.

依据: This is a UX semantics decision, not an MCP descriptor decision. Users need a way to collapse noisy capability surfaces without changing Harness authorization. If the Agent must stop using a capability, the reason must be `revoked`, `unavailable`, `expired`, or `error`; if another descriptor replaces it, use `replaced`.

Blast radius: Reducer/render logic treats `hidden` as not visible in the capability tray while retaining enough run-local association to explain later tool calls. Harness policy code must not interpret `hidden` as deauthorization. Validators only need to keep `hidden` as an allowed reason value.

测试形状: Attach `cap_mcp_filesystem`, detach it with `reason: "hidden"`, then emit a `tool.call.started` with `capabilityId: "cap_mcp_filesystem"` and assert the state can still associate the call while the tray omits the capability. Repeat with `reason: "revoked"` and assert later calls are flagged invalid or degraded by policy.

Implementation may now proceed.
