import type { AgentUXEvent } from "@agent-ux/protocol";
import {
  createAgentUXViewModel,
  type AgentUXTimelineItem,
  type AgentUXViewModel,
} from "@agent-ux/render-core";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import {
  AgentUXSSEClient,
  type AgentUXConnectionState,
  type AgentUXTransportError,
} from "@agent-ux/transport-sse";

import "./app.css";

type ProviderId = "openrouter" | "lmstudio";

type ModelOption = {
  id: string;
  name: string;
  family: string;
  contextLength: number;
  maxOutputTokens: number;
  capabilities?: string[];
};

type ProviderStatusResponse = {
  provider: "openrouter";
  configured: boolean;
  source: "server-env";
};

type ModelsResponse = {
  provider: "openrouter";
  source: "remote" | "fallback";
  warning?: string;
  models: ModelOption[];
};

const form = byId<HTMLFormElement>("run-form");
const promptInput = byId<HTMLTextAreaElement>("prompt-input");
const providerSelect = byId<HTMLSelectElement>("provider-select");
const modelSelect = byId<HTMLSelectElement>("model-select");
const lmStudioBaseUrlInput = byId<HTMLInputElement>("lmstudio-base-url");
const demoToolInput = byId<HTMLInputElement>("demo-tool-input");
const demoArtifactInput = byId<HTMLInputElement>("demo-artifact-input");
const demoCapabilityInput = byId<HTMLInputElement>("demo-capability-input");
const runButton = byId<HTMLButtonElement>("run-button");
const stopButton = byId<HTMLButtonElement>("stop-button");
const resumeButton = byId<HTMLButtonElement>("resume-button");
const connectionStatus = byId<HTMLElement>("connection-status");
const runStatus = byId<HTMLElement>("run-status");
const lastSeqNode = byId<HTMLElement>("last-seq");
const runIdNode = byId<HTMLElement>("run-id");
const diagnosticSummary = byId<HTMLElement>("diagnostic-summary");
const debugContext = byId<HTMLElement>("debug-context");
const endpointList = byId<HTMLElement>("endpoint-list");
const errorArea = byId<HTMLElement>("error-area");
const chatTranscript = byId<HTMLElement>("chat-transcript");
const eventStream = byId<HTMLElement>("event-stream");
const stateLog = byId<HTMLElement>("state-log");
const viewModelLog = byId<HTMLElement>("viewmodel-log");
const transportLog = byId<HTMLElement>("transport-log");

const runtime = createAgentUXRuntime();

let abortController: AbortController | undefined;
let connection: AgentUXConnectionState | undefined;
let transportError: AgentUXTransportError | undefined;
let events: AgentUXEvent[] = [];
let localError: string | undefined;
let currentRunId: string | undefined;
let lastSeq: number | undefined;
let running = false;
let localRunStatusOverride: string | undefined;
let submittedPrompt: string | undefined;
let submittedProvider: ProviderId | undefined;
let submittedModel: string | undefined;
let submittedModelLabel: string | undefined;
const smoothedMessageText = new Map<string, string>();
let smoothingFrame: number | undefined;
const maxComposerHeight = 160;

runtime.subscribe(render);
promptInput.addEventListener("input", autosizeComposer);
providerSelect.addEventListener("change", () => {
  applyProviderMode();
  void loadModelOptions();
  render();
});
lmStudioBaseUrlInput.addEventListener("change", render);

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-debug-tab]")) {
  button.addEventListener("click", () => selectDebugTab(button.dataset.debugTab ?? "events"));
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void startRun({ resume: false });
});

stopButton.addEventListener("click", () => {
  abortController?.abort();
  running = false;
  localRunStatusOverride = "cancelled";
  connection = connection ? { ...connection, status: "closed", stall: undefined } : { status: "closed" };
  transportError = undefined;
  render();
});

resumeButton.addEventListener("click", () => {
  if (currentRunId) {
    void startRun({ resume: true });
  }
});

