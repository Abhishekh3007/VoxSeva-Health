// Required tests whose feature is not built yet. Replace each todo with a real test in
// the pull request that adds the feature. docs/TEST_PLAN.md tracks the owners.
import { describe, it } from "vitest";

describe("voice (Developer 1)", () => {
  it.todo("takes an English visit dictation");
  it.todo("asks for patient confirmation");
  it.todo("asks for a missing measurement");
  it.todo("corrects a wrong measurement");
  it.todo("reports microphone permission failure");
  it.todo("reports an unsupported browser");
  it.todo("drives the real microphone path in a browser");
});

describe("Supabase repository (Developer 2)", () => {
  it.todo("reads and writes through a mocked Supabase SDK");
});
