# @agent-ux/transport-sse

Framework-neutral Server-Sent Events transport helpers for Agent UX streams.

## Install

```sh
npm install @agent-ux/transport-sse
```

## Usage

```ts
import { createAgentUXSSEEventSourceRequest, encodeSSEEvent } from "@agent-ux/transport-sse";
```

## Package Boundary

Owns SSE encoding, parsing, resume metadata, reconnect state, and stall detection. It may depend on protocol only.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
