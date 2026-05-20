import {
  agentUXEventBuilders,
  type AgentUXEvent,
  type AgentUXEventBuilderMeta,
  type AgentUXPayloadMetadata,
} from "@agent-ux/protocol";

export type AGUIEventType =
  | "TEXT_MESSAGE_START"
  | "TEXT_MESSAGE_CONTENT"
  | "TEXT_MESSAGE_END"
  | "TOOL_CALL_START"
  | "TOOL_CALL_ARGS"
  | "TOOL_CALL_END"
  | "TOOL_CALL_RESULT"
  | "STATE_SNAPSHOT"
  | "STATE_DELTA"
  | "MESSAGES_SNAPSHOT"
  | "ACTIVITY_SNAPSHOT"
  | "ACTIVITY_DELTA"
  | "RAW"
  | "CUSTOM"
  | "RUN_STARTED"
  | "RUN_FINISHED"
  | "RUN_ERROR"
  | "STEP_STARTED"
  | "STEP_FINISHED"
  | "REASONING_START"
  | "REASONING_MESSAGE_START"
  | "REASONING_MESSAGE_CONTENT"
  | "REASONING_MESSAGE_END"
  | "REASONING_MESSAGE_CHUNK"
  | "REASONING_END"
  | "REASONING_ENCRYPTED_VALUE";

export type AGUIBaseEvent<TType extends AGUIEventType> = {
  type: TType;
  timestamp?: number;
  rawEvent?: unknown;
};

export type AGUIMessage =
  | {
      id: string;
      role: "assistant";
      content?: string;
    }
  | {
      id: string;
      role: "tool";
      content?: string;
      toolCallId: string;
      error?: string;
      encryptedValue?: string;
    }
  | {
      id: string;
      role: "activity";
      activityType: string;
      content: Record<string, unknown>;
    }
  | {
      id: string;
      role: "reasoning";
      content?: string;
      encryptedValue?: string;
    }
  | {
      id: string;
      role: "user" | "system" | "developer";
      content?: string;
    };

export type AGUIEvent =
  | (AGUIBaseEvent<"RUN_STARTED"> & {
      threadId: string;
      runId: string;
      parentRunId?: string;
      input?: unknown;
    })
  | (AGUIBaseEvent<"RUN_FINISHED"> & {
      threadId: string;
      runId: string;
      result?: unknown;
    })
  | (AGUIBaseEvent<"RUN_ERROR"> & {
      message: string;
      code?: string;
    })
  | (AGUIBaseEvent<"STEP_STARTED"> & {
      stepName: string;
    })
  | (AGUIBaseEvent<"STEP_FINISHED"> & {
      stepName: string;
    })
  | (AGUIBaseEvent<"TEXT_MESSAGE_START"> & {
      messageId: string;
      role: "assistant" | "developer" | "system" | "user" | "tool";
    })
  | (AGUIBaseEvent<"TEXT_MESSAGE_CONTENT"> & {
      messageId: string;
      delta: string;
    })
  | (AGUIBaseEvent<"TEXT_MESSAGE_END"> & {
      messageId: string;
    })
  | (AGUIBaseEvent<"TOOL_CALL_START"> & {
      toolCallId: string;
      toolCallName: string;
      parentMessageId?: string;
    })
  | (AGUIBaseEvent<"TOOL_CALL_ARGS"> & {
      toolCallId: string;
      delta: string;
    })
  | (AGUIBaseEvent<"TOOL_CALL_END"> & {
      toolCallId: string;
    })
  | (AGUIBaseEvent<"TOOL_CALL_RESULT"> & {
      messageId?: string;
      role?: "tool";
      toolCallId: string;
      content?: unknown;
      message?: string;
      result?: unknown;
      error?: string;
    })
  | (AGUIBaseEvent<"STATE_SNAPSHOT"> & {
      snapshot: unknown;
    })
  | (AGUIBaseEvent<"STATE_DELTA"> & {
      delta: unknown;
    })
  | (AGUIBaseEvent<"MESSAGES_SNAPSHOT"> & {
      messages: AGUIMessage[];
    })
  | (AGUIBaseEvent<"ACTIVITY_SNAPSHOT"> & {
      messageId: string;
      activityType: string;
      content: Record<string, unknown>;
    })
  | (AGUIBaseEvent<"ACTIVITY_DELTA"> & {
      messageId: string;
      activityType?: string;
      patch?: unknown;
      delta?: unknown;
    })
  | (AGUIBaseEvent<"REASONING_START"> & {
      messageId: string;
    })
  | (AGUIBaseEvent<"REASONING_MESSAGE_START"> & {
      messageId: string;
      role: "reasoning";
    })
  | (AGUIBaseEvent<"REASONING_MESSAGE_CONTENT"> & {
      messageId: string;
      delta: string;
    })
  | (AGUIBaseEvent<"REASONING_MESSAGE_END"> & {
      messageId: string;
    })
  | (AGUIBaseEvent<"REASONING_MESSAGE_CHUNK"> & {
      messageId?: string;
      delta?: string;
    })
  | (AGUIBaseEvent<"REASONING_END"> & {
      messageId: string;
    })
  | (AGUIBaseEvent<"REASONING_ENCRYPTED_VALUE"> & {
      subtype: "tool-call" | "message";
      entityId: string;
      encryptedValue: string;
    })
  | (AGUIBaseEvent<"CUSTOM"> & {
      name: string;
      value: unknown;
    })
  | (AGUIBaseEvent<"RAW"> & {
      event: unknown;
      source?: string;
    });