applyProviderMode();
autosizeComposer();
void loadModelOptions();
render();

async function startRun(options: { resume: boolean }): Promise<void> {
  if (running) {
    return;
  }

  localError = undefined;
  transportError = undefined;
  localRunStatusOverride = undefined;

  if (!options.resume) {
    runtime.reset();
    events = [];
    currentRunId = undefined;
    lastSeq = undefined;
    submittedPrompt = promptInput.value.trim();
    submittedProvider = selectedProvider();
    submittedModel = modelSelect.value;
    submittedModelLabel = modelSelect.selectedOptions[0]?.textContent ?? submittedModel;
    promptInput.value = "";
    autosizeComposer();
  }

  if (!options.resume && !submittedPrompt) {
    render();
    return;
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
      localRunStatusOverride = undefined;
      transportError = undefined;
      currentRunId = event.runId;
      lastSeq = event.seq;
      events = [...events, event].slice(-500);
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
          prompt: submittedPrompt,
          provider: selectedProvider(),
          model: modelSelect.value,
          lmStudioBaseUrl: lmStudioBaseUrlInput.value,
          demoTool: demoToolInput.checked,
          demoArtifact: demoArtifactInput.checked,
          demoCapability: demoCapabilityInput.checked,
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
  connectionStatus.dataset.status = connection?.stall ? "stalled" : connection?.status ?? "idle";
  runStatus.textContent = localRunStatusOverride ?? viewModel.status;
  lastSeqNode.textContent = lastSeq === undefined ? "-" : String(lastSeq);
  runIdNode.textContent = currentRunId ?? viewModel.runId ?? "-";
  runButton.disabled = running;
  stopButton.disabled = !running;
  resumeButton.disabled = running || !currentRunId || lastSeq === undefined;

  renderErrors(viewModel);
  renderChat(viewModel);
  renderEvents();
  renderStreamRail(viewModel);
  renderDiagnostic(viewModel);
  renderDebugContext(viewModel);
  renderEndpointReference();
  stateLog.textContent = stableJSONStringify(runtime.getState());
  viewModelLog.textContent = stableJSONStringify(viewModel);
  transportLog.textContent = stableJSONStringify({
    provider: submittedProvider ?? selectedProvider(),
    selectedProvider: selectedProvider(),
    model: submittedModel ?? modelSelect.value,
    selectedModel: modelSelect.value,
    modelLabel: submittedModelLabel ?? modelSelect.selectedOptions[0]?.textContent,
    prompt: submittedPrompt,
    connection,
    transportError,
    currentRunId,
    lastSeq,
    endpoint: selectedProvider() === "lmstudio"
      ? `${trimTrailingSlash(lmStudioBaseUrlInput.value)}/chat/completions`
      : "https://openrouter.ai/api/v1/chat/completions",
  });
}

function renderDebugContext(viewModel: AgentUXViewModel): void {
  const requestedModel = submittedModel ?? modelSelect.value;
  const providerModel = providerReportedModel();
  const resolvedAlias = providerModel !== undefined && isResolvedModelAlias(requestedModel, providerModel);
  const mismatch = providerModel !== undefined && providerModel !== requestedModel && !resolvedAlias;
  debugContext.dataset.state = mismatch ? "warning" : resolvedAlias ? "resolved" : "idle";

  const rows = [
    ["Prompt", submittedPrompt ?? "-"],
    ["Requested model", requestedModel || "-"],
    ["Provider model", providerModel ?? "-"],
    ["Run id", currentRunId ?? viewModel.runId ?? "-"],
    ["Events", events.length === 0 ? "0" : `${events.length} retained / seq ${lastSeq ?? "-"}`],
  ];

  const heading = document.createElement("div");
  heading.className = "debug-context-heading";
  heading.textContent = mismatch
    ? "Run context: model mismatch"
    : resolvedAlias
      ? "Run context: resolved model"
      : "Run context";

  const list = document.createElement("dl");
  for (const [label, value] of rows) {
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = value;
    list.append(term, detail);
  }

  debugContext.replaceChildren(heading, list);
}

function providerReportedModel(): string | undefined {
  for (const event of events.slice().reverse()) {
    if (event.type !== "run.finished" && event.type !== "run.started" && event.type !== "run.error") {
      continue;
    }
    const metadata = "metadata" in event.payload ? event.payload.metadata : undefined;
    if (!isRecord(metadata)) {
      continue;
    }
    const provider = metadata.provider;
    if (!isRecord(provider)) {
      continue;
    }
    if (typeof provider.model === "string") {
      return provider.model;
    }
  }
  return undefined;
}

function isResolvedModelAlias(requestedModel: string, providerModel: string): boolean {
  return providerModel === requestedModel || providerModel.startsWith(`${requestedModel}-`);
}

function renderErrors(viewModel: AgentUXViewModel): void {
  const messages = [
    localError,
    transportError ? `${transportError.code}: ${transportError.message}` : undefined,
    ...viewModel.errors.map((error) => `${error.code}: ${error.message}`),
  ].filter((message): message is string => Boolean(message));

  errorArea.hidden = messages.length === 0;
  errorArea.replaceChildren(...messages.map((message) => {
    const node = document.createElement("div");
    node.textContent = message;
    return node;
  }));
}

function renderChat(viewModel: AgentUXViewModel): void {
  const nodes: HTMLElement[] = [];

  if (submittedPrompt) {
    nodes.push(chatBubble("user", submittedPrompt, "You"));
  }

  for (const item of viewModel.timeline) {
    if (item.kind === "message") {
      nodes.push(renderAssistantMessage(item));
    } else if (item.kind === "reasoning") {
      nodes.push(renderReasoningCard(item));
    } else if (item.kind === "tool") {
      nodes.push(renderToolCard(item));
    } else if (item.kind === "artifact") {
      nodes.push(statusBubble("artifact", `${item.title ?? item.id}: ${item.status}`));
    } else if (item.kind === "error") {
      nodes.push(renderErrorMessage(item));
    }
  }

  if (localError && viewModel.errors.length === 0) {
    nodes.push(chatBubble("error", localError, "Error"));
  } else if (transportError && viewModel.errors.length === 0) {
    nodes.push(chatBubble("error", `${transportError.code}: ${transportError.message}`, "Error"));
  }

  if (nodes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "chat-empty";
    empty.textContent = "Ask a question to watch provider chunks become Agent UX events.";
    chatTranscript.replaceChildren(empty);
    return;
  }

  chatTranscript.replaceChildren(...nodes);
  chatTranscript.scrollTop = chatTranscript.scrollHeight;
}

function renderAssistantMessage(item: Extract<AgentUXTimelineItem, { kind: "message" }>): HTMLElement {
  const bubble = chatBubble("assistant", "", item.streaming ? "Assistant streaming" : "Assistant");
  const body = document.createElement("div");
  body.className = "bubble-body";
  const smoothPlainText = item.segments.every((segment) => segment.kind === "text") && item.segments.length <= 1;
  const visibleText = smoothPlainText ? smoothedTextForMessage(item) : item.text;

  for (const segment of item.segments) {
    if (segment.kind === "code") {
      body.append(codeBlock(segment.text, segment.language, segment.stable, item.streaming));
    } else {
      const paragraph = document.createElement("p");
      paragraph.textContent = item.streaming && smoothPlainText ? visibleText : segment.text || item.text;
      body.append(paragraph);
    }
  }

  if (item.streaming) {
    const caret = document.createElement("span");
    caret.className = "streaming-caret";
    body.append(caret);
  }

  bubble.append(body);
  return bubble;
}

function smoothedTextForMessage(item: Extract<AgentUXTimelineItem, { kind: "message" }>): string {
  if (!item.streaming) {
    smoothedMessageText.set(item.id, item.text);
    return item.text;
  }

  const current = smoothedMessageText.get(item.id) ?? "";
  if (current.length < item.text.length && smoothingFrame === undefined) {
    smoothingFrame = window.requestAnimationFrame(() => {
      smoothingFrame = undefined;
      const state = runtime.getState();
      const run = state.activeRunId ? state.runs[state.activeRunId] : undefined;
      for (const message of Object.values(run?.messages ?? {})) {
        const currentText = smoothedMessageText.get(message.messageId) ?? "";
        if (message.status === "streaming" && currentText.length < message.text.length) {
          const diff = message.text.length - currentText.length;
          const step = diff > 400 ? 6 : diff > 100 ? 2 : 1;
          smoothedMessageText.set(message.messageId, message.text.slice(0, currentText.length + step));
        }
      }
      render();
    });
  }

  return current;
}

function codeBlock(text: string, language: string | undefined, stable: boolean, streaming: boolean): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "agent-code-block";

  const chrome = document.createElement("div");
  chrome.className = "code-chrome";

  const title = document.createElement("div");
  title.className = "code-title";
  title.append(codeDot(), codeDot(), codeDot());

  const lang = document.createElement("span");
  lang.className = "code-language";
  lang.textContent = (language ?? "text").toUpperCase();
  title.append(lang);
  chrome.append(title);

  if (streaming && !stable) {
    const badge = document.createElement("span");
    badge.className = "streaming-badge";
    badge.textContent = "STREAMING";
    chrome.append(badge);
  }

  const pre = document.createElement("pre");
  pre.className = segmentClass(stable);
  const code = document.createElement("code");
  code.textContent = text;
  pre.append(code);
  wrapper.append(chrome, pre);
  return wrapper;
}

