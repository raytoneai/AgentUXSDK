import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const packagesRoot = join(repoRoot, "packages");

describe("@agent-ux/svelte package boundaries", () => {
  it("declares Svelte as a peer and depends only on protocol, runtime, and render-core packages", () => {
    const pkg = readPackageJson("svelte");
    const dependencyNames = Object.keys(pkg.dependencies ?? {}).sort();

    expect(pkg.name).toBe("@agent-ux/svelte");
    expect(dependencyNames).toEqual([
      "@agent-ux/protocol",
      "@agent-ux/render-core",
      "@agent-ux/runtime",
    ]);
    expect(pkg.peerDependencies).toEqual({ svelte: ">=4.0.0" });
    expect(dependencyNames).not.toContain("@agent-ux/transport-sse");
    expect(dependencyNames.some((name) => name.startsWith("@agent-ux/adapters"))).toBe(false);
  });

  it("keeps UI framework dependencies out of existing core packages", () => {
    const forbiddenDependencies = new Set([
      "react",
      "react-dom",
      "next",
      "vue",
      "svelte",
      "@agent-ux/react",
      "@agent-ux/vue",
      "@agent-ux/svelte",
    ]);
    const frameworkPackages = new Set(["react", "vue", "svelte"]);
    const corePackages = readdirPackageNames().filter((name) => !frameworkPackages.has(name));

    for (const packageName of corePackages) {
      const pkg = readPackageJson(packageName);
      const declaredNames = [
        ...Object.keys(pkg.dependencies ?? {}),
        ...Object.keys(pkg.peerDependencies ?? {}),
        ...Object.keys(pkg.optionalDependencies ?? {}),
      ];

      expect(
        declaredNames.filter((dependencyName) => forbiddenDependencies.has(dependencyName)),
      ).toEqual([]);
    }
  });
});

function readdirPackageNames(): string[] {
  return readdirSync(packagesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function readPackageJson(packageName: string): PackageJson {
  return JSON.parse(
    readFileSync(join(packagesRoot, packageName, "package.json"), "utf8"),
  ) as PackageJson;
}

type PackageJson = {
  name?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};
