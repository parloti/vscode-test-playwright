import * as fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Resolve and prepare the injected test entry accepted by VS Code.
 * @param cachePath Directory used to write the compiled entry wrapper.
 * @returns The absolute path to the injected test entry.
 * @example Resolve the extension entry before launching VS Code:
 * ```ts
 * await resolveInjectedExtensionTestsPath("/tmp/vscode-cache");
 * ```
 */
export async function resolveInjectedExtensionTestsPath(cachePath: string) {
  const __dirname = import.meta.dirname;
  let extensionTestsPath: string;
  const packageRoot = path.resolve(__dirname, "..", "..");
  const injectedCandidates = [
    path.join(process.cwd(), "src", "injected", "index.cjs"),
    path.join(packageRoot, "src", "injected", "index.cjs"),
    path.join(process.cwd(), "temp", "e2e-source", "injected", "index.js"),
    path.join(packageRoot, "temp", "e2e-source", "injected", "index.js"),
    path.join(process.cwd(), "dist", "injected", "index.js"),
    path.join(packageRoot, "dist", "injected", "index.js"),
  ];
  const extensionTestsEntryPath = injectedCandidates.find((candidate) =>
    fs.existsSync(candidate),
  );

  if (
    extensionTestsEntryPath?.endsWith("index.cjs") &&
    fs.existsSync(extensionTestsEntryPath)
  ) {
    extensionTestsPath = extensionTestsEntryPath;
  } else {
    const compiledExtensionTestsPath = extensionTestsEntryPath;
    if (
      !compiledExtensionTestsPath ||
      !fs.existsSync(compiledExtensionTestsPath)
    ) {
      throw new Error(
        `No extension test entry found. Expected one of: ${injectedCandidates.join(", ")}.`,
      );
    }
    const extensionTestsWrapperPath = path.join(
      cachePath,
      "extension-tests.cjs",
    );
    const compiledExtensionTestsUrl = pathToFileURL(
      compiledExtensionTestsPath,
    ).href;
    await fs.promises.writeFile(
      extensionTestsWrapperPath,
      [
        "module.exports.run = async function run() {",
        `  const mod = await import(${JSON.stringify(compiledExtensionTestsUrl)});`,
        "  if (typeof mod.run !== 'function') {",
        "    throw new Error('Injected test entry does not export run()');",
        "  }",
        "  return mod.run();",
        "};",
        "",
      ].join("\n"),
      "utf8",
    );
    extensionTestsPath = extensionTestsWrapperPath;
  }
  return extensionTestsPath;
}
