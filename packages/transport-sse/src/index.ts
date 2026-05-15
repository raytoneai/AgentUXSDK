import {
  AgentUXParseError,
  AgentUXValidationError,
  parseAgentUXEvent,
  stringifyAgentUXEvent,
  type AgentUXEvent,
} from "@agent-ux/protocol";

export const AGENT_UX_SSE_EVENT_NAME = "agentux" as const;

export type AgentUXTransportErrorCode =
  | "parser"
  | "validation"
  | "unknown_event"
  | "transport_stall"
  | "model_stall"
  | "connection";

export class AgentUXTransportError extends Error {
  readonly code: AgentUXTransportErrorCode;
  readonly retryable: boolean;
  readonly raw?: string;
  readonly details?: unknown;
  override readonly cause?: unknown;

  constructor(
    code: AgentUXTransportErrorCode,
    message: string,
    options: {
      retryable?: boolean;
      raw?: string;
      details?: unknown;
      cause?: unknown;
    } = {},
  ) {
    super(message);
    this.name = "AgentUXTransportError";
    this.code = code;
    this.retryable = options.retryable ?? true;
    this.raw = options.raw;
    this.details = options.details;
    this.cause = options.cause;
  }
}

export type AgentUXSSEEventRecord = {
  kind: "event";
  id?: string;
  event: AgentUXEvent;
};

export type AgentUXSSEHeartbeatRecord = {
  kind: "heartbeat";
  comment: string;
  serverTime?: number;
};

export type AgentUXSSEErrorRecord = {
  kind: "error";
  id?: string;
  eventName?: string;
  data?: string;
  error: AgentUXTransportError;
};

export type AgentUXSSERecord =
  | AgentUXSSEEventRecord
  | AgentUXSSEHeartbeatRecord
  | AgentUXSSEErrorRecord;

export type AgentUXSSEWritableSink = {
  write(chunk: string): Promise<void> | void;
  close?: () => Promise<void> | void;
};

export type AgentUXSSEWriter = {
  send(event: AgentUXEvent): Promise<void> | void;
  heartbeat(now?: number): Promise<void> | void;
  close(): Promise<void> | void;
};

export type AgentUXAbortController = {
  abort(reason?: string): Promise<void> | void;
};

export function encodeSSEEvent(event: AgentUXEvent): string {
  return `id: ${event.seq}\nevent: ${AGENT_UX_SSE_EVENT_NAME}\ndata: ${stringifyAgentUXEvent(event)}\n\n`;
}

export function encodeSSEHeartbeat(now = Date.now()): string {
  return `: heartbeat ${now}\n\n`;
}

export function createAgentUXSSEWriter(sink: AgentUXSSEWritableSink): AgentUXSSEWriter {
  return {
    send: (event) => sink.write(encodeSSEEvent(event)),
    heartbeat: (now) => sink.write(encodeSSEHeartbeat(now)),
    close: () => sink.close?.(),
  };
}

export function createAgentUXAbortController(
  onAbort: (reason?: string) => Promise<void> | void,
): AgentUXAbortController {
  return {
    abort: onAbort,
  };
}

type SSEFrame = {
  id?: string;
  eventName?: string;
  dataLines: string[];
};

export class AgentUXSSEDecoder {
  private buffer = "";
  private frame: SSEFrame = createEmptyFrame();

  decode(chunk: string): AgentUXSSERecord[] {
    const records: AgentUXSSERecord[] = [];
    this.buffer += chunk;

    while (true) {
      const lineEnd = this.buffer.indexOf("\n");
      if (lineEnd === -1) {
        break;
      }

      const rawLine = this.buffer.slice(0, lineEnd);
      this.buffer = this.buffer.slice(lineEnd + 1);
      this.handleLine(stripTrailingCarriageReturn(rawLine), records);
    }

    return records;
  }

  flush(): AgentUXSSERecord[] {
    const records: AgentUXSSERecord[] = [];

    if (this.buffer.length > 0) {
      this.handleLine(stripTrailingCarriageReturn(this.buffer), records);
      this.buffer = "";
    }

    records.push(...this.dispatchFrame());
    return records;
  }

  private handleLine(line: string, records: AgentUXSSERecord[]): void {
    if (line === "") {
      records.push(...this.dispatchFrame());
      return;
    }

    if (line.startsWith(":")) {
      const heartbeat = parseHeartbeatComment(line.slice(1));
      if (heartbeat) {
        records.push(heartbeat);
      }
      return;
    }

    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    switch (field) {
      case "id":
        this.frame.id = value;
        break;
      case "event":
        this.frame.eventName = value;
        break;
      case "data":
        this.frame.dataLines.push(value);
        break;
      default:
        break;
    }
  }

