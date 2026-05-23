import {
  agentUXClientEventBuilders,
  type AgentUXEvent,
  type AgentUXUIAction,
  type AgentUXUIArtifact,
  type AgentUXUIFormField,
} from "@agent-ux/protocol";
import {
  createAgentUXViewModel,
  type AgentUXCapabilityTrayItem,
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

type ProviderId = string;

type WorkbenchDebugTrace = {
  traceId: string;
  runId: string;
  seq?: number;
  stage: "provider.raw" | "adapter.normalized" | "canonical.event";
  ts: number;
  enabledBy: "workbench-debug";
  payload: unknown;
};

type ModelOption = {
  id: string;
  name: string;
  family: string;
  contextLength: number;
  maxOutputTokens: number;
  capabilities?: string[];
};

type ProviderTestResponse = {
  provider: string;
  ok: boolean;
  source: "temporary";
  status?: number;
  message: string;
};

type ModelsResponse = {
  provider: string;
  source: "remote" | "fallback" | "catalog";
  warning?: string;
  models: ModelOption[];
};

const form = byId<HTMLFormElement>("run-form");
const promptInput = byId<HTMLTextAreaElement>("prompt-input");
const providerSelect = byId<HTMLSelectElement>("provider-select");
const modelField = byId<HTMLElement>("model-field");
const modelSelect = byId<HTMLSelectElement>("model-select");
const lmStudioBaseUrlInput = byId<HTMLInputElement>("lmstudio-base-url");
const lmStudioUrlField = byId<HTMLElement>("lmstudio-url-field");
const providerEndpointInput = byId<HTMLInputElement>("provider-endpoint-input");
const providerApiKeyInput = byId<HTMLInputElement>("provider-api-key-input");
const providerModelInput = byId<HTMLInputElement>("provider-model-input");
const providerEndpointField = byId<HTMLElement>("provider-endpoint-field");
const providerApiKeyField = byId<HTMLElement>("provider-api-key-field");
const providerModelField = byId<HTMLElement>("provider-model-field");
const providerTestButton = byId<HTMLButtonElement>("provider-test-button");
const providerTestStatus = byId<HTMLElement>("provider-test-status");
const reasoningModeInput = byId<HTMLSelectElement>("reasoning-mode-input");
const reasoningBudgetInput = byId<HTMLInputElement>("reasoning-budget-input");
const reasoningBudgetField = byId<HTMLElement>("reasoning-budget-field");
const excludeReasoningInput = byId<HTMLInputElement>("exclude-reasoning-input");
const demoToolInput = byId<HTMLInputElement>("demo-tool-input");
const demoArtifactInput = byId<HTMLInputElement>("demo-artifact-input");
const demoCapabilityInput = byId<HTMLInputElement>("demo-capability-input");
// Fake mode controls
const presetInput = byId<HTMLSelectElement>("preset-input");
const reasoningScenarioInput = byId<HTMLSelectElement>("reasoning-scenario-input");
const speedInput = byId<HTMLSelectElement>("speed-input");
const fakeControls = byId<HTMLElement>("fake-controls");
const realProviderControls = byId<HTMLElement>("real-provider-controls");
const demoFlagsRow = byId<HTMLElement>("demo-flags-row");
const providerRawLog = byId<HTMLElement>("provider-raw-log");
const adapterChunksLog = byId<HTMLElement>("adapter-chunks-log");
// Shared workbench view — fake has own select, real has its own
const workbenchViewInput = byId<HTMLSelectElement>("workbench-view-input");
const workbenchViewRealInput = byId<HTMLSelectElement>("workbench-view-real-input");
const runButton = byId<HTMLButtonElement>("run-button");
const stopButton = byId<HTMLButtonElement>("stop-button");
const resumeButton = byId<HTMLButtonElement>("resume-button");
const newChatButton = byId<HTMLButtonElement>("new-chat-button");
const connectionStatus = byId<HTMLElement>("connection-status");
const runStatus = byId<HTMLElement>("run-status");
const lastSeqNode = byId<HTMLElement>("last-seq");
const runIdNode = byId<HTMLElement>("run-id");
const diagnosticSummary = byId<HTMLElement>("diagnostic-summary");
const debugContext = byId<HTMLElement>("debug-context");
const usagePanel = byId<HTMLElement>("usage-panel");
const endpointList = byId<HTMLElement>("endpoint-list");
const errorArea = byId<HTMLElement>("error-area");
const chatTranscript = byId<HTMLElement>("chat-transcript");
const eventStream = byId<HTMLElement>("event-stream");
const stateLog = byId<HTMLElement>("state-log");
const viewModelLog = byId<HTMLElement>("viewmodel-log");
const transportLog = byId<HTMLElement>("transport-log");
const inspectionLog = byId<HTMLElement>("inspection-log");
const inspectionRefreshBtn = byId<HTMLButtonElement>("inspection-refresh-btn");
const eventAutoscroll = byId<HTMLInputElement>("event-autoscroll");
const eventClearBtn = byId<HTMLButtonElement>("event-clear-btn");
const eventDownloadBtn = byId<HTMLButtonElement>("event-download-btn");
const capabilityStateEl = byId<HTMLElement>("capability-state");
const eventLogEl = byId<HTMLElement>("event-log");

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
type SmoothState = { current: string; full: string };
const smoothedMessages = new Map<string, SmoothState>();
let smoothingFrame: number | undefined;
const maxComposerHeight = 160;

// Client identity and pending action deduplication
const clientId = getOrCreateClientId();
let clientSeq = Number(window.localStorage.getItem("agent-ux-client-seq") ?? "0");
const pendingClientActions = new Set<string>();

type ConversationMessage = { role: "user" | "assistant"; content: string };
type RemoteProviderDraft = { endpoint: string; apiKey: string; model: string };
let conversationHistory: ConversationMessage[] = [];
let currentRunCaptured = false;
const introducedItemIds = new Set<string>();
// Preserves user-toggled open/closed state across renderChat rebuilds
const detailsOpenOverride = new Map<string, boolean>();
const eventTimestamps = new Map<number, number>();
let runStartedAt: number | undefined;
let runDurationMs: number | undefined;
let runProviderModel: string | undefined;
let activeProvider: ProviderId = selectedProvider();
const remoteProviderDrafts = new Map<ProviderId, RemoteProviderDraft>();

runtime.subscribe(render);
promptInput.addEventListener("input", autosizeComposer);
providerSelect.addEventListener("change", handleProviderSelectionChange);
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-source-tab]")) {
  button.addEventListener("click", () => {
    providerSelect.value = button.dataset.sourceTab ?? "fake";
    handleProviderSelectionChange();
  });
}
lmStudioBaseUrlInput.addEventListener("change", render);
providerEndpointInput.addEventListener("input", () => {
  saveRemoteProviderDraft();
  resetProviderTestStatus();
  render();
});
providerApiKeyInput.addEventListener("input", () => {
  saveRemoteProviderDraft();
  resetProviderTestStatus();
});
providerModelInput.addEventListener("input", () => {
  saveRemoteProviderDraft();
  resetProviderTestStatus();
  render();
});
providerTestButton.addEventListener("click", () => {
  void testProvider();
});
reasoningModeInput.addEventListener("change", updateReasoningBudgetState);
workbenchViewInput.addEventListener("change", render);
workbenchViewRealInput.addEventListener("change", render);
presetInput.addEventListener("change", () => { applySourceMode(); render(); });
updateReasoningBudgetState();
newChatButton.addEventListener("click", clearConversation);
eventClearBtn.addEventListener("click", () => {
  events = [];
  eventTimestamps.clear();
  renderEvents();
});
eventDownloadBtn.addEventListener("click", downloadEventsJSONL);
inspectionRefreshBtn.addEventListener("click", () => {
  void refreshInspectionBundle();
});
chatTranscript.addEventListener("scroll", () => {
  if (isChatAtBottom()) {
    chatTranscript.querySelector(".jump-latest-btn")?.remove();
  }
});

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