function segmentClass(stable: boolean): string {
  return stable ? "code stable" : "code streaming";
}

function codeDot(): HTMLElement {
  const node = document.createElement("span");
  node.className = "code-dot";
  return node;
}

function chatBubble(role: "user" | "assistant" | "error", text: string, label: string): HTMLElement {
  const article = document.createElement("article");
  article.className = `chat-bubble ${role}`;

  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  meta.textContent = label;
  article.append(meta);

  if (text) {
    const body = document.createElement("p");
    body.textContent = text;
    article.append(body);
  }

  return article;
}

function renderErrorMessage(item: Extract<AgentUXTimelineItem, { kind: "error" }>): HTMLElement {
  const message = item.code === "429"
    ? "The selected provider is rate limited right now. Try again shortly, choose another model, or configure your own OpenRouter key."
    : item.message;

  return chatBubble("error", message, "Error");
}

function statusBubble(kind: "reasoning" | "tool" | "artifact" | "error", text: string): HTMLElement {
  const node = document.createElement("div");
  node.className = `event-bubble ${kind}`;
  node.textContent = text;
  return node;
}

function renderReasoningCard(item: Extract<AgentUXTimelineItem, { kind: "reasoning" }>): HTMLElement {
  const card = document.createElement("details");
  card.className = "agent-think-card";
  card.open = item.open || item.status !== "done";

  const summary = document.createElement("summary");
  if (item.status !== "done") {
    summary.className = "thinking-shimmer";
  }
  summary.append(statusDot(reasoningTone(item.status)), itemTitle(item.summary ?? item.label ?? "Reasoning"));

  const body = document.createElement("div");
  body.className = "think-body";
  body.textContent = item.summary ?? "Public reasoning status only. Raw chain-of-thought is not rendered.";

  card.append(summary, body);
  return card;
}

