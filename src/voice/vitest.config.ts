// QA handoff: Developer 3 can move voice.test.ts into tests/unit/ and adjust imports.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/voice/**/*.test.ts", "tests/**/*.test.{ts,tsx}"],
  },
});