restoreRemoteProviderDraft(activeProvider);
applySourceMode();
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

  const isFake = selectedProvider() === "fake";
  const provider = selectedProvider();
  const isRemote = isRemoteProvider(provider);

  if (!options.resume) {
    runtime.reset();
    events = [];
    eventTimestamps.clear();
    currentRunId = undefined;
    lastSeq = undefined;
    smoothedMessages.clear();
    introducedItemIds.clear();
    detailsOpenOverride.clear();
    runStartedAt = undefined;
    runDurationMs = undefined;
    runProviderModel = undefined;
    currentRunCaptured = false;
    resetSidecarLogs();
    submittedProvider = selectedProvider();
    if (isFake) {
      submittedPrompt = `fake:${presetInput.value}`;
    } else {
      submittedPrompt = promptInput.value.trim();
      promptInput.value = "";
      autosizeComposer();
    }
    submittedModel = selectedModelValue();
    submittedModelLabel = selectedModelLabel();
    newChatButton.hidden = false;
  }

  if (!options.resume && !submittedPrompt && !isFake) {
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
      eventTimestamps.set(event.seq, Date.now());
      runProviderModel = providerModelFromEvent(event) ?? runProviderModel;
      if (event.type === "run.started") {
        runStartedAt = Date.now();
      }
      if (event.type === "run.finished") {
        runDurationMs = runStartedAt !== undefined ? Date.now() - runStartedAt : undefined;
        captureRunToHistory();
        submittedPrompt = undefined;
        currentRunCaptured = true;
        if (event.runId) {
          void fetchAndRenderDebugTraces(event.runId);
        }
        void refreshInspectionBundle();
      } else if (event.type === "run.error") {
        runDurationMs = runStartedAt !== undefined ? Date.now() - runStartedAt : undefined;
        submittedPrompt = undefined;
        currentRunCaptured = true;
        if (event.runId) {
          void fetchAndRenderDebugTraces(event.runId);
        }
        void refreshInspectionBundle();
      }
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
        : isFake
          ? {
            provider: "fake",
            fakePreset: presetInput.value,
            reasoningScenario: reasoningScenarioInput.value,
            speedMultiplier: parseFloat(speedInput.value) || 1,
          }
          : {
            prompt: submittedPrompt,
            provider,
            model: selectedModelValue(),
            lmStudioBaseUrl: lmStudioBaseUrlInput.value,
            providerEndpoint: isRemote ? providerEndpointInput.value : undefined,
            providerApiKey: isRemote ? providerApiKeyInput.value : undefined,
            demoTool: demoToolInput.checked,
            demoArtifact: demoArtifactInput.checked,
            demoCapability: demoCapabilityInput.checked,
            reasoning: provider === "openrouter" ? reasoningRequestPolicy() : undefined,
            excludeReasoning: provider === "openrouter" ? excludeReasoningInput.checked : undefined,
            messages: conversationHistory.length > 0 ? conversationHistory : undefined,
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
  syncWorkbenchViewport();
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
  renderCapabilityState(viewModel.capabilities);
  renderEvents();
  renderStreamRail(viewModel);
  renderDiagnostic(viewModel);
  renderDebugContext(viewModel);
  renderUsage(viewModel);
  renderEndpointReference();
  stateLog.textContent = stableJSONStringify(runtime.getState());
  viewModelLog.textContent = stableJSONStringify(viewModel);
  eventLogEl.textContent = events.map((e) => stableJSONStringify(e)).join("\n\n");
  const isFakeRun = (submittedProvider ?? selectedProvider()) === "fake";
  transportLog.textContent = stableJSONStringify(isFakeRun
    ? {
      provider: "fake",
      preset: presetInput.value,
      reasoningScenario: reasoningScenarioInput.value,
      speed: speedInput.value,
      connection,
      currentRunId,
      lastSeq,
    }
    : {
      provider: submittedProvider ?? selectedProvider(),
      selectedProvider: selectedProvider(),
      model: submittedModel ?? selectedModelValue(),
      selectedModel: selectedModelValue(),
      modelLabel: submittedModelLabel ?? selectedModelLabel(),
      prompt: submittedPrompt,
      connection,
      transportError,
      currentRunId,
      lastSeq,
      endpoint: selectedProviderEndpoint(),
    });
}

function syncWorkbenchViewport(): void {
  if (window.matchMedia("(min-width: 1041px)").matches && (window.scrollX !== 0 || window.scrollY !== 0)) {
    window.scrollTo(0, 0);
  }
}

function renderDebugContext(viewModel: AgentUXViewModel): void {
  const requestedModel = submittedModel ?? selectedModelValue();
  const providerModel = providerReportedModel();
  const resolvedAlias = providerModel !== undefined && (
    isResolvedModelAlias(requestedModel, providerModel) ||
    (submittedProvider === "lmstudio" && requestedModel === "local-model")
  );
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

function renderUsage(viewModel: AgentUXViewModel): void {
  const usage = viewModel.usage;
  if (usage === undefined) {
    usagePanel.hidden = true;
    usagePanel.replaceChildren();
    return;
  }
  const ctx = viewModel.contextWindow;
  const rows: Array<[string, string]> = [];

  if (usage?.inputTokens !== undefined) {
    rows.push(["Input tokens", formatTokenCount(usage.inputTokens)]);
  }
  if (usage?.outputTokens !== undefined) {
    rows.push(["Output tokens", formatTokenCount(usage.outputTokens)]);
  }
  if (usage?.reasoningTokens !== undefined) {
    rows.push(["Reasoning tokens", formatTokenCount(usage.reasoningTokens)]);
  }
  if (usage?.cachedInputTokens !== undefined) {
    rows.push(["Cached input tokens", formatTokenCount(usage.cachedInputTokens)]);
  }
  if (usage?.cacheHitRatio !== undefined) {
    rows.push(["Cache hit ratio", `${(usage.cacheHitRatio * 100).toFixed(1)}%`]);
  }
  if (usage?.totalTokens !== undefined) {
    rows.push(["Total tokens", formatTokenCount(usage.totalTokens)]);
  }
  if (usage?.cost !== undefined) {
    rows.push(["Cost", formatCost(usage.cost, usage.currency)]);
  }
  if (usage?.webSearchRequests !== undefined) {
    rows.push(["Web search requests", formatTokenCount(usage.webSearchRequests)]);
  }
  if (ctx?.utilization !== undefined) {
    rows.push(["Context utilization", `${(ctx.utilization * 100).toFixed(1)}%`]);
  }

  if (rows.length === 0) {
    usagePanel.hidden = true;
    usagePanel.replaceChildren();
    return;
  }

  usagePanel.hidden = false;
  const heading = document.createElement("div");
  heading.className = "debug-context-heading";
  heading.textContent = "Token usage";

  const list = document.createElement("dl");
  for (const [label, value] of rows) {
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = value;
    list.append(term, detail);
  }

  usagePanel.replaceChildren(heading, list);
}

function formatTokenCount(value: number): string {
  return value.toLocaleString("en-US");
}

function formatCost(value: number, currency: string | undefined): string {
  if (currency) {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 6,
      }).format(value);
    } catch {
      return `${value} ${currency}`;
    }
  }
  return value.toString();
}

function providerReportedModel(): string | undefined {
  if (runProviderModel !== undefined) {
    return runProviderModel;
  }
  for (const event of events.slice().reverse()) {
    const model = providerModelFromEvent(event);
    if (model !== undefined) {
      return model;
    }
  }
  return undefined;
}

function providerModelFromEvent(event: AgentUXEvent): string | undefined {
  if (event.type !== "run.finished" && event.type !== "run.started" && event.type !== "run.error") {
    return undefined;
  }
  const metadata = "metadata" in event.payload ? event.payload.metadata : undefined;
  if (!isRecord(metadata)) {
    return undefined;
  }
  const provider = metadata.provider;
  if (!isRecord(provider)) {
    return undefined;
  }
  if (typeof provider.model === "string") {
    return provider.model;
  }
  return undefined;
}

