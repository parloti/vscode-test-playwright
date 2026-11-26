import * as fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  cleanupTemporaryDirectories,
  makeTemporaryDirectory,
} from "./__tests__";
import { configureUserSettings } from "./user-settings";

afterEach(cleanupTemporaryDirectories);

describe("configureUserSettings", () => {
  it("creates the profile directory and applies its default menu style", async () => {
    const userDataDir = await makeTemporaryDirectory();

    await configureUserSettings(userDataDir, undefined);

    const settingsPath = path.join(userDataDir, "User", "settings.json");
    await expect(fs.promises.readFile(settingsPath, "utf8")).resolves.toBe(
      JSON.stringify({ "window.menuStyle": "custom" }, undefined, 2),
    );
  });

  it("merges JSON5 settings and lets user settings override them", async () => {
    const userDataDir = await makeTemporaryDirectory();
    const userDirectory = path.join(userDataDir, "User");
    await fs.promises.mkdir(userDirectory, { recursive: true });
    await fs.promises.writeFile(
      path.join(userDirectory, "settings.json"),
      `{
        // Existing profile values
        "window.menuStyle": "native",
        "editor.fontSize": 12,
        "workbench.colorTheme": "Default Dark Modern",
      }`,
    );

    await configureUserSettings(userDataDir, {
      "editor.fontSize": 16,
      "window.menuStyle": "custom-user-style",
    });

    const settings = JSON.parse(
      await fs.promises.readFile(
        path.join(userDirectory, "settings.json"),
        "utf8",
      ),
    ) as Record<string, unknown>;
    expect(settings).toStrictEqual({
      "editor.fontSize": 16,
      "window.menuStyle": "custom-user-style",
      "workbench.colorTheme": "Default Dark Modern",
    });
  });

  it.each([
    ["null", "null"],
    ["an array", "[]"],
    ["a scalar", "1"],
  ])("rejects existing settings containing %s", async (_description, value) => {
    const userDataDir = await makeTemporaryDirectory();
    const userDirectory = path.join(userDataDir, "User");
    await fs.promises.mkdir(userDirectory, { recursive: true });
    const settingsPath = path.join(userDirectory, "settings.json");
    await fs.promises.writeFile(settingsPath, value);

    await expect(configureUserSettings(userDataDir, undefined)).rejects.toThrow(
      `Expected an object in ${settingsPath}`,
    );
  });

  it("propagates invalid JSON5 syntax errors", async () => {
    const userDataDir = await makeTemporaryDirectory();
    const userDirectory = path.join(userDataDir, "User");
    await fs.promises.mkdir(userDirectory, { recursive: true });
    await fs.promises.writeFile(
      path.join(userDirectory, "settings.json"),
      "not valid JSON5",
    );

    await expect(
      configureUserSettings(userDataDir, undefined),
    ).rejects.toThrow();
  });
});
