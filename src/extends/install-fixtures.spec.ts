import {
  downloadAndUnzipVSCode,
  runVSCodeCommand,
} from "@vscode/test-electron";
import path from "node:path";
import { lock } from "proper-lockfile";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cleanupTemporaryDirectories,
  makeTemporaryDirectory,
  runFixture,
} from "./__tests__";

vi.mock(import("@vscode/test-electron"), () => ({
  downloadAndUnzipVSCode: vi.fn(),
  runVSCodeCommand: vi.fn(),
}));

vi.mock(import("proper-lockfile"), () => ({ lock: vi.fn() }));

beforeEach(() => {
  vi.mocked(lock).mockResolvedValue(vi.fn());
});

afterEach(cleanupTemporaryDirectories);

describe("_vscodeInstall fixture", () => {
  it("downloads VS Code into a shared version cache", async () => {
    const root = await makeTemporaryDirectory();
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const cachePath = path.join(root, "worker-cache");
    const installPath = path.join(root, "VSCode.exe");
    vi.mocked(downloadAndUnzipVSCode).mockResolvedValue(installPath);
    let result: unknown;

    await runFixture(
      "_vscodeInstall",
      {
        _createTempDir: vi.fn(() => Promise.resolve(cachePath)),
        vscodeVersion: "insiders",
      },
      (value) => {
        result = value;
      },
      { parallelIndex: 4 },
    );

    expect(downloadAndUnzipVSCode).toHaveBeenCalledWith({
      cachePath: path.join(root, "temp/.vscode-test"),
      version: "insiders",
    });
    expect(runVSCodeCommand).not.toHaveBeenCalled();
    expect(result).toStrictEqual({ cachePath, installPath });
  });

  it("installs one or more requested extensions", async () => {
    const root = await makeTemporaryDirectory();
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const cachePath = path.join(root, "worker-cache");
    const installPath = path.join(root, "VSCode.exe");
    vi.mocked(downloadAndUnzipVSCode).mockResolvedValue(installPath);
    vi.mocked(runVSCodeCommand).mockResolvedValue({ stderr: "", stdout: "" });

    await runFixture(
      "_vscodeInstall",
      {
        _createTempDir: vi.fn(() => Promise.resolve(cachePath)),
        extensions: ["publisher.first", "publisher.second"],
        extensionsDir: "custom-extensions",
        userDataDir: "custom-user-data",
        vscodeVersion: "stable",
      },
      vi.fn(),
      { parallelIndex: 1 },
    );

    expect(runVSCodeCommand).toHaveBeenCalledWith(
      [
        "--extensions-dir=custom-extensions",
        "--user-data-dir=custom-user-data",
        "--install-extension",
        "publisher.first",
        "--install-extension",
        "publisher.second",
      ],
      {
        cachePath: path.join(root, "temp/.vscode-test"),
        spawn: { stdio: "inherit" },
        version: "stable",
      },
    );
  });

  it("rejects when extension installation fails", async () => {
    const root = await makeTemporaryDirectory();
    vi.spyOn(process, "cwd").mockReturnValue(root);
    vi.mocked(downloadAndUnzipVSCode).mockResolvedValue(
      path.join(root, "VSCode.exe"),
    );
    vi.mocked(runVSCodeCommand).mockRejectedValue(
      new Error("VS Code extension installation failed"),
    );

    await expect(
      runFixture(
        "_vscodeInstall",
        {
          _createTempDir: vi.fn(() =>
            Promise.resolve(path.join(root, "cache")),
          ),
          extensions: "publisher.extension",
          vscodeVersion: "stable",
        },
        vi.fn(),
        { parallelIndex: 0 },
      ),
    ).rejects.toThrow("VS Code extension installation failed");
  });

  it("waits for another worker to release the install lock", async () => {
    const root = await makeTemporaryDirectory();
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const cachePath = path.join(root, "worker-cache");
    vi.mocked(downloadAndUnzipVSCode).mockResolvedValue(
      path.join(root, "VSCode.exe"),
    );
    vi.mocked(lock)
      .mockRejectedValueOnce(
        Object.assign(new Error("Install is locked"), { code: "ELOCKED" }),
      )
      .mockResolvedValueOnce(vi.fn());

    await runFixture(
      "_vscodeInstall",
      {
        _createTempDir: vi.fn(() => Promise.resolve(cachePath)),
        vscodeVersion: "stable",
      },
      vi.fn(),
      { parallelIndex: 0 },
    );

    expect(lock).toHaveBeenCalledTimes(2);
  });

  it("rejects when the install lock cannot be acquired", async () => {
    const root = await makeTemporaryDirectory();
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const lockError = Object.assign(new Error("Permission denied"), {
      code: "EACCES",
    });
    vi.mocked(lock).mockRejectedValue(lockError);

    await expect(
      runFixture(
        "_vscodeInstall",
        {
          _createTempDir: vi.fn(() =>
            Promise.resolve(path.join(root, "worker-cache")),
          ),
          vscodeVersion: "stable",
        },
        vi.fn(),
        { parallelIndex: 0 },
      ),
    ).rejects.toBe(lockError);
  });
});
