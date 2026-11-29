import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("persistence configuration", () => {
  it("selects IndexedDB with both credentials empty", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    const { supabaseClient, supabaseConfiguration } = await import("../../src/lib/supabase/client");
    expect(supabaseClient).toBeNull();
    expect(supabaseConfiguration.isMissing).toBe(true);
  });

  it.each(["not a URL", "file:///invalid"])("reports invalid configuration without crashing startup: %s", async url => {
    vi.stubEnv("VITE_SUPABASE_URL", url);
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "public-test-key");
    const { supabaseClient, supabaseInitializationError, supabaseConfiguration } = await import("../../src/lib/supabase/client");
    expect(supabaseConfiguration.isMissing).toBe(false);
    expect(supabaseClient).toBeNull();
    expect(supabaseInitializationError).toContain("configuration is invalid");
  });

  it("keeps partial configuration in connected mode with a visible error", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    const { createRepository, storageNotice } = await import("../../src/repository");
    const repository = createRepository();
    expect(repository.mode).toBe("supabase");
    expect(storageNotice).toContain("incomplete");
    await expect(repository.listVisits()).rejects.toThrow("partially configured");
  });
});
