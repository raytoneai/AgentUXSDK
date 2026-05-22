import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  agentUXClientEventBuilders,
  agentUXEventBuilders,
  validateAgentUXClientEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";
import { createServer as createViteServer, type ViteDevServer } from "vite";
import { describe, expect, it } from "vitest";

import {
  filterEventRows,
  inspectAgentUXEvents,
  parseInspectorEventStream,
} from "../src/inspector";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const exampleRoot = resolve(repoRoot, "examples/agent-run-inspector");
const browserE2EExecutable = findChromiumExecutable();
const browserE2EUnavailableReason = typeof WebSocket === "undefined"
  ? "Node global WebSocket is unavailable."
  : browserE2EExecutable === undefined
    ? "No Chromium-compatible browser executable was found."
    : undefined;
const browserE2EIt = browserE2EUnavailableReason ? it.skip : it;

const meta = (
  seq: number,
  overrides: Partial<AgentUXEventBuilderMeta> = {},
): AgentUXEventBuilderMeta => ({
  id: `evt_inspector_${seq}`,
  runId: "run_inspector",
  seq,
  ts: 1760000120000 + seq,
  ...overrides,
});

describe("agent-run-inspector example", () => {
  it("replays required fixtures into runtime state, render-core timeline, and scoped steps", () => {
    const reasoningEvents = parseFixture("fixtures/events/reasoning-policy.events.jsonl");
    const reasoningInspection = inspectAgentUXEvents(reasoningEvents, {
      runId: "run_reasoning_policy",
    });

    expect(reasoningInspection.runSummary).toMatchObject({
      runId: "run_reasoning_policy",
      status: "running",
      lastSeq: 7,
      reasoningCount: 3,
    });
    expect(reasoningInspection.timeline.map((item) => `${item.kind}:${item.id}`)).toContain(
      "reasoning:rsn_safe",
    );
    expect(reasoningInspection.privacyAudit.privateContinuationCount).toBe(1);
    expect(reasoningInspection.privacyAudit.leaked).toBe(false);
    expect(reasoningInspection.privacyAudit.leakedPrivateValues).toEqual([]);

    const pauseEvents = parseFixture("fixtures/events/pause-assessment.events.jsonl");
    const pauseInspection = inspectAgentUXEvents(pauseEvents, { runId: "run_pause" });

    expect(pauseInspection.viewModel).toMatchObject({
      status: "awaiting_input",
      awaitingInput: {
        reason: "verification_failed",
        resume: { allowed: true, prompt: "Retry after fixing the build?" },
      },
      assessment: {
        outcome: "needs_user_decision",
        summary: "Verification failed.",
      },
    });
    expect(pauseInspection.runSummary.heartbeatContext).toMatchObject({
      tokenEstimate: 2048,
      contextWindow: 8192,
      lastCompactionRemovedTurns: 12,
    });
    expect(pauseInspection.scopedTimeline).toEqual([
      expect.objectContaining({
        item: expect.objectContaining({ kind: "step", id: "step_loop_1" }),
        children: [
          expect.objectContaining({
            item: expect.objectContaining({ kind: "step", id: "step_verify_1" }),
          }),
        ],
      }),
    ]);

    const researchEvents = parseFixture("fixtures/events/research-workflow-console.events.jsonl");
    const researchInspection = inspectAgentUXEvents(researchEvents, {
      runId: "run_research_console",
      policy: { tool: { showArgs: "debug", showResult: "full" } },
    });

    expect(researchInspection.viewModel.status).toBe("awaiting_input");
    expect(researchInspection.viewModel.timeline).toContainEqual(
      expect.objectContaining({
        kind: "tool",
        id: "tool_write_draft",
        status: "awaiting_approval",
        approval: expect.objectContaining({
          correlationId: "corr_research_write_draft",
        }),
      }),
    );
    expect(researchInspection.scopedTimeline).toContainEqual(
      expect.objectContaining({
        item: expect.objectContaining({ kind: "step", id: "step_loop_1" }),
        children: [
          expect.objectContaining({
            item: expect.objectContaining({ kind: "step", id: "step_verify_1" }),
          }),
        ],
      }),
    );
  });

  it("previews state snapshots and patches from fixture replay", () => {
    const events = parseFixture("fixtures/events/runtime-mixed.events.jsonl");
    const inspection = inspectAgentUXEvents(events, { runId: "run_runtime" });

    expect(inspection.runSummary.status).toBe("finished");
    expect(inspection.statePreview.current).toMatchObject({
      phase: "patched",
      count: 2,
      items: ["a", "b"],
      nested: { extra: "yes" },
    });
    expect(inspection.statePreview.patches).toEqual([
      expect.objectContaining({ format: "merge-patch" }),
      expect.objectContaining({ format: "json-patch" }),
    ]);
  });

  it("audits private-only reasoning ids against ordinary view models", () => {
    const events = [
      agentUXEventBuilders.runStarted(meta(1), { title: "Private reasoning" }),
      agentUXEventBuilders.reasoningPrivate(meta(2, { visibility: "hidden" }), {
        reasoningId: "rsn_private_only",
        kind: "encrypted",
        value: "opaque-value-must-not-leak",
        provider: "test",
      }),
    ];
    const inspection = inspectAgentUXEvents(events);
    const viewModelJson = JSON.stringify(inspection.viewModel);

    expect(inspection.privacyAudit).toMatchObject({
      privateContinuationCount: 1,
      privateOnlyReasoningIds: ["rsn_private_only"],
      leakedPrivateOnlyIds: [],
      leakedPrivateValues: [],
      leaked: false,
    });
    expect(viewModelJson).not.toContain("rsn_private_only");
    expect(viewModelJson).not.toContain("opaque-value-must-not-leak");
  });

  it("filters canonical event rows by type and visibility and splits active messages", () => {
    const events = [
      agentUXEventBuilders.runStarted(meta(1), { title: "Split" }),
      agentUXEventBuilders.textStarted(meta(2, { messageId: "msg_done" }), {
        textId: "txt_done",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(3, { messageId: "msg_done" }), {
        textId: "txt_done",
        delta: "Historical",
      }),
      agentUXEventBuilders.textFinished(meta(4, { messageId: "msg_done" }), {
        textId: "txt_done",
      }),
      agentUXEventBuilders.textStarted(meta(5, { messageId: "msg_active" }), {
        textId: "txt_active",
        role: "assistant",
        format: "plain",
      }),
      agentUXEventBuilders.textDelta(meta(6, { messageId: "msg_active", visibility: "developer" }), {
        textId: "txt_active",
        delta: "Active",
      }),
    ];
    const inspection = inspectAgentUXEvents(events, {
      policy: { visibility: { show: "developer" } },
    });

    expect(inspection.messageSplit.historical.map((message) => message.id)).toEqual(["msg_done"]);
    expect(inspection.messageSplit.active?.id).toBe("msg_active");
    expect(filterEventRows(inspection.eventRows, { type: "text.delta" }).map((row) => row.seq))
      .toEqual([3, 6]);
    expect(filterEventRows(inspection.eventRows, { visibility: "developer" }).map((row) => row.seq))
      .toEqual([6]);
  });

  it("keeps the example outside core packages and ready to run as a private Vite app", () => {
    const packageJson = JSON.parse(
      readFileSync(resolve(repoRoot, "examples/agent-run-inspector/package.json"), "utf8"),
    ) as { private?: boolean; dependencies?: Record<string, string> };
    const appSource = readFileSync(
      resolve(repoRoot, "examples/agent-run-inspector/src/App.tsx"),
      "utf8",
    );
    const indexHtml = readFileSync(
      resolve(repoRoot, "examples/agent-run-inspector/index.html"),
      "utf8",
    );

    expect(packageJson.private).toBe(true);
    expect(packageJson.dependencies).toMatchObject({
      "@agent-ux/protocol": "file:../../packages/protocol",
      "@agent-ux/react": "file:../../packages/react",
      "@agent-ux/render-core": "file:../../packages/render-core",
      "@agent-ux/runtime": "file:../../packages/runtime",
      "@agent-ux/transport-sse": "file:../../packages/transport-sse",
    });
    expect(appSource).toContain("reasoning-policy.events.jsonl?raw");
    expect(appSource).toContain("research-workflow-console.events.jsonl?raw");
    expect(appSource).toContain("pause-assessment.events.jsonl?raw");
    expect(appSource).toContain("useAgentUXMessageSplit");
    expect(appSource).toContain("groupTimelineByScope");
    expect(appSource).toContain("AgentTimelineView");
    expect(appSource).not.toContain("ACTIVITY_");
    expect(indexHtml).toContain('rel="icon"');
  });

  it("loads grouped scenario-first micro fixtures for every playground acceptance area", () => {
    const scenarioDir = resolve(repoRoot, "fixtures/events/scenarios");
    const scenarioFiles = readdirSync(scenarioDir)
      .filter((file) => file.endsWith(".events.jsonl"))
      .sort();

    expect(scenarioFiles).toEqual([
      "artifacts-action-correlation.events.jsonl",
      "awaiting-resume-heartbeat.events.jsonl",
      "message-stability-streaming.events.jsonl",
      "reasoning-kinds.events.jsonl",
      "scoped-steps-assessment.events.jsonl",
      "tool-approval-lifecycle.events.jsonl",
    ]);

    const fixtures = Object.fromEntries(
      scenarioFiles.map((file) => [file, parseFixture(`fixtures/events/scenarios/${file}`)]),
    );

    const reasoningEvents = fixtures["reasoning-kinds.events.jsonl"] ?? [];
    expect(reasoningEvents).toContainEqual(
      expect.objectContaining({
        type: "reasoning.delta",
        payload: expect.objectContaining({ kind: "debug_raw", providerRaw: true }),
      }),
    );
    expect(reasoningEvents).toContainEqual(
      expect.objectContaining({
        type: "reasoning.private",
        payload: expect.objectContaining({ kind: "encrypted" }),
      }),
    );
    expect(reasoningEvents.filter((event) => event.type === "reasoning.summary")).not.toContainEqual(
      expect.objectContaining({
        payload: expect.objectContaining({ kind: expect.stringMatching(/^(raw|encrypted)$/) }),
      }),
    );

    const privateInspection = inspectAgentUXEvents(reasoningEvents, {
      runId: "scenario_reasoning_kinds",
    });
    expect(privateInspection.privacyAudit.privateOnlyReasoningIds).toContain("rsn_private_only");
    expect(JSON.stringify(privateInspection.viewModel)).not.toContain("rsn_private_only");
    expect(JSON.stringify(privateInspection.viewModel)).not.toContain("opaque-private-continuation");

    const resumedInspection = inspectAgentUXEvents(fixtures["awaiting-resume-heartbeat.events.jsonl"] ?? [], {
      runId: "scenario_awaiting_resume",
    });
    expect(resumedInspection.viewModel.status).toBe("running");
    expect(resumedInspection.viewModel.awaitingInput).toBeUndefined();
    expect(resumedInspection.runSummary.heartbeatContext).toMatchObject({
      tokenEstimate: 12240,
      contextWindow: 32000,
      lastCompactionRemovedTurns: 7,
    });

    const assessmentInspection = inspectAgentUXEvents(fixtures["scoped-steps-assessment.events.jsonl"] ?? [], {
      runId: "scenario_scoped_steps",
    });
    expect(assessmentInspection.viewModel.status).toBe("finished");
    expect(assessmentInspection.viewModel.errors).toEqual([]);
    expect(assessmentInspection.scopedTimeline).toContainEqual(
      expect.objectContaining({
        item: expect.objectContaining({ kind: "step", id: "step_iteration" }),
        children: [
          expect.objectContaining({
            item: expect.objectContaining({
              kind: "step",
              id: "step_optional_assessment",
              assessment: expect.objectContaining({
                checks: expect.arrayContaining([
                  expect.objectContaining({ key: "optional_perf", passed: false, required: false }),
                ]),
              }),
            }),
          }),
        ],
      }),
    );

    const toolInspection = inspectAgentUXEvents(fixtures["tool-approval-lifecycle.events.jsonl"] ?? [], {
      runId: "scenario_tool_approval",
      policy: { tool: { showArgs: "debug", showResult: "full" } },
    });
    expect(toolInspection.viewModel.timeline).toContainEqual(
      expect.objectContaining({
        kind: "tool",
        id: "tool_missing_corr",
        status: "awaiting_approval",
        approval: expect.objectContaining({ correlationId: undefined }),
      }),
    );
    expect(toolInspection.findings).toContainEqual(
      expect.objectContaining({
        code: "tool_approval_missing_correlation",
        severity: "error",
        target: { kind: "tool", id: "tool_missing_corr" },
      }),
    );
    const successfulTool = toolInspection.viewModel.timeline.find(
      (item) => item.kind === "tool" && item.id === "tool_shell",
    );
    expect(successfulTool).toMatchObject({
      kind: "tool",
      id: "tool_shell",
      status: "success",
    });
    expect(successfulTool).not.toHaveProperty("approval");

    const messageInspection = inspectAgentUXEvents(fixtures["message-stability-streaming.events.jsonl"] ?? [], {
      runId: "scenario_message_stability",
    });
    expect(messageInspection.messageSplit.historical.map((message) => message.id)).toEqual(["msg_done"]);
    expect(messageInspection.messageSplit.active?.id).toBe("msg_streaming");
    expect(messageInspection.messageSplit.active?.streaming).toBe(true);

    const artifactInspection = inspectAgentUXEvents(fixtures["artifacts-action-correlation.events.jsonl"] ?? [], {
      runId: "scenario_artifact_action",
    });
    const artifact = artifactInspection.viewModel.timeline.find((item) => item.kind === "artifact");
    expect(artifact).toMatchObject({
      kind: "artifact",
      id: "art_action_form",
      data: {
        kind: "form",
        submitAction: {
          actionId: "submit_contact",
          metadata: { correlationId: "corr_artifact_submit_contact" },
        },
      },
    });
  });

  it("renders scenario groups, collapsed single-event injection, distinct reasoning visuals, and artifact actions", () => {
    const appSource = readFileSync(
      resolve(repoRoot, "examples/agent-run-inspector/src/App.tsx"),
      "utf8",
    );
    const timelineSource = readFileSync(
      resolve(repoRoot, "examples/agent-run-inspector/src/AgentTimelineView.tsx"),
      "utf8",
    );
    const cssSource = readFileSync(
      resolve(repoRoot, "examples/agent-run-inspector/src/app.css"),
      "utf8",
    );

    expect(appSource).toContain("<optgroup");
    expect(appSource).toContain("Scenario micro fixtures");
    expect(appSource).toContain("Single-event inject");
    expect(appSource).toContain("<details className=\"source-panel compact event-inject-panel\"");
    expect(appSource).toContain("parseAgentUXEvent");
    expect(appSource).toContain("artifactActionSubmitted");
    expect(timelineSource).toContain("ArtifactActionCard");
    expect(timelineSource).toContain("stream-caret");
    expect(timelineSource).toContain("Missing approval correlationId");
    expect(cssSource).toContain(".reasoning-card[data-kind=\"summary\"]");
    expect(cssSource).toContain(".reasoning-card[data-kind=\"thinking\"]");
    expect(cssSource).toContain(".reasoning-card[data-kind=\"debug_raw\"]");
    expect(cssSource).toContain(".reasoning-card[data-kind=\"status\"]");
  });

  it("builds artifact action client events from action metadata correlation ids", () => {
    const correlationId = "corr_artifact_submit_contact";
    const clientEvent = agentUXClientEventBuilders.artifactActionSubmitted(
      {
        id: "client_evt_artifact_action",
        clientId: "agent-run-inspector",
        clientSeq: 1,
        ts: 1760000130001,
        target: { kind: "artifact", id: "art_action_form" },
        correlationId,
      },
      {
        actionId: "submit_contact",
        value: { email: "ada@example.com", notify: true },
        metadata: { correlationId },
      },
    );

    expect(validateAgentUXClientEvent(clientEvent)).toEqual({ ok: true, event: clientEvent });
    expect(clientEvent).toMatchObject({
      type: "artifact.action.submitted",
      target: { kind: "artifact", id: "art_action_form" },
      correlationId,
      payload: {
        actionId: "submit_contact",
        metadata: { correlationId },
      },
    });
  });

  browserE2EIt("drives the offline playground scenarios through rendered controls", async () => {
    if (!browserE2EExecutable) {
      throw new Error(browserE2EUnavailableReason ?? "Browser E2E test was not enabled.");
    }

    let server: { url: string; close(): Promise<void> } | undefined;
    let browser: ChromiumE2ESession | undefined;

    try {
      server = await startAgentRunInspectorServer();
      browser = await ChromiumE2ESession.launch(browserE2EExecutable);
      await browser.open(server.url);

      const initial = await browser.evaluate<{
        title: string | null;
        optionLabels: string[];
        reasoningKinds: string[];
        auditStatus: string | null;
        privateLeak: boolean;
      }>(`
        (() => ({
          title: document.querySelector("h1")?.textContent ?? null,
          optionLabels: Array.from(document.querySelectorAll("select option")).map((option) => option.textContent ?? ""),
          reasoningKinds: Array.from(document.querySelectorAll(".reasoning-card")).map((card) => card.getAttribute("data-kind") ?? ""),
          auditStatus: document.querySelector(".privacy-audit .audit-status")?.textContent ?? null,
          privateLeak: document.querySelector(".agent-console")?.textContent?.includes("opaque-private-continuation") === true ||
            document.querySelector(".agent-console")?.textContent?.includes("rsn_private_only") === true,
        }))()
      `);

      expect(initial.title).toBe("Agent Run Inspector");
      expect(initial.optionLabels).toEqual(expect.arrayContaining([
        "Reasoning kinds",
        "Scoped steps + warning",
        "Tool lifecycle + approval",
        "Message stability + caret",
        "Artifact action correlation",
        "Awaiting input + resume",
      ]));
      expect(initial.reasoningKinds).toEqual(expect.arrayContaining([
        "summary",
        "thinking",
        "debug_raw",
      ]));
      expect(initial.auditStatus).toBe("Pass");
      expect(initial.privateLeak).toBe(false);

      await browser.evaluate(`document.querySelector(".event-inject-panel").open = true`);
      await browser.evaluate(`document.querySelector(".event-inject-panel form").requestSubmit()`);
      await browser.waitForExpression(`
        document.body.textContent?.includes("evt_manual_heartbeat") === true &&
          document.body.textContent?.includes("99") === true
      `);

      await browser.selectFixture("scenario-tool-approval");
      const toolState = await browser.waitForExpression<{
        warning: boolean;
        disabledButtons: number;
      }>(`
        (() => {
          const text = document.body.textContent ?? "";
          const disabledButtons = Array.from(document.querySelectorAll(".approval-card button"))
            .filter((button) => button.disabled).length;
          return text.includes("Missing approval correlationId") &&
            text.includes("Tests passed")
            ? { warning: true, disabledButtons }
            : false;
        })()
      `);
      expect(toolState).toEqual({ warning: true, disabledButtons: 2 });

      await browser.selectFixture("scenario-artifact-action");
      await browser.waitForExpression(`
        document.body.textContent?.includes("Contact follow-up") === true &&
          document.querySelector(".artifact-action-card button")?.disabled === false
      `);
      await browser.evaluate(`document.querySelector(".artifact-action-card button").click()`);
      await browser.waitForExpression(`
        document.body.textContent?.includes("artifact.action.submitted") === true &&
          document.body.textContent?.includes("corr_artifact_submit_contact") === true
      `);

      await browser.selectFixture("scenario-awaiting-resume");
      await browser.waitForExpression(`
        document.body.textContent?.includes("running") === true &&
          document.body.textContent?.includes("12240") === true &&
          document.body.textContent?.includes("Resumed after the external confirmation.") === true
      `);

      await browser.selectFixture("scenario-scoped-steps");
      await browser.waitForExpression(`
        document.body.textContent?.includes("Optional render budget") === true &&
          document.body.textContent?.includes("warning") === true &&
          document.body.textContent?.includes("finished") === true
      `);
    } finally {
      await browser?.close();
      await server?.close();
    }
  }, 30_000);
});

function parseFixture(path: string) {
  return parseInspectorEventStream(readFileSync(resolve(repoRoot, path), "utf8"));
}

async function startAgentRunInspectorServer(): Promise<ViteDevServer & { url: string }> {
  const server = await createViteServer({
    configFile: resolve(exampleRoot, "vite.config.ts"),
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
    },
  });
  await server.listen();

  const url = server.resolvedUrls?.local[0];
  if (!url) {
    await server.close();
    throw new Error("Vite did not expose a local URL for the Agent Run Inspector example.");
  }

  return Object.assign(server, { url });
}

