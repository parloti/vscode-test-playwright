import * as fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it, vi } from "vitest";

import { resolveInjectedExtensionTestsPath } from "./electron-entry";

vi.mock(import("node:fs"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, existsSync: vi.fn(actual.existsSync) };
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("uses the built entry rather than a stale legacy E2E build", async () => {
  // Arrange
  const root = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "vscode-entry-"),
  );
  const compiled = path.join(root, "dist", "injected", "index.js");
  const legacy = path.join(root, "temp", "e2e-source", "injected", "index.js");
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.mocked(fs.existsSync).mockImplementation(
    (candidate) => candidate === compiled || candidate === legacy,
  );

  try {
    // Act
    const entry = await resolveInjectedExtensionTestsPath(root);
    const wrapper = await fs.promises.readFile(entry, "utf8");

    // Assert
    expect(wrapper).toContain(pathToFileURL(compiled).href);
    expect(wrapper).not.toContain(pathToFileURL(legacy).href);
  } finally {
    await fs.promises.rm(root, { force: true, recursive: true });
  }
});

it("writes a jiti wrapper for the TypeScript source entry", async () => {
  // Arrange
  const root = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "vscode-entry-"),
  );
  const source = path.join(root, "src", "injected", "index.ts");
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.mocked(fs.existsSync).mockImplementation(
    (candidate) => candidate === source,
  );

  try {
    // Act
    const entry = await resolveInjectedExtensionTestsPath(root);
    const wrapper = await fs.promises.readFile(entry, "utf8");

    // Assert
    const require = createRequire(import.meta.url);
    expect(wrapper).toContain(
      `require(${JSON.stringify(require.resolve("jiti"))})`,
    );
    expect(wrapper).not.toContain('require("jiti")');
    expect(wrapper).toContain(pathToFileURL(source).href);
  } finally {
    await fs.promises.rm(root, { force: true, recursive: true });
  }
});
