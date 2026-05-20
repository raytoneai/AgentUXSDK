import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AgentRunInspectorApp } from "./App";
import "./app.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element was not found.");
}

createRoot(root).render(
  <StrictMode>
    <AgentRunInspectorApp />
  </StrictMode>,
);