export type AGUIBridgeFinding = {
  code: string;
  message: string;
  eventType?: AGUIEventType;
};

export type AGUIToAgentUXOptions = {
  defaultRunId?: string;
  defaultThreadId?: string;
  idPrefix?: string;
  startSeq?: number;
  defaultTimestamp?: number;
};

export type AgentUXToAGUIOptions = {
  includeDebugRawReasoning?: boolean;
};

export type AGUIToAgentUXResult = {
  events: AgentUXEvent[];
  findings: AGUIBridgeFinding[];
};

export type AgentUXToAGUIResult = {
  events: AGUIEvent[];
  findings: AGUIBridgeFinding[];
};

export type AGUIBridgeSupportInspection = {
  eventFamilies: string[];
  activityMapping: "artifact.ui";
  needsProtocolExpansionForActivity: boolean;
  reasoningPrivacyBoundary: "encrypted-to-reasoning.private";
  rawProviderReasoningToSafeSummary: false;
};

export function inspectAGUIBridgeSupport(): AGUIBridgeSupportInspection {
  return {
    eventFamilies: [
      "text",
      "tool",
      "state",
      "messages",
      "activity",
      "run",
      "step",
      "reasoning",
      "encrypted",
      "custom",
    ],
    activityMapping: "artifact.ui",
    needsProtocolExpansionForActivity: false,
    reasoningPrivacyBoundary: "encrypted-to-reasoning.private",
    rawProviderReasoningToSafeSummary: false,
  };
}

