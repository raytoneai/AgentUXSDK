import { describe, expect, it } from "vitest";

import {
  collectAgentUXAdapterEvents,
  normalizeAgentUXAdapterChunks,
  normalizeAgentUXAdapterError,
} from "@agent-ux/adapters-core";
import { createAgentUXViewModel } from "@agent-ux/render-core";
import { createAgentUXRuntime } from "@agent-ux/runtime";

describe("terminal text lifecycle integration", () => {
  it("does not leave a streamed message open after run.error", async () => {
    const events = await collectAgentUXAdapterEvents(
      normalizeAgentUXAdapterChunks(
        [
          {
            type: "text.delta",
            payload: { textId: "txt_error", delta: "Partial answer" },
          },
          {
            type: "run.error",
            payload: normalizeAgentUXAdapterError(new Error("provider failed"), {
              code: "MODEL_FAILED",
              category: "model",
              retryable: false,
              userMessage: "The model request failed.",
            }),
          },
        ],
        {
          runId: "run_terminal_text",
          now: () => 1760000090000,
        },
      ),
    );

    const runtime = createAgentUXRuntime();
    runtime.dispatchMany(events);
    const viewModel = createAgentUXViewModel(runtime.getState());

    expect(events.map((event) => event.type)).toEqual([
      "run.started",
      "text.started",
      "text.delta",
      "text.finished",
      "run.error",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(viewModel.status).toBe("error");
    expect(viewModel.visibleMessages).toHaveLength(1);
    expect(viewModel.visibleMessages[0]).toMatchObject({
      text: "Partial answer",
      streaming: false,
    });
    expect(viewModel.errors[0]).toMatchObject({
      code: "MODEL_FAILED",
      message: "The model request failed.",
    });
  });
});