function isResolvedModelAlias(requestedModel: string, providerModel: string): boolean {
  if (providerModel === requestedModel) return true;
  if (!providerModel.startsWith(`${requestedModel}-`)) return false;
  const suffix = providerModel.slice(requestedModel.length + 1);
  return /^\d{8}$/.test(suffix);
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
  const wasAtBottom = isChatAtBottom();
  const hasStreamingOutput = viewModel.timeline.some((item) => item.kind === "message" && item.streaming);

  // Past conversation turns (history from completed runs).
  // When the last run is captured, defer its assistant bubble until after timeline items
  // (reasoning, tools) so the visual order matches the temporal order: user → reasoning → text.
  const historyLen = conversationHistory.length;
  const lastTurnStart = currentRunCaptured && historyLen >= 2 ? historyLen - 2 : historyLen;
  for (let i = 0; i < lastTurnStart; i += 2) {
    const userMsg = conversationHistory[i];
    const assistantMsg = conversationHistory[i + 1];
    if (userMsg) nodes.push(historyUserBubble(userMsg.content));
    if (assistantMsg) nodes.push(historyAssistantBubble(assistantMsg.content));
  }
  const lastUserMsg = currentRunCaptured && historyLen >= 2 ? conversationHistory[historyLen - 2] : undefined;
  const lastAssistantMsg = currentRunCaptured && historyLen >= 2 ? conversationHistory[historyLen - 1] : undefined;
  if (lastUserMsg) {
    if (lastTurnStart > 0) nodes.push(turnSeparator());
    nodes.push(historyUserBubble(lastUserMsg.content));
  }

  // Current in-flight turn (skip user bubble in fake mode)
  if (submittedPrompt && submittedProvider !== "fake") {
    if (conversationHistory.length > 0) nodes.push(turnSeparator());
    nodes.push(chatBubble("user", submittedPrompt, "You"));
  }

  for (const item of viewModel.timeline) {
    // Skip text messages when already captured to history — prevents duplication
    if (currentRunCaptured && item.kind === "message") continue;
    if (item.kind === "message") {
      nodes.push(withEnterAnimation(renderAssistantMessage(item), item.id));
    } else if (item.kind === "reasoning") {
      nodes.push(withEnterAnimation(renderReasoningCard(item), item.id));
    } else if (item.kind === "tool") {
      nodes.push(withEnterAnimation(renderToolCard(item), item.id));
    } else if (item.kind === "artifact") {
      nodes.push(withEnterAnimation(renderArtifactItem(item), item.id));
    } else if (item.kind === "error") {
      nodes.push(withEnterAnimation(renderErrorMessage(item), item.id));
    }
  }

  // Render the last assistant bubble after timeline items (preserves reasoning-before-text order)
  if (lastAssistantMsg) {
    nodes.push(historyAssistantBubble(lastAssistantMsg.content));
  }

  if (localError && viewModel.errors.length === 0) {
    nodes.push(chatBubble("error", localError, "Error"));
  } else if (transportError && viewModel.errors.length === 0) {
    nodes.push(chatBubble("error", `${transportError.code}: ${transportError.message}`, "Error"));
  }

  if (nodes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "chat-empty";
    empty.textContent = submittedProvider === "fake" || selectedProvider() === "fake"
      ? "Select a preset and click Run to inspect the full SDK pipeline."
      : workbenchView() === "flow"
        ? "Run a prompt to inspect provider chunks, canonical events, runtime state, and rendered UI."
        : "Ask a question to watch provider chunks become Agent UX events.";
    chatTranscript.replaceChildren(empty);
    return;
  }

  if (workbenchView() === "flow") {
    nodes.unshift(renderFlowInspector(viewModel));
  }

  chatTranscript.replaceChildren(...nodes);
  if (wasAtBottom) {
    scrollChatToLatest();
  } else if (hasStreamingOutput) {
    chatTranscript.append(jumpToLatestButton());
  }
}

function renderAssistantMessage(item: Extract<AgentUXTimelineItem, { kind: "message" }>): HTMLElement {
  const bubble = chatBubble("assistant", "", item.streaming ? "Assistant streaming" : "Assistant");
  bubble.dataset.itemId = item.id;
  if (item.streaming) {
    bubble.setAttribute("aria-live", "polite");
    bubble.setAttribute("aria-atomic", "false");
  }
  const body = document.createElement("div");
  body.className = "bubble-body md-body";
  const smoothPlainText = item.segments.every((segment) => segment.kind === "text") && item.segments.length <= 1;
  const visibleText = smoothPlainText ? smoothedTextForMessage(item) : item.text;

  for (const segment of item.segments) {
    if (segment.kind === "code") {
      body.append(codeBlock(segment.text, segment.language, segment.stable, item.streaming));
    } else {
      const textContent = item.streaming && smoothPlainText ? visibleText : segment.text || item.text;
      renderMarkdownInto(body, textContent);
    }
  }

  if (item.segments.length === 0 && item.text) {
    renderMarkdownInto(body, visibleText);
  }

  if (item.streaming) {
    const caret = document.createElement("span");
    caret.className = "streaming-caret";
    body.append(caret);
  }

  bubble.append(body);
  return bubble;
}

function isChatAtBottom(): boolean {
  return chatTranscript.scrollHeight - chatTranscript.scrollTop - chatTranscript.clientHeight < 48;
}

function scrollChatToLatest(): void {
  chatTranscript.scrollTop = chatTranscript.scrollHeight;
  chatTranscript.querySelector(".jump-latest-btn")?.remove();
}

function jumpToLatestButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "jump-latest-btn";
  button.textContent = "Jump to latest";
  button.addEventListener("click", scrollChatToLatest);
  return button;
}

function smoothedTextForMessage(item: Extract<AgentUXTimelineItem, { kind: "message" }>): string {
  if (!item.streaming) {
    smoothedMessages.delete(item.id);
    return item.text;
  }

  let state = smoothedMessages.get(item.id);
  if (!state) {
    state = { current: "", full: item.text };
    smoothedMessages.set(item.id, state);
  } else {
    state.full = item.text;
  }

  if (state.current.length < state.full.length && smoothingFrame === undefined) {
    smoothingFrame = window.requestAnimationFrame(() => {
      smoothingFrame = undefined;
      for (const s of smoothedMessages.values()) {
        if (s.current.length > s.full.length) {
          s.current = s.full;
        } else if (s.current.length < s.full.length) {
          const diff = s.full.length - s.current.length;
          const step = diff > 400 ? 6 : diff > 100 ? 2 : 1;
          s.current = s.full.slice(0, s.current.length + step);
        }
      }
      render();
    });
  }

  return state.current;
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
  return chatBubble("error", item.message, "Error");
}

function statusBubble(kind: "reasoning" | "tool" | "artifact" | "error", text: string): HTMLElement {
  const node = document.createElement("div");
  node.className = `event-bubble ${kind}`;
  node.textContent = text;
  return node;
}

function renderReasoningCard(item: Extract<AgentUXTimelineItem, { kind: "reasoning" }>): HTMLElement {
  const card = stableDetails(item.id, item.open || item.status !== "done");
  card.className = "agent-think-card";
  card.dataset.itemId = item.id;

  const summary = document.createElement("summary");
  const icon = document.createElement("span");
  icon.className = `reasoning-icon ${item.status !== "done" ? "spinning" : "sparkle"}`;
  icon.setAttribute("aria-hidden", "true");
  const title = itemTitle(item.summary ?? item.label ?? "Reasoning");
  if (item.status !== "done") {
    title.classList.add("thinking-shimmer");
  }
  summary.append(icon, title, chevronEl());

  const motionWrap = document.createElement("div");
  motionWrap.className = "agent-disclosure-motion";
  const body = document.createElement("div");
  body.className = "think-body";
  const status = document.createElement("div");
  status.className = "think-status";
  status.append(
    labeledValue("Status", item.status),
    labeledValue("Surface", item.summary ? "public summary" : "public status"),
  );
  const copy = document.createElement("p");
  copy.textContent = item.summary
    ? item.summary
    : "Reasoning is visible as protocol-safe status. Hidden/private model reasoning is withheld from the UI.";
  body.append(status, copy);
  if (workbenchView() === "flow") {
    const reasoningEvents = events.filter((event) => event.type.startsWith("reasoning."));
    if (reasoningEvents.length > 0) {
      body.append(detailBlock("REASONING EVENTS", reasoningEvents.slice(-8)));
    }
  }
  motionWrap.append(body);

  card.append(summary, motionWrap);
  return card;
}

