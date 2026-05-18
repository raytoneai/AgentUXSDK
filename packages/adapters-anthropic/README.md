# @agent-ux/adapters-anthropic

Anthropic Messages stream adapter for Agent UX events.

## Install

```sh
npm install @agent-ux/adapters-anthropic
```

## Usage

```ts
import { anthropicAdapter, toAnthropicNormalizedAdapterChunks } from "@agent-ux/adapters-anthropic";
```

## Package Boundary

Owns Anthropic Messages chunk normalization. It may depend on protocol and adapters-core, but not runtime, renderers, transport, or frontend frameworks.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
