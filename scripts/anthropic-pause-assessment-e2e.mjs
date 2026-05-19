#!/usr/bin/env node
// E2E dogfood: Anthropic Messages stream -> @agent-ux/adapters-anthropic
// then wrap with Codex's NEW protocol events (step scopes, awaiting_input,
// assessment, heartbeat.context, reasoning.delta, reasoning.private) and
// dispatch into a fresh runtime to verify reducer + view model semantics.

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { anthropicAdapter } from "@agent-ux/adapters-anthropic";
import { collectAgentUXAdapterEvents } from "@agent-ux/adapters-core";
import { agentUXEventBuilders } from "@agent-ux/protocol";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import { createAgentUXViewModel, groupTimelineByScope } from "@agent-ux/render-core";

const __dirname = dirname(fileURLToPath(import.meta.url));
const RUN_ID = "run_anthropic_e2e";
const BASE = process.env.ANTHROPIC_BASE_URL;
const TOKEN = process.env.ANTHROPIC_AUTH_TOKEN;
const MODELS = ["claude-sonnet-4-6", "claude-haiku-4-5-20251001", "claude-opus-4-7"];

const passed = [];
const failed = [];
const skipped = [];

function assert(label, cond, detail) {
  if (cond) {
    passed.push(label);
    console.log(`[PASS] ${label}`);
  } else {
    failed.push(label);
    console.log(`[FAIL] ${label}${detail ? ` -- ${detail}` : ""}`);
  }
}
function skip(label, reason) {
  skipped.push(label);
  console.log(`[SKIP] ${label} -- ${reason}`);
}

// ---- SSE parsing ---------------------------------------------------------
async function* parseSSE(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLines = block
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6));
      if (!dataLines.length) continue;
      const data = dataLines.join("\n");
      if (data === "[DONE]") return;
      try {
        yield JSON.parse(data);
      } catch {
        /* ignore malformed sse data */
      }
    }
  }
}