function renderFlowInspector(viewModel: AgentUXViewModel): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "flow-inspector";
  panel.setAttribute("aria-label", "Full data flow inspector");

  const header = document.createElement("div");
  header.className = "flow-inspector-header";
  const title = document.createElement("h2");
  title.textContent = "Full data flow";
  const sub = document.createElement("p");
  sub.textContent = "Provider output is normalized into canonical Agent UX events, reduced into deterministic state, then rendered as headless view data.";
  header.append(title, sub);

  const grid = document.createElement("div");
  grid.className = "flow-grid";
  const latestEvent = events.at(-1);
  const latestTextDelta = events.slice().reverse().find((event) => event.type === "text.delta");
  const latestReasoning = events.slice().reverse().find((event) => event.type.startsWith("reasoning."));

  const currentProvider = submittedProvider ?? selectedProvider();
  const providerStageDesc = currentProvider === "fake"
    ? "Fake preset generator (server-side, deterministic)"
    : currentProvider === "lmstudio"
      ? "LM Studio OpenAI-compatible stream"
      : `${providerDisplayName(currentProvider)} OpenAI-compatible stream`;
  const providerStageData = currentProvider === "fake"
    ? { provider: "fake", preset: presetInput.value, endpoint: "/api/runs (fake)" }
    : {
      provider: currentProvider,
      model: submittedModel ?? selectedModelValue(),
      endpoint: selectedProviderEndpoint(currentProvider),
    };

  grid.append(
    flowStage("1", "Provider", providerStageDesc, providerStageData),
    flowStage("2", "Adapter", currentProvider === "fake"
      ? "Fake events bypass the adapter — canonical events emitted directly."
      : "Provider chunks become provider-neutral adapter chunks.", {
      textDeltaSeen: latestTextDelta !== undefined,
      reasoningSeen: latestReasoning !== undefined,
      rawProviderStreamExposedToUI: false,
    }),
    flowStage("3", "Canonical event", latestEvent ? latestEvent.type : "No event yet", latestEvent ?? null),
    flowStage("4", "Runtime", `${events.length} retained events, last seq ${lastSeq ?? "-"}`, {
      runId: currentRunId ?? viewModel.runId ?? null,
      status: viewModel.status,
      deterministicReducer: true,
      transportStall: connection?.stall ?? null,
    }),
    flowStage("5", "Render model", `${viewModel.timeline.length} timeline items`, {
      messages: viewModel.visibleMessages.length,
      capabilities: viewModel.capabilities.length,
      errors: viewModel.errors.length,
    }),
    flowStage("6", "UI", "Chat, tool cards, artifacts, capability tray, and debug panes render from view model only.", {
      reasoningPolicy: "public status/summary only",
      providerStreamDirectlyRendered: false,
      currentView: workbenchView(),
    }),
  );

  panel.append(header, grid);
  return panel;
}

function flowStage(index: string, label: string, summary: string, value: unknown): HTMLElement {
  const card = document.createElement("article");
  card.className = "flow-stage-card";

  const top = document.createElement("div");
  top.className = "flow-stage-top";
  const number = document.createElement("span");
  number.className = "flow-stage-index";
  number.textContent = index;
  const title = document.createElement("strong");
  title.textContent = label;
  top.append(number, title);

  const desc = document.createElement("p");
  desc.textContent = summary;

  const pre = document.createElement("pre");
  pre.textContent = stableJSONStringify(value);

  card.append(top, desc, pre);
  return card;
}

function labeledValue(label: string, value: string): HTMLElement {
  const node = document.createElement("span");
  node.className = "labeled-value";
  node.textContent = `${label}: ${value}`;
  return node;
}

function renderToolCard(item: Extract<AgentUXTimelineItem, { kind: "tool" }>): HTMLElement {
  const card = stableDetails(item.id, item.open || item.status === "awaiting_approval" || item.status === "running");
  card.className = `tool-call-card ${toolTone(item.status)}`;
  card.dataset.itemId = item.id;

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

  summary.append(chevronEl());

  if (item.status === "awaiting_approval") {
    const actions = document.createElement("div");
    actions.className = "tool-approval-actions";
    actions.append(toolApprovalButton(item.id, true), toolApprovalButton(item.id, false));
    summary.append(actions);
  }

  const motionWrap = document.createElement("div");
  motionWrap.className = "agent-disclosure-motion";
  const body = document.createElement("div");
  body.className = "tool-body";

  body.append(toolStageBar(item));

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
  motionWrap.append(body);
  card.append(summary, motionWrap);
  return card;
}

function detailBlock(label: string, value: unknown): HTMLElement {
  const block = document.createElement("div");
  block.className = "detail-block";

  const title = document.createElement("div");
  title.className = "detail-label";
  title.textContent = label;

  const pre = document.createElement("pre");
  pre.textContent = typeof value === "string" ? value : stableJSONStringify(value);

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

function stableDetails(itemId: string, defaultOpen: boolean): HTMLDetailsElement {
  const card = document.createElement("details");
  const override = detailsOpenOverride.get(itemId);
  card.open = override !== undefined ? override : defaultOpen;
  card.addEventListener("toggle", () => {
    detailsOpenOverride.set(itemId, card.open);
  });
  return card;
}

function chevronEl(): HTMLElement {
  const span = document.createElement("span");
  span.className = "card-chevron";
  span.setAttribute("aria-hidden", "true");
  return span;
}

function toolIcon(name: string): HTMLElement {
  const icon = document.createElement("span");
  icon.className = "tool-icon";
  const normalized = name.toLowerCase();
  const kind = /web|http|fetch|browse|url/.test(normalized)
    ? "web"
    : /file|read|write|edit|patch/.test(normalized)
      ? "file"
      : /shell|exec|bash|cmd|terminal/.test(normalized)
        ? "sh"
        : "tool";
  icon.dataset.kind = kind;
  icon.textContent = kind;
  return icon;
}

function renderEvents(): void {
  if (events.length === 0) {
    eventStream.className = "event-stream empty-state";
    eventStream.textContent = "No canonical events yet.";
    return;
  }

  const shouldAutoscroll = eventAutoscroll.checked;
  const wasAtBottom = eventStream.scrollHeight - eventStream.scrollTop - eventStream.clientHeight < 32;

  eventStream.className = "event-stream";

  const table = document.createElement("table");
  table.className = "event-table";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const col of ["Seq", "Time", "Kind", "Src", "Summary"]) {
    const th = document.createElement("th");
    th.textContent = col;
    headerRow.append(th);
  }
  thead.append(headerRow);
  table.append(thead);

  const tbody = document.createElement("tbody");
  for (const group of groupEvents(events)) {
    const firstEvent = group.events[0];
    if (!firstEvent) continue;

    const tr = document.createElement("tr");
    tr.className = "event-table-row";
    tr.dataset.eventType = group.type;

    const seqTd = document.createElement("td");
    seqTd.className = "event-td-seq";
    seqTd.textContent = group.events.length > 1
      ? `${firstEvent.seq}–${group.events.at(-1)?.seq}`
      : String(firstEvent.seq);

    const timeTd = document.createElement("td");
    timeTd.className = "event-td-time";
    const ts = eventTimestamps.get(firstEvent.seq);
    timeTd.textContent = ts ? new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3 }) : "-";

    const kindTd = document.createElement("td");
    kindTd.className = "event-td-kind";
    const kindDot = document.createElement("span");
    kindDot.className = `event-kind-dot event-kind-${eventKindCategory(group.type)}`;
    const kindLabel = document.createElement("span");
    kindLabel.textContent = group.events.length > 1 ? `${group.type} ×${group.events.length}` : group.type;
    kindTd.append(kindDot, kindLabel);

    const srcTd = document.createElement("td");
    srcTd.className = "event-td-src";
    srcTd.textContent = eventSource(group.type);

    const summaryTd = document.createElement("td");
    summaryTd.className = "event-td-summary";
    summaryTd.textContent = groupSummary(group);

    tr.append(seqTd, timeTd, kindTd, srcTd, summaryTd);

    const detailTr = document.createElement("tr");
    detailTr.className = "event-detail-row";
    detailTr.hidden = true;
    const detailTd = document.createElement("td");
    detailTd.colSpan = 5;
    const detailPre = document.createElement("pre");
    detailPre.className = "event-detail";
    detailPre.textContent = stableJSONStringify(group.events.length === 1 ? group.events[0] : group.events);
    detailTd.append(detailPre);
    detailTr.append(detailTd);

    const relatedItemId = getEventItemId(firstEvent);
    if (relatedItemId) tr.dataset.relatedItemId = relatedItemId;

    tr.addEventListener("click", () => {
      detailTr.hidden = !detailTr.hidden;
      tr.dataset.expanded = detailTr.hidden ? "false" : "true";
      if (relatedItemId) highlightTimelineItem(relatedItemId);
    });

    tbody.append(tr, detailTr);
  }
  table.append(tbody);
  eventStream.replaceChildren(table);

  if (shouldAutoscroll && wasAtBottom) {
    eventStream.scrollTop = eventStream.scrollHeight;
  }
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

