import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 55_000,
  use: {
    baseURL: "http://localhost:5173",
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "msedge",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npm run dev:api",
      env: {
        LOCAL_DB: ".local/e2e-" + Date.now() + ".sqlite",
        WEATHER_PROVIDER: "disabled",
        LOCAL_STAFF_PASSWORD: "WarmWait-local-only!",
      },
      url: "http://127.0.0.1:8080/health",
      timeout: 30_000,
      reuseExistingServer: false,
    },
    {
      command: "npm run dev:web -- --strictPort",
      url: "http://localhost:5173",
      timeout: 30_000,
      reuseExistingServer: false,
    },
  ],
});
