# @agent-ux/protocol

Canonical Agent UX event protocol types, builders, parsing, and validation.

## Install

```sh
npm install @agent-ux/protocol
```

## Usage

```ts
import { createRunStartedEvent, parseAgentUXEvent } from "@agent-ux/protocol";
```

## Package Boundary

Owns the JSON-first canonical event protocol. It must not depend on transport, runtime, renderers, provider SDKs, or frontend frameworks.

## Release

This package is published from the Agent UX SDK monorepo. It ships ESM JavaScript and TypeScript declarations from `dist/`, includes this README for the npm package page, and is licensed under MIT.
