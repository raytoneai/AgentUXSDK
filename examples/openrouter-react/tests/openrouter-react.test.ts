import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { AgentUXEvent } from "@agent-ux/protocol";
import { createServer as createViteServer, type ViteDevServer } from "vite";
import { describe, expect, it } from "vitest";

import { DEFAULT_OPENROUTER_MODEL } from "../../openrouter-webui/server/openrouter";

const exampleRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixturePath = resolve(
  exampleRoot,
  "../openrouter-webui/tests/fixtures/openrouter-basic.sse",
);
const browserE2EExecutable = findChromiumExecutable();
const browserE2EUnavailableReason = typeof WebSocket === "undefined"
  ? "Node global WebSocket is unavailable."
  : browserE2EExecutable === undefined
    ? "No Chromium-compatible browser executable was found."
    : undefined;
const browserE2EIt = browserE2EUnavailableReason ? it.skip : it;

describe("openrouter-react example", () => {
  it("routes the canonical OpenRouter API through the React Vite middleware", async () => {
    expect(existsSync(resolve(exampleRoot, "vite.config.ts"))).toBe(true);
    const { isOpenRouterReactApiPath } = await import("../vite.config");

    expect(isOpenRouterReactApiPath("/api/runs")).toBe(true);
    expect(isOpenRouterReactApiPath("/api/runs?afterSeq=3")).toBe(true);
    expect(isOpenRouterReactApiPath("/api/client-events")).toBe(true);
    expect(isOpenRouterReactApiPath("/agent-ux/client-events")).toBe(true);
    expect(isOpenRouterReactApiPath("/src/App.tsx")).toBe(false);
  });

  it("keeps React example UI state on @agent-ux/react hooks", () => {
    const source = readFileSync(resolve(exampleRoot, "src/App.tsx"), "utf8");

    expect(source).toContain("@agent-ux/react");
    expect(source).toContain("useAgentUXRuntime");
    expect(source).toContain("useAgentUXViewModel");
    expect(source).not.toContain("@agent-ux/runtime");
    expect(source).not.toContain("@agent-ux/render-core");
  });

  browserE2EIt("streams OpenRouter SSE through the React hooks UI", async () => {
    if (!browserE2EExecutable) {
      throw new Error(browserE2EUnavailableReason ?? "Browser E2E test was not enabled.");
    }

    const originalApiKey = process.env.OPENROUTER_API_KEY;
    const originalFetch = globalThis.fetch;
    const requestBodies: Array<Record<string, unknown>> = [];
    let server: (ViteDevServer & { url: string }) | undefined;
    let browser: ChromiumE2ESession | undefined;

    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

      if (url === "https://openrouter.ai/api/v1/chat/completions") {
        requestBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(readFileSync(fixturePath, "utf8"), { status: 200 });
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      server = await startOpenRouterReactExampleServer();
      browser = await ChromiumE2ESession.launch(browserE2EExecutable);
      await browser.open(server.url);

      await browser.evaluate(`
        (() => {
          const prompt = document.querySelector("#prompt-input");
          const model = document.querySelector("#model-input");
          const reasoning = document.querySelector("#reasoning-mode-input");
          const budget = document.querySelector("#reasoning-budget-input");
          const exclude = document.querySelector("#exclude-reasoning-input");
          if (
            !(prompt instanceof HTMLTextAreaElement) ||
            !(model instanceof HTMLInputElement) ||
            !(reasoning instanceof HTMLSelectElement) ||
            !(budget instanceof HTMLInputElement) ||
            !(exclude instanceof HTMLInputElement)
          ) {
            throw new Error("React OpenRouter form controls were not found.");
          }
          const textareaSetter = Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
          ).set;
          const inputSetter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          ).set;
          const selectSetter = Object.getOwnPropertyDescriptor(
            HTMLSelectElement.prototype,
            "value",
          ).set;
          const checkedSetter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "checked",
          ).set;
          textareaSetter.call(prompt, "Say hello from the React example");
          inputSetter.call(model, ${JSON.stringify(DEFAULT_OPENROUTER_MODEL)});
          selectSetter.call(reasoning, "budget");
          inputSetter.call(budget, "256");
          checkedSetter.call(exclude, true);
          prompt.dispatchEvent(new Event("input", { bubbles: true }));
          model.dispatchEvent(new Event("input", { bubbles: true }));
          reasoning.dispatchEvent(new Event("change", { bubbles: true }));
          budget.dispatchEvent(new Event("input", { bubbles: true }));
          exclude.dispatchEvent(new Event("change", { bubbles: true }));
        })()
      `);
      await browser.waitForExpression(`
        (() => {
          const reasoning = document.querySelector("#reasoning-mode-input");
          const budget = document.querySelector("#reasoning-budget-input");
          const exclude = document.querySelector("#exclude-reasoning-input");
          return reasoning?.value === "budget" &&
            budget?.value === "256" &&
            exclude?.checked === true;
        })()
      `);
      await browser.evaluate(`document.querySelector("#run-form").requestSubmit()`);

      const finalState = await browser.waitForExpression<{
        runStatus: string | null;
        timelineText: string | null;
        eventLog: string;
        errorText: string | null;
      }>(`
        (() => {
          const state = {
            runStatus: document.querySelector("#run-status")?.textContent,
            timelineText: document.querySelector("#timeline")?.textContent,
            eventLog: document.querySelector("#event-log")?.textContent ?? "",
            errorText: document.querySelector("#error-area")?.textContent,
          };
          return state.runStatus === "finished" &&
            state.timelineText?.includes("Hello from OpenRouter.")
            ? state
            : false;
        })()
      `, 10_000);

      expect(finalState.errorText).toBe("");
      expect(finalState.timelineText).toContain("Hello from OpenRouter.");
      expect(requestBodies).toHaveLength(1);
      expect(requestBodies[0]).toMatchObject({
        model: DEFAULT_OPENROUTER_MODEL,
        messages: [{ role: "user", content: "Say hello from the React example" }],
        stream: true,
        stream_options: { include_usage: true },
        reasoning: {
          max_tokens: 256,
          exclude: true,
        },
      });

      const loggedEvents = eventsFromBrowserEventLog(finalState.eventLog);
      expect(loggedEvents.map((event) => event.type)).toEqual([
        "run.started",
        "reasoning.status",
        "text.started",
        "text.delta",
        "text.delta",
        "reasoning.finished",
        "text.finished",
        "run.finished",
      ]);
      expect(loggedEvents.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(finalState.eventLog).not.toContain("hidden reasoning");
    } finally {
      await browser?.close();
      await server?.close();
      if (originalApiKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = originalApiKey;
      }
      globalThis.fetch = originalFetch;
    }
  }, 30_000);
});

async function startOpenRouterReactExampleServer(): Promise<ViteDevServer & { url: string }> {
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
    throw new Error("Vite did not expose a local URL for the React OpenRouter example.");
  }

  return Object.assign(server, { url });
}

function eventsFromBrowserEventLog(input: string): AgentUXEvent[] {
  if (input.trim().length === 0) {
    return [];
  }

  return input.split(/\n\n(?=\{)/)
    .filter((chunk) => chunk.trim().length > 0)
    .map((chunk) => JSON.parse(chunk) as AgentUXEvent);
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
    const userDataDir = await mkdtemp(join(tmpdir(), "agent-ux-openrouter-react-e2e-"));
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
      document.readyState === "complete" && Boolean(document.querySelector("#run-form"))
    `, 10_000);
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

      await new Promise((resolve) => setTimeout(resolve, 25));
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

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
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
    await new Promise((resolve) => setTimeout(resolve, 25));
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
