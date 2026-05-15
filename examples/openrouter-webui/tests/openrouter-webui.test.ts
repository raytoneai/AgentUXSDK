import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeAgentUXAdapterChunks } from "@agent-ux/adapters-core";
import {
  agentUXClientEventBuilders,
  validateAgentUXEvent,
} from "@agent-ux/protocol";
import { createAgentUXViewModel } from "@agent-ux/render-core";
import { createAgentUXRuntime } from "@agent-ux/runtime";
import {
  encodeSSEEvent,
  encodeSSEHeartbeat,
  parseSSEStream,
} from "@agent-ux/transport-sse";
import { describe, expect, it } from "vitest";

import {
  missingOpenRouterApiKeyChunk,
  streamOpenRouterAgentUXEvents,
  toOpenRouterNormalizedAdapterChunks,
} from "../server/agentux-stream";
import {
  handleApiRequest,
  hasReplayBufferMiss,
  replayEventsAfterSeq,
  resolveAfterSeq,
} from "../server/index";
import {
  DEMO_OPENROUTER_TOOL_CHOICE,
  DEMO_OPENROUTER_TOOLS,
  DEFAULT_OPENROUTER_MODEL,
  parseOpenRouterChatCompletionSSE,
  streamOpenRouterChatCompletions,
  stringToAsyncChunks,
} from "../server/openrouter";
import { isOpenRouterApiPath } from "../vite.config";

const fixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-basic.sse",
);
const toolFixturePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/openrouter-tool-call.sse",
);

async function collect<T>(input: AsyncIterable<T> | Iterable<T>): Promise<T[]> {
  const values: T[] = [];
  for await (const value of input) {
    values.push(value);
  }
  return values;
}

async function loadFixtureChunks() {
  return collect(parseOpenRouterChatCompletionSSE(
    stringToAsyncChunks(readFileSync(fixturePath, "utf8")),
  ));
}

async function loadToolFixtureChunks() {
  return collect(parseOpenRouterChatCompletionSSE(
    stringToAsyncChunks(readFileSync(toolFixturePath, "utf8")),
  ));
}

