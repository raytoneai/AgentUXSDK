import { existsSync, readFileSync } from "node:fs";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  normalizeAgentUXAdapterChunks,
  type AgentUXAdapterContext,
} from "@agent-ux/adapters-core";
import type { AgentUXEvent } from "@agent-ux/protocol";
import {
  createAgentUXSSEWriter,
  type AgentUXSSEWriter,
} from "@agent-ux/transport-sse";

import {
  invalidRunRequestChunk,
  missingOpenRouterApiKeyChunk,
  resumeBufferMissChunk,
  streamOpenRouterAgentUXEvents,
} from "./agentux-stream";
import {
  DEMO_OPENROUTER_TOOL_CHOICE,
  DEMO_OPENROUTER_TOOLS,
  DEFAULT_OPENROUTER_MODEL,
  streamOpenRouterChatCompletions,
  type OpenRouterChatMessage,
} from "./openrouter";

const envPath = resolve(dirname(fileURLToPath(import.meta.url)), "../.env");
const maxEventsPerRun = 200;
const maxSessions = 20;
const heartbeatMs = 10_000;

export type RunRequestBody = {
  prompt?: unknown;
  model?: unknown;
  runId?: unknown;
  afterSeq?: unknown;
  demoTool?: unknown;
};

export type OpenRouterExampleEnv = {
  apiKey: string;
  model: string;
  referer?: string;
  appTitle?: string;
};

type RunSubscriber = {
  writer: AgentUXSSEWriter;
  lastSeq: number;
  interval: ReturnType<typeof setInterval>;
  closed: boolean;
  close(): void;
};

type RunSession = {
  runId: string;
  events: AgentUXEvent[];
  subscribers: Set<RunSubscriber>;
  terminal: boolean;
  started: boolean;
  abortController?: AbortController;
};

const sessions = new Map<string, RunSession>();

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://agent-ux.local");
  if (url.pathname !== "/api/runs") {
    return false;
  }

  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });
    res.end("Method Not Allowed");
    return true;
  }

  const body = await readRunRequestBody(req);
  const afterSeq = resolveAfterSeq(req.headers, url, body);
  const requestedRunId = stringValue(url.searchParams.get("runId")) ?? stringValue(body.runId);
  const prompt = stringValue(body.prompt);
  const model = stringValue(body.model) ?? loadOpenRouterEnv().model;
  const demoTool = booleanValue(body.demoTool);

  if (requestedRunId && !prompt) {
    const session = sessions.get(requestedRunId);
    if (!session) {
      await sendOneShotEventStream(res, requestedRunId, afterSeq, [
        resumeBufferMissChunk(requestedRunId),
      ]);
      return true;
    }

    attachSubscriber(req, res, session, afterSeq);
    return true;
  }

  if (!prompt) {
    await sendOneShotEventStream(res, createRunId(), afterSeq, [
      invalidRunRequestChunk("Prompt is required."),
    ]);
    return true;
  }

  const env = loadOpenRouterEnv();
  const runId = createRunId();
  const session = createSession(runId);
  attachSubscriber(req, res, session, afterSeq);
  startOpenRouterRun(session, {
    apiKey: env.apiKey,
    model,
    referer: env.referer,
    appTitle: env.appTitle,
    messages: [{ role: "user", content: prompt }],
    demoTool,
  });

  return true;
}

export function resolveAfterSeq(
  headers: IncomingHttpHeaders,
  url: URL,
  body: RunRequestBody = {},
): number {
  const headerValue = Array.isArray(headers["last-event-id"])
    ? headers["last-event-id"][0]
    : headers["last-event-id"];
  return numericSeq(
    url.searchParams.get("afterSeq") ??
    headerValue ??
    body.afterSeq,
  );
}

export function replayEventsAfterSeq(events: AgentUXEvent[], afterSeq: number): AgentUXEvent[] {
  return events.filter((event) => event.seq > afterSeq);
}

export function hasReplayBufferMiss(events: AgentUXEvent[], afterSeq: number): boolean {
  const firstSeq = events[0]?.seq;
  return firstSeq !== undefined && afterSeq < firstSeq - 1;
}

export function loadOpenRouterEnv(): OpenRouterExampleEnv {
  const fileEnv = readDotEnv(envPath);
  return {
    apiKey: process.env.OPENROUTER_API_KEY ?? fileEnv.OPENROUTER_API_KEY ?? "",
    model: process.env.OPENROUTER_MODEL ?? fileEnv.OPENROUTER_MODEL ?? DEFAULT_OPENROUTER_MODEL,
    referer: optionalEnv(process.env.OPENROUTER_HTTP_REFERER ?? fileEnv.OPENROUTER_HTTP_REFERER),
    appTitle: optionalEnv(process.env.OPENROUTER_APP_TITLE ?? fileEnv.OPENROUTER_APP_TITLE),
  };
}

function createSession(runId: string): RunSession {
  const session: RunSession = {
    runId,
    events: [],
    subscribers: new Set(),
    terminal: false,
    started: false,
  };
  sessions.set(runId, session);
  pruneSessions();
  return session;
}

function attachSubscriber(
  req: IncomingMessage,
  res: ServerResponse,
  session: RunSession,
  afterSeq: number,
): void {
  prepareSSEHeaders(res);

  const writer = createAgentUXSSEWriter({
    write: (chunk) => {
      if (!res.destroyed && !res.writableEnded) {
        res.write(chunk);
      }
    },
    close: () => {
      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    },
  });

  const interval = setInterval(() => {
    void writer.heartbeat();
  }, heartbeatMs);
  interval.unref?.();

  const subscriber: RunSubscriber = {
    writer,
    lastSeq: afterSeq,
    interval,
    closed: false,
    close() {
      closeSubscriber(session, subscriber, { abortIfIdle: false, closeWriter: true });
    },
  };

  req.on("close", () => {
    closeSubscriber(session, subscriber, { abortIfIdle: true, closeWriter: false });
  });

  session.subscribers.add(subscriber);
  void writer.heartbeat();

  if (hasReplayBufferMiss(session.events, afterSeq)) {
    void sendReplayBufferMiss(subscriber, session, afterSeq);
    return;
  }

  for (const event of replayEventsAfterSeq(session.events, afterSeq)) {
    sendToSubscriber(subscriber, event);
  }

  if (session.terminal) {
    subscriber.close();
  }
}