function renderToolCard(item: Extract<AgentUXTimelineItem, { kind: "tool" }>): HTMLElement {
  const card = document.createElement("details");
  card.className = `tool-call-card ${toolTone(item.status)}`;
  card.open = item.open || item.status === "awaiting_approval" || item.status === "running";

  const summary = document.createElement("summary");
  summary.append(statusDot(toolTone(item.status)), toolIcon(item.name), itemTitle(item.title));

  const meta = document.createElement("span");
  meta.className = "tool-meta";
  meta.textContent = item.preview ?? item.status;
  summary.append(meta);

  if (item.status === "awaiting_approval") {
    const badge = document.createElement("span");
    badge.className = "approval-badge";
    badge.textContent = "Awaiting approval";
    summary.append(badge);
  }

  const body = document.createElement("div");
  body.className = "tool-body";

  if (item.approval?.prompt) {
    const question = document.createElement("div");
    question.className = "approval-question";
    question.textContent = item.approval.prompt;
    body.append(question);
  }
  if (item.args !== undefined || item.argsText !== undefined) {
    body.append(detailBlock("ARGS", item.args ?? item.argsText));
  }
  if (item.result !== undefined) {
    body.append(detailBlock("RESULT", item.result));
  }
  if (item.progress) {
    const progress = document.createElement("div");
    progress.className = "tool-progress";
    const fill = document.createElement("span");
    const current = item.progress.current ?? 0;
    const total = item.progress.total && item.progress.total > 0 ? item.progress.total : 100;
    fill.style.width = `${Math.min(100, Math.round((current / total) * 100))}%`;
    progress.append(fill);
    body.append(progress);
  }
  if (!body.hasChildNodes()) {
    body.textContent = item.status;
  }

  card.append(summary, body);
  return card;
}

