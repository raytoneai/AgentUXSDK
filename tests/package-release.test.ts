import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

const publishablePackageFiles = [
  "packages/protocol/package.json",
  "packages/transport-sse/package.json",
  "packages/runtime/package.json",
  "packages/render-core/package.json",
  "packages/diagnostics/package.json",
  "packages/provider-config/package.json",
  "packages/adapters-core/package.json",
  "packages/adapters-openai/package.json",
  "packages/adapters-anthropic/package.json",
  "packages/adapters-gemini/package.json",
  "packages/react/package.json",
  "packages/vue/package.json",
  "packages/svelte/package.json",
];

const privatePackageFiles = [
  "package.json",
  "examples/openrouter-webui/package.json",
];

const internalPackageNames = new Set([
  "@agent-ux/protocol",
  "@agent-ux/transport-sse",
  "@agent-ux/runtime",
  "@agent-ux/render-core",
  "@agent-ux/diagnostics",
  "@agent-ux/provider-config",
  "@agent-ux/adapters-core",
  "@agent-ux/adapters-openai",
  "@agent-ux/adapters-anthropic",
  "@agent-ux/adapters-gemini",
  "@agent-ux/react",
  "@agent-ux/vue",
  "@agent-ux/svelte",
]);

const repositoryUrl = "git+https://github.com/flamingtonForAI/agent-ux-sdk.git";

describe("release package metadata", () => {
  it("marks real SDK packages publishable with dist exports", () => {
    for (const file of publishablePackageFiles) {
      const packageJson = readPackageJson(file);

      expect(packageJson.version, file).toBe("0.1.0");
      expect(packageJson.private, file).toBeUndefined();
      expect(packageJson.main, file).toBe("./dist/index.js");
      expect(packageJson.types, file).toBe("./dist/index.d.ts");
      expect(packageJson.files, file).toEqual(["dist", "README.md", "LICENSE"]);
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

  it("declares release legal and source repository metadata", () => {
    for (const file of publishablePackageFiles) {
      const packageJson = readPackageJson(file);

      expect(packageJson.license, file).toBe("MIT");
      expect(packageJson.repository, file).toEqual({
        type: "git",
        url: repositoryUrl,
        directory: dirname(file),
      });
    }
  });

  it("ships package-level README and license files for npm package pages", () => {
    for (const file of publishablePackageFiles) {
      const packageJson = readPackageJson(file);
      const packageDir = dirname(file);
      const readmePath = join(packageDir, "README.md");
      const licensePath = join(packageDir, "LICENSE");

      expect(existsSync(readmePath), readmePath).toBe(true);
      expect(existsSync(licensePath), licensePath).toBe(true);

      const readme = readFileSync(readmePath, "utf8");
      expect(readme, readmePath).toContain(`# ${packageJson.name}`);
      expect(readme, readmePath).toContain(`npm install ${packageJson.name}`);
      expect(readme, readmePath).toContain("## Package Boundary");

      const license = readFileSync(licensePath, "utf8");
      expect(license, licensePath).toContain("MIT License");
      expect(license, licensePath).toContain("Agent UX SDK contributors");
    }
  });

  it("keeps package README usage imports aligned with public exports", () => {
    for (const file of publishablePackageFiles) {
      const packageJson = readPackageJson(file);
      const packageDir = dirname(file);
      const readme = readFileSync(join(packageDir, "README.md"), "utf8");
      const usageImports = readmeUsageImports(readme, packageJson.name as string);
      const publicExports = collectPublicExports(join(packageDir, "src", "index.ts"));

      expect(usageImports.length, `${packageDir} README usage imports`).toBeGreaterThan(0);
      for (const importedName of usageImports) {
        expect(publicExports.has(importedName), `${packageDir} README imports ${importedName}`).toBe(
          true,
        );
      }
    }
  });

  it("documents the npm release process without publishing packages", () => {
    const releaseDocsPath = "docs/10_NPM_RELEASE.md";
    expect(existsSync(releaseDocsPath), releaseDocsPath).toBe(true);

    const releaseDocs = readFileSync(releaseDocsPath, "utf8");
    expect(releaseDocs).toContain("license metadata");
    expect(releaseDocs).toContain("repository metadata");
    expect(releaseDocs).toContain("package-level README");
    expect(releaseDocs).toContain("npm run pack:dry-run");
    expect(releaseDocs).toContain("npm run publish:dry-run");
    expect(releaseDocs).toContain("npm publish --access public");
    expect(releaseDocs).toContain("ESM-only");
    expect(releaseDocs).toContain("lockstep");
    expect(releaseDocs).toContain("exact internal dependency pins");

    const rootReadme = readFileSync("README.md", "utf8");
    expect(rootReadme).toContain("docs/10_NPM_RELEASE.md");
  });

  it("runs release preflight checks in GitHub Actions without publishing", () => {
    const workflowPath = ".github/workflows/release-preflight.yml";
    expect(existsSync(workflowPath), workflowPath).toBe(true);

    const workflow = readFileSync(workflowPath, "utf8");
    expect(workflow).toContain("npm run check");
    expect(workflow).toContain("npm run pack:dry-run");
    expect(workflow).toContain("npm run publish:dry-run");
    expect(workflow).not.toContain("npm publish --access public");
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

function readmeUsageImports(readme: string, packageName: string): string[] {
  const imports: string[] = [];
  const importPattern = new RegExp(
    `import\\s*\\{([^}]+)\\}\\s*from\\s*["']${escapeRegExp(packageName)}["']`,
    "g",
  );
  for (const match of readme.matchAll(importPattern)) {
    imports.push(...parseImportedNames(match[1]));
  }
  return imports;
}

function collectPublicExports(file: string, seen = new Set<string>()): Set<string> {
  const exports = new Set<string>();
  if (seen.has(file)) {
    return exports;
  }
  seen.add(file);

  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(
    /export\s+(?:async\s+)?(?:function\*?|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    exports.add(match[1]);
  }

  for (const match of source.matchAll(/export\s*\{([^}]+)\}(?:\s*from\s*["']([^"']+)["'])?/g)) {
    for (const exportedName of parseExportedNames(match[1])) {
      exports.add(exportedName);
    }
  }

  for (const match of source.matchAll(/export\s+\*\s+from\s*["']([^"']+)["']/g)) {
    const reexportPath = resolveSourceExport(file, match[1]);
    for (const exportedName of collectPublicExports(reexportPath, seen)) {
      exports.add(exportedName);
    }
  }

  return exports;
}

function parseImportedNames(importList: string): string[] {
  return importList
    .split(",")
    .map((part) => part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim())
    .filter(Boolean);
}

function parseExportedNames(exportList: string): string[] {
  return exportList
    .split(",")
    .map((part) => {
      const names = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/);
      return (names[1] ?? names[0]).trim();
    })
    .filter(Boolean);
}

function resolveSourceExport(fromFile: string, specifier: string): string {
  const sourcePath = specifier.endsWith(".js")
    ? specifier.replace(/\.js$/, ".ts")
    : `${specifier}.ts`;
  return join(dirname(fromFile), sourcePath);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
