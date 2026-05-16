import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const publishablePackageFiles = [
  "packages/protocol/package.json",
  "packages/transport-sse/package.json",
  "packages/runtime/package.json",
  "packages/render-core/package.json",
  "packages/adapters-core/package.json",
  "packages/adapters-openai/package.json",
  "packages/adapters-anthropic/package.json",
  "packages/adapters-gemini/package.json",
  "packages/react/package.json",
  "packages/vue/package.json",
];

const privatePackageFiles = [
  "package.json",
  "examples/openrouter-webui/package.json",
  "packages/adapters-langchain/package.json",
];

const internalPackageNames = new Set([
  "@agent-ux/protocol",
  "@agent-ux/transport-sse",
  "@agent-ux/runtime",
  "@agent-ux/render-core",
  "@agent-ux/adapters-core",
  "@agent-ux/adapters-openai",
  "@agent-ux/adapters-anthropic",
  "@agent-ux/adapters-gemini",
  "@agent-ux/react",
  "@agent-ux/vue",
]);

describe("release package metadata", () => {
  it("marks real SDK packages publishable with dist exports", () => {
    for (const file of publishablePackageFiles) {
      const packageJson = readPackageJson(file);

      expect(packageJson.version, file).toBe("0.1.0");
      expect(packageJson.private, file).toBeUndefined();
      expect(packageJson.main, file).toBe("./dist/index.js");
      expect(packageJson.types, file).toBe("./dist/index.d.ts");
      expect(packageJson.files, file).toEqual(["dist"]);
      expect(packageJson.publishConfig, file).toEqual({ access: "public" });
      expect(packageJson.exports, file).toEqual({
        ".": {
          types: "./dist/index.d.ts",
          import: "./dist/index.js",
          default: "./dist/index.js",
        },
      });
    }
  });

  it("keeps non-release workspaces private", () => {
    for (const file of privatePackageFiles) {
      const packageJson = readPackageJson(file);
      expect(packageJson.private, file).toBe(true);
    }
  });

  it("pins internal workspace dependencies to the initial release version", () => {
    for (const file of publishablePackageFiles) {
      const packageJson = readPackageJson(file);

      for (const dependencyField of ["dependencies", "peerDependencies", "optionalDependencies"]) {
        const dependencies = packageJson[dependencyField] as Record<string, string> | undefined;
        if (dependencies === undefined) {
          continue;
        }

        for (const [name, version] of Object.entries(dependencies)) {
          if (internalPackageNames.has(name)) {
            expect(version, `${file} ${dependencyField}.${name}`).toBe("0.1.0");
          }
        }
      }
    }
  });
});

function readPackageJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
}
