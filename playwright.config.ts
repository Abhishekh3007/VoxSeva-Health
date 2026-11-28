import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  globalSetup: "./tests/e2e/build.ts",
  reporter: "list",
  // The tests serve the built files by request interception; a service worker would bypass it.
  use: { serviceWorkers: "block", trace: "retain-on-failure" },
  projects: [
    { name: "desktop-chrome", use: devices["Desktop Chrome"] },
    { name: "android-size", use: devices["Pixel 7"] },
  ],
});
