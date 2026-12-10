// The driver in a real browser: Listo in an iframe, driven by the runner and the Listo steps.

import { expect, test } from "@playwright/test";

/** Runs feature files from fixtures/ against Listo inside the browser; returns the summary. */
async function run(page, uris, { timeout = 1000 } = {}) {
	await page.goto("/modules.html");
	return page.evaluate(async ({ uris, timeout }) => {
		const { createRegistry, runFeatures } = await import("sandbox-playwright-gherkin");
		const { createPage } = await import("sandbox-playwright-gherkin/dom");
		const listoSteps = (await import("./fixtures/listo/steps.js")).default;
		const failureSteps = (await import("./fixtures/failures/steps.js")).default;
		const text = async (url) => (await fetch(url)).text();
		const html = await text("fixtures/listo/app.html");
		const frame = document.body.appendChild(document.createElement("iframe"));
		const registry = createRegistry();
		listoSteps(registry.group("Listo"));
		failureSteps(registry.group("Failure examples"));
		const features = await Promise.all(uris.map(async (uri) => ({ uri, source: await text(`fixtures/${uri}`) })));
		const actions = [];
		const summary = await runFeatures(features, {
			registry,
			createWorld: ({ signal }) => ({
				page: createPage({ frame, html, baseURL: "https://listo.example/", timeout, signal, onAction: (a) => actions.push(`${a.label} ${a.locator}`) })
			})
		}).result;
		return { ...JSON.parse(JSON.stringify(summary)), actions };
	}, { uris, timeout });
}

const statuses = (summary) => summary.results.map((r) => r.steps.map((s) => s.status));

test("the sample feature passes: 5 scenarios, 26 steps", async ({ page }) => {
	const summary = await run(page, ["listo/todo.feature"]);
	expect(summary.results.flatMap((r) => r.steps.filter((s) => s.error).map((s) => s.error.message))).toEqual([]);
	expect(summary.scenarios).toMatchObject({ total: 5, passed: 5 });
	expect(summary.steps.total).toBe(26);
	expect(summary.actions.slice(0, 5)).toEqual([
		"fill getByLabel('Username')",
		"fill getByLabel('Password')",
		"click getByRole('button', { name: 'Sign in' })",
		"toHaveText getByRole('alert')",
		"fill getByLabel('Username')"
	]);
});

test("a wrong assertion fails like Playwright's expect", async ({ page }) => {
	const summary = await run(page, ["failures/wrong-assertion.feature"]);
	expect(statuses(summary)).toEqual([["passed", "passed", "failed", "skipped"]]);
	expect(summary.results[0].steps[2].error.message).toBe([
		"expect(locator).toHaveText(expected) failed",
		"",
		"Locator:  getByTestId('counter')",
		"Expected: \"2 items left\"",
		"Received: \"1 item left\"",
		"Timeout:  1000ms"
	].join("\n"));
});

test("an undefined step gets a snippet", async ({ page }) => {
	const summary = await run(page, ["failures/undefined-step.feature"]);
	expect(statuses(summary)).toEqual([["passed", "passed", "passed", "undefined", "undefined", "skipped"]]);
	expect(summary.results[0].steps[3].snippet).toContain("When('I clear completed', async (world) => {");
});

test("an ambiguous step lists the definitions it matches", async ({ page }) => {
	const summary = await run(page, ["failures/ambiguous-step.feature"]);
	expect(statuses(summary)).toEqual([["passed", "ambiguous", "skipped"]]);
	expect(summary.results[0].steps[1].error.message).toBe(
		"Ambiguous step \"I sign out\" matches 2 definitions:\n  When('I sign out')  from Failure examples\n  When('I sign {word}')  from Failure examples"
	);
});

test("a locator that finds two elements is a strict mode violation", async ({ page }) => {
	const summary = await run(page, ["failures/strict-mode.feature"]);
	expect(statuses(summary)).toEqual([["passed", "passed", "failed", "skipped"]]);
	const { message } = summary.results[0].steps[2].error;
	expect(message).toMatch(/^locator\.check: Error: strict mode violation: getByRole\('checkbox'\) resolved to 2 elements:\n {4}1\) <input type="checkbox"\/> aka /);
	expect(message).toContain("    2) <input type=\"checkbox\"/> aka ");
});

test("an action on a missing element times out", async ({ page }) => {
	const summary = await run(page, ["failures/timeout.feature"]);
	expect(statuses(summary)).toEqual([["passed", "failed", "skipped"]]);
	const { name, message } = summary.results[0].steps[1].error;
	expect(name).toBe("TimeoutError");
	expect(message).toBe("locator.click: Timeout 1000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Save', exact: true })");
});

test("a parse error comes back with line and column", async ({ page }) => {
	const summary = await run(page, ["failures/parse-error.feature"]);
	expect(summary.results).toEqual([]);
	expect(summary.errors).toMatchObject([{ uri: "failures/parse-error.feature", line: 6, column: 5 }]);
});