async function sendReplayBufferMiss(
  subscriber: RunSubscriber,
  session: RunSession,
  afterSeq: number,
): Promise<void> {
  const events = normalizeAgentUXAdapterChunks(
    [resumeBufferMissChunk(session.runId)],
    {
      runId: session.runId,
      startingSeq: afterSeq,
      now: Date.now,
    },
    { synthesizeRunStarted: false },
  );

  for await (const event of events) {
    sendToSubscriber(subscriber, event);
  }

  subscriber.close();
}

function startOpenRouterRun(
  session: RunSession,
  options: {
    apiKey: string;
    model: string;
    messages: OpenRouterChatMessage[];
    referer?: string;
    appTitle?: string;
    demoTool?: boolean;
  },
): void {
  if (session.started) {
    return;
  }
  session.started = true;

  void (async () => {
    const abortController = options.apiKey.trim().length === 0 ? undefined : new AbortController();
    session.abortController = abortController;
    const context: AgentUXAdapterContext = {
      runId: session.runId,
      now: Date.now,
    };

    const events = options.apiKey.trim().length === 0
      ? normalizeAgentUXAdapterChunks([missingOpenRouterApiKeyChunk()], context)
      : streamOpenRouterAgentUXEvents(
        streamOpenRouterChatCompletions({
          apiKey: options.apiKey,
          model: options.model,
          messages: options.messages,
          referer: options.referer,
          appTitle: options.appTitle,
          signal: abortController?.signal,
          tools: options.demoTool ? DEMO_OPENROUTER_TOOLS : undefined,
          toolChoice: options.demoTool ? DEMO_OPENROUTER_TOOL_CHOICE : undefined,
        }),
        context,
        { model: options.model, executeDemoTools: options.demoTool },
      );

    for await (const event of events) {
      publishEvent(session, event);
    }

    closeSession(session);
  })();
}

async function sendOneShotEventStream(
  res: ServerResponse,
  runId: string,
  afterSeq: number,
  chunks: Parameters<typeof normalizeAgentUXAdapterChunks>[0],
): Promise<void> {
  prepareSSEHeaders(res);
  const writer = createAgentUXSSEWriter({
    write: (chunk) => {
      if (!res.destroyed && !res.writableEnded) {
        res.write(chunk);
      }
    },
    close: () => {
      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    },
  });
  await writer.heartbeat();

  const events = normalizeAgentUXAdapterChunks(chunks, {
    runId,
    startingSeq: afterSeq,
    now: Date.now,
  });

  for await (const event of events) {
    await writer.send(event);
  }
  await writer.close();
}

function publishEvent(session: RunSession, event: AgentUXEvent): void {
  session.events.push(event);
  if (session.events.length > maxEventsPerRun) {
    session.events.splice(0, session.events.length - maxEventsPerRun);
  }

  if (event.type === "run.finished" || event.type === "run.error") {
    session.terminal = true;
  }

  for (const subscriber of [...session.subscribers]) {
    sendToSubscriber(subscriber, event);
  }
}

function sendToSubscriber(subscriber: RunSubscriber, event: AgentUXEvent): void {
  if (event.seq <= subscriber.lastSeq) {
    return;
  }

  subscriber.lastSeq = event.seq;
  void subscriber.writer.send(event);
}

function closeSession(session: RunSession): void {
  session.terminal = true;
  session.abortController?.abort("Agent UX run stream closed.");
  session.abortController = undefined;
  for (const subscriber of [...session.subscribers]) {
    subscriber.close();
  }
}

function closeSubscriber(
  session: RunSession,
  subscriber: RunSubscriber,
  options: { abortIfIdle: boolean; closeWriter: boolean },
): void {
  if (subscriber.closed) {
    return;
  }

  subscriber.closed = true;
  clearInterval(subscriber.interval);
  session.subscribers.delete(subscriber);

  if (options.closeWriter) {
    void subscriber.writer.close();
  }

  if (options.abortIfIdle && !session.terminal && session.subscribers.size === 0) {
    session.abortController?.abort("Agent UX client disconnected.");
  }
}

function prepareSSEHeaders(res: ServerResponse): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
}

async function readRunRequestBody(req: IncomingMessage): Promise<RunRequestBody> {
  let raw = "";
  for await (const chunk of req) {
    raw += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    if (raw.length > 64_000) {
      return {};
    }
  }

  if (raw.trim().length === 0) {
    return {};
  }

  try {
    return JSON.parse(raw) as RunRequestBody;
  } catch {
    return {};
  }
}

function readDotEnv(path: string): Record<string, string> {
  if (!existsSync(path)) {
    return {};
  }

  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        if (separator === -1) {
          return [line, ""];
        }
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function numericSeq(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= 0 ? number : 0;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function booleanValue(value: unknown): boolean {
  return value === true || value === "true";
}

function optionalEnv(value: string | undefined): string | undefined {
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function createRunId(): string {
  return `run_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function pruneSessions(): void {
  while (sessions.size > maxSessions) {
    const first = sessions.keys().next().value;
    if (first === undefined) {
      return;
    }
    sessions.delete(first);
  }
}
