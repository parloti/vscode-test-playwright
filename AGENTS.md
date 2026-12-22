# Project Guidance

- Run E2E tests against TypeScript source without a `pree2e` build hook.
- Build the distributable before publishing.

## Generated files

This section is managed by the repository tooling; edits inside it are
reverted on the next run.

The tooling generates and maintains the following files. Do not edit
them by hand; changes are overwritten on the next run:

- `.czrc`
- `.editorconfig`
- `.github/FUNDING.yml`
- `.github/ISSUE_TEMPLATE/bug_report.md`
- `.github/ISSUE_TEMPLATE/docs_request.md`
- `.github/ISSUE_TEMPLATE/feature_request.md`
- `.github/PULL_REQUEST_TEMPLATE/bug_fix.md`
- `.github/PULL_REQUEST_TEMPLATE/docs_update.md`
- `.github/PULL_REQUEST_TEMPLATE/feature.md`
- `.github/workflows/feature-pr.yml`
- `.github/workflows/release-pr.yml`
- `.github/workflows/release.yml`
- `.gitignore`
- `.husky/commit-msg`
- `.husky/post-merge`
- `.husky/pre-commit`
- `.nvmrc`
- `.prettierignore`
- `commitlint.config.ts`
- `eslint.config.ts`
- `lint-staged.config.ts`
- `patches/eslint-plugin-import-x+4.20.4.patch`
- `playwright.config.ts`
- `prettier.config.ts`
- `release.config.ts`
- `scripts/lint-staged.ts`
- `scripts/nuke.ts`
- `stryker.config.json`
- `task-runner.json`
- `tsconfig.app.json`
- `tsconfig.base.json`
- `tsconfig.e2e.json`
- `tsconfig.json`
- `tsconfig.spec.json`
- `tsconfig.types.json`
- `typedoc.json`
- `vitest.config.ts`
- `vitest.setup.ts`

Managed `package.json` fields (`scripts`, `imports`, `exports`,
`engines`, and pinned dev dependencies) are rewritten by the tooling as well.

If you find a bug or incompatibility in a generated file, do not patch
the file. Report the problem to the user or the repository tooling
owner so the generator can be fixed instead.
