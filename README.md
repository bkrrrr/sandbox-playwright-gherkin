# sandbox-playwright-gherkin

Run Cucumber/Gherkin scenarios in any JavaScript environment, and drive a page in the browser with a
Playwright-style API.

**[Live demo](https://bkrrrr.github.io/ui5-playwright-gherkin-sandbox/)**: the runner and the driver in
[ui5-playwright-gherkin-sandbox](https://github.com/bkrrrr/ui5-playwright-gherkin-sandbox), running
[ui5-playwright-gherkin](https://github.com/bkrrrr/ui5-playwright-gherkin)'s steps against an OpenUI5 app.

```sh
npm install sandbox-playwright-gherkin
```

One package, two entry points:

| Import | What | Runs in |
|---|---|---|
| `sandbox-playwright-gherkin` | the runner: parsing, step matching, hooks, events | anywhere: browser, Node, worker (no DOM) |
| `sandbox-playwright-gherkin/dom` | the driver: `page`, locators, actions, auto-waiting `expect` | a browser |

ESM only, plain JavaScript, no build step. The dependencies are npm packages, some with CommonJS
dependencies of their own, so browsers load it through a bundler (Rolldown, Vite, ...).

## Runner

```js
import { createRegistry, runFeatures } from "sandbox-playwright-gherkin";

const registry = createRegistry();
const { Given, When, Then, Before, After, defineParameterType } = registry;

Given("I am signed in as {string}", async (world, user) => { /* ... */ });
When("I add these todos:", async (world, table) => {
	for (const [text] of table) { /* ... */ }      // or table.hashes(), table.raw(), table.rowsHash()
});
Then("the list should have {int} item(s)", async ({ page }, count) => { /* ... */ });
Then("it is not done yet", () => "pending");       // returning "pending" marks the step pending
defineParameterType({ name: "color", regexp: /red|blue/, transformer: (s) => s.toUpperCase() });
Before({ tags: "@db" }, async (world, { scenario }) => { /* ... */ });
After(async (world, { scenario, status }) => { /* ... */ });

const run = runFeatures([{ uri: "todo.feature", source }], {
	registry,
	createWorld: ({ scenario, signal }) => ({ page }), // a fresh world per scenario
	signal: controller.signal,                         // abort: the running step and the rest are skipped
	filter: { tags: "@smoke and not @wip", names: ["Add a todo", /^Login/] },
	stepTimeout: 30_000,                               // optional; per definition: Given(pattern, { timeout }, fn)
	messages: true                                     // optional: also emit @cucumber/messages envelopes
});

run.on("step-finished", ({ step, result }) => console.log(result.status, step.text));
for await (const event of run) { /* replays every event from the start */ }
const summary = await run.result;
```

- **Parsing** is `@cucumber/gherkin` and `@cucumber/messages`; **matching** is
  `@cucumber/cucumber-expressions` (Cucumber Expressions or regular expressions); **tags** are
  `@cucumber/tag-expressions`.
- **The world** is whatever `createWorld` returns. The runner passes it as the first argument to
  every step and hook and knows nothing else about it. Data tables (`DataTable`) and doc strings
  (`string`) come last.
- **Events:** `run-started` (all scenarios, parse errors, definitions that do not compile),
  `scenario-started`, `step-started`, `step-finished`, `scenario-finished`, `run-finished`, and
  `message` when `messages: true`.
- **Statuses:** `passed`, `failed`, `undefined`, `ambiguous`, `skipped`, `pending`. After a step that
  is not passed, the rest are skipped. Steps that match nothing are still reported as `undefined`,
  so you get every snippet at once.
- **Step results** carry the step (`text`, `keyword`, `type`, `line`, `dataTable`, `docString`), plus
  `status`, `duration` (ms), `error` (`name`, `message`, `stack`), `definition` (the one that ran),
  `matches` (for ambiguous steps) and `snippet` (for undefined ones).
- **Snippets** come from cucumber-expressions' generator. Format them with the `snippet` option, for
  example `(info) => formatSnippet(info, { world: "{ page }" })`.
- **Parse errors** don't throw: `parse(source)` and the run return `{ uri, line, column, message }`.
- `registry.group(name)` returns the same `Given`/`When`/`Then`/... and tags what it registers with
  `name`, so a tool can show steps by package.

## Driver

```js
import { createPage, expect } from "sandbox-playwright-gherkin/dom";

const page = createPage({
	frame: document.querySelector("iframe"),  // or { document } to drive a document directly
	baseURL: "https://my.app/",               // goto(url) resolves against it
	html: undefined,                          // or: goto() loads this HTML into the frame (srcdoc)
	timeout: 5000,                            // actions and assertions
	delay: 0,                                 // ms (or () => ms) to pause after showing each action
	onAction: ({ element, kind, label, locator, passed }) => {}, // before each action and passed assertion
	onNavigate: (url) => {},
	signal                                    // cancels waits and pauses
});

await page.goto("/");
await page.getByLabel("Username").fill("ada");
await page.getByRole("button", { name: "Sign in" }).click();
await page.getByRole("listitem").filter({ hasText: "Milk" }).getByRole("checkbox").check();
await expect(page.getByTestId("counter")).toHaveText("1 item left");
await expect(page.getByText("Nap")).not.toBeVisible();
```

- **Locators:** `getByRole`, `getByText`, `getByLabel`, `getByPlaceholder`, `getByTestId`,
  `getByTitle`, `getByAltText`, `locator(css | locator)`, `filter({ hasText, hasNotText, has, hasNot, visible })`,
  `first`, `last`, `nth`, `or`, `and`, `count`, `all`.
- **Actions** (strict, auto-waiting for visible and enabled): `click`, `dblclick`, `hover`, `fill`,
  `clear`, `press`, `pressSequentially`, `check`, `uncheck`, `setChecked`, `selectOption`, `focus`, `blur`.
- **Reading:** `textContent`, `innerText`, `inputValue`, `getAttribute`, `isVisible`, `isChecked`,
  `isEnabled`, `allTextContents`, `allInnerTexts`, `evaluate`, `evaluateAll`, `waitFor`.
- **`expect(locator)`** waits, also with `.not`: `toBeVisible`, `toBeHidden`, `toBeAttached`,
  `toBeChecked`, `toBeEnabled`, `toBeDisabled`, `toBeEditable`, `toBeFocused`, `toBeEmpty`,
  `toHaveText`, `toContainText`, `toHaveValue`, `toHaveAttribute`, `toHaveCount`. Any other value
  is checked once: `toBe`, `toEqual`, `toContain`, `toMatch`, `toHaveLength` ...
- **Page:** `goto`, `reload`, `url`, `title`, `evaluate`, `keyboard.press/type`, `setViewportSize`
  (resizes the frame), `waitForTimeout`, `on("pageerror" | "load")`.
- **Messages read like Playwright's:**

  ```
  expect(locator).toHaveText(expected) failed

  Locator:  getByTestId('counter')
  Expected: "2 items left"
  Received: "1 item left"
  Timeout:  5000ms
  ```

  ```
  locator.check: Error: strict mode violation: getByRole('checkbox') resolved to 2 elements:
      1) <input type="checkbox"/> aka getByRole('listitem').filter({ hasText: 'Write tests' }).getByRole('checkbox')
      2) <input type="checkbox"/> aka ...
  ```

- **`evaluate(fn)` runs in the app's window**, as in Playwright. The function is recreated from its
  source there, so `document` is the app's and closures are not available. If the app's Content
  Security Policy forbids that, the function runs as given.

How it differs from Playwright: input is DOM events (user-event), not the browser's input pipeline,
so there are no trusted events and no native default actions. user-event emulates the common ones,
such as submitting a form on Enter and clicking a button on Space. The app must be same-origin.

### Dependencies (minified / gzipped)

| | min | gz |
|---|---|---|
| ivya (Playwright's selector engine for browsers) | 79 KB | 23 KB |
| @testing-library/user-event with `@testing-library/dom` | 246 KB | 56 KB |
| `@cucumber/gherkin` + `@cucumber/messages` | 137 KB | 22 KB |
| `@cucumber/cucumber-expressions` | 151 KB | 39 KB |

ivya gives Playwright's role and accessible-name rules and its selector syntax (`>>`, `internal:has-text`,
`visible=true`, `nth=`, `internal:or`), so locators work exactly as they do in Playwright. user-event
is the largest part. It sends realistic pointer, focus and keyboard events, which matters for
controlled inputs (React, UI5).

## Tests

```sh
npm test            # both of the following
npm run test:core   # the runner in plain Node (node --test); also checks src/core has no DOM names
npm run test:browser # builds dist/, then the driver in Chromium (Playwright)
```

The browser tests drive Listo (`fixtures/listo/`), a small todo app, with the sample feature (5
scenarios, a Scenario Outline, a data table), and the failure cases in `fixtures/failures/`: wrong
assertion, undefined step, ambiguous step, strict mode violation, timeout and parse error.
`dist/modules.html` is the empty page they run in, with an import map for `src/` and the bundled
third-party packages; `npm run build` makes it, for experiments in the console.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, change and share for any noncommercial purpose:
personal use, hobby projects, research, education, charities and public bodies.

**Commercial use needs a separate license from the author.** Using the package at or for a company, in a
paid product or in paid services counts as commercial. Ask the author for a commercial license.

Not affiliated with or endorsed by Cucumber, Microsoft or Playwright.
