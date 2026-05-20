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
const modelSelect = byId<HTMLSelectElement>("model-select");
const providerKeyStatus = byId<HTMLElement>("provider-key-status");
const modelSourceStatus = byId<HTMLElement>("model-source-status");
const reasoningModeInput = byId<HTMLSelectElement>("reasoning-mode-input");
const reasoningBudgetInput = byId<HTMLInputElement>("reasoning-budget-input");
const excludeReasoningInput = byId<HTMLInputElement>("exclude-reasoning-input");
const demoToolInput = byId<HTMLInputElement>("demo-tool-input");
const demoArtifactInput = byId<HTMLInputElement>("demo-artifact-input");
const demoCapabilityInput = byId<HTMLInputElement>("demo-capability-input");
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
const capabilityState = byId<HTMLElement>("capability-state");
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
let localRunStatusOverride: string | undefined;
let clientSeq = Number(window.localStorage.getItem("agent-ux-client-seq") ?? "0");
const clientId = getOrCreateClientId();
const pendingClientActions = new Set<string>();

runtime.subscribe(render);
reasoningModeInput.addEventListener("change", updateReasoningBudgetState);
updateReasoningBudgetState();
void loadProviderSettings();
render();

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void startRun({ resume: false });
});

stopButton.addEventListener("click", () => {
  abortController?.abort();
  running = false;
  localRunStatusOverride = "cancelled";
  transportError = undefined;
  connection = connection ? { ...connection, status: "closed", stall: undefined } : { status: "closed" };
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
  localRunStatusOverride = undefined;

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
      localRunStatusOverride = undefined;
      transportError = undefined;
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
          model: modelSelect.value,
          reasoning: reasoningRequestPolicy(),
          excludeReasoning: excludeReasoningInput.checked,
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

type ModelOption = {
  id: string;
  name: string;
  family: string;
  contextLength: number;
  maxOutputTokens: number;
  capabilities?: string[];
};

async function loadProviderSettings(): Promise<void> {
  await Promise.all([
    loadProviderStatus(),
    loadModels(),
  ]);
}

async function loadProviderStatus(): Promise<void> {
  try {
    const status = await fetchJSON<ProviderStatusResponse>("/api/provider-status");
    providerKeyStatus.dataset.state = status.configured ? "ok" : "warning";
    providerKeyStatus.textContent = status.configured
      ? "using OPENROUTER_API_KEY from server env"
      : "missing OPENROUTER_API_KEY in server env";
  } catch (error) {
    providerKeyStatus.dataset.state = "warning";
    providerKeyStatus.textContent = error instanceof Error
      ? `provider status unavailable: ${error.message}`
      : "provider status unavailable";
  }
}

async function loadModels(): Promise<void> {
  const previousValue = modelSelect.value || modelSelect.dataset.defaultModel || "";

  try {
    const response = await fetchJSON<ModelsResponse>("/api/models");
    renderModelOptions(response.models, previousValue);
    modelSourceStatus.dataset.state = response.source === "remote" ? "ok" : "warning";
    modelSourceStatus.textContent = response.source === "remote"
      ? "models synced from OpenRouter"
      : `using fallback models${response.warning ? `: ${response.warning}` : ""}`;
  } catch (error) {
    modelSourceStatus.dataset.state = "warning";
    modelSourceStatus.textContent = error instanceof Error
      ? `model list unavailable: ${error.message}`
      : "model list unavailable";
  }
}

async function fetchJSON<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json() as Promise<T>;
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

  const nextChildren: HTMLElement[] = [];
  for (const [family, familyModels] of grouped) {
    const group = document.createElement("optgroup");
    group.label = family;
    for (const model of familyModels) {
      const option = document.createElement("option");
      option.value = model.id;
      option.textContent = modelLabel(model);
      option.title = modelTitle(model);
      group.append(option);
    }
    nextChildren.push(group);
  }

  modelSelect.replaceChildren(...nextChildren);
  const values = new Set(models.map((model) => model.id));
  modelSelect.value = values.has(preferredModel) ? preferredModel : models[0]?.id ?? "";
}

function modelLabel(model: ModelOption): string {
  return `${model.name} (${model.id})`;
}

function modelTitle(model: ModelOption): string {
  const context = formatTokenLimit(model.contextLength);
  const output = model.maxOutputTokens > 0 ? formatTokenLimit(model.maxOutputTokens) : "unknown";
  return `context ${context}; output ${output}`;
}

function formatTokenLimit(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}K`;
  }
  return String(value);
}

function updateReasoningBudgetState(): void {
  reasoningBudgetInput.disabled = reasoningModeInput.value !== "budget";
}

function reasoningRequestPolicy():
  | { mode: "auto" }
  | { mode: "off" }
  | { mode: "effort"; effort: "low" | "medium" | "high" }
  | { mode: "budget"; budget: { maxReasoningTokens: number } } {
  switch (reasoningModeInput.value) {
    case "off":
      return { mode: "off" };
    case "low":
    case "medium":
    case "high":
      return { mode: "effort", effort: reasoningModeInput.value };
    case "budget":
      return {
        mode: "budget",
        budget: { maxReasoningTokens: positiveIntegerValue(reasoningBudgetInput.value, 512) },
      };
    case "auto":
    default:
      return { mode: "auto" };
  }
}

function positiveIntegerValue(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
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
  runStatus.textContent = localRunStatusOverride ?? viewModel.status;
  lastSeqNode.textContent = lastSeq === undefined ? "-" : String(lastSeq);
  runIdNode.textContent = currentRunId ?? viewModel.runId ?? "-";

  runButton.disabled = running;
  stopButton.disabled = !running;
  resumeButton.disabled = running || !currentRunId || lastSeq === undefined;

  renderErrors(viewModel.errors);
  renderTimeline(viewModel.timeline);
  renderSideState(viewModel.timeline, viewModel.capabilities);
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
  const renderableItems = items.filter((item) => item.kind === "message" || item.kind === "artifact");
  if (renderableItems.length === 0) {
    timelineNode.className = "timeline empty";
    timelineNode.textContent = "No timeline items";
    return;
  }

  timelineNode.className = "timeline";
  timelineNode.replaceChildren(...renderableItems.map(renderTimelineItem));
}

function renderTimelineItem(
  item: Extract<AgentUXTimelineItem, { kind: "message" | "artifact" }>,
): HTMLElement {
  return item.kind === "message" ? renderMessageItem(item) : renderArtifactItem(item);
}

function renderMessageItem(item: Extract<AgentUXTimelineItem, { kind: "message" }>): HTMLElement {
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
}

function renderArtifactItem(item: Extract<AgentUXTimelineItem, { kind: "artifact" }>): HTMLElement {
  const article = document.createElement("article");
  article.className = "artifact-card";

  const meta = document.createElement("div");
  meta.className = "message-meta";
  meta.textContent = `${item.artifactKind} artifact - ${item.status}`;
  article.append(meta);

  if (item.title) {
    const title = document.createElement("h2");
    title.className = "artifact-title";
    title.textContent = item.title;
    article.append(title);
  }

  if (item.artifactKind !== "ui" || !item.data) {
    const body = document.createElement("p");
    body.className = "artifact-fallback";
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

function renderMarkdownArtifact(
  artifactId: string,
  artifact: Extract<AgentUXUIArtifact, { kind: "markdown" }>,
): HTMLElement {
  const section = document.createElement("section");
  section.className = "ui-artifact";

  const body = document.createElement("div");
  body.className = "artifact-markdown";
  body.textContent = artifact.markdown;
  section.append(body);

  appendArtifactActions(section, artifactId, artifact.actions);
  return section;
}

function renderCardArtifact(
  artifactId: string,
  artifact: Extract<AgentUXUIArtifact, { kind: "card" }>,
): HTMLElement {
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

function renderFormArtifact(
  artifactId: string,
  artifact: Extract<AgentUXUIArtifact, { kind: "form" }>,
): HTMLElement {
  const formNode = document.createElement("form");
  formNode.className = "ui-artifact artifact-form";

  if (artifact.title) {
    const title = document.createElement("h3");
    title.textContent = artifact.title;
    formNode.append(title);
  }

  if (artifact.description) {
    const description = document.createElement("p");
    description.textContent = artifact.description;
    formNode.append(description);
  }

  for (const field of artifact.fields) {
    formNode.append(renderArtifactFormField(field));
  }

  const actionKey = artifactActionKey(artifactId, artifact.submitAction.actionId);
  const submit = artifactActionButton(artifactId, artifact.submitAction);
  submit.type = "submit";
  submit.disabled = pendingClientActions.has(actionKey);
  formNode.append(submit);

  formNode.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitArtifactAction(artifactId, artifact.submitAction.actionId, collectArtifactFormValue(
      formNode,
      artifact.fields,
    ));
  });

  return formNode;
}

function renderArtifactFormField(field: AgentUXUIFormField): HTMLElement {
  const label = document.createElement("label");
  label.className = field.type === "boolean" ? "artifact-checkbox" : "artifact-field";

  const text = document.createElement("span");
  text.textContent = field.label;

  const input = createArtifactFieldControl(field);
  if (field.required) {
    input.required = true;
  }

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
      const optionNode = document.createElement("option");
      optionNode.value = String(option.value);
      optionNode.textContent = option.label;
      optionNode.selected = option.value === field.defaultValue;
      select.append(optionNode);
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

function appendArtifactActions(
  section: HTMLElement,
  artifactId: string,
  actions: AgentUXUIAction[] | undefined,
): void {
  if (!actions || actions.length === 0) {
    return;
  }

  const row = document.createElement("div");
  row.className = "artifact-actions";
  row.append(...actions.map((action) => artifactActionButton(artifactId, action)));
  section.append(row);
}

function artifactActionButton(artifactId: string, action: AgentUXUIAction): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = action.label;
  button.dataset.intent = action.intent ?? "secondary";
  button.disabled = pendingClientActions.has(artifactActionKey(artifactId, action.actionId));
  button.addEventListener("click", () => {
    void submitArtifactAction(artifactId, action.actionId);
  });
  return button;
}

function collectArtifactFormValue(
  formNode: HTMLFormElement,
  fields: AgentUXUIFormField[],
): Record<string, unknown> {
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
  if (typeof value === "string") {
    return value;
  }

  if (value === null || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return JSON.stringify(value);
}

function renderSideState(
  items: AgentUXTimelineItem[],
  capabilities: AgentUXCapabilityTrayItem[],
): void {
  const reasoning = items.filter((item) => item.kind === "reasoning");
  const tools = items.filter((item) => item.kind === "tool");
  const artifacts = items.filter((item) => item.kind === "artifact");

  reasoningState.textContent = reasoning.length === 0
    ? "No public reasoning state"
    : reasoning.map((item) => `${item.status}: ${item.summary ?? item.label ?? item.id}`).join("\n");
  renderToolState(tools);
  artifactState.textContent = artifacts.length === 0
    ? "No artifacts"
    : artifacts.map((item) => `${item.title ?? item.id}: ${item.status}`).join("\n");
  renderCapabilityState(capabilities);
}

function renderToolState(tools: Extract<AgentUXTimelineItem, { kind: "tool" }>[]): void {
  if (tools.length === 0) {
    toolState.className = "empty-state";
    toolState.textContent = "No tool calls";
    return;
  }

  toolState.className = "tool-list";
  toolState.replaceChildren(...tools.map((item) => {
    const card = document.createElement("div");
    card.className = "tool-card";

    const summary = document.createElement("div");
    summary.className = "tool-summary";
    summary.textContent = `${item.title}: ${item.status}${item.preview ? ` - ${item.preview}` : ""}`;
    card.append(summary);

    if (item.status === "awaiting_approval") {
      const prompt = document.createElement("div");
      prompt.className = "tool-approval-prompt";
      prompt.textContent = item.approval?.prompt ?? "Tool call is waiting for approval.";
      card.append(prompt);

      const row = document.createElement("div");
      row.className = "tool-actions";
      row.append(
        toolApprovalButton(item.id, true),
        toolApprovalButton(item.id, false),
      );
      card.append(row);
    }

    return card;
  }));
}

function toolApprovalButton(toolCallId: string, approved: boolean): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = approved ? "Approve" : "Deny";
  button.disabled = pendingClientActions.has(toolCallId);
  button.addEventListener("click", () => {
    void submitToolApproval(toolCallId, approved);
  });
  return button;
}

function renderCapabilityState(capabilities: AgentUXCapabilityTrayItem[]): void {
  if (capabilities.length === 0) {
    capabilityState.className = "empty-state";
    capabilityState.textContent = "No capabilities";
    return;
  }

  capabilityState.className = "capability-list";
  capabilityState.replaceChildren(...capabilities.map((item) => {
    const card = document.createElement("div");
    card.className = "capability-card";
    card.dataset.status = item.status;

    const summary = document.createElement("div");
    summary.className = "capability-summary";
    summary.textContent = `${item.title}: ${item.status}`;
    card.append(summary);

    const detailText = item.reason ?? item.detachedMessage ?? item.description;
    if (detailText) {
      const detail = document.createElement("div");
      detail.className = "capability-detail";
      detail.textContent = detailText;
      card.append(detail);
    }

    if (item.status === "suggested") {
      const row = document.createElement("div");
      row.className = "capability-actions";
      row.append(capabilityAttachButton(item.id));
      card.append(row);
    }

    return card;
  }));
}

function capabilityAttachButton(capabilityId: string): HTMLButtonElement {
  const pendingKey = capabilityActionKey(capabilityId);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Attach";
  button.disabled = pendingClientActions.has(pendingKey);
  button.addEventListener("click", () => {
    void submitCapabilityAttach(capabilityId);
  });
  return button;
}

async function submitToolApproval(toolCallId: string, approved: boolean): Promise<void> {
  if (pendingClientActions.has(toolCallId)) {
    return;
  }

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
  }, {
    approved,
  });

  try {
    const response = await fetch("/api/client-events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(clientEvent),
    });

    if (!response.ok) {
      throw new Error(`Client event returned HTTP ${response.status}.`);
    }

    if (!running && currentRunId) {
      await startRun({ resume: true });
    }
  } catch (error) {
    pendingClientActions.delete(toolCallId);
    localError = error instanceof Error ? error.message : "Unknown client event error.";
  } finally {
    pendingClientActions.delete(toolCallId);
    render();
  }
}

async function submitCapabilityAttach(capabilityId: string): Promise<void> {
  const pendingKey = capabilityActionKey(capabilityId);
  if (pendingClientActions.has(pendingKey)) {
    return;
  }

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
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(clientEvent),
    });

    if (!response.ok) {
      throw new Error(`Client event returned HTTP ${response.status}.`);
    }

    if (!running && currentRunId) {
      await startRun({ resume: true });
    }
  } catch (error) {
    localError = error instanceof Error ? error.message : "Unknown client event error.";
  } finally {
    pendingClientActions.delete(pendingKey);
    render();
  }
}

async function submitArtifactAction(
  artifactId: string,
  actionId: string,
  value?: unknown,
): Promise<void> {
  const pendingKey = artifactActionKey(artifactId, actionId);
  if (pendingClientActions.has(pendingKey)) {
    return;
  }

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
  }, {
    actionId,
    value,
  });

  try {
    const response = await fetch("/api/client-events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(clientEvent),
    });

    if (!response.ok) {
      throw new Error(`Client event returned HTTP ${response.status}.`);
    }
  } catch (error) {
    localError = error instanceof Error ? error.message : "Unknown client event error.";
  } finally {
    pendingClientActions.delete(pendingKey);
    render();
  }
}

function artifactActionKey(artifactId: string, actionId: string): string {
  return `artifact:${artifactId}:${actionId}`;
}

function capabilityActionKey(capabilityId: string): string {
  return `capability:${capabilityId}:attach`;
}

function getOrCreateClientId(): string {
  const existing = window.localStorage.getItem("agent-ux-client-id");
  if (existing) {
    return existing;
  }

  const next = `client_${crypto.randomUUID()}`;
  window.localStorage.setItem("agent-ux-client-id", next);
  return next;
}

function nextClientSeq(): number {
  clientSeq += 1;
  window.localStorage.setItem("agent-ux-client-seq", String(clientSeq));
  return clientSeq;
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