function resetSidecarLogs(): void {
  const makeUnavailable = (text: string) => {
    const note = document.createElement("div");
    note.className = "debug-unavailable";
    note.textContent = text;
    return note;
  };
  providerRawLog.replaceChildren(makeUnavailable("Provider raw capture appears here after a run emits provider chunks."));
  adapterChunksLog.replaceChildren(makeUnavailable("Adapter chunk capture appears here after a run emits normalized chunks."));
  inspectionLog.textContent = stableJSONStringify({
    error: "No current run.",
  });
}

async function fetchAndRenderDebugTraces(runId: string): Promise<void> {
  try {
    const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/debug`);
    if (!response.ok) return;
    const traces = await response.json() as WorkbenchDebugTrace[];
    renderDebugTracesLog(providerRawLog, traces.filter((t) => t.stage === "provider.raw"), "No provider raw traces for this run.");
    renderDebugTracesLog(adapterChunksLog, traces.filter((t) => t.stage === "adapter.normalized"), "No adapter chunk traces for this run.");
  } catch {
    // Debug traces are optional — silent failure is fine
  }
}

async function refreshInspectionBundle(): Promise<void> {
  if (!currentRunId) {
    inspectionLog.textContent = stableJSONStringify({
      error: "No current run.",
    });
    return;
  }

  try {
    const response = await fetch(`/api/runs/${encodeURIComponent(currentRunId)}/inspection`);
    const body = await response.json().catch(() => ({
      error: `HTTP ${response.status}`,
    }));
    inspectionLog.textContent = stableJSONStringify(response.ok
      ? body
      : {
        error: `HTTP ${response.status}`,
        body,
      });
  } catch (error) {
    inspectionLog.textContent = stableJSONStringify({
      error: error instanceof Error ? error.message : "Failed to fetch inspection bundle.",
    });
  }
}

function renderDebugTracesLog(container: HTMLElement, traces: WorkbenchDebugTrace[], emptyMsg: string): void {
  if (traces.length === 0) {
    const note = document.createElement("div");
    note.className = "debug-unavailable";
    note.textContent = emptyMsg;
    container.replaceChildren(note);
    return;
  }

  const nodes: HTMLElement[] = [];
  for (const trace of traces) {
    const section = document.createElement("div");
    section.className = "debug-sidecar-stage";
    const label = document.createElement("span");
    label.className = "debug-sidecar-stage-label";
    label.textContent = trace.stage;
    const pre = document.createElement("pre");
    pre.textContent = stableJSONStringify(trace.payload);
    section.append(label, pre);
    nodes.push(section);
  }
  container.replaceChildren(...nodes);
}

function renderEndpointReference(): void {
  const provider = selectedProvider();
  if (provider === "fake") {
    const note = document.createElement("div");
    note.className = "endpoint-note";
    note.textContent = "Fake mode: events generated server-side — no provider endpoint.";
    endpointList.replaceChildren(note);
    return;
  }

  const rows = provider === "lmstudio"
    ? [
      ["GET", "/v1/models", "OpenAI-compatible model list"],
      ["POST", "/v1/chat/completions", "OpenAI-compatible streaming chat"],
      ["GET", "/api/v1/models", "LM Studio API model list"],
      ["POST", "/api/v1/chat", "LM Studio API chat"],
      ["POST", "/api/v1/models/load", "LM Studio API model load"],
    ]
    : isRemoteProvider(provider)
      ? [
      ["POST", selectedProviderEndpoint(provider), "Temporary OpenAI-compatible streaming chat"],
      ["POST", "/api/provider-test", "Local connection test"],
      ]
      : [];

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

function eventKindCategory(type: string): string {
  if (type.startsWith("run.")) return "run";
  if (type.startsWith("text.")) return "text";
  if (type.startsWith("tool.")) return "tool";
  if (type.startsWith("reasoning.")) return "reasoning";
  if (type.startsWith("artifact.")) return "artifact";
  if (type === "heartbeat") return "heartbeat";
  return "other";
}

function eventSource(type: string): string {
  return type === "text.delta" || type === "tool.call.args.delta" ? "LLM" : "SDK";
}

function getEventItemId(event: AgentUXEvent): string | undefined {
  const p = event.payload as Record<string, unknown>;
  if (typeof p.textId === "string") return p.textId;
  if (typeof p.toolCallId === "string") return p.toolCallId;
  if (typeof p.reasoningId === "string") return p.reasoningId;
  if (typeof p.artifactId === "string") return p.artifactId;
  return undefined;
}

function highlightTimelineItem(itemId: string): void {
  for (const el of chatTranscript.querySelectorAll<HTMLElement>("[data-item-id]")) {
    el.classList.toggle("item-highlight", el.dataset.itemId === itemId);
  }
}

function withEnterAnimation(el: HTMLElement, id: string): HTMLElement {
  if (!introducedItemIds.has(id)) {
    el.classList.add("item-enter");
    introducedItemIds.add(id);
  }
  return el;
}

function captureRunToHistory(): void {
  if (!submittedPrompt) return;
  const vm = createAgentUXViewModel(runtime.getState(), {
    policy: { reasoning: { show: "summary" }, error: { showDeveloperMessage: false, showRawError: false } },
  });
  const textParts = vm.timeline
    .filter((item): item is Extract<AgentUXTimelineItem, { kind: "message" }> => item.kind === "message")
    .map((item) => item.text);
  const assistantContent = textParts.join("\n\n").trim();
  if (assistantContent) {
    conversationHistory.push({ role: "user", content: submittedPrompt });
    conversationHistory.push({ role: "assistant", content: assistantContent });
    if (conversationHistory.length > 40) {
      conversationHistory = conversationHistory.slice(-40);
    }
  }
}

function clearConversation(): void {
  // Abort any in-flight stream first so its onEvent callbacks don't repopulate cleared state
  abortController?.abort();
  running = false;
  conversationHistory = [];
  introducedItemIds.clear();
  smoothedMessages.clear();
  detailsOpenOverride.clear();
  runtime.reset();
  events = [];
  eventTimestamps.clear();
  currentRunId = undefined;
  lastSeq = undefined;
  runStartedAt = undefined;
  runDurationMs = undefined;
  currentRunCaptured = false;
  submittedPrompt = undefined;
  submittedProvider = undefined;
  submittedModel = undefined;
  submittedModelLabel = undefined;
  localError = undefined;
  transportError = undefined;
  localRunStatusOverride = undefined;
  connection = undefined;
  newChatButton.hidden = true;
  render();
}

function downloadEventsJSONL(): void {
  const lines = events.map((e) => JSON.stringify(e)).join("\n");
  const blob = new Blob([lines], { type: "application/jsonl" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `agent-ux-events-${Date.now()}.jsonl`;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function historyUserBubble(content: string): HTMLElement {
  const article = document.createElement("article");
  article.className = "chat-bubble user history";
  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  meta.textContent = "You";
  const body = document.createElement("p");
  body.textContent = content;
  article.append(meta, body);
  return article;
}

function historyAssistantBubble(content: string): HTMLElement {
  const article = document.createElement("article");
  article.className = "chat-bubble assistant history";
  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  meta.textContent = "Assistant";
  const body = document.createElement("div");
  body.className = "bubble-body md-body";
  renderMarkdownInto(body, content);
  article.append(meta, body);
  return article;
}

function turnSeparator(): HTMLElement {
  const sep = document.createElement("div");
  sep.className = "turn-separator";
  sep.setAttribute("aria-hidden", "true");
  return sep;
}

function runStatusBar(runId: string, durationMs: number | undefined, tokenCount: number | undefined): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "run-status-bar";
  const idSpan = document.createElement("span");
  idSpan.className = "run-status-id";
  idSpan.textContent = runId.slice(-16);
  bar.append(idSpan);
  const completedSpan = document.createElement("span");
  completedSpan.textContent = "Completed";
  bar.append(completedSpan);
  if (durationMs !== undefined) {
    const durSpan = document.createElement("span");
    durSpan.textContent = `${(durationMs / 1000).toFixed(1)}s`;
    bar.append(durSpan);
  }
  if (tokenCount !== undefined) {
    const tokSpan = document.createElement("span");
    tokSpan.textContent = `${tokenCount} tokens`;
    bar.append(tokSpan);
  }
  return bar;
}

function toolStageBar(item: Extract<AgentUXTimelineItem, { kind: "tool" }>): HTMLElement {
  const stages: { status: string; label: string }[] = [
    { status: "started", label: "Started" },
    { status: "awaiting_approval", label: "Awaiting approval" },
    { status: "running", label: "Executing" },
    { status: "success", label: "Completed" },
  ];

  const statusOrder = ["started", "args_streaming", "awaiting_approval", "running", "success", "error", "aborted"];
  const currentIdx = statusOrder.indexOf(item.status);
  const stageStatusOrder = stages.map((s) => statusOrder.indexOf(s.status));

  const bar = document.createElement("div");
  bar.className = "tool-stage-bar";

  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    if (!stage) continue;
    const stageIdx = stageStatusOrder[i] ?? 0;
    const isCurrent = item.status === stage.status || (item.status === "args_streaming" && stage.status === "started");
    const isDone = currentIdx >= stageIdx && !isCurrent;
    const isError = item.status === "error" && stageIdx <= currentIdx;

    const dot = document.createElement("span");
    dot.className = `stage-dot ${isDone || isCurrent ? "active" : ""} ${isCurrent ? "current" : ""} ${isError ? "error" : ""}`;

    const label = document.createElement("span");
    label.className = "stage-label";
    label.textContent = stage.label;

    const step = document.createElement("div");
    step.className = "stage-step";
    step.append(dot, label);
    bar.append(step);

    if (i < stages.length - 1) {
      const line = document.createElement("div");
      line.className = `stage-line ${isDone ? "done" : ""}`;
      bar.append(line);
    }
  }

  return bar;
}

function renderMarkdownBubble(text: string): HTMLElement {
  const article = document.createElement("article");
  article.className = "chat-bubble assistant";
  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  meta.textContent = "Assistant";
  const body = document.createElement("div");
  body.className = "bubble-body md-body";
  renderMarkdownInto(body, text);
  article.append(meta, body);
  return article;
}

function renderMarkdownInto(container: HTMLElement, text: string): void {
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line || line.trim() === "") { i++; continue; }

    const hm = /^(#{1,3})\s+(.+)$/.exec(line);
    if (hm) {
      const level = hm[1].length as 1 | 2 | 3;
      const el = document.createElement(`h${level}` as "h1" | "h2" | "h3");
      el.className = "md-heading";
      el.append(...inlineMarkdown(hm[2]));
      container.append(el);
      i++; continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const ul = document.createElement("ul");
      ul.className = "md-list";
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        const li = document.createElement("li");
        li.append(...inlineMarkdown((lines[i] ?? "").replace(/^\s*[-*]\s+/, "")));
        ul.append(li);
        i++;
      }
      container.append(ul);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const ol = document.createElement("ol");
      ol.className = "md-list";
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        const li = document.createElement("li");
        li.append(...inlineMarkdown((lines[i] ?? "").replace(/^\s*\d+\.\s+/, "")));
        ol.append(li);
        i++;
      }
      container.append(ol);
      continue;
    }

    let para = line;
    i++;
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (next.trim() === "" || /^(#{1,3}|\s*[-*]\s+|\s*\d+\.)/.test(next)) break;
      para += " " + next;
      i++;
    }
    const p = document.createElement("p");
    p.className = "md-para";
    p.append(...inlineMarkdown(para));
    container.append(p);
  }
}

function inlineMarkdown(text: string): (HTMLElement | Text)[] {
  const nodes: (HTMLElement | Text)[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
      if (end > -1) {
        const s = document.createElement("strong");
        s.textContent = text.slice(i + 2, end);
        nodes.push(s); i = end + 2; continue;
      }
    }
    if (text[i] === "*") {
      const end = text.indexOf("*", i + 1);
      if (end > -1) {
        const s = document.createElement("em");
        s.textContent = text.slice(i + 1, end);
        nodes.push(s); i = end + 1; continue;
      }
    }
    if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > -1) {
        const s = document.createElement("code");
        s.className = "md-code";
        s.textContent = text.slice(i + 1, end);
        nodes.push(s); i = end + 1; continue;
      }
    }
    let next = text.length;
    for (let j = i + 1; j < text.length; j++) {
      const c = text[j];
      if (c === "*" || c === "`") { next = j; break; }
    }
    nodes.push(document.createTextNode(text.slice(i, next)));
    i = next;
  }
  return nodes;
}

