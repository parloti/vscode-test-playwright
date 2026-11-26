import { config } from "@codeperfect/eslint-config";
import { defineConfig } from "eslint/config";

/** CodePerfect ESLint configuration. */
const codePerfect = await config({
  plugins: { boundaries: false, "rxjs-x": false },
});

const customConfigs = defineConfig(
  { ignores: ["tests/extension"] },
  {
    files: ["package.json"],
    rules: {
      "package-json/no-orphan-types": ["error", { ignore: ["@types/vscode"] }],
    },
  },
);

/** Combined ESLint configuration for the solution. */
const eslintConfig = defineConfig(codePerfect, customConfigs);

export default eslintConfig;
