# 10. npm Release

This document records the release metadata and manual publish path for the thirteen public Agent UX SDK packages. M27 clears package metadata blockers only; it does not publish packages.

## Publishable Packages

The npm release set is:

```txt
@agent-ux/protocol
@agent-ux/transport-sse
@agent-ux/runtime
@agent-ux/render-core
@agent-ux/diagnostics
@agent-ux/provider-config
@agent-ux/adapters-core
@agent-ux/adapters-openai
@agent-ux/adapters-anthropic
@agent-ux/adapters-gemini
@agent-ux/react
@agent-ux/vue
@agent-ux/svelte
```

The root package and examples are not part of the public npm release.

## Metadata Policy

Each publishable package must keep these release fields:

- `license: "MIT"` plus a package-level `LICENSE` file for license metadata.
- `repository` pointing at the monorepo URL with the package `directory` for repository metadata.
- `files: ["dist", "README.md", "LICENSE"]`.
- `publishConfig.access: "public"`.
- `main`, `types`, and `exports` pointing only at `dist/`.

The package-level README strategy is one README per publishable package. Each README must identify the package, show its install command, and state its package boundary so npm package pages do not rely on the monorepo root README.

## Compatibility Policy

The `0.1.x` release line is ESM-only. Published packages use `type: "module"` and expose ESM JavaScript plus TypeScript declarations from `dist/`; there is no CJS or dual-package build in this release line.

The thirteen public packages are released in lockstep. Internal `@agent-ux/*` dependencies use exact internal dependency pins such as `0.1.0`, not caret ranges, so consumers should upgrade the Agent UX packages together. Changing to caret ranges or independent package versioning is a separate compatibility decision and must happen deliberately before a future release.

## Preflight

Run the full repository check before any dry-run:

```sh
npm run check
```

Then verify packed tarball contents:

```sh
npm run pack:dry-run
```

Then verify npm accepts the publish metadata without publishing:

```sh
npm run publish:dry-run
```

Inspect the dry-run output for each package before continuing. The tarballs should contain only package metadata, `dist/`, `README.md`, and `LICENSE`.

Before a real publish, confirm the `repository.url` resolves to the intended public source repository. Do not publish packages with a repository URL that returns 404 or points at a placeholder repository.

The same preflight sequence is enforced in `.github/workflows/release-preflight.yml` on pull requests, pushes to `main`, and manual workflow dispatches. This workflow only checks release shape; it does not publish packages.

## Manual Publish

Only run the real publish after legal approval, npm access confirmation, and a final clean dry-run:

```sh
npm publish --access public --workspace @agent-ux/protocol
npm publish --access public --workspace @agent-ux/transport-sse
npm publish --access public --workspace @agent-ux/runtime
npm publish --access public --workspace @agent-ux/render-core
npm publish --access public --workspace @agent-ux/diagnostics
npm publish --access public --workspace @agent-ux/provider-config
npm publish --access public --workspace @agent-ux/adapters-core
npm publish --access public --workspace @agent-ux/adapters-openai
npm publish --access public --workspace @agent-ux/adapters-anthropic
npm publish --access public --workspace @agent-ux/adapters-gemini
npm publish --access public --workspace @agent-ux/react
npm publish --access public --workspace @agent-ux/vue
npm publish --access public --workspace @agent-ux/svelte
```

Publish in dependency order: `@agent-ux/protocol` first, then protocol-only packages, shared adapter/render-core packages, provider adapters, and framework wrappers.

There is no LangChain/LangGraph adapter package to publish; those frameworks remain orchestration event-flow references only.
