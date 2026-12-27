import { defineConfig } from "@playwright/test";

/** Another one lets several checkouts run their tests at the same time. */
const PORT = Number(process.env["E2E_PORT"] ?? 8129);

/** Uses another Chromium than the one `playwright install` downloads. */
const executablePath = process.env["CHROMIUM_PATH"];

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  // The tests share one Home Assistant.
  workers: 1,
  // GitHub is much slower than a desk, and a test that is cut off cannot tidy up.
  timeout: 60_000,
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Shelly Wall Display XL
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
    trace: "retain-on-failure",
    ...(executablePath && { launchOptions: { executablePath } }),
  },
  webServer: {
    command: `uv run python scripts/dev_home.py --reset --port ${PORT} --config .homeassistant-e2e`,
    // Answers only once the room exists.
    wait: { stdout: /Wall display/ },
    timeout: 180_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
  },
});
