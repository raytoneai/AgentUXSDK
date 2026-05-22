import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import {
  agentUXClientEventBuilders,
  type AgentUXClientEvent,
  AgentUXAssessment,
  AgentUXEvent,
  AgentUXEventType,
  AgentUXVisibility,
  parseAgentUXEvent,
} from "@agent-ux/protocol";
import { useAgentUXMessageSplit, useAgentUXRuntime, useAgentUXViewModel } from "@agent-ux/react";
import { groupTimelineByScope, type AgentUXScopedTimelineNode, type AgentUXTimelineItem } from "@agent-ux/render-core";
import {
  AgentUXSSEClient,
  type AgentUXConnectionState,
  type AgentUXTransportError,
} from "@agent-ux/transport-sse";

import basicFixture from "../../../fixtures/events/basic-text.events.jsonl?raw";
import scenarioArtifactActionFixture from "../../../fixtures/events/scenarios/artifacts-action-correlation.events.jsonl?raw";
import scenarioAwaitingResumeFixture from "../../../fixtures/events/scenarios/awaiting-resume-heartbeat.events.jsonl?raw";
import scenarioMessageStabilityFixture from "../../../fixtures/events/scenarios/message-stability-streaming.events.jsonl?raw";
import scenarioReasoningKindsFixture from "../../../fixtures/events/scenarios/reasoning-kinds.events.jsonl?raw";
import scenarioScopedStepsFixture from "../../../fixtures/events/scenarios/scoped-steps-assessment.events.jsonl?raw";
import scenarioToolApprovalFixture from "../../../fixtures/events/scenarios/tool-approval-lifecycle.events.jsonl?raw";
import pauseAssessmentFixture from "../../../fixtures/events/pause-assessment.events.jsonl?raw";
import reasoningPolicyFixture from "../../../fixtures/events/reasoning-policy.events.jsonl?raw";
import researchWorkflowFixture from "../../../fixtures/events/research-workflow-console.events.jsonl?raw";
import runtimeMixedFixture from "../../../fixtures/events/runtime-mixed.events.jsonl?raw";
import uiArtifactFixture from "../../../fixtures/events/ui-artifact-form.events.jsonl?raw";
import {
  AgentTimelineView,
  type AgentUXArtifactActionRequest,
  type AgentUXToolApprovalRequest,
} from "./AgentTimelineView";
import {
  filterEventRows,
  inspectAgentUXEvents,
  parseInspectorEventStream,
  type InspectorEventFilter,
} from "./inspector";

const scenarioFixtureSources = [
  {
    id: "scenario-reasoning-kinds",
    label: "Reasoning kinds",
    raw: scenarioReasoningKindsFixture,
  },
  {
    id: "scenario-scoped-steps",
    label: "Scoped steps + warning",
    raw: scenarioScopedStepsFixture,
  },
  {
    id: "scenario-tool-approval",
    label: "Tool lifecycle + approval",
    raw: scenarioToolApprovalFixture,
  },
  {
    id: "scenario-message-stability",
    label: "Message stability + caret",
    raw: scenarioMessageStabilityFixture,
  },
  {
    id: "scenario-artifact-action",
    label: "Artifact action correlation",
    raw: scenarioArtifactActionFixture,
  },
  {
    id: "scenario-awaiting-resume",
    label: "Awaiting input + resume",
    raw: scenarioAwaitingResumeFixture,
  },
] as const;

const referenceFixtureSources = [
  {
    id: "research-workflow",
    label: "Research workflow",
    raw: researchWorkflowFixture,
  },
  {
    id: "pause-assessment",
    label: "Pause assessment",
    raw: pauseAssessmentFixture,
  },
  {
    id: "reasoning-policy",
    label: "Reasoning policy",
    raw: reasoningPolicyFixture,
  },
  {
    id: "runtime-mixed",
    label: "Runtime mixed",
    raw: runtimeMixedFixture,
  },
  {
    id: "ui-artifact",
    label: "UI artifact",
    raw: uiArtifactFixture,
  },
  {
    id: "basic-text",
    label: "Basic text",
    raw: basicFixture,
  },
] as const;

const fixtureGroups = [
  { label: "Scenario micro fixtures", sources: scenarioFixtureSources },
  { label: "Reference fixtures", sources: referenceFixtureSources },
] as const;