  private dispatchFrame(): AgentUXSSERecord[] {
    const frame = this.frame;
    this.frame = createEmptyFrame();

    if (frame.dataLines.length === 0 && frame.eventName === undefined && frame.id === undefined) {
      return [];
    }

    const eventName = frame.eventName ?? "message";
    const data = frame.dataLines.join("\n");

    if (eventName !== AGENT_UX_SSE_EVENT_NAME) {
      return [
        {
          kind: "error",
          id: frame.id,
          eventName,
          data,
          error: new AgentUXTransportError(
            "unknown_event",
            `Unsupported SSE event name: ${eventName}.`,
            {
              raw: data,
              retryable: true,
            },
          ),
        },
      ];
    }

    try {
      return [
        {
          kind: "event",
          id: frame.id,
          event: parseAgentUXEvent(data),
        },
      ];
    } catch (error) {
      return [
        {
          kind: "error",
          id: frame.id,
          eventName,
          data,
          error: toTransportParseError(error, data),
        },
      ];
    }
  }
}

export function parseSSEStream(input: string): AgentUXSSERecord[] {
  const decoder = new AgentUXSSEDecoder();
  return [...decoder.decode(input), ...decoder.flush()];
}

export type AgentUXSSERequestOptions = {
  url: string;
  runId?: string;
  lastSeq?: number;
  headers?: Record<string, string>;
  withCredentials?: boolean;
};

export type AgentUXSSERequest = {
  url: string;
  runId?: string;
  lastSeq?: number;
  headers: Record<string, string>;
  withCredentials: boolean;
};

export type AgentUXSSEEventSourceRequest = {
  url: string;
  runId?: string;
  lastSeq?: number;
  withCredentials: boolean;
};

export function createAgentUXSSEResumeRequest(
  options: AgentUXSSERequestOptions,
): AgentUXSSERequest {
  const headers = { ...options.headers };
  if (options.lastSeq !== undefined) {
    headers["Last-Event-ID"] = String(options.lastSeq);
  }

  return {
    url: appendResumeQuery(options.url, options.runId, options.lastSeq),
    runId: options.runId,
    lastSeq: options.lastSeq,
    headers,
    withCredentials: options.withCredentials ?? false,
  };
}

export function createAgentUXSSEEventSourceRequest(
  options: AgentUXSSERequestOptions,
): AgentUXSSEEventSourceRequest {
  return {
    url: appendResumeQuery(options.url, options.runId, options.lastSeq),
    runId: options.runId,
    lastSeq: options.lastSeq,
    withCredentials: options.withCredentials ?? false,
  };
}

export type AgentUXConnectionStatus =
  | "idle"
  | "connecting"
  | "open"
  | "stalled"
  | "reconnecting"
  | "closed"
  | "error";

export type AgentUXStallKind = "transport" | "model";

export type AgentUXConnectionState = {
  status: AgentUXConnectionStatus;
  lastEventAt?: number;
  lastHeartbeatAt?: number;
  lastBusinessEventAt?: number;
  lastSeq?: number;
  reconnectAttempt?: number;
  gap?: {
    expectedSeq: number;
    receivedSeq: number;
  };
  stall?: {
    kind: AgentUXStallKind;
    at: number;
  };
};

export type AgentUXSSEReconnectOptions = {
  enabled?: boolean;
  minDelayMs?: number;
  maxDelayMs?: number;
  maxAttempts?: number;
};

export type AgentUXSSEEventSourceMessage = {
  data: string;
  lastEventId?: string;
};

export type AgentUXSSEClientOptions = AgentUXSSERequestOptions & {
  heartbeatTimeoutMs?: number;
  modelStallTimeoutMs?: number;
  reconnect?: AgentUXSSEReconnectOptions;
  now?: () => number;
  onEvent(event: AgentUXEvent): void;
  onConnectionChange?(state: AgentUXConnectionState): void;
  onError?(error: AgentUXTransportError): void;
  onReconnect?(request: AgentUXSSERequest): void;
};

export class AgentUXSSEClient {
  readonly options: AgentUXSSEClientOptions;
  connection: AgentUXConnectionState;

