import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "examples/*/tests/**/*.test.ts",
      "tests/**/*.test.ts",
      "packages/*/tests/**/*.test.ts"
    ]
  }
});
