import * as fs from "node:fs";
import { createRequire } from "node:module";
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
  const packageRoot = path.resolve(__dirname, "..", "..");
  const injectedCandidates = [
    path.join(process.cwd(), "src", "injected", "index.ts"),
    path.join(packageRoot, "src", "injected", "index.ts"),
    path.join(process.cwd(), "dist", "injected", "index.js"),
    path.join(packageRoot, "dist", "injected", "index.js"),
  ];
  const extensionTestsEntryPath = injectedCandidates.find((candidate) =>
    fs.existsSync(candidate),
  );

  if (!extensionTestsEntryPath) {
    throw new Error(
      `No extension test entry found. Expected one of: ${injectedCandidates.join(", ")}.`,
    );
  }

  const entryUrl = pathToFileURL(extensionTestsEntryPath).href;
  const wrapperLines = extensionTestsEntryPath.endsWith(".ts")
    ? (() => {
        const require = createRequire(import.meta.url);
        const jitiPath = require.resolve("jiti");
        return [
          `const { createJiti } = require(${JSON.stringify(jitiPath)});`,
          "module.exports.run = async function run() {",
          `  const entry = await createJiti(module.filename).import(${JSON.stringify(entryUrl)});`,
          "  return entry.run();",
          "};",
          "",
        ];
      })()
    : [
        "module.exports.run = async function run() {",
        `  const mod = await import(${JSON.stringify(entryUrl)});`,
        "  if (typeof mod.run !== 'function') {",
        "    throw new Error('Injected test entry does not export run()');",
        "  }",
        "  return mod.run();",
        "};",
        "",
      ];
  const extensionTestsWrapperPath = path.join(cachePath, "extension-tests.cjs");
  await fs.promises.writeFile(
    extensionTestsWrapperPath,
    wrapperLines.join("\n"),
    "utf8",
  );
  return extensionTestsWrapperPath;
}
