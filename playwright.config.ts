import {
  defineConfig,
  devices,
  type PlaywrightTestConfig,
} from "@playwright/test";
import path from "node:path";

import type { VSCodeTestOptions } from "#root";

const baseConfig: PlaywrightTestConfig = {
  expect: { timeout: 5000 },
  fullyParallel: false,
  name: "chromium",
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  reporter: "list",
  testDir: "tests/e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 30_000,
  use: { screenshot: "on", trace: "on", video: "on" },
};

const customConfig: PlaywrightTestConfig<VSCodeTestOptions> = {
  use: { extensionDevelopmentPath: path.resolve("tests/extension") },
};

const config = defineConfig(baseConfig, customConfig);

export default config;