const fixtureSources = [...scenarioFixtureSources, ...referenceFixtureSources] as const;

type FixtureId = typeof fixtureSources[number]["id"] | "pasted" | "live";

const defaultSingleEventText = JSON.stringify(
  {
    protocol: "agent-ux",
    version: "0.1",
    id: "evt_manual_heartbeat",
    runId: "scenario_reasoning_kinds",
    seq: 99,
    type: "heartbeat",
    ts: 1760000499000,
    payload: { serverTime: 1760000499000 },
  },
  null,
  2,
);

const visibilityOptions: Array<InspectorEventFilter["visibility"]> = [
  "all",
  "default",
  "user",
  "developer",
  "debug",
  "hidden",
];

export function AgentRunInspectorApp() {
  const runtime = useAgentUXRuntime();
  const abortControllerRef = useRef<AbortController | undefined>(undefined);
  const clientSeqRef = useRef(0);
  const [events, setEvents] = useState<AgentUXEvent[]>(() =>
    parseInspectorEventStream(scenarioReasoningKindsFixture)
  );
  const [eventStreamText, setEventStreamText] = useState(scenarioReasoningKindsFixture);
  const [singleEventText, setSingleEventText] = useState(defaultSingleEventText);
  const [selectedFixture, setSelectedFixture] = useState<FixtureId>("scenario-reasoning-kinds");
  const [selectedRunId, setSelectedRunId] = useState<string | undefined>("scenario_reasoning_kinds");
  const [typeFilter, setTypeFilter] = useState<AgentUXEventType | "all">("all");
  const [visibilityFilter, setVisibilityFilter] = useState<InspectorEventFilter["visibility"]>("all");
  const [liveUrl, setLiveUrl] = useState("");
  const [localError, setLocalError] = useState<string | undefined>();
  const [connection, setConnection] = useState<AgentUXConnectionState | undefined>();
  const [transportError, setTransportError] = useState<AgentUXTransportError | undefined>();
  const [liveRunning, setLiveRunning] = useState(false);
  const [clientEvents, setClientEvents] = useState<AgentUXClientEvent[]>([]);

  const preliminaryInspection = useMemo(() => inspectAgentUXEvents(events, {
    runId: selectedRunId,
    policy: {
      reasoning: { show: "thinking" },
      visibility: { show: "debug" },
      tool: { showArgs: "debug", showResult: "full" },
      error: { showDeveloperMessage: true, showRawError: false },
    },
  }), [events, selectedRunId]);
  const effectiveRunId = selectedRunId && preliminaryInspection.state.runs[selectedRunId]
    ? selectedRunId
    : preliminaryInspection.viewModel.runId;
  const viewModelOptions = useMemo(() => ({
    runId: effectiveRunId,
    policy: {
      reasoning: { show: "thinking" as const },
      visibility: { show: "debug" as const },
      tool: { showArgs: "debug" as const, showResult: "full" as const },
      error: { showDeveloperMessage: true, showRawError: false },
    },
  }), [effectiveRunId]);
  const viewModel = useAgentUXViewModel(runtime, viewModelOptions);
  const messageSplit = useAgentUXMessageSplit(viewModel.visibleMessages);
  const scopedTimeline = useMemo(() => groupTimelineByScope(viewModel.timeline), [viewModel.timeline]);
  const inspection = useMemo(() => inspectAgentUXEvents(events, {
    runId: effectiveRunId,
    policy: viewModelOptions.policy,
  }), [events, effectiveRunId, viewModelOptions.policy]);
  const availableRunIds = useMemo(
    () => Object.keys(inspection.state.runs).sort(),
    [inspection.state.runs],
  );
  const availableTypes = useMemo(() => {
    const types = Array.from(new Set(events.map((event) => event.type))).sort();
    return ["all", ...types] as Array<AgentUXEventType | "all">;
  }, [events]);
  const filteredEventRows = useMemo(
    () => filterEventRows(inspection.eventRows, {
      type: typeFilter,
      visibility: visibilityFilter,
    }),
    [inspection.eventRows, typeFilter, visibilityFilter],
  );
  const errors = [
    localError,
    transportError ? `${transportError.code}: ${transportError.message}` : undefined,
  ].filter((message): message is string => Boolean(message));

  useEffect(() => {
    runtime.replay(events);
  }, [events, runtime]);

  function loadFixture(fixtureId: FixtureId): void {
    const fixture = fixtureSources.find((source) => source.id === fixtureId);
    if (!fixture) {
      return;
    }
    const parsedEvents = parseInspectorEventStream(fixture.raw);
    setSelectedFixture(fixture.id);
    setEventStreamText(fixture.raw);
    setEvents(parsedEvents);
    setSelectedRunId(defaultRunId(parsedEvents));
    setLocalError(undefined);
    setTransportError(undefined);
  }

  function applyPastedStream(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    try {
      const parsedEvents = parseInspectorEventStream(eventStreamText);
      setEvents(parsedEvents);
      setSelectedFixture("pasted");
      setSelectedRunId(defaultRunId(parsedEvents));
      setLocalError(undefined);
      setTransportError(undefined);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Could not parse event stream.");
    }
  }

  function injectSingleEvent(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    try {
      const nextEvent = parseAgentUXEvent(singleEventText);
      setEvents((previous) => [...previous, nextEvent]);
      setEventStreamText((previous) => {
        const prefix = previous.trimEnd();
        return `${prefix}${prefix.length > 0 ? "\n" : ""}${JSON.stringify(nextEvent)}\n`;
      });
      setSelectedFixture("pasted");
      setSelectedRunId((previous) => previous ?? nextEvent.runId);
      setLocalError(undefined);
      setTransportError(undefined);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Could not parse single Agent UX event.");
    }
  }

  async function startLiveSSE(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const url = liveUrl.trim();
    if (url.length === 0 || liveRunning) {
      return;
    }

    setSelectedFixture("live");
    setEvents([]);
    setEventStreamText("");
    setSelectedRunId(undefined);
    setLocalError(undefined);
    setTransportError(undefined);
    setLiveRunning(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    const client = new AgentUXSSEClient({
      url,
      heartbeatTimeoutMs: 30_000,
      modelStallTimeoutMs: 15_000,
      onEvent(nextEvent) {
        setEvents((previous) => [...previous, nextEvent]);
        setEventStreamText((previous) => `${previous}${JSON.stringify(nextEvent)}\n`);
      },
      onConnectionChange(nextConnection) {
        setConnection(nextConnection);
      },
      onError(error) {
        setTransportError(error);
      },
    });

    const request = client.open();
    try {
      const response = await fetch(request.url, {
        method: "GET",
        headers: request.headers,
        signal: abortController.signal,
      });
      if (!response.ok) {
        throw new Error(`SSE endpoint returned HTTP ${response.status}.`);
      }
      if (!response.body) {
        throw new Error("SSE endpoint returned an empty response body.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      try {
        while (true) {
          const result = await reader.read();
          if (result.done) {
            break;
          }
          client.consume(decoder.decode(result.value, { stream: true }));
        }
        const tail = decoder.decode();
        if (tail.length > 0) {
          client.consume(tail);
        }
      } finally {
        reader.releaseLock();
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setLocalError(error instanceof Error ? error.message : "Live SSE stream failed.");
      }
    } finally {
      client.close();
      abortControllerRef.current = undefined;
      setLiveRunning(false);
    }
  }

  function stopLiveSSE(): void {
    abortControllerRef.current?.abort();
    abortControllerRef.current = undefined;
    setLiveRunning(false);
  }

  function submitToolApproval(request: AgentUXToolApprovalRequest): void {
    if (!request.correlationId) {
      setLocalError("Cannot submit tool approval without the awaiting_approval correlationId.");
      return;
    }

    const clientSeq = clientSeqRef.current + 1;
    clientSeqRef.current = clientSeq;
    const clientEvent = agentUXClientEventBuilders.toolCallApprovalSubmitted(
      {
        id: `client_evt_${clientSeq}`,
        clientId: "agent-run-inspector",
        clientSeq,
        ts: Date.now(),
        target: { kind: "tool", id: request.toolCallId },
        correlationId: request.correlationId,
      },
      { approved: request.approved },
    );
    setClientEvents((previous) => [clientEvent, ...previous].slice(0, 8));
    setLocalError(undefined);
  }

  function submitArtifactAction(request: AgentUXArtifactActionRequest): void {
    if (!request.correlationId) {
      setLocalError("Cannot submit artifact action without the action correlationId.");
      return;
    }

    const clientSeq = clientSeqRef.current + 1;
    clientSeqRef.current = clientSeq;
    const clientEvent = agentUXClientEventBuilders.artifactActionSubmitted(
      {
        id: `client_evt_${clientSeq}`,
        clientId: "agent-run-inspector",
        clientSeq,
        ts: Date.now(),
        target: { kind: "artifact", id: request.artifactId },
        correlationId: request.correlationId,
      },
      {
        actionId: request.actionId,
        value: request.value,
        metadata: { correlationId: request.correlationId },
      },
    );
    setClientEvents((previous) => [clientEvent, ...previous].slice(0, 8));
    setLocalError(undefined);
  }

  return (
    <main className="inspector-shell">
      <section className="workspace">
        <header className="topbar">
          <div>
            <h1>Agent Run Inspector</h1>
            <p>Canonical replay, runtime state, and render-core projection</p>
          </div>
          <div className="status-stack" aria-label="Run status">
            <span data-status={viewModel.status}>{viewModel.status}</span>
            <strong>{inspection.runSummary.lastSeq} seq</strong>
          </div>
        </header>

        <section className="control-strip" aria-label="Replay controls">
          <label>
            Fixture
            <select
              value={selectedFixture}
              onChange={(event) => loadFixture(event.currentTarget.value as FixtureId)}
            >
              {fixtureGroups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.sources.map((fixture) => (
                    <option key={fixture.id} value={fixture.id}>{fixture.label}</option>
                  ))}
                </optgroup>
              ))}
              <option value="pasted">Pasted stream</option>
              <option value="live">Live SSE</option>
            </select>
          </label>
          <label>
            Run
            <select
              value={effectiveRunId ?? ""}
              onChange={(event) => setSelectedRunId(event.currentTarget.value || undefined)}
            >
              {availableRunIds.length === 0 ? <option value="">No run</option> : null}
              {availableRunIds.map((runId) => (
                <option key={runId} value={runId}>{runId}</option>
              ))}
            </select>
          </label>
          <label>
            Event type
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.currentTarget.value as AgentUXEventType | "all")}
            >
              {availableTypes.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
          <label>
            Visibility
            <select
              value={visibilityFilter}
              onChange={(event) =>
                setVisibilityFilter(event.currentTarget.value as AgentUXVisibility | "default" | "all")
              }
            >
              {visibilityOptions.map((visibility) => (
                <option key={visibility} value={visibility}>{visibility}</option>
              ))}
            </select>
          </label>
        </section>

        {errors.length > 0 ? (
          <section className="error-box" aria-live="polite">
            {errors.map((error) => <div key={error}>{error}</div>)}
          </section>
        ) : null}

        <section className="summary-grid" aria-label="Runtime summary">
          <Metric label="Run" value={inspection.runSummary.runId ?? "-"} />
          <Metric label="Status" value={viewModel.status} />
          <Metric label="Messages" value={inspection.runSummary.messageCount} />
          <Metric label="Steps" value={inspection.runSummary.stepCount} />
          <Metric label="Reasoning" value={inspection.runSummary.reasoningCount} />
          <Metric label="Tools" value={inspection.runSummary.toolCount} />
          <Metric label="Artifacts" value={inspection.runSummary.artifactCount} />
          <Metric label="Patches" value={inspection.runSummary.patchCount} />
        </section>

        <AgentTimelineView
          viewModel={viewModel}
          scopedTimeline={scopedTimeline}
          onToolApproval={submitToolApproval}
          onArtifactAction={submitArtifactAction}
        />

        <section className="main-grid">
          <Panel title="Render-core timeline">
            {viewModel.timeline.length === 0 ? (
              <EmptyState text="No timeline items" />
            ) : (
              <div className="timeline-list">
                {viewModel.timeline.map((item) => renderTimelineItem(item))}
              </div>
            )}
          </Panel>

          <Panel title="Scoped steps">
            {scopedTimeline.length === 0 ? (
              <EmptyState text="No scoped steps" />
            ) : (
              <div className="scope-tree">
                {scopedTimeline.map((node) => renderScopedNode(node))}
              </div>
            )}
          </Panel>

          <Panel title="Awaiting input">
            {viewModel.awaitingInput ? (
              <div className="key-values">
                <span>Reason</span>
                <strong>{viewModel.awaitingInput.reason}</strong>
                <span>Message</span>
                <strong>{viewModel.awaitingInput.message ?? "-"}</strong>
                <span>Resume</span>
                <strong>{viewModel.awaitingInput.resume?.allowed ? "allowed" : "blocked"}</strong>
                <span>Prompt</span>
                <strong>{viewModel.awaitingInput.resume?.prompt ?? "-"}</strong>
              </div>
            ) : (
              <EmptyState text="Run is not awaiting input" />
            )}
          </Panel>

          <Panel title="Assessment">
            <AssessmentView assessment={viewModel.assessment} />
          </Panel>

          <Panel title="Heartbeat context">
            <JsonBlock value={inspection.runSummary.heartbeatContext ?? null} />
          </Panel>

          <Panel title="State preview">
            <StatePreview inspection={inspection} />
          </Panel>

          <Panel title="Reasoning privacy audit">
            <PrivacyAudit inspection={inspection} />
          </Panel>

          <Panel title="React message split">
            <div className="split-grid">
              <div>
                <h3>Historical</h3>
                {messageSplit.historical.length === 0 ? (
                  <EmptyState text="No historical messages" />
                ) : (
                  messageSplit.historical.map((message) => (
                    <p key={message.id}>{message.id}: {message.text}</p>
                  ))
                )}
              </div>
              <div>
                <h3>Active</h3>
                {messageSplit.active ? (
                  <p>{messageSplit.active.id}: {messageSplit.active.text}</p>
                ) : (
                  <EmptyState text="No active message" />
                )}
              </div>
            </div>
          </Panel>
        </section>

        <Panel title="Canonical events">
          <EventTable rows={filteredEventRows} />
        </Panel>
      </section>

      <aside className="input-rail">
        <form className="source-panel" onSubmit={applyPastedStream}>
          <div className="panel-heading">
            <h2>Event stream</h2>
            <button type="submit">Replay</button>
          </div>
          <textarea
            value={eventStreamText}
            spellCheck={false}
            onChange={(event) => setEventStreamText(event.currentTarget.value)}
          />
        </form>

        <form className="source-panel compact" onSubmit={(event) => void startLiveSSE(event)}>
          <div className="panel-heading">
            <h2>Live SSE</h2>
            <button type="submit" disabled={liveRunning}>Open</button>
          </div>
          <input
            value={liveUrl}
            autoComplete="off"
            placeholder="https://localhost/run-stream"
            onChange={(event) => setLiveUrl(event.currentTarget.value)}
          />
          <div className="button-row">
            <button type="button" disabled={!liveRunning} onClick={stopLiveSSE}>Stop</button>
            <span>{connectionLabel(connection)}</span>
          </div>
        </form>

        <details className="source-panel compact event-inject-panel">
          <summary>Single-event inject</summary>
          <form onSubmit={injectSingleEvent}>
            <textarea
              value={singleEventText}
              spellCheck={false}
              onChange={(event) => setSingleEventText(event.currentTarget.value)}
            />
            <button type="submit">Inject</button>
          </form>
        </details>

        <section className="source-panel compact">
          <h2>Inspector findings</h2>
          <ul className="findings-list">
            {inspection.findings.map((finding) => (
              <li key={`${finding.code}:${finding.seq ?? finding.target?.id ?? finding.message}`}>
                <strong>{finding.severity}</strong>
                <code>{finding.code}</code>
                <span>{finding.message}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="source-panel compact">
          <h2>Client events</h2>
          {clientEvents.length === 0 ? (
            <EmptyState text="No client events submitted" />
          ) : (
            <JsonBlock value={clientEvents} />
          )}
        </section>
      </aside>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state">{text}</div>;
}

function AssessmentView({ assessment }: { assessment: AgentUXAssessment | undefined }) {
  if (!assessment) {
    return <EmptyState text="No assessment" />;
  }

  return (
    <div className="assessment">
      <strong>{assessment.outcome}</strong>
      <p>{assessment.summary}</p>
      {assessment.detail ? <p>{assessment.detail}</p> : null}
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
    </div>
  );
}

function StatePreview({ inspection }: { inspection: ReturnType<typeof inspectAgentUXEvents> }) {
  return (
    <div className="state-preview">
      <h3>Current</h3>
      <JsonBlock value={inspection.statePreview.current ?? null} />
      <h3>Patches</h3>
      {inspection.statePreview.patches.length === 0 ? (
        <EmptyState text="No state patches" />
      ) : (
        <JsonBlock value={inspection.statePreview.patches} />
      )}
    </div>
  );
}

function PrivacyAudit({ inspection }: { inspection: ReturnType<typeof inspectAgentUXEvents> }) {
  const audit = inspection.privacyAudit;
  return (
    <div className="privacy-audit" data-leaked={audit.leaked || undefined}>
      <div className="audit-status">{audit.leaked ? "Leak detected" : "Pass"}</div>
      <div className="key-values">
        <span>Private continuations</span>
        <strong>{audit.privateContinuationCount}</strong>
        <span>Private-only ids</span>
        <strong>{audit.privateOnlyReasoningIds.length}</strong>
        <span>Leaked values</span>
        <strong>{audit.leakedPrivateValues.length}</strong>
        <span>Leaked ids</span>
        <strong>{audit.leakedPrivateOnlyIds.length}</strong>
      </div>
    </div>
  );
}

function EventTable({ rows }: { rows: ReturnType<typeof filterEventRows> }) {
  if (rows.length === 0) {
    return <EmptyState text="No events match the filters" />;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Seq</th>
            <th>Type</th>
            <th>Visibility</th>
            <th>Run</th>
            <th>Payload</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.runId}:${row.seq}:${row.id}`}>
              <td>{row.seq}</td>
              <td>{row.type}</td>
              <td>{row.visibility ?? "default"}</td>
              <td>{row.runId}</td>
              <td><code>{row.payloadSummary}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderTimelineItem(item: AgentUXTimelineItem) {
  switch (item.kind) {
    case "message":
      return (
        <article className="timeline-item" data-kind={item.kind} key={`${item.kind}:${item.id}`}>
          <header><strong>{item.role}</strong><span>{item.streaming ? "streaming" : "finished"}</span></header>
          <p>{item.text}</p>
        </article>
      );
    case "reasoning":
      return (
        <article className="timeline-item" data-kind={item.kind} key={`${item.kind}:${item.id}`}>
          <header><strong>{item.label ?? item.id}</strong><span>{item.status}</span></header>
          <p>{item.summary ?? "Status only"}</p>
        </article>
      );
    case "step":
      return (
        <article className="timeline-item" data-kind={item.kind} key={`${item.kind}:${item.id}`}>
          <header><strong>{item.label}</strong><span>{item.status}</span></header>
          <p>{item.summary ?? item.scope?.kind ?? "step"}</p>
        </article>
      );
    case "tool":
      return (
        <article className="timeline-item" data-kind={item.kind} key={`${item.kind}:${item.id}`}>
          <header><strong>{item.title}</strong><span>{item.status}</span></header>
          <p>{item.preview ?? item.name}</p>
        </article>
      );
    case "artifact":
      return (
        <article className="timeline-item" data-kind={item.kind} key={`${item.kind}:${item.id}`}>
          <header><strong>{item.title ?? item.id}</strong><span>{item.status}</span></header>
          <p>{item.artifactKind}{item.uri ? ` · ${item.uri}` : ""}</p>
        </article>
      );
    case "error":
      return (
        <article className="timeline-item" data-kind={item.kind} key={`${item.kind}:${item.id}`}>
          <header><strong>{item.code}</strong><span>{item.retryable ? "retryable" : "final"}</span></header>
          <p>{item.message}</p>
        </article>
      );
  }
}

function renderScopedNode(node: AgentUXScopedTimelineNode) {
  if (node.item.kind !== "step") {
    return null;
  }

  return (
    <div className="scope-node" key={node.item.id}>
      <div>
        <strong>{node.item.label}</strong>
        <span>{node.item.scope?.kind ?? "step"} {node.item.status}</span>
      </div>
      {node.children.length > 0 ? (
        <div className="scope-children">
          {node.children.map((child) => renderScopedNode(child))}
        </div>
      ) : null}
    </div>
  );
}

function JsonBlock({ value }: { value: unknown }) {
  return <pre className="json-block">{JSON.stringify(value, null, 2)}</pre>;
}

function defaultRunId(events: readonly AgentUXEvent[]): string | undefined {
  return events[0]?.runId;
}

function connectionLabel(connection: AgentUXConnectionState | undefined): string {
  if (!connection) {
    return "idle";
  }
  if (connection.stall) {
    return `${connection.stall.kind} stalled`;
  }
  return connection.status;
}
