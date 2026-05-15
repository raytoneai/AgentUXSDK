import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  agentUXEventBuilders,
  stringifyAgentUXEvent,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
} from "@agent-ux/protocol";

import {
  AgentUXSSEClient,
  AgentUXTransportError,
  createAgentUXAbortController,
  createAgentUXSSEEventSourceRequest,
  createAgentUXSSEResumeRequest,
  createAgentUXSSEWriter,
  encodeSSEEvent,
  encodeSSEHeartbeat,
  parseSSEStream,
} from "../src/index";

const fixturePath = fileURLToPath(new URL("../../../fixtures/sse/basic.sse", import.meta.url));

const meta = (seq: number): AgentUXEventBuilderMeta => ({
  id: `evt_${seq}`,
  runId: "run_sse",
  seq,
  ts: 1760000000000 + seq,
});

const runStarted = (seq = 1) =>
  agentUXEventBuilders.runStarted(meta(seq), {
    title: "SSE",
  });

const textDelta = (seq = 2) =>
  agentUXEventBuilders.textDelta(
    {
      ...meta(seq),
      messageId: "msg_1",
    },
    {
      textId: "txt_1",
      delta: "Hello",
    },
  );

const runFinished = (seq = 3) => agentUXEventBuilders.runFinished(meta(seq));

const toolAwaitingApproval = (seq = 2) =>
  agentUXEventBuilders.toolCallAwaitingApproval(meta(seq), {
    toolCallId: "tool_1",
    prompt: "Approve the tool call.",
  });

const toolRunning = (seq = 3) =>
  agentUXEventBuilders.toolCallRunning(meta(seq), {
    toolCallId: "tool_1",
  });

const capabilitySuggested = (seq = 2) =>
  agentUXEventBuilders.capabilitySuggested(meta(seq), {
    capabilityId: "cap_1",
    kind: "bundle",
    source: { kind: "mcp", vendor: "mcp", name: "github" },
    title: "GitHub",
  });

describe("SSE encoding", () => {
  it("encodes Agent UX events as named SSE events using seq as the SSE id", () => {
    const event = textDelta(2);

    expect(encodeSSEEvent(event)).toBe(
      `id: 2\nevent: agentux\ndata: ${stringifyAgentUXEvent(event)}\n\n`,
    );
  });

  it("encodes heartbeat comments without creating reducer events", () => {
    expect(encodeSSEHeartbeat(1760000000100)).toBe(": heartbeat 1760000000100\n\n");
  });

  it("writes events, heartbeats, and close calls through a framework-neutral sink", () => {
    const chunks: string[] = [];
    const writer = createAgentUXSSEWriter({
      write: (chunk) => {
        chunks.push(chunk);
      },
      close: () => {
        chunks.push("closed");
      },
    });

    writer.send(runStarted(1));
    writer.heartbeat(1760000000100);
    writer.close();

    expect(chunks).toEqual([
      encodeSSEEvent(runStarted(1)),
      encodeSSEHeartbeat(1760000000100),
      "closed",
    ]);
  });
});

describe("SSE parsing", () => {
  it("parses multiple consecutive Agent UX events and heartbeat comments from a fixture", () => {
    const records = parseSSEStream(readFileSync(fixturePath, "utf8"));

    expect(records.filter((record) => record.kind === "event").map((record) => record.event.seq))
      .toEqual([1, 2, 3]);
    expect(records.find((record) => record.kind === "heartbeat")).toMatchObject({
      kind: "heartbeat",
      serverTime: 1760000000100,
    });
  });

  it("surfaces invalid JSON as a parser transport error", () => {
    const records = parseSSEStream("id: 1\nevent: agentux\ndata: {\n\n");

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      kind: "error",
      error: expect.objectContaining({ code: "parser" }),
    });
    if (records[0].kind !== "error") {
      throw new Error("Expected invalid JSON to produce an error record.");
    }
    expect(records[0].error).toBeInstanceOf(AgentUXTransportError);
  });

  it("surfaces invalid Agent UX payloads as validation transport errors", () => {
    const records = parseSSEStream(
      [
        "id: 1",
        "event: agentux",
        'data: {"protocol":"agent-ux","version":"0.1","id":"evt_bad","runId":"run_sse","seq":1,"type":"text.delta","ts":1760000000000,"payload":{"textId":"txt_1","delta":42}}',
        "",
        "",
      ].join("\n"),
    );

    expect(records[0]).toMatchObject({
      kind: "error",
      error: expect.objectContaining({ code: "validation" }),
    });
  });

  it("surfaces unknown SSE event names without crashing", () => {
    const records = parseSSEStream("id: 1\nevent: other\ndata: {}\n\n");

    expect(records[0]).toMatchObject({
      kind: "error",
      error: expect.objectContaining({ code: "unknown_event" }),
    });
  });
});