  private readonly decoder = new AgentUXSSEDecoder();
  private readonly heartbeatTimeoutMs: number;
  private readonly modelStallTimeoutMs: number;
  private readonly now: () => number;
  private heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  private modelTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pendingEvents = new Map<number, AgentUXEvent>();
  private closed = false;
  private reconnectAttempt = 0;

  constructor(options: AgentUXSSEClientOptions) {
    this.options = options;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 30_000;
    this.modelStallTimeoutMs = options.modelStallTimeoutMs ?? 15_000;
    this.now = options.now ?? Date.now;
    this.connection = {
      status: "idle",
      lastSeq: options.lastSeq,
    };
  }

  open(): AgentUXSSERequest {
    this.closed = false;
    this.clearReconnectTimer();
    this.updateConnection({ status: "connecting", stall: undefined });
    this.updateConnection({ status: "open", stall: undefined });
    this.resetTransportTimer();
    this.resetModelTimer();
    return this.request();
  }

  consume(chunk: string): void {
    if (this.closed) {
      return;
    }

    this.noteIncomingData();

    for (const record of this.decoder.decode(chunk)) {
      this.handleRecord(record);
      if (this.closed) {
        break;
      }
    }
  }

  consumeEventSourceMessage(message: AgentUXSSEEventSourceMessage): void {
    if (this.closed) {
      return;
    }

    this.noteIncomingData();

    try {
      this.handleRecord({
        kind: "event",
        id: message.lastEventId,
        event: parseAgentUXEvent(message.data),
      });
    } catch (error) {
      this.handleRecord({
        kind: "error",
        id: message.lastEventId,
        eventName: "message",
        data: message.data,
        error: toTransportParseError(error, message.data),
      });
    }
  }

  reconnect(): AgentUXSSERequest {
    this.closed = false;
    this.clearReconnectTimer();
    this.reconnectAttempt += 1;
    this.updateConnection({
      status: "reconnecting",
      reconnectAttempt: this.reconnectAttempt,
      stall: undefined,
    });
    return this.request();
  }

  close(): void {
    this.closed = true;
    this.clearTimers();
    this.updateConnection({
      status: "closed",
      stall: undefined,
    });
  }

  private request(): AgentUXSSERequest {
    return createAgentUXSSEResumeRequest({
      url: this.options.url,
      runId: this.options.runId,
      lastSeq: this.connection.lastSeq,
      headers: this.options.headers,
      withCredentials: this.options.withCredentials,
    });
  }

  private handleRecord(record: AgentUXSSERecord): void {
    switch (record.kind) {
      case "heartbeat":
        this.updateConnection({
          lastHeartbeatAt: record.serverTime ?? this.now(),
        });
        this.resetTransportTimer();
        break;
      case "error":
        this.emitError(record.error);
        break;
      case "event":
        this.applyEvent(record.event);
        break;
    }
  }

  private applyEvent(event: AgentUXEvent): void {
    const lastSeq = this.connection.lastSeq;
    if (lastSeq !== undefined && event.seq <= lastSeq) {
      return;
    }

    if (lastSeq !== undefined && event.seq > lastSeq + 1) {
      this.bufferGapEvent(event, lastSeq + 1);
      return;
    }

    this.acceptEvent(event);
    this.drainPendingEvents();
  }

  private bufferGapEvent(event: AgentUXEvent, expectedSeq: number): void {
    if (!this.pendingEvents.has(event.seq)) {
      this.pendingEvents.set(event.seq, event);
    }

    this.updateConnection({
      gap: {
        expectedSeq,
        receivedSeq: event.seq,
      },
    });
    this.scheduleReconnect();
  }

  private drainPendingEvents(): void {
    while (!this.closed && this.connection.lastSeq !== undefined) {
      const nextSeq = this.connection.lastSeq + 1;
      const nextEvent = this.pendingEvents.get(nextSeq);
      if (nextEvent === undefined) {
        break;
      }

      this.pendingEvents.delete(nextSeq);
      this.acceptEvent(nextEvent);
    }

    this.refreshGap();
  }

  private refreshGap(): void {
    if (this.pendingEvents.size === 0 || this.connection.lastSeq === undefined) {
      this.updateConnection({ gap: undefined });
      return;
    }

    const expectedSeq = this.connection.lastSeq + 1;
    const receivedSeq = Math.min(...this.pendingEvents.keys());
    this.updateConnection({
      gap: {
        expectedSeq,
        receivedSeq,
      },
    });
  }

