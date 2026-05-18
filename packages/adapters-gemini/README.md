# @agent-ux/adapters-gemini

Gemini GenerateContent stream adapter for Agent UX events.

## Install

```sh
npm install @agent-ux/adapters-gemini
```

## Usage

```ts
import { geminiAdapter, toGeminiNormalizedAdapterChunks } from "@agent-ux/adapters-gemini";
```

## Package Boundary

Owns Gemini GenerateContent chunk normalization. It may depend on protocol and adapters-core, but not runtime, renderers, transport, or frontend frameworks.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