describe("resume metadata", () => {
  it("builds resume headers and query metadata from the last seen seq", () => {
    const request = createAgentUXSSEResumeRequest({
      url: "https://example.test/events?existing=1",
      runId: "run_sse",
      lastSeq: 42,
      headers: {
        Authorization: "Bearer test",
      },
      withCredentials: true,
    });

    expect(request.url).toBe("https://example.test/events?existing=1&runId=run_sse&afterSeq=42");
    expect(request.headers).toEqual({
      Authorization: "Bearer test",
      "Last-Event-ID": "42",
    });
    expect(request.lastSeq).toBe(42);
    expect(request.withCredentials).toBe(true);
  });

  it("builds browser EventSource-compatible GET resume metadata without custom headers", () => {
    const request = createAgentUXSSEEventSourceRequest({
      url: "/api/runs?existing=1",
      runId: "run_sse",
      lastSeq: 42,
      withCredentials: true,
    });

    expect(request).toEqual({
      url: "/api/runs?existing=1&runId=run_sse&afterSeq=42",
      runId: "run_sse",
      lastSeq: 42,
      withCredentials: true,
    });
  });
});

describe("abort controller", () => {
  it("delegates cancel requests through a separate callback", async () => {
    const reasons: Array<string | undefined> = [];
    const controller = createAgentUXAbortController((reason) => {
      reasons.push(reason);
    });

    await controller.abort("user_cancelled");

    expect(reasons).toEqual(["user_cancelled"]);
  });
});

