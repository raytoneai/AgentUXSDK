import { type ReactNode, useState } from "react";

import type { AgentUXAssessment, AgentUXUIArtifact, AgentUXUIAction } from "@agent-ux/protocol";
import type {
  AgentUXArtifactTimelineItem,
  AgentUXErrorTimelineItem,
  AgentUXMessageTimelineItem,
  AgentUXReasoningTimelineItem,
  AgentUXScopedTimelineNode,
  AgentUXStepTimelineItem,
  AgentUXTextSegment,
  AgentUXTimelineItem,
  AgentUXToolTimelineItem,
  AgentUXViewModel,
} from "@agent-ux/render-core";

export type AgentUXToolApprovalRequest = {
  toolCallId: string;
  approved: boolean;
  correlationId?: string;
};

export type AgentUXArtifactActionRequest = {
  artifactId: string;
  actionId: string;
  correlationId?: string;
  value?: unknown;
};

export type AgentTimelineViewProps = {
  viewModel: AgentUXViewModel;
  scopedTimeline: AgentUXScopedTimelineNode[];
  dangerousTools?: ReadonlySet<string>;
  onToolApproval: (request: AgentUXToolApprovalRequest) => void;
  onArtifactAction: (request: AgentUXArtifactActionRequest) => void;
};

const defaultDangerousTools = new Set([
  "filesystem.write",
  "shell.exec",
  "run_shell",
  "write_file",
]);

export function AgentTimelineView({
  viewModel,
  scopedTimeline,
  dangerousTools = defaultDangerousTools,
  onToolApproval,
  onArtifactAction,
}: AgentTimelineViewProps) {
  return (
    <section className="agent-console" aria-label="Agent timeline view">
      <div className="agent-console-head">
        <div>
          <h2>{viewModel.title ?? "Agent run"}</h2>
          <p>Render-core view model with motion-style timeline, scoped steps, approvals, and artifacts.</p>
        </div>
        <span className="run-pill" data-status={viewModel.status}>{viewModel.status}</span>
      </div>

      {viewModel.awaitingInput ? (
        <AwaitingInputBanner viewModel={viewModel} />
      ) : null}

      {viewModel.assessment ? (
        <AssessmentSummary assessment={viewModel.assessment} compact={false} />
      ) : null}

      <div className="agent-timeline">
        {scopedTimeline.length === 0 ? (
          <div className="empty-state">No timeline items</div>
        ) : (
          scopedTimeline.map((node) => (
            <TimelineNode
              key={`${node.item.kind}:${node.item.id}`}
              node={node}
              dangerousTools={dangerousTools}
              onToolApproval={onToolApproval}
              onArtifactAction={onArtifactAction}
            />
          ))
        )}
      </div>
    </section>
  );
}

function TimelineNode({
  node,
  dangerousTools,
  onToolApproval,
  onArtifactAction,
}: {
  node: AgentUXScopedTimelineNode;
  dangerousTools: ReadonlySet<string>;
  onToolApproval: (request: AgentUXToolApprovalRequest) => void;
  onArtifactAction: (request: AgentUXArtifactActionRequest) => void;
}) {
  if (node.item.kind === "step") {
    return (
      <StepGroup
        step={node.item}
        childrenNodes={node.children}
        dangerousTools={dangerousTools}
        onToolApproval={onToolApproval}
        onArtifactAction={onArtifactAction}
      />
    );
  }

  return (
    <TimelineItemView
      item={node.item}
      dangerousTools={dangerousTools}
      onToolApproval={onToolApproval}
      onArtifactAction={onArtifactAction}
    />
  );
}

function TimelineItemView({
  item,
  dangerousTools,
  onToolApproval,
  onArtifactAction,
}: {
  item: AgentUXTimelineItem;
  dangerousTools: ReadonlySet<string>;
  onToolApproval: (request: AgentUXToolApprovalRequest) => void;
  onArtifactAction: (request: AgentUXArtifactActionRequest) => void;
}) {
  switch (item.kind) {
    case "message":
      return <MessageEntry message={item} />;
    case "reasoning":
      return <ReasoningDisclosure reasoning={item} />;
    case "step":
      return (
        <StepGroup
          step={item}
          childrenNodes={[]}
          dangerousTools={dangerousTools}
          onToolApproval={onToolApproval}
          onArtifactAction={onArtifactAction}
        />
      );
    case "tool":
      return (
        <ToolEntry
          tool={item}
          dangerous={dangerousTools.has(item.name)}
          onToolApproval={onToolApproval}
        />
      );
    case "artifact":
      return <ArtifactEntry artifact={item} onArtifactAction={onArtifactAction} />;
    case "error":
      return <ErrorEntry error={item} />;
  }
}