class ChromiumE2ESession {
  private constructor(
    private readonly process: ChildProcess,
    private readonly userDataDir: string,
    private readonly ws: WebSocket,
  ) {
    this.ws.addEventListener("message", (event) => {
      this.handleMessage(event.data);
    });
  }

  private nextCommandId = 1;
  private readonly pending = new Map<number, {
    resolve: (value: CDPCommandResult) => void;
    reject: (error: Error) => void;
  }>();

  static async launch(executable: string): Promise<ChromiumE2ESession> {
    const port = await getFreePort();
    const userDataDir = await mkdtemp(join(tmpdir(), "agent-ux-inspector-e2e-"));
    const process = spawn(executable, [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-gpu",
      "--disable-sync",
      "--no-default-browser-check",
      "--no-first-run",
      "about:blank",
    ], { stdio: ["ignore", "pipe", "pipe"] });

    process.stderr?.setEncoding("utf8");
    process.stdout?.resume();
    process.stderr?.resume();

    try {
      await waitForAsync(async () => {
        const response = await fetch(`http://127.0.0.1:${port}/json/version`).catch(() => undefined);
        return response?.ok === true;
      }, 10_000, "Timed out waiting for Chromium remote debugging.");

      const target = await fetch(`http://127.0.0.1:${port}/json/new`, {
        method: "PUT",
      }).then((response) => response.json()) as { webSocketDebuggerUrl?: string };

      if (!target.webSocketDebuggerUrl) {
        throw new Error("Chromium did not create a debuggable page target.");
      }

      const ws = await openWebSocket(target.webSocketDebuggerUrl);
      const session = new ChromiumE2ESession(process, userDataDir, ws);
      await session.command("Page.enable");
      await session.command("Runtime.enable");
      return session;
    } catch (error) {
      process.kill("SIGTERM");
      await rm(userDataDir, { force: true, recursive: true });
      throw error;
    }
  }