async function loadModelOptions(): Promise<void> {
  const provider = selectedProvider();
  if (provider === "fake") {
    return;
  }
  if (isRemoteProvider(provider)) {
    await loadRemoteProviderModels(provider);
    return;
  }

  if (provider === "lmstudio") {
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

}

async function loadRemoteProviderModels(provider: ProviderId): Promise<void> {
  if (provider === "custom") {
    providerModelInput.placeholder = "model-id";
    return;
  }

  const preferred = providerModelInput.value.trim();
  const providerParam = encodeURIComponent(provider);

  try {
    const response = await fetchJSON<ModelsResponse>(`/api/models?provider=${providerParam}`);
    renderRemoteModelInput(response.models, preferred);
  } catch {
    const fallback = providerModelInput.value.trim();
    providerModelInput.placeholder = fallback || "model-id";
  }
}

function renderRemoteModelInput(models: ModelOption[], preferredModel: string): void {
  if (models.length === 0) {
    return;
  }

  const values = new Set(models.map((model) => model.id));
  const nextModel = values.has(preferredModel) ? preferredModel : models[0]?.id ?? "";
  providerModelInput.value = nextModel;
  providerModelInput.placeholder = nextModel || "model-id";
  saveRemoteProviderDraft();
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

async function testProvider(): Promise<void> {
  const endpoint = providerEndpointInput.value.trim();
  const apiKey = providerApiKeyInput.value.trim();
  const model = providerModelInput.value.trim();
  if (!endpoint || !apiKey || !model) {
    renderProviderTestStatus("error", "Endpoint, key, and model required");
    return;
  }

  providerTestButton.disabled = true;
  renderProviderTestStatus("pending", "Testing...");
  try {
    const response = await fetch("/api/provider-test", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        provider: selectedProvider(),
        providerEndpoint: endpoint,
        providerApiKey: apiKey,
        model,
      }),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const result = await response.json() as ProviderTestResponse;
    renderProviderTestStatus(
      result.ok ? "ok" : "error",
      result.ok ? "Connection OK" : result.message,
    );
  } catch (error) {
    renderProviderTestStatus("error", error instanceof Error ? error.message : "Test failed");
  } finally {
    providerTestButton.disabled = false;
  }
}

function resetProviderTestStatus(): void {
  renderProviderTestStatus("idle", "Not tested");
}

function renderProviderTestStatus(
  state: "idle" | "pending" | "ok" | "error",
  message: string,
): void {
  providerTestStatus.dataset.state = state === "idle" || state === "pending" ? "" : state;
  providerTestStatus.textContent = message;
}

function applySourceMode(): void {
  const source = selectedProvider();
  const isFake = source === "fake";
  const isLMStudio = source === "lmstudio";
  const isOpenRouter = source === "openrouter";
  const isReal = !isFake;
  const isRemote = isRemoteProvider(source);

  fakeControls.hidden = !isFake;
  realProviderControls.hidden = isFake;
  realProviderControls.dataset.mode = isRemote ? "remote" : isLMStudio ? "lmstudio" : "";
  demoFlagsRow.hidden = isFake;

  // Clear sidecar tabs whenever the source changes — fake traces don't belong in real-provider view
  resetSidecarLogs();

  // Reasoning scenario only relevant for reasoning-text preset
  const reasoningScenarioField = document.getElementById("reasoning-scenario-field");
  if (reasoningScenarioField) {
    reasoningScenarioField.hidden = !isFake || presetInput.value !== "reasoning-text";
  }

  // LM Studio URL
  lmStudioBaseUrlInput.disabled = !isLMStudio;
  lmStudioUrlField.hidden = !isLMStudio;
  modelField.hidden = isRemote;
  providerEndpointField.hidden = !isRemote;
  providerApiKeyField.hidden = !isRemote;
  providerModelField.hidden = !isRemote;
  providerTestButton.hidden = !isRemote;
  providerTestStatus.hidden = !isRemote;

  demoToolInput.disabled = false;

  // Reasoning mode: only for OpenRouter-specific request extensions.
  const reasoningModeField = document.getElementById("reasoning-mode-field");
  const excludeReasoningField = document.getElementById("exclude-reasoning-field");
  if (reasoningModeField) reasoningModeField.hidden = !isReal || !isOpenRouter;
  if (excludeReasoningField) (excludeReasoningField as HTMLElement).hidden = !isReal || !isOpenRouter;

  // Source tab buttons
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-source-tab]")) {
    button.setAttribute("aria-pressed", button.dataset.sourceTab === source ? "true" : "false");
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
  if (providerSelect.value === "lmstudio") return "lmstudio";
  if (providerSelect.value === "fake") return "fake";
  if (providerSelect.value === "custom") return "custom";
  return providerSelect.value || "openrouter";
}

