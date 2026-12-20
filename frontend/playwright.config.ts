import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:8123", browserName: "chromium" },
  webServer: {
    command: "uv run --locked python -m tests.e2e_server",
    cwd: "..",
    url: "http://127.0.0.1:8123/health/live",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