  async open(url: string): Promise<void> {
    await this.command("Page.navigate", { url });
    await this.waitForExpression(`
      document.readyState === "complete" && Boolean(document.querySelector(".inspector-shell"))
    `, 10_000);
  }

  async selectFixture(fixtureId: string): Promise<void> {
    await this.evaluate(`
      (() => {
        const select = Array.from(document.querySelectorAll("select"))
          .find((candidate) => Array.from(candidate.options).some((option) => option.value === ${JSON.stringify(fixtureId)}));
        if (!(select instanceof HTMLSelectElement)) {
          throw new Error("Fixture selector was not found.");
        }
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
        setter?.call(select, ${JSON.stringify(fixtureId)});
        select.dispatchEvent(new Event("change", { bubbles: true }));
      })()
    `);
    await this.waitForExpression(`
      Array.from(document.querySelectorAll("select"))
        .some((select) => select.value === ${JSON.stringify(fixtureId)})
    `);
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const response = await this.command("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (response.exceptionDetails) {
      throw new Error(`Browser evaluation failed: ${formatExceptionDetails(response.exceptionDetails)}`);
    }
    return response.result?.value as T;
  }

  async waitForExpression<T = true>(
    expression: string,
    timeoutMs = 5_000,
  ): Promise<T> {
    let lastError: unknown;
    const started = Date.now();

    while (Date.now() - started <= timeoutMs) {
      try {
        const value = await this.evaluate<T | false>(expression);
        if (value) {
          return value;
        }
      } catch (error) {
        lastError = error;
      }

      await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
    }

    if (lastError) {
      throw lastError;
    }
    throw new Error("Timed out waiting for browser expression.");
  }