function selectedModelValue(): string {
  return isRemoteProvider(selectedProvider()) ? providerModelInput.value.trim() : modelSelect.value;
}

function selectedModelLabel(): string {
  if (isRemoteProvider(selectedProvider())) {
    return providerModelInput.value.trim() || "provider model";
  }
  return modelSelect.selectedOptions[0]?.textContent ?? modelSelect.value;
}

function selectedProviderEndpoint(provider: ProviderId = selectedProvider()): string {
  if (isRemoteProvider(provider)) {
    return providerEndpointInput.value.trim() || providerEndpointHint(provider);
  }
  if (provider === "lmstudio") {
    return `${trimTrailingSlash(lmStudioBaseUrlInput.value)}/chat/completions`;
  }
  return providerEndpointHint(provider);
}

function workbenchView(): "chat" | "flow" {
  const v = selectedProvider() === "fake" ? workbenchViewInput.value : workbenchViewRealInput.value;
  return v === "flow" ? "flow" : "chat";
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

function artifactActionKey(artifactId: string, actionId: string): string {
  return `artifact:${artifactId}:${actionId}`;
}

async function submitArtifactAction(artifactId: string, actionId: string, value?: unknown): Promise<void> {
  const pendingKey = artifactActionKey(artifactId, actionId);
  if (pendingClientActions.has(pendingKey)) return;
  localError = undefined;
  pendingClientActions.add(pendingKey);
  render();

  const clientEvent = agentUXClientEventBuilders.artifactActionSubmitted({
    id: `client_evt_${crypto.randomUUID()}`,
    clientId,
    clientSeq: nextClientSeq(),
    ts: Date.now(),
    target: { kind: "artifact", id: artifactId },
    correlationId: `corr_${crypto.randomUUID()}`,
  }, { actionId, value });

  try {
    const response = await fetch("/api/client-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clientEvent),
    });
    if (!response.ok) throw new Error(`Client event returned HTTP ${response.status}.`);
    if (!running && currentRunId) await startRun({ resume: true });
  } catch (error) {
    localError = error instanceof Error ? error.message : "Unknown client event error.";
  } finally {
    pendingClientActions.delete(pendingKey);
    render();
  }
}

function renderArtifactItem(item: Extract<AgentUXTimelineItem, { kind: "artifact" }>): HTMLElement {
  const article = document.createElement("article");
  article.className = "artifact-card";
  article.dataset.itemId = item.id;

  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  meta.textContent = `${item.artifactKind} artifact · ${item.status}`;
  article.append(meta);

  if (item.title) {
    const title = document.createElement("h3");
    title.className = "artifact-title";
    title.textContent = item.title;
    article.append(title);
  }

  if (item.artifactKind !== "ui" || !item.data) {
    const body = document.createElement("p");
    body.textContent = item.content ?? item.uri ?? "Artifact content is not inline-renderable.";
    article.append(body);
    return article;
  }

  article.append(renderUIArtifact(item.id, item.data));
  return article;
}

function renderUIArtifact(artifactId: string, artifact: AgentUXUIArtifact): HTMLElement {
  switch (artifact.kind) {
    case "markdown":
      return renderMarkdownArtifact(artifactId, artifact);
    case "card":
      return renderCardArtifact(artifactId, artifact);
    case "form":
      return renderFormArtifact(artifactId, artifact);
  }
}

function renderMarkdownArtifact(artifactId: string, artifact: Extract<AgentUXUIArtifact, { kind: "markdown" }>): HTMLElement {
  const section = document.createElement("section");
  section.className = "ui-artifact";
  const body = document.createElement("div");
  body.className = "artifact-markdown";
  body.textContent = artifact.markdown;
  section.append(body);
  appendArtifactActions(section, artifactId, artifact.actions);
  return section;
}

function renderCardArtifact(artifactId: string, artifact: Extract<AgentUXUIArtifact, { kind: "card" }>): HTMLElement {
  const section = document.createElement("section");
  section.className = "ui-artifact";
  const title = document.createElement("h3");
  title.textContent = artifact.title;
  section.append(title);
  if (artifact.body) {
    const body = document.createElement("p");
    body.textContent = artifact.body;
    section.append(body);
  }
  if (artifact.fields && artifact.fields.length > 0) {
    const list = document.createElement("dl");
    list.className = "artifact-fields";
    for (const field of artifact.fields) {
      const term = document.createElement("dt");
      term.textContent = field.label;
      const detail = document.createElement("dd");
      detail.textContent = formatArtifactValue(field.value);
      list.append(term, detail);
    }
    section.append(list);
  }
  appendArtifactActions(section, artifactId, artifact.actions);
  return section;
}

function renderFormArtifact(artifactId: string, artifact: Extract<AgentUXUIArtifact, { kind: "form" }>): HTMLElement {
  const formNode = document.createElement("form");
  formNode.className = "ui-artifact artifact-form";
  if (artifact.title) {
    const title = document.createElement("h3");
    title.textContent = artifact.title;
    formNode.append(title);
  }
  if (artifact.description) {
    const desc = document.createElement("p");
    desc.textContent = artifact.description;
    formNode.append(desc);
  }
  for (const field of artifact.fields) {
    formNode.append(renderArtifactFormField(field));
  }
  const actionKey = artifactActionKey(artifactId, artifact.submitAction.actionId);
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = artifact.submitAction.label;
  submit.dataset.intent = artifact.submitAction.intent ?? "primary";
  submit.disabled = pendingClientActions.has(actionKey);
  formNode.append(submit);
  formNode.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitArtifactAction(artifactId, artifact.submitAction.actionId, collectArtifactFormValue(formNode, artifact.fields));
  });
  return formNode;
}

function renderArtifactFormField(field: AgentUXUIFormField): HTMLElement {
  const label = document.createElement("label");
  label.className = field.type === "boolean" ? "artifact-checkbox" : "artifact-field";
  const text = document.createElement("span");
  text.textContent = field.label;
  const input = createArtifactFieldControl(field);
  if (field.required) (input as HTMLInputElement).required = true;
  if (field.type === "boolean") {
    label.append(input, text);
  } else {
    label.append(text, input);
  }
  return label;
}

function createArtifactFieldControl(field: AgentUXUIFormField): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  if (field.type === "textarea") {
    const textarea = document.createElement("textarea");
    textarea.name = field.name;
    textarea.value = typeof field.defaultValue === "string" ? field.defaultValue : "";
    return textarea;
  }
  if (field.type === "select") {
    const select = document.createElement("select");
    select.name = field.name;
    for (const option of field.options ?? []) {
      const opt = document.createElement("option");
      opt.value = String(option.value);
      opt.textContent = option.label;
      opt.selected = option.value === field.defaultValue;
      select.append(opt);
    }
    return select;
  }
  const input = document.createElement("input");
  input.name = field.name;
  input.type = field.type === "boolean" ? "checkbox" : field.type;
  if (field.type === "boolean") {
    input.checked = field.defaultValue === true;
  } else if (typeof field.defaultValue === "string" || typeof field.defaultValue === "number") {
    input.value = String(field.defaultValue);
  }
  return input;
}

