// Playwright's expect: on a locator it waits until the assertion holds (or the timeout ends) and
// fails with Playwright's message; on any other value it checks once.

import { Locator } from "./Locator.js";
import { getAriaChecked, getAriaDisabled, isElementVisible, preview } from "./selectors.js";
import { poll } from "./wait.js";

/**
 * @param {Locator | any} actual
 * @param {string} [message]  shown above the failure
 */
export function expect(actual, message) {
	const make = actual instanceof Locator ? locatorAssertions : valueAssertions;
	const assertions = make(actual, message, false);
	assertions.not = make(actual, message, true);
	return assertions;
}

/**
 * Calls `fn` until its value passes the matcher: `await expect.poll(() => count()).toBe(3)`.
 * @param {() => any} fn
 * @param {{ message?: string, timeout?: number }} [options]
 */
expect.poll = (fn, { message, timeout = 5000 } = {}) => {
	const make = (negated) => Object.fromEntries(Object.entries(VALUE_MATCHERS).map(([name, test]) => [name, async (...args) => {
		let received;
		const result = await poll(async () => {
			received = await fn();
			return { done: test(received, ...args) !== negated };
		}, { timeout });
		if (!result.ok) {
			throw valueError({ message, header: `expect.poll(received)${negated ? ".not" : ""}.${name}`, args, received, negated, timeout });
		}
	}]));
	return Object.assign(make(false), { not: make(true) });
};

const NOT_FOUND = "<element(s) not found>";
const normalize = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const show = (value) => value instanceof RegExp ? String(value) : JSON.stringify(value);
const textOf = (el) => normalize(el.textContent);
const valueOf = (el) => el.value ?? "";

function textMatches(actual, expected, contains) {
	if (expected instanceof RegExp) {
		return expected.test(actual);
	}
	return contains ? actual.includes(normalize(expected)) : actual === normalize(expected);
}

/** Each matcher: does it need exactly one element, what it expects, and what it found. */
const LOCATOR_MATCHERS = {
	toBeVisible: () => state("visible", "hidden", isElementVisible, { emptyIs: false }),
	toBeHidden: () => state("hidden", "visible", (el) => !isElementVisible(el), { emptyIs: true }),
	toBeAttached: () => state("attached", "detached", () => true, { emptyIs: false }),
	toBeChecked: ({ checked = true } = {}) => state(checked ? "checked" : "unchecked", checked ? "unchecked" : "checked", (el) => getAriaChecked(el) === checked),
	toBeEnabled: () => state("enabled", "disabled", (el) => !getAriaDisabled(el)),
	toBeDisabled: () => state("disabled", "enabled", getAriaDisabled),
	toBeEditable: () => state("editable", "readonly", (el) => !el.readOnly && !getAriaDisabled(el)),
	toBeFocused: () => state("focused", "not focused", (el) => el.ownerDocument.activeElement === el),
	toBeEmpty: () => state("empty", "not empty", (el) => (el.matches("input, textarea") ? !el.value : !normalize(el.textContent))),

	toHaveText: (expected) => text(expected, false),
	toContainText: (expected) => text(expected, true),
	toHaveValue: (expected) => single(show(expected), (el) => show(valueOf(el)), (el) => textMatches(valueOf(el), expected, false)),
	toHaveAttribute: (name, expected) => expected === undefined
		? single(`attribute "${name}"`, (el) => el.hasAttribute(name) ? `attribute "${name}"` : `no attribute "${name}"`, (el) => el.hasAttribute(name))
		: single(show(expected), (el) => show(el.getAttribute(name)), (el) => el.hasAttribute(name) && textMatches(el.getAttribute(name), expected, false)),
	toHaveCount: (count) => ({
		strict: false,
		expected: String(count),
		check: (elements) => ({ pass: elements.length === count, received: String(elements.length) })
	})
};

function state(name, opposite, test, { emptyIs } = {}) {
	return {
		strict: true,
		expected: name,
		check: ([element]) => element
			? { pass: Boolean(test(element)), received: test(element) ? name : opposite }
			: { pass: emptyIs ?? false, received: emptyIs === undefined ? NOT_FOUND : emptyIs ? name : opposite }
	};
}

function single(expected, received, test) {
	return {
		strict: true,
		expected,
		check: ([element]) => element ? { pass: test(element), received: received(element) } : { pass: false, received: NOT_FOUND }
	};
}