function ReasoningDisclosure({ reasoning }: { reasoning: AgentUXReasoningTimelineItem }) {
  const running = reasoning.status !== "done";
  const kind = reasoning.summaryKind ?? (reasoning.providerRaw ? "debug_raw" : "status");
  return (
    <details className="agent-disclosure reasoning-card" data-kind={kind} data-status={reasoning.status} open={reasoning.open}>
      <summary>
        <Chevron />
        <StatusGlyph status={running ? "running" : "success"} />
        <span className={running ? "thinking-shimmer" : undefined}>
          {reasoning.label ?? "Reasoning"}
        </span>
        <code>{reasoningKindLabel(kind)}</code>
      </summary>
      {reasoning.summary ? (
        <div className="agent-disclosure-motion">
          <div className="agent-disclosure-body">
            <p>{reasoning.summary}</p>
          </div>
        </div>
      ) : null}
    </details>
  );
}

function StepGroup({
  step,
  childrenNodes,
  dangerousTools,
  onToolApproval,
  onArtifactAction,
}: {
  step: AgentUXStepTimelineItem;
  childrenNodes: AgentUXScopedTimelineNode[];
  dangerousTools: ReadonlySet<string>;
  onToolApproval: (request: AgentUXToolApprovalRequest) => void;
  onArtifactAction: (request: AgentUXArtifactActionRequest) => void;
}) {
  const open = step.status === "running" || childrenNodes.length > 0 || Boolean(step.assessment);
  return (
    <details className="agent-disclosure step-group" data-status={step.status} open={open}>
      <summary>
        <Chevron />
        <StatusGlyph status={step.status} />
        <span>{step.label}</span>
        <code>{step.scope?.kind ?? step.stepKind ?? "step"}</code>
      </summary>
      <div className="agent-disclosure-motion">
        <div className="agent-disclosure-body step-group-body">
          {step.summary ? <p>{step.summary}</p> : null}
          {step.assessment ? <AssessmentSummary assessment={step.assessment} compact /> : null}
          {childrenNodes.length > 0 ? (
            <div className="nested-step-list">
              {childrenNodes.map((child) => (
                <TimelineNode
                  key={`${child.item.kind}:${child.item.id}`}
                  node={child}
                  dangerousTools={dangerousTools}
                  onToolApproval={onToolApproval}
                  onArtifactAction={onArtifactAction}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </details>
  );
}

function ToolEntry({
  tool,
  dangerous,
  onToolApproval,
}: {
  tool: AgentUXToolTimelineItem;
  dangerous: boolean;
  onToolApproval: (request: AgentUXToolApprovalRequest) => void;
}) {
  if (tool.status === "awaiting_approval") {
    return (
      <ToolApprovalCard
        tool={tool}
        dangerous={dangerous}
        onToolApproval={onToolApproval}
      />
    );
  }

  return (
    <details className="agent-disclosure tool-row" data-status={tool.status} open={tool.open}>
      <summary>
        <Chevron />
        <StatusGlyph status={tool.status} />
        <ToolGlyph name={tool.name} />
        <span>{toolVerb(tool)}</span>
        <code>{tool.preview ?? tool.name}</code>
      </summary>
      <div className="agent-disclosure-motion">
        <div className="agent-disclosure-body tool-details">
          {tool.progress ? <ProgressBar progress={tool.progress} /> : null}
          {tool.argsText || tool.args !== undefined ? (
            <JsonPreview label="Args" value={tool.args ?? tool.argsText} />
          ) : null}
          {tool.result !== undefined ? <JsonPreview label="Result" value={tool.result} /> : null}
        </div>
      </div>
    </details>
  );
}

function ToolApprovalCard({
  tool,
  dangerous,
  onToolApproval,
}: {
  tool: AgentUXToolTimelineItem;
  dangerous: boolean;
  onToolApproval: (request: AgentUXToolApprovalRequest) => void;
}) {
  const correlationId = tool.approval?.correlationId;
  const disabled = !correlationId;
  return (
    <article className="approval-card" data-danger={dangerous || undefined}>
      <header>
        <span className="approval-icon"><AlertIcon /></span>
        <ToolGlyph name={tool.name} />
        <div>
          <strong>{dangerous ? "Confirm tool execution" : "Approve tool call"}</strong>
          <p>{tool.approval?.prompt ?? `Allow ${tool.name}?`}</p>
        </div>
      </header>
      <JsonPreview label="Args preview" value={tool.approval?.argsPreview ?? tool.preview ?? null} />
      {!correlationId ? (
        <p className="approval-warning">Missing approval correlationId; client event is disabled.</p>
      ) : null}
      <footer>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onToolApproval({
            toolCallId: tool.id,
            approved: false,
            correlationId,
          })}
        >
          Deny
        </button>
        <button
          type="button"
          className={dangerous ? "danger-action" : "primary-action"}
          disabled={disabled}
          onClick={() => onToolApproval({
            toolCallId: tool.id,
            approved: true,
            correlationId,
          })}
        >
          {dangerous ? "Confirm" : "Allow"}
        </button>
      </footer>
    </article>
  );
}

function MessageEntry({ message }: { message: AgentUXMessageTimelineItem }) {
  return (
    <article className="message-entry" data-role={message.role} data-streaming={message.streaming || undefined}>
      <header>
        <strong>{message.role}</strong>
        <span>{message.streaming ? "streaming" : "stable"}</span>
      </header>
      <div className="message-segments">
        {message.segments.map((segment, index) => {
          const activeSegment = message.streaming && index === message.segments.length - 1;
          return (
            <MessageSegment
              key={`${segment.kind}:${index}`}
              segment={segment}
              active={activeSegment}
            />
          );
        })}
      </div>
    </article>
  );
}

function MessageSegment({
  segment,
  active,
}: {
  segment: AgentUXTextSegment;
  active: boolean;
}) {
  if (segment.kind === "text") {
    return <p className="agent-message-text">{segment.text}{active ? <Caret /> : null}</p>;
  }

  return <CodeSegment segment={segment} />;
}

function CodeSegment({
  segment,
}: {
  segment: Extract<AgentUXTextSegment, { kind: "code" }>;
}) {
  const [copied, setCopied] = useState(false);
  const loading = !segment.stable;

  async function copyCode() {
    await navigator.clipboard.writeText(segment.text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <div className="code-segment" data-loading={loading || undefined}>
      <div className="code-chrome">
        <span>{(segment.language ?? "text").toUpperCase()}</span>
        {loading ? <strong className="thinking-shimmer">STREAMING</strong> : null}
        {segment.stable ? (
          <button type="button" onClick={() => void copyCode()}>
            {copied ? "Copied" : "Copy"}
          </button>
        ) : null}
      </div>
      <pre className="scrollbar-soft"><code>{segment.text}</code>{loading ? <Caret /> : null}</pre>
    </div>
  );
}

function ArtifactEntry({
  artifact,
  onArtifactAction,
}: {
  artifact: AgentUXArtifactTimelineItem;
  onArtifactAction: (request: AgentUXArtifactActionRequest) => void;
}) {
  return (
    <article className="artifact-entry">
      <header>
        <strong>{artifact.title ?? artifact.id}</strong>
        <span>{artifact.status}</span>
      </header>
      <p>{artifact.artifactKind}{artifact.uri ? ` - ${artifact.uri}` : ""}</p>
      {artifact.content ? <pre className="artifact-content scrollbar-soft">{artifact.content}</pre> : null}
      {artifact.data ? (
        <ArtifactActionCard
          artifactId={artifact.id}
          artifact={artifact.data}
          onArtifactAction={onArtifactAction}
        />
      ) : null}
    </article>
  );
}

function ArtifactActionCard({
  artifactId,
  artifact,
  onArtifactAction,
}: {
  artifactId: string;
  artifact: AgentUXUIArtifact;
  onArtifactAction: (request: AgentUXArtifactActionRequest) => void;
}) {
  const actions = artifactActions(artifact);
  if (actions.length === 0) {
    return null;
  }

  return (
    <section className="artifact-action-card">
      <header>
        <strong>{artifactTitle(artifact)}</strong>
        <span>{artifact.kind}</span>
      </header>
      {artifact.kind === "form" ? (
        <div className="artifact-form-fields">
          {artifact.fields.map((field) => (
            <label key={field.name}>
              {field.label}
              {field.type === "boolean" ? (
                <input type="checkbox" checked={Boolean(field.defaultValue)} readOnly />
              ) : (
                <input
                  value={String(field.defaultValue ?? "")}
                  type={field.type === "number" ? "number" : "text"}
                  readOnly
                />
              )}
            </label>
          ))}
        </div>
      ) : null}
      <div className="artifact-action-row">
        {actions.map((action) => {
          const correlationId = action.metadata?.correlationId;
          return (
            <button
              key={action.actionId}
              type="button"
              className={action.intent === "primary" ? "primary-action" : undefined}
              disabled={!correlationId}
              onClick={() => onArtifactAction({
                artifactId,
                actionId: action.actionId,
                correlationId,
                value: artifactActionValue(artifact),
              })}
            >
              {action.label}
            </button>
          );
        })}
      </div>
      {actions.some((action) => !action.metadata?.correlationId) ? (
        <p className="approval-warning">Missing artifact action correlationId; client event is disabled.</p>
      ) : null}
    </section>
  );
}

function ErrorEntry({ error }: { error: AgentUXErrorTimelineItem }) {
  return (
    <article className="error-entry">
      <header>
        <strong>{error.code}</strong>
        <span>{error.retryable ? "retryable" : "final"}</span>
      </header>
      <p>{error.message}</p>
    </article>
  );
}

function AwaitingInputBanner({ viewModel }: { viewModel: AgentUXViewModel }) {
  const awaiting = viewModel.awaitingInput;
  if (!awaiting) {
    return null;
  }

  return (
    <section className="awaiting-banner" data-reason={awaiting.reason}>
      <div>
        <strong>{awaitingTitle(awaiting.reason)}</strong>
        <p>{awaiting.message ?? awaiting.resume?.prompt ?? "The run is waiting for external input."}</p>
      </div>
      <button type="button" disabled={!awaiting.resume?.allowed}>
        {awaiting.resume?.allowed ? "Continue" : "Blocked"}
      </button>
    </section>
  );
}

export function AssessmentSummary({
  assessment,
  compact,
}: {
  assessment: AgentUXAssessment;
  compact: boolean;
}) {
  return (
    <section className="assessment-summary" data-compact={compact || undefined}>
      <header>
        <strong>{assessment.outcome}</strong>
        <p>{assessment.summary}</p>
      </header>
      {assessment.checks?.length ? (
        <ul>
          {assessment.checks.map((check) => (
            <li key={check.key} data-passed={check.passed} data-required={check.required}>
              <span>{check.label}</span>
              <strong>{check.passed ? "pass" : check.required ? "required fail" : "warning"}</strong>
              {check.detail ? <em>{check.detail}</em> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ProgressBar({
  progress,
}: {
  progress: NonNullable<AgentUXToolTimelineItem["progress"]>;
}) {
  const pct = typeof progress.current === "number" && typeof progress.total === "number" && progress.total > 0
    ? Math.min(100, Math.round((progress.current / progress.total) * 100))
    : undefined;
  return (
    <div className="progress-preview">
      <div>
        <span>{progress.label}</span>
        {pct !== undefined ? <strong>{pct}%</strong> : null}
      </div>
      <i style={{ width: `${pct ?? 34}%` }} />
    </div>
  );
}

function JsonPreview({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="json-preview">
      <span>{label}</span>
      <pre className="scrollbar-soft"><code>{formatPreview(value)}</code></pre>
    </div>
  );
}

function ToolGlyph({ name }: { name: string }) {
  const kind = toolGlyphKind(name);
  return (
    <span className="tool-glyph" data-kind={kind} aria-hidden="true">
      <ToolGlyphIcon kind={kind} />
    </span>
  );
}

const TOOL_GLYPH_SVG_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.5",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function ToolGlyphIcon({ kind }: { kind: ToolGlyphKind }) {
  switch (kind) {
    case "file":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <path d="M7 3h7l4 4v14H7z" />
          <path d="M14 3v5h5M9 13h6M9 17h5" />
        </svg>
      );
    case "write":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <path d="M4 20l4-1 10-10-3-3L5 16z" />
          <path d="M13 6l3 3M9 20h11" />
        </svg>
      );
    case "shell":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <path d="M4 6h16v12H4z" />
          <path d="M7 10l3 2-3 2M12 15h5" />
        </svg>
      );
    case "search":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <circle cx="10.5" cy="10.5" r="5.5" />
          <path d="M15 15l5 5" />
        </svg>
      );
    case "web":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <circle cx="12" cy="12" r="8" />
          <path d="M4 12h16M12 4c2 2.4 3 5.1 3 8s-1 5.6-3 8M12 4c-2 2.4-3 5.1-3 8s1 5.6 3 8" />
        </svg>
      );
    case "git":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <path d="M7 7h7a4 4 0 0 1 0 8H8" />
          <circle cx="7" cy="7" r="2" />
          <circle cx="7" cy="17" r="2" />
          <path d="M7 9v6" />
        </svg>
      );
    case "data":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
        </svg>
      );
    case "code":
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <path d="M9 8l-4 4 4 4M15 8l4 4-4 4M13 5l-2 14" />
        </svg>
      );
    case "tool":
    default:
      return (
        <svg {...TOOL_GLYPH_SVG_PROPS}>
          <path d="M14 6l4 4-8 8H6v-4z" />
          <path d="M13 7l4 4" />
        </svg>
      );
  }
}

function StatusGlyph({ status }: { status: string }) {
  if (status === "success" || status === "finished" || status === "done") {
    return <span className="status-glyph success"><CheckIcon /></span>;
  }
  if (status === "error") {
    return <span className="status-glyph error"><CrossIcon /></span>;
  }
  if (status === "cancelled") {
    return <span className="status-glyph muted">-</span>;
  }
  return <span className="status-glyph running" />;
}

function Chevron() {
  return (
    <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4l9 16H3L12 4z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}

function Caret() {
  return <span className="stream-caret" aria-hidden="true" />;
}

function toolVerb(tool: AgentUXToolTimelineItem): string {
  const running = tool.status === "running" || tool.status === "args_streaming" || tool.status === "created";
  if (tool.name.includes("search")) {
    return running ? "Searching" : "Searched";
  }
  if (tool.name.includes("read")) {
    return running ? "Reading" : "Read";
  }
  if (tool.name.includes("write")) {
    return running ? "Writing" : "Wrote";
  }
  return running ? `Calling ${tool.name}` : `Called ${tool.name}`;
}

type ToolGlyphKind =
  | "file"
  | "write"
  | "shell"
  | "search"
  | "web"
  | "git"
  | "data"
  | "code"
  | "tool";

function toolGlyphKind(name: string): ToolGlyphKind {
  const normalized = name.toLowerCase();
  if (/write|edit|modify|patch|update/.test(normalized)) {
    return "write";
  }
  if (/bash|shell|exec|run|terminal|command|cmd/.test(normalized)) {
    return "shell";
  }
  if (/grep|search|find|lookup/.test(normalized)) {
    return "search";
  }
  if (/web|http|fetch|url|browse|crawl|api/.test(normalized)) {
    return "web";
  }
  if (/^git|git_/.test(normalized)) {
    return "git";
  }
  if (/db|sql|query|database|select|insert/.test(normalized)) {
    return "data";
  }
  if (/code|compile|build|lint|format/.test(normalized)) {
    return "code";
  }
  if (/(^|[^a-z])(read|cat|view|open|show)([^a-z]|$)|readfile|readtext|getfile|file|doc/.test(normalized)) {
    return "file";
  }
  return "tool";
}

function awaitingTitle(reason: NonNullable<AgentUXViewModel["awaitingInput"]>["reason"]): string {
  switch (reason) {
    case "verification_failed":
      return "Verification needs a decision";
    case "max_iterations":
      return "Iteration limit reached";
    case "stuck":
      return "Agent appears stuck";
    case "external":
      return "Waiting on external input";
    case "budget_cap_reached":
      return "Budget cap reached";
  }
}

function artifactActions(artifact: AgentUXUIArtifact): AgentUXUIAction[] {
  switch (artifact.kind) {
    case "form":
      return [artifact.submitAction];
    case "markdown":
    case "card":
      return artifact.actions ?? [];
  }
}

function artifactTitle(artifact: AgentUXUIArtifact): string {
  switch (artifact.kind) {
    case "form":
      return artifact.title ?? "Form action";
    case "card":
      return artifact.title;
    case "markdown":
      return "Markdown action";
  }
}

function artifactActionValue(artifact: AgentUXUIArtifact): unknown {
  if (artifact.kind !== "form") {
    return undefined;
  }

  return Object.fromEntries(
    artifact.fields.map((field) => [field.name, field.defaultValue ?? null]),
  );
}

function reasoningKindLabel(
  kind: NonNullable<AgentUXReasoningTimelineItem["summaryKind"]> | "status",
): string {
  switch (kind) {
    case "summary":
      return "summary";
    case "thinking":
      return "thinking";
    case "raw":
      return "raw";
    case "debug_raw":
      return "debug";
    case "encrypted":
      return "opaque";
    case "status":
      return "status";
  }
}

function formatPreview(value: unknown): ReactNode {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
