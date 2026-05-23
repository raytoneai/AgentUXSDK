# @agent-ux/render-core

Headless Agent UX view-model projection and render policy helpers.

## Install

```sh
npm install @agent-ux/render-core
```

## Usage

```ts
import {
  createAgentUXViewModel,
  defaultAgentUXRenderPolicy,
  selectAggregateUsage,
} from "@agent-ux/render-core";
```

## Package Boundary

Owns framework-neutral view models and render policy. It may depend on protocol and runtime, but not transport, provider adapters, or UI frameworks.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