function detailBlock(label: string, value: unknown): HTMLElement {
  const block = document.createElement("div");
  block.className = "detail-block";

  const title = document.createElement("div");
  title.className = "detail-label";
  title.textContent = label;

  const pre = document.createElement("pre");
  pre.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);

  block.append(title, pre);
  return block;
}

function statusDot(tone: string): HTMLElement {
  const dot = document.createElement("span");
  dot.className = `agent-status-dot ${tone}`;
  return dot;
}

function itemTitle(text: string): HTMLElement {
  const node = document.createElement("span");
  node.className = "item-title";
  node.textContent = text;
  return node;
}

function reasoningTone(status: string): string {
  return status === "done" ? "success" : status === "error" ? "danger" : "active";
}

function toolTone(status: string): string {
  if (status === "error") return "danger";
  if (status === "awaiting_approval") return "warning";
  if (status === "success") return "success";
  return "active";
}

function toolIcon(name: string): HTMLElement {
  const icon = document.createElement("span");
  icon.className = "tool-icon";
  const normalized = name.toLowerCase();
  icon.textContent = /web|http|fetch|browse|url/.test(normalized)
    ? "web"
    : /file|read|write|edit|patch/.test(normalized)
      ? "file"
      : /shell|exec|bash|cmd|terminal/.test(normalized)
        ? "sh"
        : "tool";
  return icon;
}

function renderEvents(): void {
  if (events.length === 0) {
    eventStream.className = "event-stream empty-state";
    eventStream.textContent = "No canonical events yet.";
    return;
  }

  eventStream.className = "event-stream";
  eventStream.replaceChildren(...groupEvents(events).map((group) => {
    const row = document.createElement("details");
    row.className = `event-row${group.events.length > 1 ? " event-group" : ""}`;
    row.dataset.eventType = group.type;

    const summary = document.createElement("summary");

    const seq = document.createElement("span");
    seq.className = "event-seq";
    seq.textContent = group.events.length > 1
      ? `#${group.events[0]?.seq}-#${group.events.at(-1)?.seq}`
      : `#${group.events[0]?.seq}`;

    const type = document.createElement("strong");
    type.textContent = group.type;

    const payload = document.createElement("span");
    payload.className = "event-payload";
    payload.textContent = groupSummary(group);

    const detail = document.createElement("pre");
    detail.className = "event-detail";
    detail.textContent = stableJSONStringify(group.events.length === 1 ? group.events[0] : group.events);

    summary.append(seq, type, payload);
    row.append(summary, detail);
    return row;
  }));
}

