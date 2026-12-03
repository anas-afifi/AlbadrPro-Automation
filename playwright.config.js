import { defineConfig } from "@playwright/test";
import { BASE_URL } from "./config/environments.js";

export default defineConfig({
  testDir: "./tests",
  timeout: 15 * 60 * 1000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    headless: false,
    trace: "on-first-retry"
  },
  projects: [
    {
      name: "chromium"
    }
  ]
});
