import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { defineConfig, type Plugin } from "vite";

const root = dirname(fileURLToPath(import.meta.url));

export function isOpenRouterApiPath(url: string | undefined): boolean {
  const pathname = new URL(url ?? "/", "http://agent-ux.local").pathname;
  return pathname === "/api/runs" ||
    pathname === "/api/models" ||
    pathname === "/api/provider-status" ||
    pathname === "/api/provider-test" ||
    pathname === "/api/client-events" ||
    pathname === "/agent-ux/client-events" ||
    /^\/api\/runs\/[^/]+\/debug$/.test(pathname) ||
    /^\/api\/runs\/[^/]+\/inspection$/.test(pathname);
}

function openRouterApiPlugin(): Plugin {
  return {
    name: "agent-ux-openrouter-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isOpenRouterApiPath(req.url)) {
          next();
          return;
        }

        void server.ssrLoadModule("/server/index.ts").then((module) => {
          const handler = module.handleApiRequest as (
            request: typeof req,
            response: typeof res,
          ) => Promise<boolean>;
          return handler(req, res);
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
      "@agent-ux/provider-config": resolve(root, "../../packages/provider-config/src/index.ts"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5177,
    strictPort: false,
  },
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(root, "index.html"),
    },
  },
});
