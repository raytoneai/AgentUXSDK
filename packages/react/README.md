# @agent-ux/react

Hooks-only React wrapper over the Agent UX runtime and render-core view model.

## Install

```sh
npm install @agent-ux/react
```

## Usage

```ts
import { useAgentUXRuntime, useAgentUXViewModel } from "@agent-ux/react";
```

## Package Boundary

Owns React hooks only. React stays a peer dependency; this package must not add components, CSS, transport coupling, provider adapters, Next, or Vercel APIs.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