type EventGroup = {
  type: string;
  events: AgentUXEvent[];
};

function groupEvents(input: AgentUXEvent[]): EventGroup[] {
  const groups: EventGroup[] = [];

  for (const event of input) {
    const previous = groups.at(-1);
    if (previous && shouldCoalesceEvent(previous.type, event.type)) {
      previous.events.push(event);
    } else {
      groups.push({ type: event.type, events: [event] });
    }
  }

  return groups;
}

function shouldCoalesceEvent(previousType: string, nextType: string): boolean {
  if (previousType !== nextType) {
    return false;
  }
  return nextType === "text.delta" ||
    nextType === "tool.call.args.delta" ||
    nextType === "artifact.delta" ||
    nextType === "heartbeat";
}

function groupSummary(group: EventGroup): string {
  if (group.events.length === 1) {
    return eventSummary(group.events[0] as AgentUXEvent);
  }

  if (group.type === "text.delta") {
    const text = group.events
      .map((event) => "delta" in event.payload ? String(event.payload.delta) : "")
      .join("");
    return `${group.events.length} deltas, ${text.length} chars`;
  }

  return `${group.events.length} events`;
}

function renderStreamRail(viewModel: AgentUXViewModel): void {
  const hasEvents = events.length > 0;
  const hasText = viewModel.visibleMessages.length > 0;
  const stages = {
    provider: hasEvents || running,
    adapter: events.some((event) => event.type !== "heartbeat"),
    event: hasEvents,
    runtime: viewModel.status !== "idle",
    render: hasText || viewModel.timeline.length > 0,
  };

  for (const chip of document.querySelectorAll<HTMLElement>(".stream-chip")) {
    const stage = chip.dataset.stage as keyof typeof stages | undefined;
    chip.dataset.active = stage && stages[stage] ? "true" : "false";
  }
}

function renderDiagnostic(viewModel: AgentUXViewModel): void {
  if (localError || transportError) {
    diagnosticSummary.textContent = "Transport or local UI stream failed before the SDK reached a stable terminal state.";
    diagnosticSummary.dataset.state = "error";
    return;
  }

  if (viewModel.errors.length > 0) {
    diagnosticSummary.textContent = `LLM/provider surfaced ${viewModel.errors[0].code}; SDK preserved it as run.error.`;
    diagnosticSummary.dataset.state = "error";
    return;
  }

  if (viewModel.status === "finished") {
    diagnosticSummary.textContent = "SDK event stream reached finished; runtime and render-core agree on the final UI state.";
    diagnosticSummary.dataset.state = "ok";
    return;
  }

  if (connection?.stall) {
    diagnosticSummary.textContent = `${connection.stall.kind} stall detected at the transport layer.`;
    diagnosticSummary.dataset.state = "warning";
    return;
  }

  diagnosticSummary.textContent = running
    ? "Provider stream is active; events should advance through adapter, runtime, and renderer."
    : "Waiting for a run.";
  diagnosticSummary.dataset.state = running ? "pending" : "idle";
}

function renderEndpointReference(): void {
  const provider = selectedProvider();
  const rows = provider === "lmstudio"
    ? [
      ["GET", "/v1/models", "OpenAI-compatible model list"],
      ["POST", "/v1/chat/completions", "OpenAI-compatible streaming chat"],
      ["GET", "/api/v1/models", "LM Studio API model list"],
      ["POST", "/api/v1/chat", "LM Studio API chat"],
      ["POST", "/api/v1/models/load", "LM Studio API model load"],
    ]
    : [
      ["GET", "/api/v1/models", "OpenRouter model catalog"],
      ["POST", "/api/v1/chat/completions", "OpenRouter streaming chat"],
    ];

  endpointList.replaceChildren(...rows.map(([method, path, note]) => {
    const row = document.createElement("div");
    row.className = "endpoint-row";
    row.append(
      endpointPart("method", method),
      endpointPart("path", path),
      endpointPart("note", note),
    );
    return row;
  }));
}

