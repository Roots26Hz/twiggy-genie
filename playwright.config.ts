import { defineConfig, devices } from "@playwright/test";

/** Runs against E2E_BASE_URL, for example the live site, or a local server started here. */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3100";

/**
 * Locally, each run acts as a new visitor so repeated runs do not hit the hourly sign-up limit.
 * The live host overwrites this header, so the limit cannot be avoided there.
 */
const visitor = `198.51.100.${Math.floor(Math.random() * 254) + 1}`;
const local = baseURL.includes("localhost");

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 2,
  reporter: [["list"]],
  outputDir: "test-results",
  use: { baseURL, screenshot: "only-on-failure", ...(local ? { extraHTTPHeaders: { "x-forwarded-for": visitor } } : {}) },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  ...(process.env.E2E_BASE_URL
    ? {}
    : { webServer: { command: "npm run dev -- -p 3100", url: `${baseURL}/api/health`, reuseExistingServer: true } }),
});
