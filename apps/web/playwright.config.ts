import { defineConfig, devices } from "@playwright/test";

// E2E_BASE_URL points the tests at a site that is already running, such as the
// static export served by the static host's own local server (M8A, ADR-040).
// Without it the tests start the Node server themselves.
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // In CI the JSON report feeds scripts/ci-playwright-annotations.mjs, which
  // puts the failing tests on the check run itself (M7A).
  reporter: process.env.CI
    ? [
        ["list"],
        ["html", { open: "never" }],
        ["json", { outputFile: "test-results/results.json" }],
      ]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: external ?? "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
    ...(process.env.PDF_BROWSER_MATRIX === "full"
      ? [
          { name: "firefox", use: { ...devices["Desktop Firefox"] } },
          { name: "webkit", use: { ...devices["Desktop Safari"] } },
          { name: "mobile-webkit", use: { ...devices["iPhone 13"] } },
        ]
      : []),
  ],
  webServer: external
    ? undefined
    : {
        command: "pnpm start --port 3100",
        url: "http://127.0.0.1:3100",
        reuseExistingServer: false,
        timeout: 60_000,
      },
});