/** A string or RegExp for one element; an array for a list of elements, in order. */
function text(expected, contains) {
	if (Array.isArray(expected)) {
		return {
			strict: false,
			expected: show(expected),
			check: (elements) => ({
				pass: elements.length === expected.length && elements.every((el, i) => textMatches(textOf(el), expected[i], contains)),
				received: show(elements.map(textOf))
			})
		};
	}
	return single(show(expected), (el) => show(textOf(el)), (el) => textMatches(textOf(el), expected, contains));
}

function locatorAssertions(locator, message, negated) {
	const assertions = {};
	for (const [name, matcher] of Object.entries(LOCATOR_MATCHERS)) {
		assertions[name] = (...args) => {
			const last = args.at(-1);
			const options = last && typeof last === "object" && !Array.isArray(last) && !(last instanceof RegExp) ? last : {};
			return assertLocator({ locator, message, negated, name, args, matcher: matcher(...args), timeout: options.timeout });
		};
	}
	return assertions;
}

async function assertLocator({ locator, message, negated, name, args, matcher, timeout = locator.page().expectTimeout }) {
	const page = locator.page();
	const header = `expect(locator)${negated ? ".not" : ""}.${name}(${args.length ? "expected" : ""}) failed`;
	const fail = (lines) => new Error([message, header, "", `Locator:  ${locator}`, ...lines].filter((l) => l !== undefined).join("\n"));
	let last;
	const result = await poll(() => {
		const elements = locator.resolve();
		if (matcher.strict && elements.length > 1) {
			const shown = elements.slice(0, 10).map((el, i) => `    ${i + 1}) ${preview(el)}`).join("\n");
			throw fail([`Error: strict mode violation: ${locator} resolved to ${elements.length} elements:\n${shown}`]);
		}
		last = matcher.check(elements);
		return { done: last.pass !== negated, value: elements };
	}, { timeout, signal: page.signal });
	if (!result.ok) {
		throw fail([
			`Expected: ${negated ? "not " : ""}${matcher.expected}`,
			`Received: ${last.received}`,
			`Timeout:  ${timeout}ms`
		]);
	}
	const element = negated ? null : result.value.find(isElementVisible);
	if (element) {
		await page.show({ element, kind: "expect", label: name, locator, passed: true });
	}
}

// Plain values: checked once

function equal(a, b) {
	if (Object.is(a, b)) {
		return true;
	}
	if (!a || !b || typeof a !== "object" || typeof b !== "object" || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
		return false;
	}
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((k) => equal(a[k], b[k]));
}

const VALUE_MATCHERS = {
	toBe: (actual, expected) => Object.is(actual, expected),
	toEqual: (actual, expected) => equal(actual, expected),
	toBeTruthy: (actual) => Boolean(actual),
	toBeFalsy: (actual) => !actual,
	toBeDefined: (actual) => actual !== undefined,
	toBeUndefined: (actual) => actual === undefined,
	toBeNull: (actual) => actual === null,
	toContain: (actual, expected) => actual?.includes?.(expected) ?? false,
	toMatch: (actual, expected) => (typeof expected === "string" ? String(actual).includes(expected) : expected.test(String(actual))),
	toHaveLength: (actual, expected) => actual?.length === expected,
	toBeGreaterThan: (actual, expected) => actual > expected,
	toBeGreaterThanOrEqual: (actual, expected) => actual >= expected,
	toBeLessThan: (actual, expected) => actual < expected,
	toBeLessThanOrEqual: (actual, expected) => actual <= expected
};

function valueAssertions(actual, message, negated) {
	const assertions = {};
	for (const [name, test] of Object.entries(VALUE_MATCHERS)) {
		assertions[name] = (...args) => {
			if (test(actual, ...args) === negated) {
				throw valueError({ message, header: `expect(received)${negated ? ".not" : ""}.${name}`, args, received: actual, negated });
			}
		};
	}
	return assertions;
}

function valueError({ message, header, args, received, negated, timeout }) {
	const lines = [message, `${header}(${args.length ? "expected" : ""})`, ""];
	if (args.length) {
		lines.push(`Expected: ${negated ? "not " : ""}${show(args[0])}`);
	}
	lines.push(`Received: ${show(received)}`);
	if (timeout) {
		lines.push(`Timeout:  ${timeout}ms`);
	}
	return new Error(lines.filter((l) => l !== undefined).join("\n"));
}