function appendArtifactActions(section: HTMLElement, artifactId: string, actions: AgentUXUIAction[] | undefined): void {
  if (!actions || actions.length === 0) return;
  const row = document.createElement("div");
  row.className = "artifact-actions";
  row.append(...actions.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.dataset.intent = action.intent ?? "secondary";
    button.disabled = pendingClientActions.has(artifactActionKey(artifactId, action.actionId));
    button.addEventListener("click", () => void submitArtifactAction(artifactId, action.actionId));
    return button;
  }));
  section.append(row);
}

function collectArtifactFormValue(formNode: HTMLFormElement, fields: AgentUXUIFormField[]): Record<string, unknown> {
  const data = new FormData(formNode);
  const value: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.type === "boolean") {
      value[field.name] = data.has(field.name);
    } else if (field.type === "number") {
      const raw = data.get(field.name);
      value[field.name] = raw === null || raw === "" ? undefined : Number(raw);
    } else {
      value[field.name] = data.get(field.name) ?? "";
    }
  }
  return value;
}

function formatArtifactValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function getOrCreateClientId(): string {
  const existing = window.localStorage.getItem("agent-ux-client-id");
  if (existing) return existing;
  const next = `client_${crypto.randomUUID()}`;
  window.localStorage.setItem("agent-ux-client-id", next);
  return next;
}

function nextClientSeq(): number {
  clientSeq += 1;
  window.localStorage.setItem("agent-ux-client-seq", String(clientSeq));
  return clientSeq;
}

function toolApprovalButton(toolCallId: string, approved: boolean): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = approved ? "tool-approve-btn" : "tool-deny-btn";
  button.textContent = approved ? "Approve" : "Deny";
  button.disabled = pendingClientActions.has(toolCallId);
  button.addEventListener("click", (e) => {
    e.stopPropagation();
    void submitToolApproval(toolCallId, approved);
  });
  return button;
}

async function submitToolApproval(toolCallId: string, approved: boolean): Promise<void> {
  if (pendingClientActions.has(toolCallId)) return;
  localError = undefined;
  pendingClientActions.add(toolCallId);
  render();

  const clientEvent = agentUXClientEventBuilders.toolCallApprovalSubmitted({
    id: `client_evt_${crypto.randomUUID()}`,
    clientId,
    clientSeq: nextClientSeq(),
    ts: Date.now(),
    target: { kind: "tool", id: toolCallId },
    correlationId: `corr_${crypto.randomUUID()}`,
  }, { approved });

  try {
    const response = await fetch("/api/client-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clientEvent),
    });
    if (!response.ok) throw new Error(`Client event returned HTTP ${response.status}.`);
    if (!running && currentRunId) await startRun({ resume: true });
  } catch (error) {
    pendingClientActions.delete(toolCallId);
    localError = error instanceof Error ? error.message : "Unknown client event error.";
  } finally {
    pendingClientActions.delete(toolCallId);
    render();
  }
}

async function submitCapabilityAttach(capabilityId: string): Promise<void> {
  const pendingKey = `capability:${capabilityId}:attach`;
  if (pendingClientActions.has(pendingKey)) return;
  localError = undefined;
  pendingClientActions.add(pendingKey);
  render();

  const clientEvent = agentUXClientEventBuilders.capabilityAttachRequested({
    id: `client_evt_${crypto.randomUUID()}`,
    clientId,
    clientSeq: nextClientSeq(),
    ts: Date.now(),
    target: { kind: "capability", id: capabilityId },
    correlationId: `corr_${crypto.randomUUID()}`,
  });

  try {
    const response = await fetch("/api/client-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clientEvent),
    });
    if (!response.ok) throw new Error(`Client event returned HTTP ${response.status}.`);
    if (!running && currentRunId) await startRun({ resume: true });
  } catch (error) {
    localError = error instanceof Error ? error.message : "Unknown client event error.";
  } finally {
    pendingClientActions.delete(pendingKey);
    render();
  }
}

function renderCapabilityState(capabilities: AgentUXCapabilityTrayItem[]): void {
  if (capabilities.length === 0) {
    capabilityStateEl.className = "capability-list empty-state";
    capabilityStateEl.textContent = "No capabilities";
    return;
  }

  capabilityStateEl.className = "capability-list";
  capabilityStateEl.replaceChildren(...capabilities.map((cap) => {
    const card = document.createElement("div");
    card.className = "capability-card";
    card.dataset.status = cap.status;

    const header = document.createElement("div");
    header.className = "capability-header";

    const title = document.createElement("strong");
    title.textContent = `${cap.title}: ${cap.status}`;

    header.append(title);

    if (cap.status === "suggested") {
      const attachBtn = document.createElement("button");
      attachBtn.type = "button";
      attachBtn.textContent = "Attach";
      attachBtn.disabled = pendingClientActions.has(`capability:${cap.id}:attach`);
      attachBtn.addEventListener("click", () => void submitCapabilityAttach(cap.id));
      header.append(attachBtn);
    }

    card.append(header);

    const detailText = cap.detachedMessage ?? cap.reason ?? cap.description;
    if (detailText) {
      const desc = document.createElement("p");
      desc.textContent = detailText;
      card.append(desc);
    }

    return card;
  }));
}

function updateReasoningBudgetState(): void {
  const isBudget = reasoningModeInput.value === "budget";
  reasoningBudgetInput.disabled = !isBudget;
  reasoningBudgetField.hidden = !isBudget;
}

function reasoningRequestPolicy():
  | { mode: "auto" }
  | { mode: "off" }
  | { mode: "effort"; effort: "low" | "medium" | "high" }
  | { mode: "budget"; budget: { maxReasoningTokens: number } } {
  switch (reasoningModeInput.value) {
    case "off": return { mode: "off" };
    case "low":
    case "medium":
    case "high": return { mode: "effort", effort: reasoningModeInput.value };
    case "budget": return { mode: "budget", budget: { maxReasoningTokens: positiveIntegerValue(reasoningBudgetInput.value, 512) } };
    default: return { mode: "auto" };
  }
}

function positiveIntegerValue(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function stableJSONStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function trimTrailingSlash(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function handleProviderSelectionChange(): void {
  saveRemoteProviderDraft(activeProvider);
  activeProvider = selectedProvider();
  restoreRemoteProviderDraft(activeProvider);
  resetProviderTestStatus();
  applySourceMode();
  void loadModelOptions();
  render();
}

function isRemoteProvider(provider: ProviderId = selectedProvider()): boolean {
  return provider !== "fake" && provider !== "lmstudio";
}

function saveRemoteProviderDraft(provider: ProviderId = activeProvider): void {
  if (!isRemoteProvider(provider)) {
    return;
  }
  remoteProviderDrafts.set(provider, {
    endpoint: providerEndpointInput.value,
    apiKey: providerApiKeyInput.value,
    model: providerModelInput.value,
  });
}

function restoreRemoteProviderDraft(provider: ProviderId): void {
  if (!isRemoteProvider(provider)) {
    return;
  }

  const draft = remoteProviderDrafts.get(provider);
  const defaultEndpoint = provider === "custom" ? "" : providerEndpointHint(provider);
  providerEndpointInput.value = draft?.endpoint ?? defaultEndpoint;
  providerApiKeyInput.value = draft?.apiKey ?? "";
  providerModelInput.value = draft?.model ?? "";
  providerEndpointInput.placeholder = provider === "custom"
    ? "https://api.example.com/v1/chat/completions"
    : defaultEndpoint;
}

function providerDisplayName(provider: ProviderId): string {
  switch (provider) {
    case "openrouter": return "OpenRouter";
    case "kimi": return "Kimi";
    case "deepseek": return "DeepSeek";
    case "lmstudio": return "LM Studio";
    case "custom": return "Custom";
    default: return provider;
  }
}

function providerEndpointHint(provider: ProviderId): string {
  switch (provider) {
    case "kimi": return "https://api.moonshot.cn/v1/chat/completions";
    case "deepseek": return "https://api.deepseek.com/chat/completions";
    case "openrouter": return "https://openrouter.ai/api/v1/chat/completions";
    case "custom": return "custom endpoint";
    default: return "provider-config chatCompletionsUrl";
  }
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
