// The driver's calls one by one, as Playwright has them.

import { expect, test, withPage } from "./test.js";

test("locators by every attribute, inside each other and combined", async ({ page }) => {
	const result = await withPage(page, `
		<section data-testid="shop" title="Shop"><input placeholder="Search"><img alt="Logo"><i title="Info">i</i>
			<label>Name <input></label><button data-testid="buy">Buy</button><button>Sell</button></section>
		<ul><li>Apple <b>new</b></li><li>Pear</li></ul>`, async (page) => {
		const shop = page.getByTestId("shop"), items = page.locator("li");
		return {
			page: [page.getByPlaceholder("Search"), page.getByAltText("Logo"), page.getByTitle("Shop")].map(String),
			inside: await Promise.all([shop.getByPlaceholder("Search"), shop.getByAltText("Logo"), shop.getByTitle("Info"),
				shop.getByLabel("Name"), shop.getByTestId("buy"), shop.getByText("Sell"), shop.locator(page.getByRole("button"))]
				.map((locator) => locator.count())),
			hasNot: await items.filter({ hasNot: page.locator("b") }).allTextContents(),
			and: await page.getByRole("button").and(page.getByTestId("buy")).allInnerTexts(),
			all: await Promise.all((await items.all()).map((item) => item.innerText())),
			first: await items.first().innerText(),
			quoted: await page.getByText("Pear").filter({ hasText: /pe"?ar/i }).count(),
			unicode: await items.filter({ hasText: /^pear$/iu }).count(),
			root: String(page.locator("li").page().locator("")),
			odd: String(page.locator("internal:nonsense=[")),
			sameFrame: page.frame.contentWindow === page.window
		};
	});
	expect(result).toEqual({
		page: ["getByPlaceholder('Search')", "getByAltText('Logo')", "getByTitle('Shop')"],
		inside: [1, 1, 1, 1, 1, 1, 2], hasNot: ["Pear"], and: ["Buy"], all: ["Apple new", "Pear"], first: "Apple new",
		quoted: 1, unicode: 1, root: "page", odd: "locator('internal:nonsense=[')", sameFrame: true
	});
});

test("reading an element's state and value", async ({ page }) => {
	const result = await withPage(page, `
		<input aria-label="Name" value="Ada" data-kind="text"><input aria-label="Fixed" readonly disabled value="x">
		<p hidden>Hidden</p><p id="shown">Shown</p>`, async (page) => {
		const name = page.getByLabel("Name"), fixed = page.getByLabel("Fixed");
		return {
			visible: [await page.locator("#shown").isVisible(), await page.getByText("Hidden").isHidden()],
			value: await name.inputValue(), kind: await name.getAttribute("data-kind"),
			enabled: [await name.isEnabled(), await fixed.isDisabled()],
			editable: [await name.isEditable(), await fixed.isEditable()],
			tag: (await name.element()).tagName,
			tags: await page.locator("p").evaluateAll((all, more) => all.length + more, 1),
			noValue: await page.locator("#shown").inputValue().catch((error) => error.message),
			readonly: await page.getByLabel("Fixed").fill("y", { timeout: 50 }).catch((error) => error.message),
			title: await page.title(), content: (await page.content()).includes("Shown")
		};
	});
	expect(result).toMatchObject({
		visible: [true, true], value: "Ada", kind: "text", enabled: [true, true], editable: [true, false], tag: "INPUT",
		tags: 3, title: "", content: true
	});
	expect(result.noValue).toContain("Node is not an <input>");
	expect(result.readonly).toContain("element is not enabled");
});

test("waitFor: attached, detached, visible, hidden, too many, too late", async ({ page }) => {
	const result = await withPage(page, "<p>One</p><p>Two</p><b>Here</b>", async (page) => {
		const said = (promise) => promise.then(() => "ok", (error) => error.message);
		return [
			await said(page.locator("b").waitFor()),
			await said(page.locator("b").waitFor({ state: "attached" })),
			await said(page.locator("i").waitFor({ state: "detached" })),
			await said(page.locator("i").waitFor({ state: "hidden" })),
			await said(page.locator("p").waitFor()),
			await said(page.locator("i").waitFor({ timeout: 30 }))
		];
	});
	expect(result.slice(0, 4)).toEqual(["ok", "ok", "ok", "ok"]);
	expect(result[4]).toContain("strict mode violation: locator('p') resolved to 2 elements");
	expect(result[5]).toContain("waiting for locator('i') to be visible");
});

test("a strict mode error shows ten elements", async ({ page }) => {
	const message = await withPage(page, "<p>x</p>".repeat(12), (page) => page.locator("p").click().catch((error) => error.message));
	expect(message).toContain("...and 2 more");
});

test("mouse and keyboard, by locator and on the page", async ({ page }) => {
	const result = await withPage(page, `
		<button ondblclick="log.push('double')" onmouseover="log.push('over')" onfocus="log.push('focus')" onblur="log.push('blur')">Go</button>
		<input aria-label="Name" value="old" onkeydown="log.push(event.key)"><p style="margin-top:200vh">Far</p>
		<script>window.log = []; window.said = () => log.splice(0);</script>`, async (page) => {
		const go = page.getByRole("button"), name = page.getByLabel("Name"), said = () => page.window.said();
		const log = {};
		await go.focus();
		await go.blur();
		log.focus = said();
		await go.hover();
		log.hover = said().includes("over");
		await go.dblclick();
		log.double = said().includes("double");
		await name.clear();
		await name.pressSequentially("a{b");
		log.typed = await name.inputValue();
		said();
		await name.press("Shift+ArrowDown");
		await name.press("+");
		await name.press("ControlOrMeta+a");
		log.keys = said().map((key) => key.replace("Meta", "Control"));
		await page.keyboard.press("End");
		await page.keyboard.type("c", { delay: 1 });
		await page.keyboard.type("d");
		await page.keyboard.insertText("e");
		await page.keyboard.down("Shift");
		await page.keyboard.up("Shift");
		log.page = said();
		await page.getByText("Far").scrollIntoViewIfNeeded();
		log.scrolled = page.window.scrollY > 0;
		return log;
	});
	expect(result).toMatchObject({ focus: ["focus", "blur"], hover: true, double: true, typed: "a{b", scrolled: true });
	expect(result.keys).toEqual(["Shift", "ArrowDown", "+", "Control", "a"]);
	expect(result.page).toEqual(["End", "c", "d", "e", "Shift"]);
});

test("fill: a text area, a select, a date, a number, editable text, character by character", async ({ page }) => {
	const html = `<textarea aria-label="Note"></textarea><select aria-label="Size"><option>S</option><option>M</option></select>
		<input type="date" aria-label="Day"><input type="number" aria-label="Count"><div contenteditable>old</div><input aria-label="Slow">`;
	const read = async (page) => {
		await page.getByLabel("Note").fill("a note");
		await page.getByLabel("Size").fill("M");
		await page.getByLabel("Day").fill("2026-01-02");
		await page.getByLabel("Count").fill("3");
		await page.locator("div").fill("new");
		const written = await page.locator("div").innerText();
		await page.locator("div").fill("");
		let inputs = 0;
		page.document.querySelector("[aria-label=Slow]").addEventListener("input", () => inputs++);
		await page.getByLabel("Slow").fill("abc");
		return [...await Promise.all(["Note", "Size", "Day", "Count", "Slow"].map((name) => page.getByLabel(name).inputValue())),
			written, await page.locator("div").textContent(), inputs];
	};
	expect(await withPage(page, html, read)).toEqual(["a note", "M", "2026-01-02", "3", "abc", "new", "", 1]);
	expect(await withPage(page, html, read, { delay: 20 })).toEqual(["a note", "M", "2026-01-02", "3", "abc", "new", "", 3]);
});

test("check, uncheck and select options", async ({ page }) => {
	const result = await withPage(page, `<input type="checkbox" aria-label="Done"><input type="checkbox" aria-label="Stuck" onclick="return false">
		<select aria-label="Size"><option value="s">Small</option><option value="m">Medium</option></select>
		<select multiple aria-label="Tags"><option>a</option><option>b</option><option>c</option></select>`, async (page) => {
		const done = page.getByLabel("Done"), size = page.getByLabel("Size"), seen = [];
		await done.check();
		await done.check();
		seen.push(await done.isChecked());
		await done.uncheck();
		seen.push(await done.isChecked());
		seen.push(await page.getByLabel("Stuck").check().catch((error) => error.message));
		for (const option of ["m", { label: "Small" }, { value: "m" }]) {
			await size.selectOption(option);
			seen.push(await size.inputValue());
		}
		await page.getByLabel("Tags").selectOption(["a", "c"]);
		seen.push(await page.getByLabel("Tags").evaluate((el) => [...el.selectedOptions].map((option) => option.value).join()));
		seen.push(await size.selectOption({ label: "Huge" }).catch(() => "no such option"));
		return seen;
	});
	expect(result).toEqual([true, false, "locator.check: Clicking the checkbox did not change its state", "m", "s", "m", "a,c", "no such option"]);
});

test("a click goes to what is on top, also in a shadow root", async ({ page }) => {
	const result = await withPage(page, `<div id="host"></div><script>
		const root = document.querySelector("#host").attachShadow({ mode: "open" });
		root.innerHTML = "<button>Inside</button>";
		root.querySelector("button").onclick = (event) => { event.target.textContent = "Pressed"; };</script>`, async (page) => {
		await page.getByRole("button", { name: "Inside" }).click();
		return page.getByRole("button").textContent();
	});
	expect(result).toBe("Pressed");
});

test("expect on a locator: each assertion, its opposite and what it says", async ({ page }) => {
	const result = await withPage(page, `<title>T</title><input aria-label="Name" value="Ada"><input aria-label="Off" disabled value="">
		<input type="checkbox" aria-label="Done" checked><p>One</p><p>Two</p><b hidden></b>`, async (page, expect) => {
		const name = page.getByLabel("Name"), off = page.getByLabel("Off"), done = page.getByLabel("Done"), all = page.locator("p");
		await name.focus();
		await expect(name).toBeVisible();
		await expect(page.locator("b")).toBeHidden();
		await expect(page.locator("i")).toBeHidden();
		await expect(page.locator("b")).toBeAttached();
		await expect(page.locator("i")).not.toBeAttached();
		await expect(done).toBeChecked();
		await expect(done).not.toBeChecked({ checked: false });
		await expect(name).toBeEnabled();
		await expect(off).toBeDisabled();
		await expect(name).toBeEditable();
		await expect(name).toBeFocused();
		await expect(off).toBeEmpty();
		await expect(page.locator("b")).toBeEmpty();
		await expect(all).toHaveText(["One", /two/i]);
		await expect(all).toContainText(["On", "Tw"]);
		await expect(all.first()).toHaveText(/^One$/);
		await expect(name).toHaveValue("Ada");
		await expect(name).toHaveAttribute("value");
		await expect(name).toHaveAttribute("value", "Ada");
		const said = async (check) => (await check.catch((error) => error.message)).split("\n").filter((line) => /^(Expected|Received|Error|Mine)/.test(line));
		const quick = { timeout: 30 };
		return [
			await said(expect(page.locator("i"), "Mine").toBeEnabled(quick)),
			await said(expect(page.locator("i")).toBeVisible(quick)),
			await said(expect(page.locator("b")).toBeVisible(quick)),
			await said(expect(page.locator("i")).toHaveText("x", quick)),
			await said(expect(name).toHaveAttribute("title", undefined, quick)),
			await said(expect(name).not.toHaveAttribute("value", "Ada", quick)),
			await said(expect(all).toHaveText("One", quick))
		];
	}, { expectTimeout: 100 });
	expect(result).toEqual([
		["Mine", "Expected: enabled", "Received: <element(s) not found>"],
		["Expected: visible", "Received: hidden"],
		["Expected: visible", "Received: hidden"],
		["Expected: \"x\"", "Received: <element(s) not found>"],
		["Expected: attribute \"title\"", "Received: no attribute \"title\""],
		["Expected: not \"Ada\"", "Received: \"Ada\""],
		["Error: strict mode violation: locator('p') resolved to 2 elements:"]
	]);
});

test("expect on a value, at once and polled", async ({ page }) => {
	const result = await withPage(page, "", async (page, expect) => {
		expect({ a: [1, { b: 2 }] }).toEqual({ a: [1, { b: 2 }] });
		expect({ a: 1 }).not.toEqual({ a: 1, b: 2 });
		expect([1]).not.toEqual({ 0: 1 });
		expect(1).toBeTruthy();
		expect(0).toBeFalsy();
		expect(0).toBeDefined();
		expect(undefined).toBeUndefined();
		expect(null).toBeNull();
		expect([1, 2]).toContain(2);
		expect(null).not.toContain(2);
		expect("abc").toMatch("bc");
		expect("abc").toMatch(/^a/);
		expect("abc").toHaveLength(3);
		expect(2).toBeGreaterThan(1);
		expect(2).toBeGreaterThanOrEqual(2);
		expect(1).toBeLessThan(2);
		expect(2).toBeLessThanOrEqual(2);
		let calls = 0;
		await expect.poll(() => ++calls).toBe(3);
		await expect.poll(async () => ++calls).not.toBe(4);
		const said = (check) => { try { check(); } catch (error) { return error.message; } };
		return [
			await expect.poll(() => 1, { message: "Mine", timeout: 30 }).toBe(2).catch((error) => error.message),
			said(() => expect(1, "Mine").not.toBeTruthy())
		];
	});
	expect(result).toEqual([
		"Mine\nexpect.poll(received).toBe(expected)\n\nExpected: 2\nReceived: 1\nTimeout:  30ms",
		"Mine\nexpect(received).not.toBeTruthy()\n\nReceived: 1"
	]);
});

test("a page over a document of this window: no navigation, everything else", async ({ page }) => {
	await page.goto("/modules.html");
	const result = await page.evaluate(async () => {
		const { createPage } = await import("sandbox-playwright-gherkin/dom");
		const said = async (call) => { try { return await call(); } catch (error) { return error.message; } };
		const p = createPage({ document, timeout: 50 });
		return [
			await said(() => createPage({})),
			await said(() => p.goto("/")), await said(() => p.goBack()), await said(() => p.setViewportSize({ width: 1, height: 1 })),
			await said(() => p.evaluate(() => document.title)), p.url(), p.viewportSize().width === innerWidth
		];
	});
	expect(result).toEqual([
		"createPage needs a frame or a document",
		"page.goto: this page drives a document, not a frame: createPage({ frame })",
		"page.goBack: this page drives a document, not a frame",
		"page.setViewportSize: this page drives a document, not a frame",
		"sandbox-playwright-gherkin modules", "about:blank", true
	]);
});

test("the page: size, waiting, errors of the app, functions it can call, a site of another origin", async ({ page }) => {
	await page.goto("/modules.html");
	const result = await page.evaluate(async () => {
		const { createPage } = await import("sandbox-playwright-gherkin/dom");
		const said = async (call) => { try { return await call(); } catch (error) { return error.message; } };
		const frame = document.body.appendChild(document.createElement("iframe")), visited = [], errors = [];
		const p = createPage({ frame, timeout: 3000, onNavigate: (url) => visited.push(new URL(url).hash) });
		const stop = p.on("pageerror", (error) => errors.push(error.message));
		await p.exposeFunction("twice", (n) => n * 2);
		await p.addInitScript(() => { throw new Error("init"); });
		await p.goto("/modules.html#one");
		const twice = await p.evaluate(() => window.twice(4));
		await p.setViewportSize({ width: 300, height: 200 });
		const size = p.viewportSize();
		const later = p.waitForFunction((n) => window.ready === n && "ready", 1, { polling: 10 });
		await p.waitForTimeout(20);
		p.window.ready = 1;
		const ready = await later;
		const never = await said(() => p.waitForFunction(() => false, null, { timeout: 20, polling: 10 }));
		const thrown = new Promise((resolve) => p.on("pageerror", () => errors.length > 2 && resolve()));
		p.window.setTimeout("throw new Error('later')");
		p.window.eval("Promise.reject(new Error('rejected')); Promise.reject('text')");
		await thrown;
		while (errors.length < 4) await p.waitForTimeout(5);
		stop();
		await p.pause();
		const nowhere = await p.goForward({ timeout: 30 });
		const html = createPage({ frame, html: "<p>Hi</p>", timeout: 3000 });
		await html.goto();
		await html.reload();
		const reloaded = await html.locator("p").textContent();
		const slow = createPage({ frame, timeout: 0 });
		const late = await said(() => slow.goto("/modules.html?slow"));
		const foreign = await said(() => createPage({ frame, timeout: 3000 }).goto("data:text/html,x"));
		return { twice, size, ready, never, errors: errors.sort(), nowhere, visited: visited[0], reloaded, late, foreign };
	});
	expect(result).toMatchObject({
		twice: 8, size: { width: 300, height: 200 }, ready: "ready", never: "page.waitForFunction: Timeout 20ms exceeded.",
		errors: ["init", "later", "rejected", "text"], nowhere: null, visited: "#one", reloaded: "Hi"
	});
	expect(result.late).toContain("page.goto: Timeout 0ms exceeded.");
	expect(result.foreign).toContain("The app must have the same origin as this page.");
});

test("Stop ends a pause, a navigation and an action at once", async ({ page }) => {
	await page.goto("/modules.html");
	const result = await page.evaluate(async () => {
		const { createPage } = await import("sandbox-playwright-gherkin/dom");
		const said = (promise) => promise.then(() => "done", (error) => error.message);
		const frame = () => document.body.appendChild(document.createElement("iframe"));
		const stopped = (work) => {
			const controller = new AbortController(), p = createPage({ frame: frame(), html: "<b>x</b>", timeout: 3000, signal: controller.signal });
			const answer = said(work(p, controller));
			controller.abort(new Error("Stopped"));
			return answer;
		};
		return [
			await stopped((p) => p.waitForTimeout(1000)),
			await stopped((p) => p.goto("/")),
			await stopped((p, controller) => { controller.abort(); return p.waitForTimeout(1); }),
			await stopped((p, controller) => { controller.abort(new Error("Earlier")); return p.locator("b").click(); })
		];
	});
	expect(result).toEqual(["Stopped", "Stopped", "signal is aborted without reason", "Earlier"]);
});
