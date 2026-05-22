import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { defineConfig, type Plugin } from "vite";

import { handleApiRequest } from "../openrouter-webui/server/index";

const root = dirname(fileURLToPath(import.meta.url));
const openRouterReactEnvPath = resolve(root, ".env");

export function isOpenRouterReactApiPath(url: string | undefined): boolean {
  const pathname = new URL(url ?? "/", "http://agent-ux.local").pathname;
  return pathname === "/api/runs" ||
    pathname === "/api/client-events" ||
    pathname === "/agent-ux/client-events";
}

function openRouterApiPlugin(): Plugin {
  return {
    name: "agent-ux-openrouter-react-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isOpenRouterReactApiPath(req.url)) {
          next();
          return;
        }

        const previousEnvPath = process.env.AGENT_UX_OPENROUTER_ENV_PATH;
        process.env.AGENT_UX_OPENROUTER_ENV_PATH = openRouterReactEnvPath;

        void handleApiRequest(req, res).finally(() => {
          if (previousEnvPath === undefined) {
            delete process.env.AGENT_UX_OPENROUTER_ENV_PATH;
          } else {
            process.env.AGENT_UX_OPENROUTER_ENV_PATH = previousEnvPath;
          }
        }).catch((error) => {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
          }
          if (!res.writableEnded) {
            const message = error instanceof Error ? error.message : "Unknown server error.";
            res.end(JSON.stringify({ error: message }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  root,
  plugins: [openRouterApiPlugin()],
  resolve: {
    alias: {
      "@agent-ux/diagnostics": resolve(root, "../../packages/diagnostics/src/index.ts"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5181,
    strictPort: false,
  },
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: true,
  },
});
