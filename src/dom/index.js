// sandbox-playwright-gherkin/dom: a Playwright-style driver for a document in this browser, usually an
// iframe. Locators come from Playwright's own selector engine (ivya), input from user-event.

export { createPage, Page } from "./Page.js";
export { Locator } from "./Locator.js";
export { expect } from "./expect.js";
export { TimeoutError } from "./wait.js";
