// Playwright's Locator, over a document in this browser: lazy, chainable, strict, auto-waiting.
// A locator is a Playwright selector string; ivya finds the elements each time it is used.

import { clickAt, fill, hitPoint, keySyntax, literal, user } from "./input.js";
import {
	describe, engine, getAriaChecked, getAriaDisabled, getByAltTextSelector, getByLabelSelector, getByPlaceholderSelector,
	getByRoleSelector, getByTestIdSelector, getByTextSelector, getByTitleSelector, isElementVisible, preview, textValue
} from "./selectors.js";
import { poll, throwIfAborted, TimeoutError } from "./wait.js";

/** What an action waits for, and how Playwright says it is missing. */
const CHECKS = {
	visible: (el) => !isElementVisible(el) && "element is not visible",
	enabled: (el) => getAriaDisabled(el) && "element is not enabled",
	editable: (el) => (el.readOnly || (!el.matches("input, textarea, select") && !el.isContentEditable)) && "element is not editable",
	// as Playwright's: the mouse would land on the element, not on something over it (a placeholder, a dialog's veil)
	receives: (el) => {
		const { covered } = hitPoint(el);
		return covered && `${preview(covered).split(" aka ")[0]} intercepts pointer events`;
	}
};

export class Locator {
	/** @type {import("./Page.js").Page} */
	#page;
	#selector;

	constructor(page, selector) {
		this.#page = page;
		this.#selector = selector;
	}

	/** The Playwright selector, e.g. `internal:role=button[name="Save"i]`. */
	get selector() {
		return this.#selector;
	}

	/** The page this locator belongs to, as in Playwright. */
	page() {
		return this.#page;
	}

	// Finding

	/**
	 * @param {string} role  ARIA role: button, checkbox, heading, link, listitem, textbox ...
	 * @param {{ name?: string | RegExp, exact?: boolean, checked?: boolean, disabled?: boolean, expanded?: boolean,
	 *   includeHidden?: boolean, level?: number, pressed?: boolean, selected?: boolean }} [options]
	 */
	getByRole(role, options = {}) {
		return this.#chain(getByRoleSelector(role, options));
	}

	getByText(text, options = {}) {
		return this.#chain(getByTextSelector(text, options));
	}

	getByLabel(text, options = {}) {
		return this.#chain(getByLabelSelector(text, options));
	}

	getByPlaceholder(text, options = {}) {
		return this.#chain(getByPlaceholderSelector(text, options));
	}

	getByTestId(testId) {
		return this.#chain(getByTestIdSelector(this.#page.testIdAttribute, testId));
	}

	getByTitle(text, options = {}) {
		return this.#chain(getByTitleSelector(text, options));
	}

	getByAltText(text, options = {}) {
		return this.#chain(getByAltTextSelector(text, options));
	}

	/**
	 * A CSS or Playwright selector, or a locator, inside this one.
	 * @param {string | Locator} selectorOrLocator
	 * @param {Parameters<Locator["filter"]>[0]} [options]
	 */
	locator(selectorOrLocator, options) {
		const part = selectorOrLocator instanceof Locator ? `internal:chain=${JSON.stringify(selectorOrLocator.selector)}` : selectorOrLocator;
		return this.#chain(part).filter(options);
	}

