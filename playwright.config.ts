import {
  defineConfig,
  devices,
  type PlaywrightTestConfig,
} from "@playwright/test";
import path from "node:path";

import type { VSCodeTestOptions } from "#root";

// Resolve workspace `source` exports in Playwright's worker processes.
process.env["NODE_OPTIONS"] = `--conditions=source${
  process.env["NODE_OPTIONS"] ? ` ${process.env["NODE_OPTIONS"]}` : ""
}`;

const baseConfig: PlaywrightTestConfig = {
  expect: { timeout: 10_000 },
  fullyParallel: false,
  name: "chromium",
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  reporter: "list",
  testDir: "tests/e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 180_000,
  use: { screenshot: "on", trace: "on", video: "on" },
};

const customConfig: PlaywrightTestConfig<VSCodeTestOptions> = {
  use: { extensionDevelopmentPath: path.resolve("tests/extension") },
};

const config = defineConfig(baseConfig, customConfig);

export default config;
