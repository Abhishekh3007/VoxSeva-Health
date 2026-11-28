import type { ParsedUtterance } from "./types";

// Stub: real Kannada/English parsing is not built yet.
export function parseUtterance(text: string): ParsedUtterance {
  return { intent: "unknown", raw: text };
}
