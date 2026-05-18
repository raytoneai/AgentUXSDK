# @agent-ux/adapters-core

Provider-neutral adapter primitives for normalizing model streams into Agent UX events.

## Install

```sh
npm install @agent-ux/adapters-core
```

## Usage

```ts
import { normalizeAgentUXAdapterChunks, normalizeAgentUXAdapterError } from "@agent-ux/adapters-core";
```

## Package Boundary

Owns shared adapter contracts, lifecycle synthesis, capability declarations, tool argument buffering, and error normalization. It may depend on protocol only.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