  private acceptEvent(event: AgentUXEvent): void {
    const now = this.now();
    const isHeartbeat = event.type === "heartbeat";
    const shouldMarkOpen =
      this.connection.status === "connecting" ||
      this.connection.status === "reconnecting" ||
      this.connection.status === "stalled";

    this.updateConnection({
      lastSeq: event.seq,
      lastHeartbeatAt: isHeartbeat ? now : this.connection.lastHeartbeatAt,
      lastBusinessEventAt: isHeartbeat ? this.connection.lastBusinessEventAt : now,
      ...(shouldMarkOpen ? { status: "open" as const, stall: undefined } : {}),
    });

    if (!isHeartbeat) {
      if (pausesModelStall(event)) {
        this.clearModelTimer();
      } else {
        this.resetModelTimer();
      }
    }
    this.resetTransportTimer();

    this.options.onEvent(event);

    if (event.type === "run.finished") {
      this.close();
    }
  }

  private noteIncomingData(): void {
    const wasTransportStalled =
      this.connection.status === "stalled" && this.connection.stall?.kind === "transport";
    this.updateConnection(
      {
        lastEventAt: this.now(),
        ...(wasTransportStalled ? { status: "open" as const, stall: undefined } : {}),
      },
      { notify: wasTransportStalled },
    );
    if (wasTransportStalled) {
      this.resetModelTimer();
    }
    this.resetTransportTimer();
  }

  private resetTransportTimer(): void {
    this.heartbeatTimer = resetTimer(this.heartbeatTimer, this.heartbeatTimeoutMs, () => {
      this.markStalled("transport");
    });
  }

  private resetModelTimer(): void {
    this.modelTimer = resetTimer(this.modelTimer, this.modelStallTimeoutMs, () => {
      this.markStalled("model");
    });
  }

  private markStalled(kind: AgentUXStallKind): void {
    if (this.closed || this.connection.status === "closed") {
      return;
    }

    if (this.connection.status === "stalled") {
      if (this.connection.stall?.kind === "transport" || kind === this.connection.stall?.kind) {
        return;
      }
    }

    if (kind === "transport") {
      this.clearModelTimer();
    }

    const error = new AgentUXTransportError(
      `${kind}_stall`,
      kind === "transport"
        ? "SSE transport stalled without heartbeat or event data."
        : "SSE transport is alive, but no business event has advanced.",
      { retryable: true },
    );

    this.updateConnection({
      status: "stalled",
      stall: {
        kind,
        at: this.now(),
      },
    });
    this.emitError(error);

    if (kind === "transport") {
      this.scheduleReconnect();
    }
  }

  handleConnectionError(error: AgentUXTransportError): void {
    if (this.closed) {
      return;
    }

    this.clearTimers();
    this.emitError(error);
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    const reconnect = this.options.reconnect;
    if (this.closed || reconnect?.enabled !== true) {
      return;
    }

    if (this.hasExhaustedReconnectAttempts()) {
      this.failReconnect();
      return;
    }

    if (this.reconnectTimer !== undefined) {
      return;
    }

    const delayMs = reconnectDelayMs(reconnect, this.reconnectAttempt);
    this.reconnectTimer = resetTimer(undefined, delayMs, () => {
      this.reconnectTimer = undefined;
      if (this.closed) {
        return;
      }

      if (this.hasExhaustedReconnectAttempts()) {
        this.failReconnect();
        return;
      }

      const request = this.reconnect();
      this.options.onReconnect?.(request);
    });
  }

  private hasExhaustedReconnectAttempts(): boolean {
    const maxAttempts = this.options.reconnect?.maxAttempts;
    return maxAttempts !== undefined && this.reconnectAttempt >= maxAttempts;
  }

  private failReconnect(): void {
    this.clearTimers();
    this.updateConnection({
      status: "error",
      stall: undefined,
    });
    this.emitError(
      new AgentUXTransportError(
        "connection",
        "SSE reconnect attempts exhausted.",
        { retryable: false },
      ),
    );
  }

  private emitError(error: AgentUXTransportError): void {
    this.options.onError?.(error);
  }

  private clearTimers(): void {
    if (this.heartbeatTimer !== undefined) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    this.clearModelTimer();
    this.clearReconnectTimer();
  }

