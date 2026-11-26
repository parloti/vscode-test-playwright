import {
  downloadAndUnzipVSCode,
  runVSCodeCommand,
} from "@vscode/test-electron";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import path from "node:path";
import { lock } from "proper-lockfile";

import type { VSCodeFixtures } from "./fixture-types";

export const installFixtures: VSCodeFixtures = {
  _vscodeInstall: [
    async (
      { _createTempDir, extensions, extensionsDir, userDataDir, vscodeVersion },
      use,
    ) => {
      const cachePath = await _createTempDir();
      const installCachePath = path.join(process.cwd(), "temp/.vscode-test");
      const lockDirectory = path.join(process.cwd(), "temp/.vscode-test-locks");
      const installCacheKey = createHash("sha256")
        .update(`${process.platform}-${process.arch}-${vscodeVersion}`)
        .digest("hex");
      await fs.promises.mkdir(lockDirectory, { recursive: true });
      const releaseInstallLock = await acquireInstallLock(
        path.join(lockDirectory, installCacheKey),
      );
      let installPath: string;
      try {
        installPath = await downloadAndUnzipVSCode({
          cachePath: installCachePath,
          version: vscodeVersion,
        });

        if (extensions) {
          const extensionList =
            typeof extensions === "string" ? [extensions] : extensions;
          await runVSCodeCommand(
            [
              `--extensions-dir=${extensionsDir ?? path.join(cachePath, "extensions")}`,
              `--user-data-dir=${userDataDir ?? path.join(cachePath, "user-data")}`,
              ...extensionList.flatMap((extension) => [
                "--install-extension",
                extension,
              ]),
            ],
            {
              cachePath: installCachePath,
              spawn: { stdio: "inherit" },
              version: vscodeVersion,
            },
          );
        }
      } finally {
        await releaseInstallLock();
      }

      await use({ cachePath, installPath });
    },
    { scope: "worker", timeout: 0 },
  ],

  extensions: [undefined, { option: true, scope: "worker" }],

  extensionsDir: [undefined, { option: true, scope: "worker" }],

  userDataDir: [undefined, { option: true, scope: "worker" }],

  vscodeVersion: ["stable", { option: true, scope: "worker" }],
};

/**
 * Wait for an inter-process lock before accessing the shared VS Code cache.
 * @param lockPath Path identifying the requested VS Code version and platform.
 * @returns A function that releases the lock.
 * @example
 * ```ts
 * const releaseLock = await acquireInstallLock(lockPath);
 * ```
 */
async function acquireInstallLock(lockPath: string) {
  for (;;) {
    try {
      return await lock(lockPath, {
        realpath: false,
        stale: 30 * 60_000,
        update: 10 * 60_000,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ELOCKED") throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
