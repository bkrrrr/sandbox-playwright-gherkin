// Playwright's test, counting which of this package's code runs in the page (npm run coverage)
import { test as base } from "@playwright/test";
import { saveCounts, startCounting } from "ui5-playwright-gherkin/coverage";

export const test = base.extend({
	page: async ({ page }, use) => {
		await startCounting(page);
		await use(page);
		await saveCounts(page);
	}
});
export { expect } from "@playwright/test";

/** Runs `body(page, expect)` with a page over a fresh iframe holding `html`. */
export async function withPage(page, html, body, options = {}) {
	await page.goto("/modules.html");
	return page.evaluate(async ({ html, body, options }) => {
		const { createPage, expect } = await import("sandbox-playwright-gherkin/dom");
		const frame = document.body.appendChild(document.createElement("iframe"));
		const p = createPage({ frame, html, timeout: 500, ...options });
		await p.goto("/");
		// eslint-disable-next-line no-new-func
		return new Function("page", "expect", `return (${body})(page, expect)`)(p, expect);
	}, { html, body: body.toString(), options });
}
