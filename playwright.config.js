import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 15 * 60 * 1000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    headless: false,
    trace: "on-first-retry"
  },
  projects: [
    {
      name: "chromium"
    }
  ]
});