test.describe("driver", () => {
	/** Runs `body(page, expect)` with a page over a fresh iframe holding `html`. */
	async function withPage(page, html, body, options = {}) {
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

	test("a new page's first goto loads the document; later hash changes stay in it", async ({ page }) => {
		await page.goto("/modules.html");
		const result = await page.evaluate(async () => {
			const { createPage } = await import("sandbox-playwright-gherkin/dom");
			const frame = document.body.appendChild(document.createElement("iframe"));
			const first = createPage({ frame, timeout: 5000 });
			await first.goto("/modules.html#one");
			first.window.mark = "earlier scenario";
			const second = createPage({ frame, timeout: 5000 }); // the next scenario's page
			await second.goto("/modules.html#two");
			const afterNewPage = second.window.mark ?? "reloaded";
			second.window.mark = "same page";
			await second.goto("/modules.html#three");
			return { afterNewPage, afterHash: second.window.mark, hash: second.window.location.hash };
		});
		expect(result).toEqual({ afterNewPage: "reloaded", afterHash: "same page", hash: "#three" });
	});

	test("init scripts and bindings reach every document the frame loads, also the app's own navigations", async ({ page }) => {
		await page.goto("/modules.html");
		const result = await page.evaluate(async () => {
			const { createPage } = await import("sandbox-playwright-gherkin/dom");
			const frame = document.body.appendChild(document.createElement("iframe"));
			const p = createPage({ frame, timeout: 5000 });
			const calls = [];
			const loads = [];
			p.on("load", () => loads.push(p.url().split("/").pop()));
			await p.exposeBinding("report", ({ page: source }, what) => calls.push([source === p, what]));
			await p.addInitScript((tag) => window.report(`${tag} ${location.hash}`), "init");
			await p.goto("/modules.html#one");
			const navigated = new Promise((resolve) => p.on("load", resolve));
			p.window.location.replace("/modules.html?again#two"); // the app navigates by itself
			await navigated;
			await p.evaluate(() => window.report("from the app"));
			p.window.history.replaceState(null, "", "#written-by-the-app");
			return { calls, loads, url: p.url().split("/").pop() };
		});
		expect(result).toEqual({
			calls: [[true, "init #one"], [true, "init #two"], [true, "from the app"]],
			loads: ["modules.html#one", "modules.html?again#two"],
			url: "modules.html?again#written-by-the-app"
		});
	});

	test("evaluate runs in the document the frame shows now, also an async function after a reload", async ({ page }) => {
		await page.goto("/modules.html");
		const result = await page.evaluate(async () => {
			const { createPage } = await import("sandbox-playwright-gherkin/dom");
			const frame = document.body.appendChild(document.createElement("iframe"));
			const p = createPage({ frame, timeout: 5000 });
			const look = async () => {
				await new Promise((resolve) => setTimeout(resolve, 0));
				return location.search;
			};
			await p.goto("/modules.html?first");
			const first = await p.evaluate(look);
			await p.goto("/modules.html?second");
			const second = await Promise.race([p.evaluate(look), new Promise((resolve) => setTimeout(() => resolve("never"), 2000))]);
			return { first, second };
		});
		expect(result).toEqual({ first: "?first", second: "?second" });
	});

	test("a click waits while something covers the element, and says what covers it", async ({ page }) => {
		const result = await withPage(page, `
			<button onclick="this.textContent = 'pressed'">Go</button>
			<div id="veil" style="position:fixed;inset:0;background:#0003"></div>`, async (page) => {
			const covered = await page.getByRole("button").click({ timeout: 300 }).then(() => "clicked", (e) => e.message);
			setTimeout(() => page.document.getElementById("veil").remove(), 200);
			await page.getByRole("button").click({ timeout: 2000 });
			return { covered, after: await page.getByRole("button").textContent() };
		});
		expect(result.covered).toMatch(/<div id="veil".*intercepts pointer events/);
		expect(result.after).toBe("pressed");
	});

	test("goBack and goForward move through the frame's history", async ({ page }) => {
		await page.goto("/modules.html");
		const result = await page.evaluate(async () => {
			const { createPage } = await import("sandbox-playwright-gherkin/dom");
			const frame = document.body.appendChild(document.createElement("iframe"));
			const p = createPage({ frame, timeout: 2000 });
			await p.goto("/modules.html#one");
			// the app moves on, twice (a fresh frame's first move may replace its entry)
			for (const hash of ["#two", "#three"]) {
				p.window.location.hash = hash;
				await new Promise((r) => setTimeout(r, 50));
			}
			await p.goBack();
			const back = p.url().split("#")[1];
			await p.goForward();
			p.window.mark = "before";
			await p.reload();
			return [back, p.url().split("#")[1], p.window.mark ?? "reloaded"];
		});
		expect(result).toEqual(["two", "three", "reloaded"]);
	});

	test("locators chain, filter and combine like Playwright's", async ({ page }) => {
		const result = await withPage(page, `
			<ul><li>Apple <button>Buy</button></li><li>Pear <button>Buy</button></li><li hidden>Plum <button>Buy</button></li></ul>
			<p>Total: <b>2</b></p><span title="Info">i</span>`, async (page) => {
			const items = page.getByRole("listitem");
			return {
				items: await items.count(),
				pear: await items.filter({ hasText: "Pear" }).getByRole("button").count(),
				notApple: await items.filter({ hasNotText: "Apple" }).count(),
				hasButton: await page.locator("li").filter({ has: page.getByRole("button") }).count(),
				visibleLi: await page.locator("li").filter({ visible: true }).count(),
				second: await items.nth(1).textContent(),
				last: await items.last().textContent(),
				orCount: await page.getByText("Total").or(page.getByTitle("Info")).count(),
				exact: await page.getByText("Total", { exact: true }).count(),
				regex: await page.getByText(/^total:/i).count(),
				described: String(items.filter({ hasText: "Pear" }).getByRole("button", { name: "Buy" }))
			};
		});
		expect(result).toEqual({
			items: 2, pear: 1, notApple: 1, hasButton: 2, visibleLi: 2, second: "Pear Buy", last: "Pear Buy",
			orCount: 2, exact: 0, regex: 1,
			described: "getByRole('listitem').filter({ hasText: 'Pear' }).getByRole('button', { name: 'Buy' })"
		});
	});

	test("Enter in a form submits it, and a click counts as user input", async ({ page }) => {
		const result = await withPage(page, `
			<form><input aria-label="Name"><button>Send</button></form><output></output>
			<script>
				const log = [];
				document.querySelector("form").onsubmit = (e) => { e.preventDefault(); document.querySelector("output").textContent = "sent " + document.querySelector("input").value; };
				for (const type of ["pointerdown", "mousedown", "focus", "mouseup", "click", "keydown", "input", "keyup"]) {
					document.querySelector("input").addEventListener(type, () => log.push(type));
				}
				window.log = log;
			</script>`, async (page, expect) => {
			await page.getByLabel("Name").click();
			await page.getByLabel("Name").fill("ab");
			await page.getByLabel("Name").press("Enter");
			await expect(page.locator("output")).toHaveText("sent ab");
			return page.evaluate(() => [...new Set(window.log)]);
		});
		// click: pointer and mouse events; fill: input events only, as in Playwright; press: key events
		expect(result).toEqual(["pointerdown", "mousedown", "focus", "mouseup", "click", "input", "keydown", "keyup"]);
	});

	test("evaluate runs in the app's window", async ({ page }) => {
		const result = await withPage(page, "<title>Listo</title><p id=x>hi</p>", async (page) => ({
			title: await page.evaluate(() => document.title),
			text: await page.locator("#x").evaluate((el, suffix) => el.textContent + suffix + (document.activeElement === document.body), "!")
		}));
		expect(result).toEqual({ title: "Listo", text: "hi!true" });
	});

	test("expect waits, and .not fails with the received value", async ({ page }) => {
		const result = await withPage(page, `<p>Loading</p><script>setTimeout(() => document.querySelector("p").textContent = "Ready", 200)</script>`, async (page, expect) => {
			await expect(page.locator("p")).toHaveText("Ready");
			const error = await expect(page.locator("p")).not.toHaveText("Ready").catch((e) => e.message);
			const count = await expect(page.locator("p")).toHaveCount(2, { timeout: 100 }).catch((e) => e.message);
			const value = (() => { try { expect(1 + 1).toBe(3); } catch (e) { return e.message; } })();
			return { error, count, value };
		});
		expect(result.error).toBe("expect(locator).not.toHaveText(expected) failed\n\nLocator:  locator('p')\nExpected: not \"Ready\"\nReceived: \"Ready\"\nTimeout:  500ms");
		expect(result.count).toContain("Expected: 2\nReceived: 1\nTimeout:  100ms");
		expect(result.value).toBe("expect(received).toBe(expected)\n\nExpected: 3\nReceived: 2");
	});

	test("onAction sees every action, delay slows them down, abort stops a wait", async ({ page }) => {
		await page.goto("/modules.html");
		const result = await page.evaluate(async () => {
			const { createPage } = await import("sandbox-playwright-gherkin/dom");
			const frame = document.body.appendChild(document.createElement("iframe"));
			const controller = new AbortController();
			const seen = [];
			const p = createPage({
				frame, html: "<input type=checkbox aria-label=Done><button>Go</button>", delay: 100, signal: controller.signal,
				onAction: ({ element, kind, label, locator }) => seen.push({ tag: element.tagName, kind, label, locator })
			});
			await p.goto("/");
			const started = performance.now();
			await p.getByLabel("Done").check();
			await p.getByRole("button").press("Space");
			const slowed = performance.now() - started;
			const checked = await p.getByLabel("Done").isChecked();
			setTimeout(() => controller.abort(new Error("Stopped")), 50);
			const stopped = await p.getByText("Never").click({ timeout: 5000 }).catch((e) => e.message);
			return { seen, slowed, stopped, checked };
		});
		expect(result.seen).toEqual([
			{ tag: "INPUT", kind: "check", label: "check", locator: "getByLabel('Done')" },
			{ tag: "BUTTON", kind: "press", label: "press Space", locator: "getByRole('button')" }
		]);
		expect(result.slowed).toBeGreaterThanOrEqual(200);
		expect(result.stopped).toBe("Stopped");
		expect(result.checked).toBe(true);
	});
});