function endpointPart(className: string, text: string): HTMLElement {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

function eventSummary(event: AgentUXEvent): string {
  if (event.type === "text.delta" && "delta" in event.payload) {
    return String(event.payload.delta);
  }
  if ("code" in event.payload) {
    return String(event.payload.code);
  }
  if ("metadata" in event.payload) {
    return "metadata";
  }
  return JSON.stringify(event.payload).slice(0, 120);
}

async function loadModelOptions(): Promise<void> {
  if (selectedProvider() === "lmstudio") {
    renderModelOptions([{
      id: "local-model",
      name: "Loaded LM Studio model",
      family: "LM Studio",
      contextLength: 32768,
      maxOutputTokens: 4096,
      capabilities: ["openai-compatible"],
    }], "local-model");
    return;
  }

  await loadOpenRouterModels();
}

async function loadOpenRouterModels(): Promise<void> {
  const preferred = modelSelect.value || modelSelect.dataset.defaultModel || "";

  try {
    const [_status, response] = await Promise.all([
      fetchJSON<ProviderStatusResponse>("/api/provider-status"),
      fetchJSON<ModelsResponse>("/api/models"),
    ]);
    renderModelOptions(response.models, preferred);
  } catch {
    renderModelOptions([{
      id: modelSelect.dataset.defaultModel ?? "deepseek/deepseek-v4-flash",
      name: "DeepSeek V4 Flash",
      family: "DeepSeek",
      contextLength: 64000,
      maxOutputTokens: 8192,
    }], preferred);
  }
}

function renderModelOptions(models: ModelOption[], preferredModel: string): void {
  if (models.length === 0) {
    return;
  }

  const grouped = new Map<string, ModelOption[]>();
  for (const model of models) {
    const familyModels = grouped.get(model.family) ?? [];
    familyModels.push(model);
    grouped.set(model.family, familyModels);
  }

  const nodes: HTMLElement[] = [];
  for (const [family, familyModels] of grouped) {
    const group = document.createElement("optgroup");
    group.label = family;
    for (const model of familyModels) {
      const option = document.createElement("option");
      option.value = model.id;
      option.textContent = `${model.name} (${model.id})`;
      group.append(option);
    }
    nodes.push(group);
  }

  modelSelect.replaceChildren(...nodes);
  const values = new Set(models.map((model) => model.id));
  modelSelect.value = values.has(preferredModel) ? preferredModel : models[0]?.id ?? "";
}

async function fetchJSON<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json() as Promise<T>;
}

function applyProviderMode(): void {
  const lmStudio = selectedProvider() === "lmstudio";
  lmStudioBaseUrlInput.disabled = !lmStudio;
  demoToolInput.disabled = lmStudio;
  if (lmStudio) {
    demoToolInput.checked = false;
  }
}

function selectDebugTab(name: string): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-debug-tab]")) {
    button.setAttribute("aria-pressed", button.dataset.debugTab === name ? "true" : "false");
  }

  for (const panel of document.querySelectorAll<HTMLElement>("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== name;
  }
}

function selectedProvider(): ProviderId {
  return providerSelect.value === "lmstudio" ? "lmstudio" : "openrouter";
}

function autosizeComposer(): void {
  promptInput.style.height = "auto";
  const nextHeight = Math.min(promptInput.scrollHeight, maxComposerHeight);
  promptInput.style.height = `${nextHeight}px`;
  promptInput.style.overflowY = promptInput.scrollHeight > maxComposerHeight ? "auto" : "hidden";
}

function connectionLabel(value: AgentUXConnectionState | undefined): string {
  if (!value) {
    return "Idle";
  }
  return value.stall ? `${value.status}: ${value.stall.kind}` : value.status;
}

function stableJSONStringify(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function trimTrailingSlash(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing element #${id}.`);
  }
  return node as T;
}
