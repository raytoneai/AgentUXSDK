import { rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const packages = [
  "packages/protocol",
  "packages/transport-sse",
  "packages/runtime",
  "packages/adapters-core",
  "packages/render-core",
  "packages/diagnostics",
  "packages/provider-config",
  "packages/adapters-openai",
  "packages/adapters-anthropic",
  "packages/adapters-gemini",
  "packages/react",
  "packages/vue",
  "packages/svelte",
];

for (const packageDir of packages) {
  rmSync(`${packageDir}/dist`, { recursive: true, force: true });
}

for (const packageDir of packages) {
  const slug = packageDir.replaceAll("/", "-");
  const configPath = `.tsconfig-build-${slug}.json`;

  writeFileSync(
    configPath,
    `${JSON.stringify(
      {
        extends: "./tsconfig.build.json",
        compilerOptions: {
          rootDir: `./${packageDir}/src`,
          outDir: `./${packageDir}/dist`,
          declarationDir: `./${packageDir}/dist`,
        },
        include: [`./${packageDir}/src/**/*.ts`],
      },
      null,
      2,
    )}\n`,
  );

  const result = spawnSync(process.execPath, ["./node_modules/typescript/bin/tsc", "-p", configPath], {
    stdio: "inherit",
  });

  rmSync(configPath, { force: true });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
