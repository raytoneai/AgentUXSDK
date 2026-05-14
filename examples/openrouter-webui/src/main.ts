import type { AgentUXEvent } from "@agent-ux/protocol";
import {
  createAgentUXViewModel,
  type AgentUXTimelineItem,
} from "@agent-ux/render-core";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import {
  AgentUXSSEClient,
  type AgentUXConnectionState,
  type AgentUXTransportError,
} from "@agent-ux/transport-sse";

import "./app.css";

const form = byId<HTMLFormElement>("run-form");
const promptInput = byId<HTMLTextAreaElement>("prompt-input");
const modelInput = byId<HTMLInputElement>("model-input");
const demoToolInput = byId<HTMLInputElement>("demo-tool-input");
const runButton = byId<HTMLButtonElement>("run-button");
const stopButton = byId<HTMLButtonElement>("stop-button");
const resumeButton = byId<HTMLButtonElement>("resume-button");
const connectionStatus = byId<HTMLDivElement>("connection-status");
const runStatus = byId<HTMLElement>("run-status");
const lastSeqNode = byId<HTMLElement>("last-seq");
const runIdNode = byId<HTMLElement>("run-id");
const errorArea = byId<HTMLElement>("error-area");
const timelineNode = byId<HTMLElement>("timeline");
const reasoningState = byId<HTMLElement>("reasoning-state");
const toolState = byId<HTMLElement>("tool-state");
const artifactState = byId<HTMLElement>("artifact-state");
const eventLog = byId<HTMLElement>("event-log");

const runtime = createAgentUXRuntime();

let abortController: AbortController | undefined;
let connection: AgentUXConnectionState | undefined;
let events: AgentUXEvent[] = [];
let localError: string | undefined;
let transportError: AgentUXTransportError | undefined;
let currentRunId: string | undefined;
let lastSeq: number | undefined;
let running = false;

runtime.subscribe(render);
render();

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void startRun({ resume: false });
});

stopButton.addEventListener("click", () => {
  abortController?.abort();
  running = false;
  render();
});

resumeButton.addEventListener("click", () => {
  if (currentRunId) {
    void startRun({ resume: true });
  }
});

async function startRun(options: { resume: boolean }): Promise<void> {
  if (running) {
    return;
  }

  localError = undefined;
  transportError = undefined;

  if (!options.resume) {
    runtime.reset();
    events = [];
    currentRunId = undefined;
    lastSeq = undefined;
  }

  running = true;
  abortController = new AbortController();
  render();

  const client = new AgentUXSSEClient({
    url: "/api/runs",
    runId: options.resume ? currentRunId : undefined,
    lastSeq: options.resume ? lastSeq : undefined,
    heartbeatTimeoutMs: 20_000,
    modelStallTimeoutMs: 12_000,
    onEvent(event) {
      currentRunId = event.runId;
      lastSeq = event.seq;
      events = [...events, event].slice(-80);
      runtime.dispatch(event);
    },
    onConnectionChange(nextConnection) {
      connection = nextConnection;
      render();
    },
    onError(error) {
      transportError = error;
      render();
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
          prompt: promptInput.value,
          model: modelInput.value,
          demoTool: demoToolInput.checked,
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
      localError = error instanceof Error ? error.message : "Unknown stream error.";
    }
  } finally {
    running = false;
    abortController = undefined;
    client.close();
    render();
  }
}

function render(): void {
  const viewModel = createAgentUXViewModel(runtime.getState(), {
    policy: {
      reasoning: { show: "summary" },
      error: { showDeveloperMessage: false, showRawError: false },
    },
  });

  connectionStatus.textContent = connectionLabel(connection);
  connectionStatus.dataset.status = connection?.status ?? "idle";
  runStatus.textContent = viewModel.status;
  lastSeqNode.textContent = lastSeq === undefined ? "-" : String(lastSeq);
  runIdNode.textContent = currentRunId ?? viewModel.runId ?? "-";

  runButton.disabled = running;
  stopButton.disabled = !running;
  resumeButton.disabled = running || !currentRunId || lastSeq === undefined;

  renderErrors(viewModel.errors);
  renderTimeline(viewModel.timeline);
  renderSideState(viewModel.timeline);
  eventLog.textContent = events.map((event) => JSON.stringify(event, null, 2)).join("\n\n");
}

function renderErrors(errors: ReturnType<typeof createAgentUXViewModel>["errors"]): void {
  const messages = [
    localError,
    transportError ? `${transportError.code}: ${transportError.message}` : undefined,
    ...errors.map((error) => error.message),
  ].filter((message): message is string => Boolean(message));

  errorArea.hidden = messages.length === 0;
  errorArea.replaceChildren(...messages.map((message) => {
    const node = document.createElement("div");
    node.textContent = message;
    return node;
  }));
}

function renderTimeline(items: AgentUXTimelineItem[]): void {
  const messageItems = items.filter((item) => item.kind === "message");
  if (messageItems.length === 0) {
    timelineNode.className = "timeline empty";
    timelineNode.textContent = "No messages";
    return;
  }

  timelineNode.className = "timeline";
  timelineNode.replaceChildren(...messageItems.map((item) => {
    const article = document.createElement("article");
    article.className = "message";
    if (item.streaming) {
      article.dataset.streaming = "true";
    }

    const meta = document.createElement("div");
    meta.className = "message-meta";
    meta.textContent = item.streaming ? "Assistant streaming" : "Assistant";
    article.append(meta);

    for (const segment of item.segments) {
      if (segment.kind === "code") {
        const pre = document.createElement("pre");
        pre.className = segment.stable ? "code stable" : "code streaming";
        const code = document.createElement("code");
        code.textContent = segment.text;
        pre.append(code);
        article.append(pre);
      } else {
        const paragraph = document.createElement("p");
        paragraph.textContent = segment.text || item.text;
        article.append(paragraph);
      }
    }

    return article;
  }));
}

function renderSideState(items: AgentUXTimelineItem[]): void {
  const reasoning = items.filter((item) => item.kind === "reasoning");
  const tools = items.filter((item) => item.kind === "tool");
  const artifacts = items.filter((item) => item.kind === "artifact");

  reasoningState.textContent = reasoning.length === 0
    ? "No public reasoning state"
    : reasoning.map((item) => `${item.status}: ${item.summary ?? item.label ?? item.id}`).join("\n");
  toolState.textContent = tools.length === 0
    ? "No tool calls"
    : tools
      .map((item) => `${item.title}: ${item.status}${item.preview ? ` - ${item.preview}` : ""}`)
      .join("\n");
  artifactState.textContent = artifacts.length === 0
    ? "No artifacts"
    : artifacts.map((item) => `${item.title ?? item.id}: ${item.status}`).join("\n");
}

function connectionLabel(value: AgentUXConnectionState | undefined): string {
  if (!value) {
    return "Idle";
  }

  if (value.stall) {
    return `${value.status}: ${value.stall.kind}`;
  }

  return value.status;
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing element #${id}.`);
  }
  return node as T;
}