	/**
	 * @param {{ hasText?: string | RegExp, hasNotText?: string | RegExp, has?: Locator, hasNot?: Locator, visible?: boolean }} [options]
	 */
	filter({ hasText, hasNotText, has, hasNot, visible } = {}) {
		let selector = this.#selector;
		if (hasText !== undefined) {
			selector += ` >> internal:has-text=${textValue(hasText)}`;
		}
		if (hasNotText !== undefined) {
			selector += ` >> internal:has-not-text=${textValue(hasNotText)}`;
		}
		if (has) {
			selector += ` >> internal:has=${JSON.stringify(has.selector)}`;
		}
		if (hasNot) {
			selector += ` >> internal:has-not=${JSON.stringify(hasNot.selector)}`;
		}
		if (visible !== undefined) {
			selector += ` >> visible=${visible}`;
		}
		return new Locator(this.#page, selector);
	}

	first() {
		return this.nth(0);
	}

	last() {
		return this.nth(-1);
	}

	nth(index) {
		return this.#chain(`nth=${index}`);
	}

	/** Elements matching this locator or the other one. */
	or(locator) {
		return this.#chain(`internal:or=${JSON.stringify(locator.selector)}`);
	}

	/** Elements matching this locator and the other one. */
	and(locator) {
		return this.#chain(`internal:and=${JSON.stringify(locator.selector)}`);
	}

	#chain(part) {
		return new Locator(this.#page, this.#selector ? `${this.#selector} >> ${part}` : part);
	}

	/** The elements this locator matches right now. */
	resolve() {
		const document = this.#page.document;
		if (!document) {
			return [];
		}
		if (!this.#selector) {
			return [document.documentElement];
		}
		return engine(this.#page.testIdAttribute).queryLocatorSelectorAll(this.#selector, document);
	}

	toString() {
		return describe(this.#selector);
	}

	// Reading, without waiting

	async count() {
		return this.resolve().length;
	}

	/** A locator for each element matched now. */
	async all() {
		return this.resolve().map((_, i) => this.nth(i));
	}

	async allTextContents() {
		return this.resolve().map((el) => el.textContent ?? "");
	}

	async allInnerTexts() {
		return this.resolve().map((el) => el.innerText ?? el.textContent ?? "");
	}

	async isVisible() {
		const element = this.#single("isVisible");
		return Boolean(element && isElementVisible(element));
	}

	async isHidden() {
		return !(await this.isVisible());
	}

	/** Runs `fn(elements, arg)` with every matched element. */
	async evaluateAll(fn, arg) {
		return this.#page.inFrame(fn)(this.resolve(), arg);
	}

	// Reading one element, after waiting for it

	/** The one element this locator matches, once it is attached. A sandbox extra: Playwright has no such call. */
	async element({ timeout } = {}) {
		return this.#wait("element", [], timeout);
	}

	/**
	 * Runs `fn(element, arg)`. Like Playwright, the function runs in the page: it is recreated from
	 * its source in the app's window (so `document` is the app's document) and sees no closures.
	 */
	async evaluate(fn, arg, { timeout } = {}) {
		return this.#page.inFrame(fn)(await this.#wait("evaluate", [], timeout), arg);
	}

	async textContent(options) {
		return (await this.#wait("textContent", [], options?.timeout)).textContent;
	}

	async innerText(options) {
		const element = await this.#wait("innerText", [], options?.timeout);
		return element.innerText ?? element.textContent;
	}

	async inputValue(options) {
		const element = await this.#wait("inputValue", [], options?.timeout);
		if (!element.matches("input, textarea, select")) {
			throw new Error(`locator.inputValue: Error: Node is not an <input>, <textarea> or <select> element`);
		}
		return element.value;
	}

	async getAttribute(name, options) {
		return (await this.#wait("getAttribute", [], options?.timeout)).getAttribute(name);
	}

	async isChecked(options) {
		return getAriaChecked(await this.#wait("isChecked", [], options?.timeout)) === true;
	}

	async isEnabled(options) {
		return !getAriaDisabled(await this.#wait("isEnabled", [], options?.timeout));
	}

	async isDisabled(options) {
		return !(await this.isEnabled(options));
	}

	async isEditable(options) {
		return !CHECKS.editable(await this.#wait("isEditable", [], options?.timeout));
	}

	/**
	 * Waits until the locator's element is attached, detached, visible or hidden.
	 * @param {{ state?: "attached" | "detached" | "visible" | "hidden", timeout?: number }} [options]
	 */
	async waitFor({ state = "visible", timeout = this.#page.timeout } = {}) {
		const result = await poll(() => {
			const elements = this.resolve();
			if (elements.length > 1 && state !== "detached" && state !== "hidden") {
				throw strictError("waitFor", this, elements);
			}
			const visible = elements.some(isElementVisible);
			const reached = { attached: elements.length > 0, detached: !elements.length, visible, hidden: !visible }[state];
			return { done: reached };
		}, { timeout, signal: this.#page.signal });
		if (!result.ok) {
			throw new TimeoutError(`locator.waitFor: Timeout ${timeout}ms exceeded.\nCall log:\n  - waiting for ${this} to be ${state}`);
		}
	}

	// Acting: waits until the element is there, visible and enabled, then shows it to onAction

	async click(options = {}) {
		await this.#act("click", "click", ["visible", "enabled", "receives"], options, (el) => clickAt(el));
	}

	async dblclick(options = {}) {
		await this.#act("dblclick", "dblclick", ["visible", "enabled", "receives"], options, (el) => clickAt(el, { count: 2 }));
	}

	async hover(options = {}) {
		await this.#act("hover", "hover", ["visible"], options, (el) => user(el).hover(el));
	}

	async focus(options = {}) {
		await this.#act("focus", "focus", [], options, (el) => el.focus());
	}

	async blur(options = {}) {
		await this.#act("blur", "blur", [], options, (el) => el.blur());
	}

	/** Replaces the value, key by key when the page has a delay. */
	async fill(value, options = {}) {
		await this.#act("fill", "fill", ["visible", "enabled", "editable"], options, (el) => fill(el, value, this.#page.typingDelay()));
	}

	async clear(options = {}) {
		await this.fill("", options);
	}

	/** Types text key by key, without clearing first. */
	async pressSequentially(text, options = {}) {
		await this.#act("pressSequentially", "type", ["visible", "enabled"], options, async (el) => {
			el.focus();
			await user(el, options.delay ?? this.#page.typingDelay()).keyboard(literal(text));
		});
	}

	/** A key as Playwright names it: "Enter", "Escape", "Tab", "ArrowDown", "Control+A". */
	async press(key, options = {}) {
		await this.#act("press", `press ${key}`, ["visible"], options, async (el) => {
			el.focus();
			await user(el).keyboard(keySyntax(key));
		});
	}

	async check(options = {}) {
		await this.setChecked(true, options);
	}

	async uncheck(options = {}) {
		await this.setChecked(false, options);
	}

	async setChecked(checked, options = {}) {
		const method = checked ? "check" : "uncheck";
		await this.#act(method, method, ["visible", "enabled"], options, async (el) => {
			if (getAriaChecked(el) === checked) {
				return;
			}
			await user(el).click(el);
			if (getAriaChecked(el) !== checked && el.isConnected) {
				throw new Error(`locator.${method}: Clicking the checkbox did not change its state`);
			}
		});
	}

	/**
	 * Selects options of a <select> by value or label.
	 * @param {string | string[] | { value?: string, label?: string } | { value?: string, label?: string }[]} values
	 */
	async selectOption(values, options = {}) {
		await this.#act("selectOption", "select", ["visible", "enabled"], options, async (el) => {
			const wanted = [values].flat().map((v) => {
				if (typeof v !== "object") {
					return v;
				}
				const option = [...el.options].find((o) => (v.value === undefined || o.value === v.value) && (v.label === undefined || o.label === v.label));
				return option ?? v.value ?? v.label;
			});
			await user(el).selectOptions(el, wanted);
		});
	}

	async scrollIntoViewIfNeeded(options = {}) {
		const element = await this.#wait("scrollIntoViewIfNeeded", ["visible"], options.timeout);
		element.scrollIntoView({ block: "nearest", inline: "nearest" });
	}

	async #act(method, label, needs, { timeout, force }, perform) {
		const element = await this.#wait(method, force ? [] : needs, timeout);
		await this.#page.show({ element, kind: method, label, locator: this });
		await perform(element);
		throwIfAborted(this.#page.signal);
	}

	/** Waits for the one element, until it passes the checks. Strict: several elements fail at once. */
	async #wait(method, needs, timeout = this.#page.timeout) {
		const log = [`waiting for ${this}`];
		const result = await poll(() => {
			const element = this.#single(method);
			if (!element) {
				return {};
			}
			const problem = needs.map((n) => CHECKS[n](element)).find(Boolean);
			if (problem) {
				const line = `  ${preview(element).split(" aka ")[0]} - ${problem}`;
				if (log.at(-1) !== line) {
					log.push(line);
				}
				return {};
			}
			return { done: true, value: element };
		}, { timeout, signal: this.#page.signal });
		if (!result.ok) {
			throw new TimeoutError(`locator.${method}: Timeout ${timeout}ms exceeded.\nCall log:\n${log.map((l) => "  - " + l.trim()).join("\n")}`);
		}
		return result.value;
	}

	#single(method) {
		const elements = this.resolve();
		if (elements.length > 1) {
			throw strictError(method, this, elements);
		}
		return elements[0];
	}
}

export function strictError(method, locator, elements) {
	const shown = elements.slice(0, 10).map((el, i) => `    ${i + 1}) ${preview(el)}`);
	const more = elements.length > 10 ? [`    ...and ${elements.length - 10} more`] : [];
	return new Error(`locator.${method}: Error: strict mode violation: ${locator} resolved to ${elements.length} elements:\n${[...shown, ...more].join("\n")}`);
}
