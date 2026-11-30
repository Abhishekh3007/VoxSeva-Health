import { execSync } from "node:child_process";

// Builds the no-key demo for the browser tests, even if a local .env holds Supabase settings.
export default function build(): void {
  execSync("npx vite build --outDir dist-e2e", {
    stdio: "inherit",
    env: { ...process.env, VITE_SUPABASE_URL: "", VITE_SUPABASE_PUBLISHABLE_KEY: "" },
  });
  execSync("npx vite build --outDir dist-e2e-connected", {
    stdio: "inherit",
    env: { ...process.env, VITE_SUPABASE_URL: "https://example.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "test-publishable-key" },
  });
}