describe("SSE client controller", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("deduplicates repeated seq values and closes after run.finished", () => {
    const events: AgentUXEvent[] = [];
    const states: string[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      lastSeq: 1,
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 1000,
      onEvent: (event) => events.push(event),
      onConnectionChange: (state) => states.push(state.status),
    });

    client.open();
    client.consume(
      [encodeSSEEvent(runStarted(1)), encodeSSEEvent(textDelta(2)), encodeSSEEvent(textDelta(2)), encodeSSEEvent(runFinished(3))].join(
        "",
      ),
    );
    client.consume(encodeSSEEvent(textDelta(4)));

    expect(events.map((event) => event.seq)).toEqual([2, 3]);
    expect(client.connection).toMatchObject({
      status: "closed",
      lastSeq: 3,
    });
    expect(states).toContain("open");
    expect(states.at(-1)).toBe("closed");
  });

  it("uses fake timers to mark transport stalls when no SSE data arrives", () => {
    vi.useFakeTimers();

    const errors: AgentUXTransportError[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 100,
      modelStallTimeoutMs: 1000,
      onEvent: () => undefined,
      onError: (error) => errors.push(error),
    });

    client.open();
    vi.advanceTimersByTime(101);

    expect(client.connection).toMatchObject({
      status: "stalled",
      stall: { kind: "transport" },
    });
    expect(errors.at(-1)).toMatchObject({ code: "transport_stall" });
  });

  it("keeps transport stall authoritative over later model stall timers", () => {
    vi.useFakeTimers();

    const errors: AgentUXTransportError[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 100,
      modelStallTimeoutMs: 200,
      onEvent: () => undefined,
      onError: (error) => errors.push(error),
    });

    client.open();
    vi.advanceTimersByTime(101);
    vi.advanceTimersByTime(100);

    expect(client.connection).toMatchObject({
      status: "stalled",
      stall: { kind: "transport" },
    });
    expect(errors.map((error) => error.code)).toEqual(["transport_stall"]);
  });

  it("uses fake timers to mark model stalls while heartbeat comments continue", () => {
    vi.useFakeTimers();

    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 100,
      onEvent: () => undefined,
    });

    client.open();
    client.consume(encodeSSEHeartbeat(1760000000100));
    vi.advanceTimersByTime(101);

    expect(client.connection).toMatchObject({
      status: "stalled",
      stall: { kind: "model" },
    });
  });

  it("pauses model stalls while a tool call is waiting for user approval", () => {
    vi.useFakeTimers();

    const errors: AgentUXTransportError[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 100,
      onEvent: () => undefined,
      onError: (error) => errors.push(error),
    });

    client.open();
    client.consume(encodeSSEEvent(runStarted(1)));
    client.consume(encodeSSEEvent(toolAwaitingApproval(2)));
    client.consume(encodeSSEHeartbeat(1760000000100));
    vi.advanceTimersByTime(101);

    expect(client.connection).toMatchObject({
      status: "open",
      lastSeq: 2,
    });
    expect(errors).toEqual([]);
  });

  it("resumes model stall detection after user approval advances the tool call", () => {
    vi.useFakeTimers();

    const errors: AgentUXTransportError[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 100,
      onEvent: () => undefined,
      onError: (error) => errors.push(error),
    });

    client.open();
    client.consume(encodeSSEEvent(runStarted(1)));
    client.consume(encodeSSEEvent(toolAwaitingApproval(2)));
    vi.advanceTimersByTime(101);
    client.consume(encodeSSEEvent(toolRunning(3)));
    vi.advanceTimersByTime(101);

    expect(client.connection).toMatchObject({
      status: "stalled",
      stall: { kind: "model" },
      lastSeq: 3,
    });
    expect(errors.map((error) => error.code)).toEqual(["model_stall"]);
  });

  it("pauses model stalls while a capability suggestion is waiting for user action", () => {
    vi.useFakeTimers();

    const errors: AgentUXTransportError[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 100,
      onEvent: () => undefined,
      onError: (error) => errors.push(error),
    });

    client.open();
    client.consume(encodeSSEEvent(runStarted(1)));
    client.consume(encodeSSEEvent(capabilitySuggested(2)));
    client.consume(encodeSSEHeartbeat(1760000000100));
    vi.advanceTimersByTime(101);

    expect(client.connection).toMatchObject({
      status: "open",
      lastSeq: 2,
    });
    expect(errors).toEqual([]);
  });

  it("does not notify connection subscribers for raw partial chunks", () => {
    const states: string[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      onEvent: () => undefined,
      onConnectionChange: (state) => states.push(state.status),
    });

    client.open();
    states.length = 0;
    client.consume("id: 1\n");

    expect(states).toEqual([]);
  });

  it("does not notify connection subscribers for unchanged patches", () => {
    const states: string[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      onEvent: () => undefined,
      onConnectionChange: (state) => states.push(state.status),
    });

    client.open();
    states.length = 0;
    client.close();
    client.close();

    expect(states).toEqual(["closed"]);
  });

  it("uses the latest applied seq when creating a reconnect request", () => {
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      runId: "run_sse",
      headers: {
        Authorization: "Bearer test",
      },
      lastSeq: 1,
      onEvent: () => undefined,
    });

    client.open();
    client.consume(encodeSSEEvent(textDelta(2)));

    const request = client.reconnect();

    expect(request.headers).toEqual({
      Authorization: "Bearer test",
      "Last-Event-ID": "2",
    });
    expect(request.url).toBe("https://example.test/events?runId=run_sse&afterSeq=2");
    expect(client.connection).toMatchObject({
      status: "reconnecting",
      reconnectAttempt: 1,
      lastSeq: 2,
    });
  });

  it("consumes browser EventSource message events without raw SSE framing", () => {
    const events: AgentUXEvent[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      onEvent: (event) => events.push(event),
    });

    client.open();
    client.consumeEventSourceMessage({
      data: stringifyAgentUXEvent(runStarted(1)),
      lastEventId: "1",
    });

    expect(events.map((event) => event.seq)).toEqual([1]);
    expect(client.connection).toMatchObject({
      status: "open",
      lastSeq: 1,
    });
  });

  it("buffers out-of-order events and reconnects from the last contiguous seq", () => {
    vi.useFakeTimers();

    const events: AgentUXEvent[] = [];
    const reconnects: ReturnType<AgentUXSSEClient["reconnect"]>[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      runId: "run_sse",
      lastSeq: 1,
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 1000,
      reconnect: {
        enabled: true,
        minDelayMs: 10,
        maxDelayMs: 10,
      },
      onEvent: (event) => events.push(event),
      onReconnect: (request) => reconnects.push(request),
    });

    client.open();
    client.consume(encodeSSEEvent(runFinished(3)));

    expect(events).toEqual([]);
    expect(client.connection).toMatchObject({
      status: "open",
      lastSeq: 1,
      gap: {
        expectedSeq: 2,
        receivedSeq: 3,
      },
    });

    vi.advanceTimersByTime(10);
    expect(reconnects[0]).toMatchObject({
      url: "https://example.test/events?runId=run_sse&afterSeq=1",
      lastSeq: 1,
    });

    client.consume(encodeSSEEvent(textDelta(2)));

    expect(events.map((event) => event.seq)).toEqual([2, 3]);
    expect(client.connection).toMatchObject({
      status: "closed",
      lastSeq: 3,
      gap: undefined,
    });
  });

  it("automatically schedules reconnect after a transport stall using the latest seq", () => {
    vi.useFakeTimers();

    const reconnects: ReturnType<AgentUXSSEClient["reconnect"]>[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      runId: "run_sse",
      heartbeatTimeoutMs: 100,
      modelStallTimeoutMs: 1000,
      reconnect: {
        enabled: true,
        minDelayMs: 20,
        maxDelayMs: 20,
      },
      onEvent: () => undefined,
      onReconnect: (request) => reconnects.push(request),
    });

    client.open();
    client.consume(encodeSSEEvent(runStarted(1)));
    vi.advanceTimersByTime(101);

    expect(client.connection).toMatchObject({
      status: "stalled",
      stall: { kind: "transport" },
      lastSeq: 1,
    });

    vi.advanceTimersByTime(20);

    expect(reconnects).toHaveLength(1);
    expect(reconnects[0]).toMatchObject({
      url: "https://example.test/events?runId=run_sse&afterSeq=1",
      lastSeq: 1,
    });
    expect(client.connection).toMatchObject({
      status: "reconnecting",
      reconnectAttempt: 1,
      stall: undefined,
    });
  });

  it("stops automatic reconnect after the configured maximum attempts", () => {
    vi.useFakeTimers();

    const errors: AgentUXTransportError[] = [];
    const reconnects: ReturnType<AgentUXSSEClient["reconnect"]>[] = [];
    const client = new AgentUXSSEClient({
      url: "https://example.test/events",
      heartbeatTimeoutMs: 1000,
      modelStallTimeoutMs: 1000,
      reconnect: {
        enabled: true,
        minDelayMs: 10,
        maxDelayMs: 10,
        maxAttempts: 1,
      },
      onEvent: () => undefined,
      onError: (error) => errors.push(error),
      onReconnect: (request) => reconnects.push(request),
    });

    client.open();
    client.handleConnectionError(new AgentUXTransportError("connection", "Network closed."));
    vi.advanceTimersByTime(10);
    client.handleConnectionError(new AgentUXTransportError("connection", "Network closed again."));

    expect(reconnects).toHaveLength(1);
    expect(client.connection).toMatchObject({
      status: "error",
      reconnectAttempt: 1,
    });
    expect(errors.at(-1)).toMatchObject({
      code: "connection",
      retryable: false,
    });
  });
});