describe("openrouter-webui example", () => {
  it("routes run and client event API paths through the Vite middleware", () => {
    expect(isOpenRouterApiPath("/api/runs")).toBe(true);
    expect(isOpenRouterApiPath("/api/runs?afterSeq=3")).toBe(true);
    expect(isOpenRouterApiPath("/api/client-events")).toBe(true);
    expect(isOpenRouterApiPath("/agent-ux/client-events")).toBe(true);
    expect(isOpenRouterApiPath("/src/main.ts")).toBe(false);
  });

  it("maps OpenRouter chat stream chunks into normalized adapter chunks", async () => {
    const chunks = await loadFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "text.delta",
      "text.delta",
      "run.finished",
    ]);
    expect(JSON.stringify(normalized)).not.toContain("hidden reasoning");
    expect(JSON.stringify(normalized)).not.toContain("reasoning_details");
  });

  it("maps OpenRouter tool calls into canonical tool events", async () => {
    const chunks = await loadToolFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
      executeDemoTools: true,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.result",
      "tool.call.finished",
      "run.finished",
    ]);
    expect(normalized.find((chunk) => chunk.type === "tool.call.started")?.payload).toMatchObject({
      toolCallId: "call_demo_lookup",
      name: "lookup_agent_ux_note",
      title: "lookup_agent_ux_note",
    });
    expect(normalized.find((chunk) => chunk.type === "tool.call.running")?.payload).toEqual({
      toolCallId: "call_demo_lookup",
      args: { query: "tool events" },
    });
    expect(normalized.find((chunk) => chunk.type === "tool.call.result")?.payload).toMatchObject({
      toolCallId: "call_demo_lookup",
      resultPreview: "Demo note for tool events",
    });
  });

  it("maps unsupported OpenRouter tool calls into awaiting approval", async () => {
    const chunks = await loadToolFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
      executeDemoTools: false,
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.awaiting_approval",
    ]);
    expect(normalized.find((chunk) => chunk.type === "tool.call.awaiting_approval")?.payload)
      .toEqual({
        toolCallId: "call_demo_lookup",
        prompt: "Tool call is ready for application execution.",
        argsPreview: { query: "tool events" },
      });
    expect(normalized.some((chunk) => chunk.type === "tool.call.running")).toBe(false);
    expect(normalized.some((chunk) => chunk.type === "tool.call.result")).toBe(false);
    expect(normalized.some((chunk) => chunk.type === "tool.call.finished")).toBe(false);
    expect(normalized.some((chunk) => chunk.type === "run.finished")).toBe(false);
  });

  it("emits canonical tool errors when the demo tool executor fails", async () => {
    const chunks = await loadToolFixtureChunks();
    const normalized = await collect(toOpenRouterNormalizedAdapterChunks(chunks, {
      model: DEFAULT_OPENROUTER_MODEL,
      executeDemoTools: true,
      demoToolExecutor: () => {
        throw new Error("demo executor failed");
      },
    }));

    expect(normalized.map((chunk) => chunk.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.error",
      "tool.call.finished",
      "run.finished",
    ]);
    expect(normalized.find((chunk) => chunk.type === "tool.call.error")?.payload)
      .toMatchObject({
        toolCallId: "call_demo_lookup",
        code: "DEMO_TOOL_ERROR",
        retryable: false,
        userMessage: "The demo tool failed.",
        developerMessage: "demo executor failed",
      });
    expect(normalized.find((chunk) => chunk.type === "tool.call.finished")?.payload).toEqual({
      toolCallId: "call_demo_lookup",
      status: "error",
    });
  });

  it("sends the demo tool schema to OpenRouter when tools are enabled", async () => {
    let requestBody: unknown;
    const chunks = await collect(streamOpenRouterChatCompletions({
      apiKey: "test-key",
      model: DEFAULT_OPENROUTER_MODEL,
      messages: [{ role: "user", content: "use the demo tool" }],
      tools: DEMO_OPENROUTER_TOOLS,
      toolChoice: DEMO_OPENROUTER_TOOL_CHOICE,
      fetchFn: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response("data: [DONE]\n\n", { status: 200 });
      }) as typeof fetch,
    }));

    expect(chunks).toEqual([]);
    expect(requestBody).toMatchObject({
      model: DEFAULT_OPENROUTER_MODEL,
      tools: DEMO_OPENROUTER_TOOLS,
      tool_choice: DEMO_OPENROUTER_TOOL_CHOICE,
    });
  });

  it("passes the demo tool flag from the API request into the OpenRouter request", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "use the demo tool",
      model: DEFAULT_OPENROUTER_MODEL,
      demoTool: true,
    });
    const response = new FakeResponse();
    let requestBody: unknown;
    let resolveFetchCalled: () => void = () => {};
    const fetchCalled = new Promise<void>((resolve) => {
      resolveFetchCalled = resolve;
    });

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body ?? "{}"));
      resolveFetchCalled();
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await fetchCalled;

      expect(requestBody).toMatchObject({
        model: DEFAULT_OPENROUTER_MODEL,
        tools: DEMO_OPENROUTER_TOOLS,
        tool_choice: DEMO_OPENROUTER_TOOL_CHOICE,
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("executes demo tools only after an upstream approval client event", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const runRequest = new FakeRequest({
      prompt: "use the demo tool",
      model: DEFAULT_OPENROUTER_MODEL,
      demoTool: true,
    });
    const runResponse = new FakeResponse();

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async () =>
      new Response(readFileSync(toolFixturePath, "utf8"), { status: 200 })) as typeof fetch;

    try {
      await handleApiRequest(
        runRequest as unknown as Parameters<typeof handleApiRequest>[0],
        runResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      await waitFor(() => runResponse.chunks.join("").includes("tool.call.awaiting_approval"));
      const beforeApproval = eventTypesFromSSE(runResponse.chunks.join(""));

      expect(beforeApproval).toEqual([
        "run.started",
        "tool.call.started",
        "tool.call.args.delta",
        "tool.call.args.delta",
        "tool.call.awaiting_approval",
      ]);
      expect(runResponse.writableEnded).toBe(false);

      const approvalEvent = agentUXClientEventBuilders.toolCallApprovalSubmitted({
        id: "client_evt_approval_1",
        clientId: "client_browser_approval",
        clientSeq: 1,
        ts: 1760000100001,
        target: { kind: "tool", id: "call_demo_lookup" },
        correlationId: "corr_approval_1",
      }, {
        approved: true,
      });
      const approvalRequest = new FakeRequest(approvalEvent, "/api/client-events");
      const approvalResponse = new FakeResponse();

      await handleApiRequest(
        approvalRequest as unknown as Parameters<typeof handleApiRequest>[0],
        approvalResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.writableEnded);

      expect(approvalResponse.statusCode).toBe(202);
      expect(JSON.parse(approvalResponse.chunks.join(""))).toMatchObject({
        accepted: true,
        duplicate: false,
        correlationId: "corr_approval_1",
      });

      const eventsAfterApproval = eventsFromSSE(runResponse.chunks.join(""));
      expect(eventsAfterApproval.map((event) => event.type)).toEqual([
        "run.started",
        "tool.call.started",
        "tool.call.args.delta",
        "tool.call.args.delta",
        "tool.call.awaiting_approval",
        "tool.call.running",
        "tool.call.result",
        "tool.call.finished",
        "run.finished",
      ]);
      expect(eventsAfterApproval.slice(5).map((event) => event.payload.metadata)).toEqual([
        { correlationId: "corr_approval_1" },
        { correlationId: "corr_approval_1" },
        { correlationId: "corr_approval_1" },
        { correlationId: "corr_approval_1" },
      ]);

      const duplicateResponse = new FakeResponse();
      await handleApiRequest(
        new FakeRequest(approvalEvent, "/api/client-events") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        duplicateResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      expect(duplicateResponse.statusCode).toBe(202);
      expect(JSON.parse(duplicateResponse.chunks.join(""))).toMatchObject({
        accepted: true,
        duplicate: true,
        correlationId: "corr_approval_1",
      });
      expect(eventsFromSSE(runResponse.chunks.join("")).map((event) => event.type)).toEqual(
        eventsAfterApproval.map((event) => event.type),
      );
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("streams the demo P0 UI artifact without calling OpenRouter", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "show a form artifact",
      model: DEFAULT_OPENROUTER_MODEL,
      demoArtifact: true,
    });
    const response = new FakeResponse();
    let fetchCalled = false;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );

      const events = eventsFromSSE(response.chunks.join(""));
      expect(fetchCalled).toBe(false);
      expect(events.map((event) => event.type)).toEqual([
        "run.started",
        "artifact.created",
        "artifact.delta",
        "artifact.finished",
        "run.finished",
      ]);
      expect(events.find((event) => event.type === "artifact.created")?.payload)
        .toMatchObject({
          artifactId: "art_contact",
          kind: "ui",
          title: "Contact form",
        });
      expect(events.find((event) => event.type === "artifact.delta")?.payload)
        .toMatchObject({
          artifactId: "art_contact",
          format: "json",
          delta: {
            schemaVersion: "0.1",
            kind: "form",
            title: "Contact",
          },
        });

      const runtime = createAgentUXRuntime();
      for (const event of events) {
        runtime.dispatch(event);
      }
      const artifact = createAgentUXViewModel(runtime.getState()).timeline.find(
        (item) => item.kind === "artifact",
      );
      expect(artifact).toMatchObject({
        kind: "artifact",
        artifactKind: "ui",
        data: {
          kind: "form",
          submitAction: {
            actionId: "submit_contact",
          },
        },
      });
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("streams demo capabilities and attaches a suggested capability by client event", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const runRequest = new FakeRequest({
      prompt: "show capabilities",
      model: DEFAULT_OPENROUTER_MODEL,
      demoCapability: true,
    });
    const runResponse = new FakeResponse();
    let fetchCalled = false;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response("data: [DONE]\n\n", { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        runRequest as unknown as Parameters<typeof handleApiRequest>[0],
        runResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );

      await waitFor(() => runResponse.chunks.join("").includes("capability.suggested"));
      const beforeAttach = eventsFromSSE(runResponse.chunks.join(""));

      expect(fetchCalled).toBe(false);
      expect(beforeAttach.map((event) => event.type)).toEqual([
        "run.started",
        "capability.attached",
        "capability.suggested",
      ]);

      const runtime = createAgentUXRuntime();
      for (const event of beforeAttach) {
        runtime.dispatch(event);
      }
      expect(createAgentUXViewModel(runtime.getState()).capabilities).toEqual([
        expect.objectContaining({ id: "cap_mcp_filesystem", status: "attached" }),
        expect.objectContaining({ id: "cap_mcp_github", status: "suggested" }),
      ]);

      const attachEvent = agentUXClientEventBuilders.capabilityAttachRequested({
        id: "client_evt_cap_attach_1",
        clientId: "client_browser_capability",
        clientSeq: 1,
        ts: 1760000100002,
        target: { kind: "capability", id: "cap_mcp_github" },
        correlationId: "corr_capability_1",
      });
      const attachResponse = new FakeResponse();

      await handleApiRequest(
        new FakeRequest(attachEvent, "/api/client-events") as unknown as Parameters<
          typeof handleApiRequest
        >[0],
        attachResponse as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await waitFor(() => runResponse.writableEnded);

      expect(attachResponse.statusCode).toBe(202);
      expect(JSON.parse(attachResponse.chunks.join(""))).toMatchObject({
        accepted: true,
        duplicate: false,
        correlationId: "corr_capability_1",
      });

      const eventsAfterAttach = eventsFromSSE(runResponse.chunks.join(""));
      expect(eventsAfterAttach.map((event) => event.type)).toEqual([
        "run.started",
        "capability.attached",
        "capability.suggested",
        "capability.attached",
        "capability.detached",
        "run.finished",
      ]);
      expect(eventsAfterAttach.slice(3).map((event) => event.payload.metadata)).toEqual([
        { correlationId: "corr_capability_1" },
        { correlationId: "corr_capability_1" },
        { correlationId: "corr_capability_1" },
      ]);

      const finalRuntime = createAgentUXRuntime();
      for (const event of eventsAfterAttach) {
        finalRuntime.dispatch(event);
      }
      expect(createAgentUXViewModel(finalRuntime.getState()).capabilities).toEqual([
        expect.objectContaining({ id: "cap_mcp_filesystem", status: "detached" }),
        expect.objectContaining({ id: "cap_mcp_github", status: "attached" }),
      ]);
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects capability attach requests for invalid targets and missing pending suggestions", async () => {
    const wrongTargetEvent = agentUXClientEventBuilders.capabilityAttachRequested({
      id: "client_evt_cap_attach_wrong_target",
      clientId: "client_browser_capability_sad",
      clientSeq: 1,
      ts: 1760000100010,
      target: { kind: "tool", id: "cap_mcp_github" },
      correlationId: "corr_capability_wrong_target",
    });
    const wrongTargetResponse = new FakeResponse();

    await handleApiRequest(
      new FakeRequest(wrongTargetEvent, "/api/client-events") as unknown as Parameters<
        typeof handleApiRequest
      >[0],
      wrongTargetResponse as unknown as Parameters<typeof handleApiRequest>[1],
    );

    expect(wrongTargetResponse.statusCode).toBe(400);
    expect(JSON.parse(wrongTargetResponse.chunks.join(""))).toMatchObject({
      accepted: false,
      duplicate: false,
      correlationId: "corr_capability_wrong_target",
      error: {
        code: "INVALID_CAPABILITY_TARGET",
        message: "Capability attach events must target a capability.",
      },
    });

    const missingPendingEvent = agentUXClientEventBuilders.capabilityAttachRequested({
      id: "client_evt_cap_attach_missing_pending",
      clientId: "client_browser_capability_sad",
      clientSeq: 2,
      ts: 1760000100011,
      target: { kind: "capability", id: "cap_missing" },
      correlationId: "corr_capability_missing_pending",
    });
    const missingPendingResponse = new FakeResponse();

    await handleApiRequest(
      new FakeRequest(missingPendingEvent, "/api/client-events") as unknown as Parameters<
        typeof handleApiRequest
      >[0],
      missingPendingResponse as unknown as Parameters<typeof handleApiRequest>[1],
    );

    expect(missingPendingResponse.statusCode).toBe(404);
    expect(JSON.parse(missingPendingResponse.chunks.join(""))).toMatchObject({
      accepted: false,
      duplicate: false,
      correlationId: "corr_capability_missing_pending",
      error: {
        code: "CAPABILITY_ATTACHMENT_NOT_FOUND",
        message: "No pending capability attachment found.",
      },
    });
  });

  it("rejects invalid upstream client events at the example server boundary", async () => {
    const response = new FakeResponse();

    await handleApiRequest(
      new FakeRequest({
        protocol: "agent-ux",
        version: "0.1",
        id: "client_evt_invalid",
        type: "tool.call.approval.submitted",
        ts: 1760000100001,
        target: { kind: "tool", id: "call_demo_lookup" },
        payload: { approved: true },
      }, "/api/client-events") as unknown as Parameters<typeof handleApiRequest>[0],
      response as unknown as Parameters<typeof handleApiRequest>[1],
    );

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.chunks.join(""))).toMatchObject({
      accepted: false,
      duplicate: false,
      error: "Invalid Agent UX client event.",
      errors: expect.arrayContaining([
        { path: "$.clientId", message: "clientId must be a non-empty string." },
        { path: "$.clientSeq", message: "clientSeq must be a non-negative integer." },
        { path: "$.correlationId", message: "correlationId must be a non-empty string." },
      ]),
    });
  });

  it("streams canonical events through SSE into runtime and render-core view model", async () => {
    const chunks = await loadFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_openrouter_fixture",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL },
    ));

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.delta",
      "text.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);
    expect(JSON.stringify(events)).not.toContain("hidden reasoning");
    expect(JSON.stringify(events)).not.toContain("reasoning_details");
    expect(events.at(-1)?.payload).toEqual({
      usage: {
        inputTokens: 5,
        outputTokens: 7,
        totalTokens: 12,
      },
    });

    const sse = `${encodeSSEHeartbeat(1760000080000)}${events.map(encodeSSEEvent).join("")}`;
    const records = parseSSEStream(sse);
    const runtime = createAgentUXRuntime();

    for (const record of records) {
      if (record.kind === "event") {
        runtime.dispatch(record.event);
      }
    }

    const viewModel = createAgentUXViewModel(runtime.getState());
    expect(viewModel.status).toBe("finished");
    expect(viewModel.visibleMessages).toHaveLength(1);
    expect(viewModel.visibleMessages[0].text).toBe("Hello from OpenRouter.");
  });

  it("streams OpenRouter tool calls through SSE into runtime and render-core view model", async () => {
    const chunks = await loadToolFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_openrouter_tool_fixture",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL, executeDemoTools: true },
    ));

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "tool.call.started",
      "tool.call.args.delta",
      "tool.call.args.delta",
      "tool.call.running",
      "tool.call.result",
      "tool.call.finished",
      "run.finished",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(events.every((event) => validateAgentUXEvent(event).ok)).toBe(true);

    const sse = `${encodeSSEHeartbeat(1760000080000)}${events.map(encodeSSEEvent).join("")}`;
    const records = parseSSEStream(sse);
    const runtime = createAgentUXRuntime();

    for (const record of records) {
      if (record.kind === "event") {
        runtime.dispatch(record.event);
      }
    }

    const viewModel = createAgentUXViewModel(runtime.getState());
    expect(viewModel.status).toBe("finished");
    expect(viewModel.timeline.map((item) => `${item.kind}:${item.id}`)).toContain(
      "tool:call_demo_lookup",
    );
    expect(viewModel.timeline.find((item) => item.kind === "tool")).toMatchObject({
      status: "success",
      preview: "Demo note for tool events",
    });
  });

  it("emits a canonical auth error when OPENROUTER_API_KEY is missing", async () => {
    const events = await collect(normalizeAgentUXAdapterChunks(
      [missingOpenRouterApiKeyChunk()],
      {
        runId: "run_missing_key",
        now: () => 1760000080000,
      },
    ));

    expect(events.map((event) => event.type)).toEqual(["run.started", "run.error"]);
    expect(events[1].payload).toMatchObject({
      code: "OPENROUTER_API_KEY_MISSING",
      category: "auth",
      retryable: false,
    });
    expect(validateAgentUXEvent(events[1]).ok).toBe(true);
  });

  it("uses Last-Event-ID to replay only canonical events after the requested seq", async () => {
    const chunks = await loadFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_replay",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL },
    ));
    const afterSeq = resolveAfterSeq(
      { "last-event-id": "3" },
      new URL("http://agent-ux.local/api/runs"),
      {},
    );

    expect(afterSeq).toBe(3);
    expect(replayEventsAfterSeq(events, afterSeq).map((event) => event.seq)).toEqual([4, 5, 6]);
  });

  it("detects when requested resume seq is older than the replay buffer", async () => {
    const chunks = await loadFixtureChunks();
    const events = await collect(streamOpenRouterAgentUXEvents(
      chunks,
      {
        runId: "run_truncated_replay",
        now: () => 1760000080000,
      },
      { model: DEFAULT_OPENROUTER_MODEL },
    ));
    const truncatedEvents = events.slice(3);

    expect(truncatedEvents[0].seq).toBe(4);
    expect(hasReplayBufferMiss(truncatedEvents, 1)).toBe(true);
    expect(hasReplayBufferMiss(truncatedEvents, 3)).toBe(false);
  });

  it("aborts the upstream OpenRouter stream when the SSE client disconnects", async () => {
    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const request = new FakeRequest({
      prompt: "hello",
      model: DEFAULT_OPENROUTER_MODEL,
    });
    const response = new FakeResponse();
    let capturedSignal: AbortSignal | undefined;
    let resolveFetchCalled: () => void = () => {};
    const fetchCalled = new Promise<void>((resolve) => {
      resolveFetchCalled = resolve;
    });

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      resolveFetchCalled();

      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          capturedSignal?.addEventListener("abort", () => {
            controller.error(new DOMException("Aborted", "AbortError"));
          }, { once: true });
        },
      }), { status: 200 });
    }) as typeof fetch;

    try {
      await handleApiRequest(
        request as unknown as Parameters<typeof handleApiRequest>[0],
        response as unknown as Parameters<typeof handleApiRequest>[1],
      );
      await fetchCalled;

      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);

      request.emitClose();

      expect(capturedSignal?.aborted).toBe(true);
    } finally {
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  });
});