  private clearModelTimer(): void {
    if (this.modelTimer !== undefined) {
      clearTimeout(this.modelTimer);
      this.modelTimer = undefined;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== undefined) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  private updateConnection(
    patch: Partial<AgentUXConnectionState>,
    options: { notify?: boolean } = {},
  ): void {
    if (!hasConnectionPatchChanges(this.connection, patch)) {
      return;
    }

    this.connection = {
      ...this.connection,
      ...patch,
    };

    if (options.notify !== false) {
      this.options.onConnectionChange?.({ ...this.connection });
    }
  }
}

function pausesModelStall(event: AgentUXEvent): boolean {
  return event.type === "tool.call.awaiting_approval" || event.type === "capability.suggested";
}

function createEmptyFrame(): SSEFrame {
  return {
    dataLines: [],
  };
}

function stripTrailingCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

function parseHeartbeatComment(commentLine: string): AgentUXSSEHeartbeatRecord | undefined {
  const comment = commentLine.trim();
  const match = /^heartbeat(?:\s+(\d+))?$/.exec(comment);
  if (!match) {
    return undefined;
  }

  return {
    kind: "heartbeat",
    comment,
    serverTime: match[1] === undefined ? undefined : Number(match[1]),
  };
}

function toTransportParseError(error: unknown, raw: string): AgentUXTransportError {
  if (error instanceof AgentUXParseError) {
    return new AgentUXTransportError("parser", error.message, {
      raw,
      cause: error,
      retryable: true,
    });
  }

  if (error instanceof AgentUXValidationError) {
    return new AgentUXTransportError("validation", error.message, {
      raw,
      cause: error,
      details: error.issues,
      retryable: true,
    });
  }

  const message = error instanceof Error ? error.message : "Unknown Agent UX SSE parse error.";
  return new AgentUXTransportError("parser", message, {
    raw,
    cause: error,
    retryable: true,
  });
}

function appendResumeQuery(url: string, runId: string | undefined, lastSeq: number | undefined): string {
  if (runId === undefined && lastSeq === undefined) {
    return url;
  }

  const isAbsolute = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(url);
  const parsed = new URL(url, isAbsolute ? undefined : "http://agent-ux.local");

  if (runId !== undefined) {
    parsed.searchParams.set("runId", runId);
  }
  if (lastSeq !== undefined) {
    parsed.searchParams.set("afterSeq", String(lastSeq));
  }

  if (isAbsolute) {
    return parsed.toString();
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

function resetTimer(
  timer: ReturnType<typeof setTimeout> | undefined,
  timeoutMs: number,
  callback: () => void,
): ReturnType<typeof setTimeout> | undefined {
  if (timer !== undefined) {
    clearTimeout(timer);
  }

  if (timeoutMs <= 0 || !Number.isFinite(timeoutMs)) {
    return undefined;
  }

  const nextTimer = setTimeout(callback, timeoutMs);
  const maybeNodeTimer = nextTimer as { unref?: () => void };
  maybeNodeTimer.unref?.();
  return nextTimer;
}

function reconnectDelayMs(options: AgentUXSSEReconnectOptions, attempt: number): number {
  const minDelayMs = options.minDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? minDelayMs;
  const nextDelayMs = minDelayMs * 2 ** attempt;
  return Math.min(nextDelayMs, maxDelayMs);
}

function hasConnectionPatchChanges(
  current: AgentUXConnectionState,
  patch: Partial<AgentUXConnectionState>,
): boolean {
  for (const key of Object.keys(patch) as Array<keyof AgentUXConnectionState>) {
    if (key === "stall") {
      if (!sameStall(current.stall, patch.stall)) {
        return true;
      }
      continue;
    }

    if (key === "gap") {
      if (!sameGap(current.gap, patch.gap)) {
        return true;
      }
      continue;
    }

    if (!Object.is(current[key], patch[key])) {
      return true;
    }
  }

  return false;
}

function sameStall(
  left: AgentUXConnectionState["stall"],
  right: AgentUXConnectionState["stall"],
): boolean {
  if (left === right) {
    return true;
  }

  if (left === undefined || right === undefined) {
    return false;
  }

  return left.kind === right.kind && Object.is(left.at, right.at);
}

function sameGap(
  left: AgentUXConnectionState["gap"],
  right: AgentUXConnectionState["gap"],
): boolean {
  if (left === right) {
    return true;
  }

  if (left === undefined || right === undefined) {
    return false;
  }

  return left.expectedSeq === right.expectedSeq && left.receivedSeq === right.receivedSeq;
}
