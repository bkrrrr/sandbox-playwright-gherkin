# sandbox-playwright-gherkin

Run Gherkin scenarios in any JavaScript environment (`.`: the runner, no DOM) and drive a page in the browser
with a Playwright-style API (`./dom`: `createPage`, locators, auto-waiting `expect`). Plain ESM, no build step.

- Keep it generic: nothing about UI5 or any app. ui5-playwright-gherkin wraps it (`/runner`, `/frame`); others
  use that, not this package directly.
- `dist/` is only the browser test page, never published. Bundling with Rolldown, never esbuild.

```sh
oven run npm test     # test:core (node --test, plain Node) and test:browser (build, then Playwright)
```

CI publishes to npm on a push to main when the version is new. It comes first in the release order, before
ui5-playwright-gherkin.
