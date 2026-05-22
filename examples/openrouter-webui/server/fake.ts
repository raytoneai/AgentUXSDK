import { randomUUID } from "node:crypto";
import {
  agentUXEventBuilders,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";
import type { DemoOpenRouterToolResult } from "./agentux-stream.js";

export type FakePreset = "text-only" | "reasoning-text" | "tool-call" | "artifact" | "run-error";
export type ReasoningScenario = "none" | "status" | "summary" | "status+summary" | "synthetic";

export type FakeRunOptions = {
  preset: FakePreset;
  reasoningScenario: ReasoningScenario;
  speedMultiplier: number;
};

export type WorkbenchDebugTrace = {
  traceId: string;
  runId: string;
  seq?: number;
  stage: "provider.raw" | "adapter.normalized" | "canonical.event";
  ts: number;
  enabledBy: "workbench-debug";
  payload: unknown;
};

export type FakeRunCallbacks = {
  runId: string;
  publish: (event: AgentUXEvent) => void;
  meta: () => AgentUXEventBuilderMeta;
  addDebugTraces: (traces: WorkbenchDebugTrace[]) => void;
  signal?: AbortSignal;
};

export const FAKE_TOOL_NAME = "web_search";

export function executeFakeWebSearch(args: unknown): DemoOpenRouterToolResult {
  const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null;
  const query = isRecord(args) && typeof args.query === "string"
    ? args.query
    : "Agent UX workbench";
  return {
    result: {
      hits: [
        "Agent UX SDK: protocol and transport docs",
        "Workbench features — canonical events, runtime state, render model",
        "OpenRouter adapter — normalized chunk pipeline",
      ],
      query,
      source: "fake-search",
    },
    resultPreview: `3 results for "${query}"`,
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    // Resolve (not reject) on abort so the caller's `if (sig?.aborted) return`
    // guard takes over cleanly and the enclosing finally always runs.
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

function d(ms: number, speed: number, signal?: AbortSignal): Promise<void> {
  return sleep(ms / speed, signal);
}

function pub(cb: FakeRunCallbacks, event: AgentUXEvent): void {
  if (!cb.signal?.aborted) cb.publish(event);
}

export async function runFakePreset(options: FakeRunOptions, cb: FakeRunCallbacks): Promise<void> {
  switch (options.preset) {
    case "text-only": return runTextOnly(options, cb);
    case "reasoning-text": return runReasoningText(options, cb);
    case "tool-call": return runToolCall(options, cb);
    case "artifact": return runArtifact(options, cb);
    case "run-error": return runRunError(options, cb);
  }
}

// ---- text-only ----

const TEXT_CHUNKS = [
  "Agent UX ", "decouples ", "the LLM stream ", "from the rendered UI. ",
  "Each provider chunk ", "passes through an adapter ", "and becomes a canonical event. ",
  "The runtime reduces ", "those events into ", "deterministic state, ",
  "and the view model renders ", "only from that state — ",
  "never directly from ", "the raw stream.",
];

async function runTextOnly(opts: FakeRunOptions, cb: FakeRunCallbacks): Promise<void> {
  const textId = "fake_text_01";
  const sp = opts.speedMultiplier;
  const sig = cb.signal;

  pub(cb, agentUXEventBuilders.runStarted(cb.meta(), { title: "Fake: text stream" }));
  await d(200, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.textStarted(cb.meta(), { textId, role: "assistant", format: "markdown" }));
  let textTraced = false;
  for (const chunk of TEXT_CHUNKS) {
    await d(28 + Math.random() * 18, sp, sig); if (sig?.aborted) return;
    pub(cb, agentUXEventBuilders.textDelta(cb.meta(), { textId, delta: chunk }));
    if (!textTraced) {
      cb.addDebugTraces(syntheticTrace(cb.runId, "text.delta", { content: chunk }));
      textTraced = true;
    }
  }
  await d(80, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.textFinished(cb.meta(), { textId }));
  await d(100, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.runFinished(cb.meta(), { metadata: { provider: { name: "fake", model: "fake/text-v1" } } }));
}

// ---- reasoning-text ----

const REASONING_CHUNKS = [
  "The architecture separates concerns cleanly: ",
  "provider → adapter → canonical event → runtime → renderer. ",
  "The adapter normalizes ", "provider-specific streams ",
  "into a protocol-neutral shape. ",
  "The runtime applies the reducer deterministically. ",
  "The renderer reads only from the view model.",
];

async function runReasoningText(opts: FakeRunOptions, cb: FakeRunCallbacks): Promise<void> {
  const textId = "fake_text_02";
  const reasoningId = "fake_rsn_01";
  const sp = opts.speedMultiplier;
  const sig = cb.signal;
  const scenario = opts.reasoningScenario;

  pub(cb, agentUXEventBuilders.runStarted(cb.meta(), { title: "Fake: reasoning + text" }));
  await d(150, sp, sig); if (sig?.aborted) return;

  if (scenario !== "none") {
    pub(cb, agentUXEventBuilders.reasoningStatus(cb.meta(), {
      reasoningId, status: "thinking", label: "Reasoning",
    }));
    cb.addDebugTraces(syntheticTrace(cb.runId, "reasoning.status", { reasoning: "thinking..." }));
    await d(420, sp, sig); if (sig?.aborted) return;

    if (scenario === "status" || scenario === "status+summary" || scenario === "synthetic") {
      pub(cb, agentUXEventBuilders.reasoningStatus(cb.meta(), {
        reasoningId, status: "planning", label: "Planning response",
      }));
      await d(360, sp, sig); if (sig?.aborted) return;
    }

    if (scenario === "synthetic") {
      pub(cb, agentUXEventBuilders.reasoningStatus(cb.meta(), {
        reasoningId, status: "checking", label: "Verifying",
      }));
      await d(240, sp, sig); if (sig?.aborted) return;
    }

    if (scenario === "summary" || scenario === "status+summary" || scenario === "synthetic") {
      pub(cb, agentUXEventBuilders.reasoningSummary(cb.meta(), {
        reasoningId,
        summary: "Analyzed the question. The SDK separates provider concerns from UI rendering via a canonical event protocol and deterministic runtime reducer.",
        kind: "summary",
        format: "markdown",
      }));
      await d(200, sp, sig); if (sig?.aborted) return;
    }

    pub(cb, agentUXEventBuilders.reasoningFinished(cb.meta(), { reasoningId }));
    await d(300, sp, sig); if (sig?.aborted) return;
  }

  pub(cb, agentUXEventBuilders.textStarted(cb.meta(), { textId, role: "assistant", format: "markdown" }));
  let rsn2Traced = false;
  for (const chunk of REASONING_CHUNKS) {
    await d(34 + Math.random() * 14, sp, sig); if (sig?.aborted) return;
    pub(cb, agentUXEventBuilders.textDelta(cb.meta(), { textId, delta: chunk }));
    if (!rsn2Traced) {
      cb.addDebugTraces(syntheticTrace(cb.runId, "text.delta", { content: chunk }));
      rsn2Traced = true;
    }
  }
  await d(80, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.textFinished(cb.meta(), { textId }));
  await d(100, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.runFinished(cb.meta(), { metadata: { provider: { name: "fake", model: "fake/reasoning-v1" } } }));
}

// ---- tool-call ----

const TOOL_ARG_CHUNKS = ['{"query":', ' "Agent UX SDK', ' protocol architecture"}'];

async function runToolCall(opts: FakeRunOptions, cb: FakeRunCallbacks): Promise<void> {
  const textId = "fake_text_03";
  const toolCallId = "fake_tool_01";
  const sp = opts.speedMultiplier;
  const sig = cb.signal;

  pub(cb, agentUXEventBuilders.runStarted(cb.meta(), { title: "Fake: tool call" }));
  await d(150, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.textStarted(cb.meta(), { textId, role: "assistant" }));
  for (const chunk of ["I'll search ", "for that information."]) {
    await d(45, sp, sig); if (sig?.aborted) return;
    pub(cb, agentUXEventBuilders.textDelta(cb.meta(), { textId, delta: chunk }));
  }
  pub(cb, agentUXEventBuilders.textFinished(cb.meta(), { textId }));
  await d(200, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.toolCallStarted(cb.meta(), {
    toolCallId, name: FAKE_TOOL_NAME, title: "web_search", safety: "needs_approval",
  }));
  cb.addDebugTraces(syntheticTrace(cb.runId, "tool.call.started", {
    tool_calls: [{ index: 0, id: toolCallId, function: { name: FAKE_TOOL_NAME } }],
  }));

  for (const argChunk of TOOL_ARG_CHUNKS) {
    await d(65, sp, sig); if (sig?.aborted) return;
    pub(cb, agentUXEventBuilders.toolCallArgsDelta(cb.meta(), {
      toolCallId, delta: argChunk, format: "json-fragment",
    }));
  }
  await d(200, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.toolCallAwaitingApproval(cb.meta(), {
    toolCallId,
    prompt: "Allow web_search to query for Agent UX SDK protocol architecture?",
    argsPreview: { query: "Agent UX SDK protocol architecture" },
  }));
  // Session stays open — approval handler continues the run.
}

// ---- artifact ----

const FAKE_CARD_ARTIFACT = {
  schemaVersion: "0.1",
  kind: "card",
  title: "Agent UX SDK",
  body: "A headless SDK for rendering LLM agent streams as stable, deterministic UI.",
  fields: [
    { label: "Protocol", value: "agent-ux v0.1" },
    { label: "Transport", value: "SSE / HTTP" },
    { label: "Packages", value: "protocol · runtime · render-core · react" },
  ],
  actions: [
    { actionId: "view_docs", label: "View docs", intent: "secondary" },
  ],
};

async function runArtifact(opts: FakeRunOptions, cb: FakeRunCallbacks): Promise<void> {
  const textId = "fake_text_04";
  const artifactId = "fake_art_01";
  const sp = opts.speedMultiplier;
  const sig = cb.signal;

  pub(cb, agentUXEventBuilders.runStarted(cb.meta(), { title: "Fake: artifact" }));
  await d(150, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.textStarted(cb.meta(), { textId, role: "assistant" }));
  for (const chunk of ["Here's ", "a summary card:"]) {
    await d(45, sp, sig); if (sig?.aborted) return;
    pub(cb, agentUXEventBuilders.textDelta(cb.meta(), { textId, delta: chunk }));
  }
  pub(cb, agentUXEventBuilders.textFinished(cb.meta(), { textId }));
  await d(200, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.artifactCreated(cb.meta(), {
    artifactId, kind: "ui", title: "SDK overview", mimeType: "application/vnd.agent-ux.ui+json",
  }));
  cb.addDebugTraces(syntheticTrace(cb.runId, "artifact.created", { object: "artifact", kind: "ui" }));
  await d(150, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.artifactDelta(cb.meta(), {
    artifactId, delta: FAKE_CARD_ARTIFACT, format: "json",
  }));
  await d(100, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.artifactFinished(cb.meta(), {
    artifactId, status: "success", uri: "memory://fake_art_01",
  }));
  await d(100, sp, sig); if (sig?.aborted) return;
  pub(cb, agentUXEventBuilders.runFinished(cb.meta(), {}));
}

// ---- run-error ----

async function runRunError(opts: FakeRunOptions, cb: FakeRunCallbacks): Promise<void> {
  const textId = "fake_text_05";
  const sp = opts.speedMultiplier;
  const sig = cb.signal;

  pub(cb, agentUXEventBuilders.runStarted(cb.meta(), { title: "Fake: run error" }));
  await d(150, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.textStarted(cb.meta(), { textId, role: "assistant" }));
  for (const chunk of ["Starting to process... "]) {
    await d(60, sp, sig); if (sig?.aborted) return;
    pub(cb, agentUXEventBuilders.textDelta(cb.meta(), { textId, delta: chunk }));
  }
  pub(cb, agentUXEventBuilders.textFinished(cb.meta(), { textId }));
  await d(400, sp, sig); if (sig?.aborted) return;

  pub(cb, agentUXEventBuilders.runError(cb.meta(), {
    code: "FAKE_QUOTA_EXCEEDED",
    category: "quota",
    retryable: true,
    userMessage: "The provider is rate limited right now. Try again shortly.",
    developerMessage: "Fake run error: simulating quota exceeded for workbench demo.",
  }));
  cb.addDebugTraces(syntheticTrace(cb.runId, "run.error", {
    error: { code: "rate_limit_exceeded", status: 429, message: "Too many requests" },
  }));
}

// ---- synthetic debug trace helpers ----

function syntheticTrace(
  runId: string,
  representative: string,
  rawChunkContent: unknown,
): WorkbenchDebugTrace[] {
  const now = Date.now();
  return [
    {
      traceId: randomUUID(),
      runId,
      stage: "provider.raw",
      ts: now,
      enabledBy: "workbench-debug",
      payload: {
        _note: "Synthetic: representative provider chunk",
        _event: representative,
        id: "chatcmpl-fake-workbench",
        object: "chat.completion.chunk",
        model: "fake/v1",
        choices: [{ index: 0, delta: rawChunkContent, finish_reason: null }],
      },
    },
    {
      traceId: randomUUID(),
      runId,
      stage: "adapter.normalized",
      ts: now + 1,
      enabledBy: "workbench-debug",
      payload: {
        _note: "Synthetic: normalized adapter chunk before canonical event",
        type: representative,
      },
    },
    {
      traceId: randomUUID(),
      runId,
      stage: "canonical.event",
      ts: now + 2,
      enabledBy: "workbench-debug",
      payload: {
        _note: "See Canonical events tab for the full sequence",
        representativeType: representative,
      },
    },
  ];
}