  async close(): Promise<void> {
    this.ws.close();
    for (const { reject } of this.pending.values()) {
      reject(new Error("Browser session closed."));
    }
    this.pending.clear();

    if (!this.process.killed) {
      this.process.kill("SIGTERM");
    }
    await waitForProcessExit(this.process);
    await rm(this.userDataDir, { force: true, recursive: true });
  }

  private command(method: string, params?: Record<string, unknown>): Promise<CDPCommandResult> {
    const id = this.nextCommandId++;
    const payload = JSON.stringify({ id, method, params });

    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject });
      this.ws.send(payload);
    });
  }

  private handleMessage(data: unknown): void {
    const message = JSON.parse(typeof data === "string" ? data : String(data)) as CDPMessage;
    if (message.id === undefined) {
      return;
    }

    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);

    if (message.error) {
      pending.reject(new Error(`${message.error.code}: ${message.error.message}`));
      return;
    }

    pending.resolve(message.result ?? {});
  }
}

type CDPMessage = {
  id?: number;
  result?: CDPCommandResult;
  error?: {
    code: number;
    message: string;
  };
};

type CDPCommandResult = {
  result?: {
    value?: unknown;
    description?: string;
  };
  exceptionDetails?: {
    text?: string;
    exception?: {
      description?: string;
      value?: unknown;
    };
  };
  [key: string]: unknown;
};

function findChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.AGENT_UX_E2E_BROWSER,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];

  return candidates.find((candidate): candidate is string =>
    typeof candidate === "string" && candidate.length > 0 && existsSync(candidate)
  );
}

async function getFreePort(): Promise<number> {
  const server = createNetServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolvePromise);
  });

  const address = server.address() as AddressInfo | null;
  if (!address) {
    server.close();
    throw new Error("Could not allocate a local debugging port.");
  }

  const port = address.port;
  await new Promise<void>((resolvePromise, reject) => {
    server.close((error) => error ? reject(error) : resolvePromise());
  });
  return port;
}

async function openWebSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolvePromise, reject) => {
    ws.addEventListener("open", () => resolvePromise(), { once: true });
    ws.addEventListener("error", () => reject(new Error("Failed to connect to Chromium.")), {
      once: true,
    });
  });
  return ws;
}

async function waitForAsync(
  predicate: () => Promise<boolean>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started <= timeoutMs) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
  }
  throw new Error(timeoutMessage);
}

async function waitForProcessExit(process: ChildProcess): Promise<void> {
  if (process.exitCode !== null || process.signalCode !== null) {
    return;
  }

  await Promise.race([
    new Promise<void>((resolvePromise) => process.once("exit", () => resolvePromise())),
    new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 1_000)),
  ]);
}

function formatExceptionDetails(details: NonNullable<CDPCommandResult["exceptionDetails"]>): string {
  if (details.exception?.description) {
    return details.exception.description;
  }
  if (details.exception?.value) {
    return String(details.exception.value);
  }
  return details.text ?? "Unknown browser exception.";
}
