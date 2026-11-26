import * as fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const JSON5 = createRequire(import.meta.url)("json5") as typeof import("json5");

/**
 * Merge user-level settings into the profile used to launch VS Code.
 * @param userDataDir The directory containing the VS Code profile.
 * @param userSettings Additional settings supplied by the Playwright test.
 * @returns A promise that resolves after the settings file is written.
 * @example
 * ```ts
 * await configureUserSettings(userDataDir, { "editor.fontSize": 14 });
 * ```
 */
export async function configureUserSettings(
  userDataDir: string,
  userSettings: Record<string, unknown> | undefined,
) {
  const userDirectory = path.join(userDataDir, "User");
  const settingsPath = path.join(userDirectory, "settings.json");
  await fs.promises.mkdir(userDirectory, { recursive: true });

  let existingSettings: Record<string, unknown> = {};
  try {
    const contents = await fs.promises.readFile(settingsPath, "utf8");
    const parsed: unknown = JSON5.parse(contents);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new TypeError(`Expected an object in ${settingsPath}`);
    }
    existingSettings = parsed as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const mergedSettings: Record<string, unknown> = {
    ...existingSettings,
    ...userSettings,
  };
  if (!("window.menuStyle" in mergedSettings)) {
    mergedSettings["window.menuStyle"] = "custom";
  }
  await fs.promises.writeFile(
    settingsPath,
    JSON.stringify(mergedSettings, undefined, 2),
    "utf8",
  );
}
