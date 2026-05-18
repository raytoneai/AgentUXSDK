# @agent-ux/runtime

Headless Agent UX runtime state store, reducer, replay, and smoothing utilities.

## Install

```sh
npm install @agent-ux/runtime
```

## Usage

```ts
import { createAgentUXRuntime, replayAgentUXEvents } from "@agent-ux/runtime";
```

## Package Boundary

Owns deterministic state reduction, replay, dedupe, subscriptions, and smoothing. It may depend on protocol only.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
