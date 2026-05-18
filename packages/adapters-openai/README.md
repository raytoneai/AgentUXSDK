# @agent-ux/adapters-openai

OpenAI and OpenAI-compatible stream adapter for Agent UX events.

## Install

```sh
npm install @agent-ux/adapters-openai
```

## Usage

```ts
import { openAIAdapter, toOpenAINormalizedAdapterChunks } from "@agent-ux/adapters-openai";
```

## Package Boundary

Owns OpenAI-shaped provider chunk normalization. It may depend on protocol and adapters-core, but not runtime, renderers, transport, or frontend frameworks.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
