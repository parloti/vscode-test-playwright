import { test as base } from "@playwright/test";

import type {
  VSCodeTestFixtureTypes,
  VSCodeWorkerFixtureTypes,
} from "./fixture-types";

import { apiFixtures } from "./api-fixtures";
import { electronAppFixtures } from "./electron-app";
import { installFixtures } from "./install-fixtures";
import { workerFixtures } from "./worker-fixtures";

export const test = base.extend<
  VSCodeTestFixtureTypes,
  VSCodeWorkerFixtureTypes
>({
  ...apiFixtures,
  ...electronAppFixtures,
  ...installFixtures,
  ...workerFixtures,
});