async function tryLive() {
  if (!BASE || !TOKEN) return null;
  for (const model of MODELS) {
    for (const withThinking of [true, false]) {
      const body = {
        model,
        max_tokens: 256,
        stream: true,
        messages: [{ role: "user", content: "Briefly: name two primary colors." }],
      };
      if (withThinking) {
        body.thinking = { type: "enabled", budget_tokens: 1024 };
        body.max_tokens = 1600;
      }
      try {
        const res = await fetch(`${BASE.replace(/\/$/, "")}/v1/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "text/event-stream",
            "anthropic-version": "2023-06-01",
            "x-api-key": TOKEN,
            authorization: `Bearer ${TOKEN}`,
          },
          body: JSON.stringify(body),
        });
        const ct = res.headers.get("content-type") || "";
        if (!res.ok || !ct.includes("event-stream")) {
          const txt = await res.text().catch(() => "");
          console.log(
            `[INFO] live attempt failed model=${model} thinking=${withThinking} status=${res.status} ct=${ct} body=${txt.slice(0, 200)}`,
          );
          continue;
        }
        const chunks = [];
        for await (const chunk of parseSSE(res.body)) chunks.push(chunk);
        return { mode: "live-api", model, thinking: withThinking, chunks };
      } catch (err) {
        console.log(`[INFO] live error model=${model} thinking=${withThinking}: ${err.message}`);
      }
    }
  }
  return null;
}

function loadFixture() {
  const path = resolve(
    __dirname,
    "../fixtures/provider-chunks/anthropic-messages-live-text.chunks.jsonl",
  );
  const chunks = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  return { mode: "fixture-fallback", model: "claude-haiku-4-5 (fixture)", thinking: false, chunks };
}

// ---- Codex orchestration wrappers ---------------------------------------
function makeBuilderMeta(seq, ts, runId, extra = {}) {
  return {
    id: `evt_e2e_${seq}`,
    runId,
    seq,
    ts,
    ...extra,
  };
}

async function main() {
  console.log("[INFO] starting Anthropic pause/assessment e2e dogfood");
  let source = await tryLive();
  if (!source) {
    source = loadFixture();
  }
  console.log(`[MODE] ${source.mode}`);
  console.log(`[MODEL] ${source.model}`);
  console.log(`[CHUNKS] ${source.chunks.length}`);

  // 1. Convert Anthropic chunks -> canonical events via adapter
  const adapterEvents = await collectAgentUXAdapterEvents(
    anthropicAdapter.toAgentUXEvents(source.chunks, {
      runId: RUN_ID,
      threadId: "thread_e2e",
      startingSeq: 1,
      now: () => 1760000090000,
      idFactory: (prefix) => `${prefix}_e2e`,
    }),
  );

  // We'll renumber seqs ourselves when interleaving with orchestration events.
  let seq = 0;
  let ts = 1760000090000;
  const meta = (extra = {}) =>
    makeBuilderMeta(++seq, (ts += 1), RUN_ID, { threadId: "thread_e2e", ...extra });

  const runtime = createAgentUXRuntime();
  const statusTrail = [runtime.getState().runs[RUN_ID]?.status ?? "idle"];
  const dispatch = (evt) => {
    runtime.dispatch(evt);
    const s = runtime.getState().runs[RUN_ID]?.status ?? "idle";
    if (s !== statusTrail[statusTrail.length - 1]) statusTrail.push(s);
  };

  // ---- Orchestration: run.started, step.started loop ---
  dispatch(agentUXEventBuilders.runStarted(meta(), { title: "Anthropic e2e" }));
  dispatch(
    agentUXEventBuilders.stepStarted(meta(), {
      stepId: "step_loop_1",
      label: "loop iteration 1",
      kind: "custom",
      scope: { kind: "loop_iteration", index: 1 },
    }),
  );
  dispatch(
    agentUXEventBuilders.heartbeat(meta(), {
      serverTime: ts,
      context: { tokenEstimate: 512, contextWindow: 200000 },
    }),
  );

  // ---- Inject a reasoning.private event mid-stream to test invariant ---
  dispatch(
    agentUXEventBuilders.reasoningPrivate(meta(), {
      reasoningId: "rsn_private_test",
      kind: "signature",
      value: "fake-sig-must-not-leak-to-viewmodel",
      provider: "anthropic",
    }),
  );

  // ---- Adapter-derived events, but skip the adapter's run.started/run.finished
  // because the orchestration owns those. Renumber seqs.
  const adapterFiltered = adapterEvents.filter(
    (e) => e.type !== "run.started" && e.type !== "run.finished",
  );
  let hadReasoning = false;
  let providerUsage;
  // Find the adapter's run.finished (if any) for usage extraction.
  const adapterFinished = adapterEvents.find((e) => e.type === "run.finished");
  if (adapterFinished?.payload?.usage) {
    providerUsage = adapterFinished.payload.usage;
  }
  for (const evt of adapterFiltered) {
    if (evt.type === "reasoning.status" || evt.type === "reasoning.summary" || evt.type === "reasoning.delta") {
      hadReasoning = true;
    }
    // Rebuild event with our seq/ts
    const rebuilt = {
      ...evt,
      id: `evt_e2e_adapter_${++seq}`,
      seq,
      ts: ++ts,
      runId: RUN_ID,
      threadId: "thread_e2e",
    };
    dispatch(rebuilt);
  }

  // ---- step.started verification (nested) ---
  dispatch(
    agentUXEventBuilders.stepStarted(meta(), {
      stepId: "step_verify",
      label: "verification",
      kind: "verification",
      scope: { kind: "verification", parentStepId: "step_loop_1" },
    }),
  );

  // ---- step.finished verify with failed assessment ---
  const failingAssessment = {
    outcome: "incomplete",
    summary: "Verification produced one failing required check",
    detail: "primary-colors response missing required entry",
    checks: [
      {
        key: "must_list_two_colors",
        label: "Lists two primary colors",
        passed: false,
        required: true,
        detail: "Only one color enumerated",
      },
      {
        key: "warm_palette_optional",
        label: "Prefers warm tones",
        passed: false,
        required: false,
        detail: "Soft warning only",
      },
    ],
  };

  dispatch(
    agentUXEventBuilders.stepFinished(meta(), {
      stepId: "step_verify",
      status: "error",
      summary: "verification failed",
      assessment: failingAssessment,
    }),
  );

  // Invariant check: status should NOT be awaiting_input yet
  const statusAfterStepFinished = runtime.getState().runs[RUN_ID].status;
  assert(
    "step.finished.assessment with failed required check does NOT auto-flip to awaiting_input",
    statusAfterStepFinished === "running",
    `actual status=${statusAfterStepFinished}`,
  );

  // ---- explicit run.awaiting_input ---
  dispatch(
    agentUXEventBuilders.runAwaitingInput(meta(), {
      reason: "verification_failed",
      message: "verification failed; retry?",
      assessment: failingAssessment,
      resume: { allowed: true, prompt: "retry?" },
    }),
  );

  const statusAfterAwait = runtime.getState().runs[RUN_ID].status;
  assert(
    "run.awaiting_input flips status to awaiting_input",
    statusAfterAwait === "awaiting_input",
    `actual=${statusAfterAwait}`,
  );

  // ---- heartbeat (must NOT flip status) ---
  dispatch(
    agentUXEventBuilders.heartbeat(meta(), {
      serverTime: ts,
      context: { tokenEstimate: 512, contextWindow: 200000 },
    }),
  );
  const statusAfterHeartbeat = runtime.getState().runs[RUN_ID].status;
  assert(
    "heartbeat while awaiting_input does NOT flip status to running",
    statusAfterHeartbeat === "awaiting_input",
    `actual=${statusAfterHeartbeat}`,
  );

  // ---- text.delta to a fresh textId (must trigger implicit resume) ---
  dispatch(
    agentUXEventBuilders.textStarted(meta(), {
      textId: "txt_resume_1",
      role: "assistant",
      format: "markdown",
    }),
  );
  dispatch(
    agentUXEventBuilders.textDelta(meta(), {
      textId: "txt_resume_1",
      delta: "Retrying with corrected answer: red and blue.",
    }),
  );
  dispatch(
    agentUXEventBuilders.textFinished(meta(), {
      textId: "txt_resume_1",
    }),
  );
  const statusAfterResume = runtime.getState().runs[RUN_ID].status;
  assert(
    "non-heartbeat event after awaiting_input implicitly resumes to running",
    statusAfterResume === "running",
    `actual=${statusAfterResume}`,
  );

  // ---- step.finished loop success ---
  dispatch(
    agentUXEventBuilders.stepFinished(meta(), {
      stepId: "step_loop_1",
      status: "success",
      summary: "loop iteration succeeded after retry",
    }),
  );

  // ---- run.finished with assessment + usage ---
  const finalUsage = providerUsage ?? { inputTokens: 13, outputTokens: 25, totalTokens: 38 };
  dispatch(
    agentUXEventBuilders.runFinished(meta(), {
      usage: finalUsage,
      assessment: {
        outcome: "success",
        summary: "All checks passed after retry",
        checks: [
          {
            key: "must_list_two_colors",
            label: "Lists two primary colors",
            passed: true,
            required: true,
          },
        ],
      },
    }),
  );

  // ---- Final state inspections ---
  const state = runtime.getState();
  const run = state.runs[RUN_ID];
  const vm = createAgentUXViewModel(state, { runId: RUN_ID });

  assert(
    "status transitioned idle -> running -> awaiting_input -> running -> finished",
    JSON.stringify(statusTrail) ===
      JSON.stringify(["idle", "running", "awaiting_input", "running", "finished"]),
    `trail=${JSON.stringify(statusTrail)}`,
  );

  assert(
    "run.awaitingInput is undefined after resume + finish",
    run.awaitingInput === undefined,
    `awaitingInput=${JSON.stringify(run.awaitingInput)}`,
  );

  assert(
    "run.heartbeatContext.tokenEstimate === 512",
    run.heartbeatContext?.tokenEstimate === 512,
    `got=${JSON.stringify(run.heartbeatContext)}`,
  );

  assert(
    "run.assessment exists (latest)",
    !!run.assessment && typeof run.assessment.outcome === "string",
    `assessment=${JSON.stringify(run.assessment)}`,
  );

  assert(
    "viewModel.timeline contains items",
    Array.isArray(vm.timeline) && vm.timeline.length > 0,
    `len=${vm.timeline?.length}`,
  );

  // Check group nesting
  const scoped = groupTimelineByScope(vm.timeline);
  let verifyNestedUnderLoop = false;
  for (const root of scoped) {
    if (root.item.kind === "step" && root.item.id === "step_loop_1") {
      verifyNestedUnderLoop = root.children.some(
        (c) => c.item.kind === "step" && c.item.id === "step_verify",
      );
    }
  }
  assert(
    "groupTimelineByScope nests step_verify under step_loop_1",
    verifyNestedUnderLoop,
    `scoped roots=${JSON.stringify(scoped.map((n) => ({ id: n.item.id, kind: n.item.kind, childIds: n.children.map((c) => c.item.id) })))}`,
  );

  // Reasoning timeline item presence (live-only assertion)
  if (hadReasoning) {
    const hasReasoningItem = vm.timeline.some((item) => item.kind === "reasoning");
    assert(
      "reasoning timeline item present when adapter emitted reasoning events",
      hasReasoningItem,
      `timeline kinds=${vm.timeline.map((i) => i.kind).join(",")}`,
    );
  } else {
    skip(
      "reasoning timeline item present",
      source.mode === "live-api"
        ? "live proxy did not emit thinking blocks"
        : "fixture lacks thinking blocks",
    );
  }

  // reasoning.private invariant: must not leak into viewModel JSON
  const vmJson = JSON.stringify(vm);
  assert(
    "reasoning.private (signature) does NOT appear in viewModel JSON",
    !vmJson.includes("fake-sig-must-not-leak-to-viewmodel"),
    "private signature value found in viewModel",
  );
  assert(
    "reasoning.private id (rsn_private_test) does NOT appear in viewModel JSON",
    !vmJson.includes("rsn_private_test"),
    "private reasoningId leaked",
  );

  // ---- Summary ---
  console.log("");
  console.log("---- SUMMARY ----");
  console.log(`mode: ${source.mode}`);
  console.log(`model: ${source.model}`);
  console.log(`adapter events: ${adapterEvents.length}`);
  console.log(`status trail: ${statusTrail.join(" -> ")}`);
  console.log(`PASS: ${passed.length}`);
  console.log(`FAIL: ${failed.length}`);
  console.log(`SKIP: ${skipped.length}`);

  if (failed.length > 0) {
    console.log("\nFailures:");
    for (const f of failed) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(2);
});