function eventsFromSSE(input: string) {
  return parseSSEStream(input)
    .flatMap((record) => record.kind === "event" ? [record.event] : []);
}

function eventTypesFromSSE(input: string): string[] {
  return eventsFromSSE(input).map((event) => event.type);
}

async function waitFor(predicate: () => boolean, timeoutMs = 500): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition.");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

class FakeRequest implements AsyncIterable<Buffer> {
  readonly method = "POST";
  readonly url: string;
  readonly headers = {};
  private readonly body: string;
  private readonly closeListeners = new Set<() => void>();

  constructor(body: unknown, url = "/api/runs") {
    this.body = JSON.stringify(body);
    this.url = url;
  }

  on(event: string, listener: () => void): this {
    if (event === "close") {
      this.closeListeners.add(listener);
    }
    return this;
  }

  emitClose(): void {
    for (const listener of this.closeListeners) {
      listener();
    }
  }

  async *[Symbol.asyncIterator](): AsyncIterableIterator<Buffer> {
    yield Buffer.from(this.body, "utf8");
  }
}

class FakeResponse {
  destroyed = false;
  writableEnded = false;
  headersSent = false;
  readonly chunks: string[] = [];
  statusCode = 200;

  writeHead(statusCode: number): this {
    this.statusCode = statusCode;
    this.headersSent = true;
    return this;
  }

  setHeader(): this {
    this.headersSent = true;
    return this;
  }

  flushHeaders(): void {
    this.headersSent = true;
  }

  write(chunk: string): boolean {
    this.chunks.push(chunk);
    return true;
  }

  end(chunk?: string): this {
    if (chunk) {
      this.chunks.push(chunk);
    }
    this.writableEnded = true;
    return this;
  }
}