export function mapAGUIEventsToAgentUXEvents(
  inputEvents: readonly AGUIEvent[],
  options: AGUIToAgentUXOptions = {},
): AGUIToAgentUXResult {
  const events: AgentUXEvent[] = [];
  const findings: AGUIBridgeFinding[] = [];
  const createdArtifacts = new Set<string>();
  const idPrefix = options.idPrefix ?? "evt_agui_bridge";
  const defaultTimestamp = options.defaultTimestamp ?? 0;
  let seq = options.startSeq ?? 1;
  let runId = options.defaultRunId ?? "agui-run";
  let threadId = options.defaultThreadId;
  let activeReasoningMessageId: string | undefined;

  const meta = (
    source: AGUIEvent,
    overrides: Partial<AgentUXEventBuilderMeta> = {},
  ): AgentUXEventBuilderMeta => ({
    id: `${idPrefix}_${seq}`,
    runId,
    threadId,
    seq: seq++,
    ts: source.timestamp ?? defaultTimestamp,
    ...overrides,
  });

  const metadata = (
    source: AGUIEvent,
    extra: AgentUXPayloadMetadata = {},
  ): { metadata: AgentUXPayloadMetadata } => ({
    metadata: {
      source: "ag-ui",
      aguiEventType: source.type,
      ...extra,
    },
  });

  const ensureActivityArtifact = (source: AGUIEvent, messageId: string, activityType?: string) => {
    const artifactId = activityArtifactId(messageId);
    if (createdArtifacts.has(artifactId)) {
      return artifactId;
    }

    events.push(
      agentUXEventBuilders.artifactCreated(meta(source), {
        artifactId,
        kind: "ui",
        title: activityType ?? messageId,
        ...metadata(source, {
          activityType,
        }),
      }),
    );
    createdArtifacts.add(artifactId);
    return artifactId;
  };

  for (const inputEvent of inputEvents) {
    if ("runId" in inputEvent && typeof inputEvent.runId === "string") {
      runId = inputEvent.runId;
    }
    if ("threadId" in inputEvent && typeof inputEvent.threadId === "string") {
      threadId = inputEvent.threadId;
    }

    switch (inputEvent.type) {
      case "RUN_STARTED":
        events.push(
          agentUXEventBuilders.runStarted(meta(inputEvent), {
            input: inputEvent.input,
            title: "AG-UI run",
            ...metadata(inputEvent, {
              parentRunId: inputEvent.parentRunId,
            }),
          }),
        );
        break;
      case "RUN_FINISHED":
        events.push(
          agentUXEventBuilders.runFinished(meta(inputEvent), {
            ...metadata(inputEvent, {
              result: inputEvent.result,
            }),
          }),
        );
        break;
      case "RUN_ERROR":
        events.push(
          agentUXEventBuilders.runError(meta(inputEvent), {
            code: inputEvent.code ?? "AG_UI_RUN_ERROR",
            category: "unknown",
            retryable: false,
            userMessage: inputEvent.message,
            raw: inputEvent,
            ...metadata(inputEvent),
          }),
        );
        break;
      case "STEP_STARTED": {
        const stepId = stepIdFromName(inputEvent.stepName);
        events.push(
          agentUXEventBuilders.stepStarted(meta(inputEvent), {
            stepId,
            label: inputEvent.stepName,
            kind: "custom",
            ...metadata(inputEvent),
          }),
        );
        break;
      }
      case "STEP_FINISHED": {
        const stepId = stepIdFromName(inputEvent.stepName);
        events.push(
          agentUXEventBuilders.stepFinished(meta(inputEvent), {
            stepId,
            status: "success",
            ...metadata(inputEvent),
          }),
        );
        break;
      }
      case "TEXT_MESSAGE_START":
        if (inputEvent.role !== "assistant") {
          findings.push({
            code: "unsupported_text_role",
            eventType: inputEvent.type,
            message: `AgentUX downstream text currently supports assistant messages only; skipped ${inputEvent.role}.`,
          });
          break;
        }
        events.push(
          agentUXEventBuilders.textStarted(
            meta(inputEvent, {
              messageId: inputEvent.messageId,
            }),
            {
              textId: inputEvent.messageId,
              role: "assistant",
              format: "markdown",
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "TEXT_MESSAGE_CONTENT":
        events.push(
          agentUXEventBuilders.textDelta(
            meta(inputEvent, {
              messageId: inputEvent.messageId,
            }),
            {
              textId: inputEvent.messageId,
              delta: inputEvent.delta,
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "TEXT_MESSAGE_END":
        events.push(
          agentUXEventBuilders.textFinished(
            meta(inputEvent, {
              messageId: inputEvent.messageId,
            }),
            {
              textId: inputEvent.messageId,
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "TOOL_CALL_START":
        events.push(
          agentUXEventBuilders.toolCallStarted(
            meta(inputEvent, {
              messageId: inputEvent.parentMessageId,
            }),
            {
              toolCallId: inputEvent.toolCallId,
              name: inputEvent.toolCallName,
              ...metadata(inputEvent, {
                parentMessageId: inputEvent.parentMessageId,
              }),
            },
          ),
        );
        break;
      case "TOOL_CALL_ARGS":
        events.push(
          agentUXEventBuilders.toolCallArgsDelta(meta(inputEvent), {
            toolCallId: inputEvent.toolCallId,
            delta: inputEvent.delta,
            format: "json-fragment",
            ...metadata(inputEvent),
          }),
        );
        break;
      case "TOOL_CALL_END":
        events.push(
          agentUXEventBuilders.toolCallRunning(meta(inputEvent), {
            toolCallId: inputEvent.toolCallId,
            ...metadata(inputEvent),
          }),
        );
        break;
      case "TOOL_CALL_RESULT": {
        const result = toolResultValue(inputEvent);
        events.push(
          agentUXEventBuilders.toolCallResult(meta(inputEvent), {
            toolCallId: inputEvent.toolCallId,
            result,
            resultPreview: stringifyPreview(result),
            ...metadata(inputEvent, {
              messageId: inputEvent.messageId,
            }),
          }),
        );
        events.push(
          agentUXEventBuilders.toolCallFinished(meta(inputEvent), {
            toolCallId: inputEvent.toolCallId,
            status: inputEvent.error ? "error" : "success",
            ...metadata(inputEvent),
          }),
        );
        break;
      }
      case "STATE_SNAPSHOT":
        events.push(
          agentUXEventBuilders.stateSnapshot(meta(inputEvent), {
            state: inputEvent.snapshot,
            ...metadata(inputEvent),
          }),
        );
        break;
      case "STATE_DELTA":
        events.push(
          agentUXEventBuilders.statePatch(meta(inputEvent), {
            patch: inputEvent.delta,
            format: "json-patch",
            ...metadata(inputEvent),
          }),
        );
        break;
      case "MESSAGES_SNAPSHOT":
        mapMessagesSnapshot(inputEvent, events, findings, meta, metadata);
        break;
      case "ACTIVITY_SNAPSHOT": {
        const artifactId = ensureActivityArtifact(
          inputEvent,
          inputEvent.messageId,
          inputEvent.activityType,
        );
        events.push(
          agentUXEventBuilders.artifactDelta(meta(inputEvent), {
            artifactId,
            delta: inputEvent.content,
            format: "json",
            ...metadata(inputEvent, {
              activityType: inputEvent.activityType,
            }),
          }),
        );
        break;
      }
      case "ACTIVITY_DELTA": {
        const artifactId = ensureActivityArtifact(
          inputEvent,
          inputEvent.messageId,
          inputEvent.activityType,
        );
        events.push(
          agentUXEventBuilders.artifactDelta(meta(inputEvent), {
            artifactId,
            delta: {
              patch: inputEvent.patch ?? inputEvent.delta,
            },
            format: "json",
            ...metadata(inputEvent, {
              activityType: inputEvent.activityType,
              deltaKind: inputEvent.patch === undefined ? "delta" : "json-patch",
            }),
          }),
        );
        break;
      }
      case "REASONING_START":
        activeReasoningMessageId = inputEvent.messageId;
        events.push(
          agentUXEventBuilders.reasoningStatus(
            meta(inputEvent, {
              visibility: "developer",
            }),
            {
              reasoningId: inputEvent.messageId,
              status: "thinking",
              label: "AG-UI reasoning",
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "REASONING_MESSAGE_START":
        activeReasoningMessageId = inputEvent.messageId;
        events.push(
          agentUXEventBuilders.reasoningStatus(
            meta(inputEvent, {
              visibility: "developer",
            }),
            {
              reasoningId: inputEvent.messageId,
              status: "thinking",
              label: "AG-UI reasoning",
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "REASONING_MESSAGE_CONTENT":
        events.push(
          agentUXEventBuilders.reasoningDelta(
            meta(inputEvent, {
              visibility: "developer",
            }),
            {
              reasoningId: inputEvent.messageId,
              delta: inputEvent.delta,
              kind: "thinking",
              providerRaw: false,
              format: "markdown",
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "REASONING_MESSAGE_CHUNK": {
        const reasoningId = inputEvent.messageId ?? activeReasoningMessageId;
        if (reasoningId === undefined) {
          findings.push({
            code: "reasoning_chunk_missing_message_id",
            eventType: inputEvent.type,
            message: "Skipped REASONING_MESSAGE_CHUNK because no active reasoning message exists.",
          });
          break;
        }
        activeReasoningMessageId = reasoningId;
        if (inputEvent.delta !== undefined) {
          events.push(
            agentUXEventBuilders.reasoningDelta(
              meta(inputEvent, {
                visibility: "developer",
              }),
              {
                reasoningId,
                delta: inputEvent.delta,
                kind: "thinking",
                providerRaw: false,
                format: "markdown",
                ...metadata(inputEvent),
              },
            ),
          );
        }
        break;
      }
      case "REASONING_MESSAGE_END":
        events.push(
          agentUXEventBuilders.reasoningFinished(
            meta(inputEvent, {
              visibility: "developer",
            }),
            {
              reasoningId: inputEvent.messageId,
              ...metadata(inputEvent),
            },
          ),
        );
        if (activeReasoningMessageId === inputEvent.messageId) {
          activeReasoningMessageId = undefined;
        }
        break;
      case "REASONING_END":
        events.push(
          agentUXEventBuilders.reasoningFinished(
            meta(inputEvent, {
              visibility: "developer",
            }),
            {
              reasoningId: inputEvent.messageId,
              ...metadata(inputEvent),
            },
          ),
        );
        break;
      case "REASONING_ENCRYPTED_VALUE":
        events.push(
          agentUXEventBuilders.reasoningPrivate(
            meta(inputEvent, {
              visibility: "hidden",
            }),
            {
              reasoningId: inputEvent.entityId,
              kind: "encrypted",
              value: inputEvent.encryptedValue,
              provider: "ag-ui",
              ...metadata(inputEvent, {
                subtype: inputEvent.subtype,
                entityId: inputEvent.entityId,
              }),
            },
          ),
        );
        break;
      case "CUSTOM": {
        const artifactId = customArtifactId(inputEvent.name);
        events.push(
          agentUXEventBuilders.artifactCreated(meta(inputEvent), {
            artifactId,
            kind: "custom",
            title: inputEvent.name,
            ...metadata(inputEvent, {
              customName: inputEvent.name,
            }),
          }),
        );
        events.push(
          agentUXEventBuilders.artifactDelta(meta(inputEvent), {
            artifactId,
            delta: inputEvent.value,
            format: "json",
            ...metadata(inputEvent, {
              customName: inputEvent.name,
            }),
          }),
        );
        events.push(
          agentUXEventBuilders.artifactFinished(meta(inputEvent), {
            artifactId,
            status: "success",
            ...metadata(inputEvent, {
              customName: inputEvent.name,
            }),
          }),
        );
        break;
      }
      case "RAW":
        findings.push({
          code: "raw_event_not_mapped",
          eventType: inputEvent.type,
          message: "RAW events are diagnostics and are not mapped into renderable AgentUX events.",
        });
        break;
    }
  }

  return { events, findings };
}

export function mapAgentUXEventsToAGUIEvents(
  inputEvents: readonly AgentUXEvent[],
  options: AgentUXToAGUIOptions = {},
): AgentUXToAGUIResult {
  const events: AGUIEvent[] = [];
  const findings: AGUIBridgeFinding[] = [];
  const textIds = new Map<string, string>();
  const activityArtifacts = new Map<string, { messageId: string; activityType: string }>();

  for (const inputEvent of inputEvents) {
    const timestamp = inputEvent.ts;
    switch (inputEvent.type) {
      case "run.started":
        events.push({
          type: "RUN_STARTED",
          threadId: inputEvent.threadId ?? inputEvent.runId,
          runId: inputEvent.runId,
          input: inputEvent.payload.input,
          timestamp,
        });
        break;
      case "run.finished":
        events.push({
          type: "RUN_FINISHED",
          threadId: inputEvent.threadId ?? inputEvent.runId,
          runId: inputEvent.runId,
          result: inputEvent.payload.metadata?.result,
          timestamp,
        });
        break;
      case "run.error":
        events.push({
          type: "RUN_ERROR",
          message: inputEvent.payload.userMessage,
          code: inputEvent.payload.code,
          timestamp,
        });
        break;
      case "step.started":
        events.push({
          type: "STEP_STARTED",
          stepName: inputEvent.payload.label,
          timestamp,
        });
        break;
      case "step.finished":
        events.push({
          type: "STEP_FINISHED",
          stepName: inputEvent.payload.stepId,
          timestamp,
        });
        break;
      case "text.started": {
        const messageId = inputEvent.messageId ?? inputEvent.payload.textId;
        textIds.set(inputEvent.payload.textId, messageId);
        events.push({
          type: "TEXT_MESSAGE_START",
          messageId,
          role: "assistant",
          timestamp,
        });
        break;
      }
      case "text.delta":
        events.push({
          type: "TEXT_MESSAGE_CONTENT",
          messageId: inputEvent.messageId ?? textIds.get(inputEvent.payload.textId) ?? inputEvent.payload.textId,
          delta: inputEvent.payload.delta,
          timestamp,
        });
        break;
      case "text.finished":
        events.push({
          type: "TEXT_MESSAGE_END",
          messageId: inputEvent.messageId ?? textIds.get(inputEvent.payload.textId) ?? inputEvent.payload.textId,
          timestamp,
        });
        break;
      case "tool.call.started":
        events.push({
          type: "TOOL_CALL_START",
          toolCallId: inputEvent.payload.toolCallId,
          toolCallName: inputEvent.payload.name,
          parentMessageId: inputEvent.messageId,
          timestamp,
        });
        break;
      case "tool.call.args.delta":
        events.push({
          type: "TOOL_CALL_ARGS",
          toolCallId: inputEvent.payload.toolCallId,
          delta: inputEvent.payload.delta,
          timestamp,
        });
        break;
      case "tool.call.running":
      case "tool.call.finished":
        events.push({
          type: "TOOL_CALL_END",
          toolCallId: inputEvent.payload.toolCallId,
          timestamp,
        });
        break;
      case "tool.call.result":
        events.push({
          type: "TOOL_CALL_RESULT",
          toolCallId: inputEvent.payload.toolCallId,
          content: inputEvent.payload.result,
          messageId: `tool-result:${inputEvent.payload.toolCallId}`,
          role: "tool",
          timestamp,
        });
        break;
      case "tool.call.error":
        events.push({
          type: "TOOL_CALL_RESULT",
          toolCallId: inputEvent.payload.toolCallId,
          content: inputEvent.payload.userMessage,
          messageId: `tool-error:${inputEvent.payload.toolCallId}`,
          role: "tool",
          error: inputEvent.payload.code,
          timestamp,
        });
        break;
      case "state.snapshot":
        events.push({
          type: "STATE_SNAPSHOT",
          snapshot: inputEvent.payload.state,
          timestamp,
        });
        break;
      case "state.patch":
        events.push({
          type: "STATE_DELTA",
          delta: inputEvent.payload.patch,
          timestamp,
        });
        break;
      case "reasoning.status":
        if (inputEvent.payload.status === "done") {
          events.push({
            type: "REASONING_END",
            messageId: inputEvent.payload.reasoningId,
            timestamp,
          });
          break;
        }
        events.push({
          type: "REASONING_START",
          messageId: inputEvent.payload.reasoningId,
          timestamp,
        });
        events.push({
          type: "REASONING_MESSAGE_START",
          messageId: inputEvent.payload.reasoningId,
          role: "reasoning",
          timestamp,
        });
        break;
      case "reasoning.summary":
        if (inputEvent.payload.kind === "raw" || inputEvent.payload.kind === "encrypted") {
          findings.push({
            code: "unsafe_reasoning_summary_not_mapped",
            eventType: "REASONING_MESSAGE_CONTENT",
            message: "Raw or encrypted AgentUX reasoning.summary is not mapped to visible AG-UI reasoning.",
          });
          break;
        }
        events.push({
          type: "REASONING_MESSAGE_START",
          messageId: inputEvent.payload.reasoningId,
          role: "reasoning",
          timestamp,
        });
        events.push({
          type: "REASONING_MESSAGE_CONTENT",
          messageId: inputEvent.payload.reasoningId,
          delta: inputEvent.payload.summary,
          timestamp,
        });
        events.push({
          type: "REASONING_MESSAGE_END",
          messageId: inputEvent.payload.reasoningId,
          timestamp,
        });
        break;
      case "reasoning.delta":
        if (inputEvent.payload.providerRaw === true || inputEvent.payload.kind === "debug_raw") {
          if (options.includeDebugRawReasoning === true) {
            events.push({
              type: "RAW",
              source: "agent-ux",
              event: inputEvent,
              timestamp,
            });
          } else {
            findings.push({
              code: "provider_raw_reasoning_not_mapped",
              eventType: "REASONING_MESSAGE_CONTENT",
              message: "Provider raw/debug reasoning is not mapped to visible AG-UI reasoning.",
            });
          }
          break;
        }
        events.push({
          type: "REASONING_MESSAGE_CONTENT",
          messageId: inputEvent.payload.reasoningId,
          delta: inputEvent.payload.delta,
          timestamp,
        });
        break;
      case "reasoning.private":
        events.push({
          type: "REASONING_ENCRYPTED_VALUE",
          subtype: "message",
          entityId: inputEvent.payload.reasoningId,
          encryptedValue: inputEvent.payload.value,
          timestamp,
        });
        break;
      case "reasoning.finished":
        events.push({
          type: "REASONING_MESSAGE_END",
          messageId: inputEvent.payload.reasoningId,
          timestamp,
        });
        events.push({
          type: "REASONING_END",
          messageId: inputEvent.payload.reasoningId,
          timestamp,
        });
        break;
      case "artifact.created":
        if (inputEvent.payload.kind === "ui" && isAGUIActivityMetadata(inputEvent.payload.metadata)) {
          activityArtifacts.set(inputEvent.payload.artifactId, {
            messageId: activityMessageId(inputEvent.payload.artifactId),
            activityType: inputEvent.payload.metadata.activityType,
          });
        }
        break;
      case "artifact.delta": {
        const activity = activityArtifacts.get(inputEvent.payload.artifactId);
        if (activity === undefined) {
          break;
        }
        if (isRecord(inputEvent.payload.delta) && "patch" in inputEvent.payload.delta) {
          events.push({
            type: "ACTIVITY_DELTA",
            messageId: activity.messageId,
            activityType: activity.activityType,
            patch: inputEvent.payload.delta.patch,
            timestamp,
          });
        } else {
          events.push({
            type: "ACTIVITY_SNAPSHOT",
            messageId: activity.messageId,
            activityType: activity.activityType,
            content: toRecord(inputEvent.payload.delta),
            timestamp,
          });
        }
        break;
      }
      case "artifact.finished":
      case "capability.attached":
      case "capability.detached":
      case "capability.suggested":
      case "heartbeat":
      case "run.awaiting_input":
      case "tool.call.awaiting_approval":
      case "tool.call.progress":
        break;
    }
  }

  return { events, findings };
}

function mapMessagesSnapshot(
  source: Extract<AGUIEvent, { type: "MESSAGES_SNAPSHOT" }>,
  events: AgentUXEvent[],
  findings: AGUIBridgeFinding[],
  meta: (source: AGUIEvent, overrides?: Partial<AgentUXEventBuilderMeta>) => AgentUXEventBuilderMeta,
  metadata: (
    source: AGUIEvent,
    extra?: AgentUXPayloadMetadata,
  ) => { metadata: AgentUXPayloadMetadata },
): void {
  for (const message of source.messages) {
    if (message.role === "assistant" && typeof message.content === "string") {
      events.push(
        agentUXEventBuilders.textStarted(meta(source, { messageId: message.id }), {
          textId: message.id,
          role: "assistant",
          format: "markdown",
          ...metadata(source, { snapshotMessageRole: message.role }),
        }),
      );
      events.push(
        agentUXEventBuilders.textDelta(meta(source, { messageId: message.id }), {
          textId: message.id,
          delta: message.content,
          ...metadata(source, { snapshotMessageRole: message.role }),
        }),
      );
      events.push(
        agentUXEventBuilders.textFinished(meta(source, { messageId: message.id }), {
          textId: message.id,
          ...metadata(source, { snapshotMessageRole: message.role }),
        }),
      );
      continue;
    }

    if (message.role === "activity") {
      const artifactId = activityArtifactId(message.id);
      events.push(
        agentUXEventBuilders.artifactCreated(meta(source), {
          artifactId,
          kind: "ui",
          title: message.activityType,
          ...metadata(source, {
            snapshotMessageRole: message.role,
            activityType: message.activityType,
          }),
        }),
      );
      events.push(
        agentUXEventBuilders.artifactDelta(meta(source), {
          artifactId,
          delta: message.content,
          format: "json",
          ...metadata(source, {
            snapshotMessageRole: message.role,
            activityType: message.activityType,
          }),
        }),
      );
      continue;
    }

    findings.push({
      code: "snapshot_message_not_mapped",
      eventType: source.type,
      message: `Skipped AG-UI ${message.role} message from MESSAGES_SNAPSHOT.`,
    });
  }
}

function toolResultValue(event: Extract<AGUIEvent, { type: "TOOL_CALL_RESULT" }>): unknown {
  if ("result" in event && event.result !== undefined) {
    return event.result;
  }
  if ("content" in event && event.content !== undefined) {
    return event.content;
  }
  if ("message" in event && event.message !== undefined) {
    return event.message;
  }
  return null;
}

function stringifyPreview(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function stepIdFromName(stepName: string): string {
  return `step:${sanitizeId(stepName)}`;
}

function customArtifactId(name: string): string {
  return `custom:${sanitizeId(name)}`;
}

function activityArtifactId(messageId: string): string {
  return `activity:${messageId}`;
}

function activityMessageId(artifactId: string): string {
  return artifactId.startsWith("activity:") ? artifactId.slice("activity:".length) : artifactId;
}

function sanitizeId(value: string): string {
  const sanitized = value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
  return sanitized.length > 0 ? sanitized : "unnamed";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : { value };
}

function isAGUIActivityMetadata(
  metadata: AgentUXPayloadMetadata | undefined,
): metadata is AgentUXPayloadMetadata & { activityType: string } {
  return metadata?.source === "ag-ui" && typeof metadata.activityType === "string";
}
