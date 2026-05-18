# @agent-ux/svelte

Stores-only Svelte wrapper over the Agent UX runtime and render-core view model.

## Install

```sh
npm install @agent-ux/svelte
```

## Usage

```ts
import { createAgentUXRuntime, createAgentUXViewModelStore } from "@agent-ux/svelte";
```

## Package Boundary

Owns Svelte stores only. Svelte stays a peer dependency; this package must not add components, CSS, transport coupling, provider adapters, SvelteKit, or Vercel APIs.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
