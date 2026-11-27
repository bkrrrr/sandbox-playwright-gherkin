# sandbox-playwright-gherkin

Run Cucumber/Gherkin scenarios in any JavaScript environment (`.`: runner, no DOM) and drive a page in
the browser with a Playwright-style API (`./dom`: `createPage`, locators, auto-waiting `expect`). Plain
ESM, no build step. npm: `sandbox-playwright-gherkin` (0.1.0 published). GitHub:
https://github.com/bkrrrr/sandbox-playwright-gherkin (CI green). License: PolyForm Noncommercial 1.0.0.
Formerly named gherkin-sandbox (renamed folder and package; there is no UI in this package any more:
the UI moved to ui5-playwright-gherkin-sandbox).

## The three packages

| Package | Role | Repo folder |
|---|---|---|
| `sandbox-playwright-gherkin` (this) | generic runner + driver; knows nothing about UI5 | here |
| `ui5-playwright-gherkin` | UI5 steps + `Ui5Page`; its `#expect` uses this package's expect in browsers | `../ui5-playwright-gherkin` |
| `ui5-playwright-gherkin-sandbox` | browser UI wiring both; live demo https://bkrrrr.github.io/ui5-playwright-gherkin-sandbox/ | `../ui5-playwright-gherkin-sandbox` |

Keep this package generic: app-specific wiring belongs in the package that puts things together.

## Commands

```sh
npm test               # both:
npm run test:core      # runner in plain Node: node --test "test/core/*.test.js" (a glob: Node 22 takes no folder)
npm run test:browser   # builds dist/ (Rolldown bundles the third-party deps, import map), Playwright in Chromium
```

`dist/` is only the browser test page (`modules.html`), never published (`files`: src, LICENSE.md).
Bundling uses Rolldown, not esbuild (the user asked to stop using esbuild).

## Releasing

The user publishes with `npm publish` (2FA in the browser); never `npm stage publish`. This package
goes first, before ui5-playwright-gherkin and the sandbox. `prepublishOnly` runs the tests.
Check CI with the public API (no gh CLI):
`curl https://api.github.com/repos/bkrrrr/sandbox-playwright-gherkin/actions/runs?per_page=3`.

## User preferences

- Show links on the Mac's LAN IP, never localhost. Commit or push only when asked.
