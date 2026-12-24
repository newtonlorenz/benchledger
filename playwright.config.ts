import { defineConfig, devices } from "@playwright/test";

const phone = /phone\.spec\.ts$/u;

/** Every test starts its own server on its own data (see e2e/server.ts), from the built app: run `npm run build` first. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure", actionTimeout: 8_000 },
  projects: [
    { name: "desktop", testIgnore: phone, use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 900 } } },
    { name: "phone", testMatch: [phone, /screens\.spec\.ts$/u], use: { ...devices["Pixel 7"] } },
    // Safari's engine, because that is what every iPhone browser runs on.
    { name: "iphone", testMatch: [phone], use: { ...devices["iPhone 15"] } }
  ]
});
