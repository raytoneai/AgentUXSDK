import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { defineConfig } from "vite";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  resolve: {
    alias: {
      "@agent-ux/diagnostics": resolve(root, "../../packages/diagnostics/src/index.ts"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5182,
    strictPort: false,
  },
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: true,
  },
});
