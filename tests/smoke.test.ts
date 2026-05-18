import { describe, expect, it } from "vitest";

import * as adaptersAnthropic from "@agent-ux/adapters-anthropic";
import * as adaptersCore from "@agent-ux/adapters-core";
import * as adaptersGemini from "@agent-ux/adapters-gemini";
import * as adaptersOpenAI from "@agent-ux/adapters-openai";
import * as protocol from "@agent-ux/protocol";
import * as react from "@agent-ux/react";
import * as renderCore from "@agent-ux/render-core";
import * as runtime from "@agent-ux/runtime";
import * as svelte from "@agent-ux/svelte";
import * as transportSSE from "@agent-ux/transport-sse";
import * as vue from "@agent-ux/vue";

describe("package entrypoints", () => {
  it("imports every core package entrypoint", () => {
    expect(protocol).toBeDefined();
    expect(transportSSE).toBeDefined();
    expect(runtime).toBeDefined();
    expect(renderCore).toBeDefined();
    expect(adaptersCore).toBeDefined();
    expect(adaptersOpenAI).toBeDefined();
    expect(adaptersAnthropic).toBeDefined();
    expect(adaptersGemini).toBeDefined();
    expect(react).toBeDefined();
    expect(svelte).toBeDefined();
    expect(vue).toBeDefined();
  });
});
