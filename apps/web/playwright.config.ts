import { defineConfig, devices } from "@playwright/test";

const E2E_PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
const E2E_HOST = "127.0.0.1";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://${E2E_HOST}:${E2E_PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${E2E_PORT} --hostname ${E2E_HOST}`,
    url: `http://${E2E_HOST}:${E2E_PORT}`,
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
