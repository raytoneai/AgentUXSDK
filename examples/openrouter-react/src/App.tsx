import { FormEvent, useMemo, useRef, useState } from "react";

import type { AgentUXEvent } from "@agent-ux/protocol";
import { useAgentUXRuntime, useAgentUXViewModel } from "@agent-ux/react";
import {
  AgentUXSSEClient,
  type AgentUXConnectionState,
  type AgentUXTransportError,
} from "@agent-ux/transport-sse";

const defaultPrompt =
  "Explain how Agent UX canonical events protect React UI code from provider stream churn.";
const defaultModel = "deepseek/deepseek-v4-flash";
type ReasoningMode = "auto" | "off" | "low" | "medium" | "high" | "budget";

export function OpenRouterReactApp() {
  const runtime = useAgentUXRuntime();
  const viewModel = useAgentUXViewModel(runtime, {
    policy: {
      reasoning: { show: "summary" },
      error: { showDeveloperMessage: false, showRawError: false },
    },
  });
  const abortControllerRef = useRef<AbortController | undefined>(undefined);
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [model, setModel] = useState(defaultModel);
  const [reasoningMode, setReasoningMode] = useState<ReasoningMode>("auto");
  const [reasoningBudget, setReasoningBudget] = useState(512);
  const [excludeReasoning, setExcludeReasoning] = useState(false);
  const [events, setEvents] = useState<AgentUXEvent[]>([]);
  const [connection, setConnection] = useState<AgentUXConnectionState | undefined>();
  const [transportError, setTransportError] = useState<AgentUXTransportError | undefined>();
  const [localError, setLocalError] = useState<string | undefined>();
  const [currentRunId, setCurrentRunId] = useState<string | undefined>();
  const [lastSeq, setLastSeq] = useState<number | undefined>();
  const [running, setRunning] = useState(false);
  const [localRunStatusOverride, setLocalRunStatusOverride] = useState<string | undefined>();

  const errorMessages = useMemo(() => [
    localError,
    transportError ? `${transportError.code}: ${transportError.message}` : undefined,
    ...viewModel.errors.map((error) => error.message),
  ].filter((message): message is string => Boolean(message)), [
    localError,
    transportError,
    viewModel.errors,
  ]);

  async function startRun(options: { resume: boolean }): Promise<void> {
    if (running) {
      return;
    }

    setLocalError(undefined);
    setTransportError(undefined);
    setLocalRunStatusOverride(undefined);

    if (!options.resume) {
      runtime.reset();
      setEvents([]);
      setCurrentRunId(undefined);
      setLastSeq(undefined);
    }

    setRunning(true);
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const client = new AgentUXSSEClient({
      url: "/api/runs",
      runId: options.resume ? currentRunId : undefined,
      lastSeq: options.resume ? lastSeq : undefined,
      heartbeatTimeoutMs: 20_000,
      modelStallTimeoutMs: 12_000,
      onEvent(event) {
        setLocalRunStatusOverride(undefined);
        setTransportError(undefined);
        setCurrentRunId(event.runId);
        setLastSeq(event.seq);
        setEvents((previous) => [...previous, event].slice(-80));
        runtime.dispatch(event);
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
        method: "POST",
        headers: {
          ...request.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(options.resume
          ? { runId: currentRunId }
          : {
            prompt,
            model,
            reasoning: readReasoningRequestPolicy(),
            excludeReasoning: readExcludeReasoning(),
          }),
        signal: abortController.signal,
      });

      if (!response.ok) {
        throw new Error(`Local server returned HTTP ${response.status}.`);
      }
      if (!response.body) {
        throw new Error("Local server returned an empty stream.");
      }

      const reader = response.body.getReader();
      try {
        const decoder = new TextDecoder();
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
        setLocalError(error instanceof Error ? error.message : "Unknown stream error.");
      }
    } finally {
      setRunning(false);
      abortControllerRef.current = undefined;
      client.close();
    }
  }

  function stopRun(): void {
    abortControllerRef.current?.abort();
    setRunning(false);
    setLocalRunStatusOverride("cancelled");
    setTransportError(undefined);
    setConnection((previous) =>
      previous ? { ...previous, status: "closed", stall: undefined } : { status: "closed" },
    );
  }

  function submitRun(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void startRun({ resume: false });
  }

  return (
    <main className="app-shell">
      <section className="run-panel" aria-labelledby="app-title">
        <header className="topbar">
          <div>
            <h1 id="app-title">Agent UX React OpenRouter</h1>
            <p>React hooks over canonical Agent UX state</p>
          </div>
          <div
            id="connection-status"
            className="status-pill"
            data-status={connection?.status ?? "idle"}
          >
            {connectionLabel(connection)}
          </div>
        </header>

        <form id="run-form" className="composer" onSubmit={submitRun}>
          <label htmlFor="prompt-input">Prompt</label>
          <textarea
            id="prompt-input"
            rows={5}
            autoComplete="off"
            value={prompt}
            onChange={(event) => setPrompt(event.currentTarget.value)}
          />

          <label htmlFor="model-input">Model</label>
          <input
            id="model-input"
            value={model}
            autoComplete="off"
            onChange={(event) => setModel(event.currentTarget.value)}
          />

          <fieldset className="reasoning-controls">
            <label htmlFor="reasoning-mode-input">Reasoning</label>
            <select
              id="reasoning-mode-input"
              defaultValue={reasoningMode}
              onChange={(event) => setReasoningMode(event.currentTarget.value as ReasoningMode)}
            >
              <option value="auto">Auto</option>
              <option value="off">Off</option>
              <option value="low">Fast</option>
              <option value="medium">Balanced</option>
              <option value="high">Deep</option>
              <option value="budget">Budget</option>
            </select>

            <label htmlFor="reasoning-budget-input">Budget</label>
            <input
              id="reasoning-budget-input"
              type="number"
              min={1}
              step={1}
              defaultValue={reasoningBudget}
              disabled={reasoningMode !== "budget"}
              onChange={(event) => setReasoningBudget(positiveIntegerValue(
                event.currentTarget.value,
                512,
              ))}
            />

            <label className="toggle-row">
              <input
                id="exclude-reasoning-input"
                type="checkbox"
                defaultChecked={excludeReasoning}
                onChange={(event) => setExcludeReasoning(event.currentTarget.checked)}
              />
              <span>Exclude reasoning</span>
            </label>
          </fieldset>

          <div className="button-row">
            <button id="run-button" type="submit" disabled={running}>Run</button>
            <button id="stop-button" type="button" disabled={!running} onClick={stopRun}>Stop</button>
            <button
              id="resume-button"
              type="button"
              disabled={running || !currentRunId || lastSeq === undefined}
              onClick={() => void startRun({ resume: true })}
            >
              Resume
            </button>
          </div>
        </form>

        <section className="status-grid" aria-label="Run state">
          <div>
            <span>Run</span>
            <strong id="run-status">{localRunStatusOverride ?? viewModel.status}</strong>
          </div>
          <div>
            <span>Last seq</span>
            <strong id="last-seq">{lastSeq === undefined ? "-" : lastSeq}</strong>
          </div>
          <div>
            <span>Run id</span>
            <strong id="run-id">{currentRunId ?? viewModel.runId ?? "-"}</strong>
          </div>
        </section>

        <section id="error-area" className="error-area" hidden={errorMessages.length === 0}>
          {errorMessages.map((message) => (
            <div key={message}>{message}</div>
          ))}
        </section>

        <section className="output-panel" aria-live="polite" aria-label="Assistant output">
          <div id="timeline" className={timelineClassName(viewModel.timeline)}>
            {renderTimeline(viewModel.timeline)}
          </div>
        </section>
      </section>

      <aside className="side-panel">
        <section>
          <h2>Reasoning</h2>
          <div className="empty-state">No public reasoning state</div>
        </section>
        <section>
          <h2>Tools</h2>
          <div className="empty-state">No tool calls</div>
        </section>
        <section>
          <h2>Artifacts</h2>
          <div className="empty-state">No artifacts</div>
        </section>
        <details className="debug-panel" open>
          <summary>Canonical events</summary>
          <pre id="event-log">{events.map((event) => JSON.stringify(event, null, 2)).join("\n\n")}</pre>
        </details>
      </aside>
    </main>
  );
}

function readReasoningRequestPolicy():
  | { mode: "auto" }
  | { mode: "off" }
  | { mode: "effort"; effort: "low" | "medium" | "high" }
  | { mode: "budget"; budget: { maxReasoningTokens: number } } {
  const mode = reasoningModeValue(document.querySelector("#reasoning-mode-input"));
  const budget = positiveIntegerValue(
    document.querySelector<HTMLInputElement>("#reasoning-budget-input")?.value ?? "",
    512,
  );

  switch (mode) {
    case "off":
      return { mode: "off" };
    case "low":
    case "medium":
    case "high":
      return { mode: "effort", effort: mode };
    case "budget":
      return { mode: "budget", budget: { maxReasoningTokens: budget } };
    case "auto":
    default:
      return { mode: "auto" };
  }
}

function readExcludeReasoning(): boolean {
  return document.querySelector<HTMLInputElement>("#exclude-reasoning-input")?.checked === true;
}

function reasoningModeValue(element: Element | null): ReasoningMode {
  const value = element instanceof HTMLSelectElement ? element.value : "auto";
  return value === "off" || value === "low" || value === "medium" ||
    value === "high" || value === "budget"
    ? value
    : "auto";
}

function positiveIntegerValue(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function renderTimeline(timeline: ReturnType<typeof useAgentUXViewModel>["timeline"]) {
  const messages = timeline.filter((item) => item.kind === "message");
  if (messages.length === 0) {
    return "No messages";
  }

  return messages.map((item) => (
    <article className="message" data-streaming={item.streaming || undefined} key={item.id}>
      <div className="message-meta">{item.streaming ? "Assistant streaming" : "Assistant"}</div>
      {item.segments.map((segment, index) => {
        if (segment.kind === "code") {
          return (
            <pre className={segment.stable ? "code stable" : "code streaming"} key={index}>
              <code>{segment.text}</code>
            </pre>
          );
        }

        return <p key={index}>{segment.text || item.text}</p>;
      })}
    </article>
  ));
}

function timelineClassName(timeline: ReturnType<typeof useAgentUXViewModel>["timeline"]): string {
  return timeline.some((item) => item.kind === "message") ? "timeline" : "timeline empty";
}

function connectionLabel(connection: AgentUXConnectionState | undefined): string {
  if (!connection) {
    return "Idle";
  }

  if (connection.stall) {
    return connection.stall.kind === "transport" ? "Transport stalled" : "Model stalled";
  }

  return connection.status;
}
