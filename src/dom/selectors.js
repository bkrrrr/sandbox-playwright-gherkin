// Playwright's selector engine, as ivya ships it for browsers: locators are Playwright selector
// strings ("internal:role=button[name=\"Save\"i] >> nth=0") that ivya resolves in a document.

import { asLocator, Ivya } from "ivya";
import { getAriaChecked, getAriaDisabled, isElementVisible } from "ivya/utils";

export { getAriaChecked, getAriaDisabled, isElementVisible };
export {
	getByAltTextSelector,
	getByLabelSelector,
	getByPlaceholderSelector,
	getByRoleSelector,
	getByTestIdSelector,
	getByTextSelector,
	getByTitleSelector
} from "ivya";

let ivya;

/** The engine; ivya keeps one per page, with the test id attribute as an option. */
export function engine(testIdAttribute = "data-testid") {
	ivya ??= Ivya.create({ browser: browserName(), testIdAttribute });
	Ivya.options.testIdAttribute = testIdAttribute;
	return ivya;
}

function browserName() {
	const agent = globalThis.navigator?.userAgent ?? "";
	return /firefox/i.test(agent) ? "firefox" : /safari/i.test(agent) && !/chrom/i.test(agent) ? "webkit" : "chromium";
}

/** "getByRole('button', { name: 'Save' })", as Playwright writes locators in messages. */
export function describe(selector) {
	if (!selector) {
		return "page";
	}
	try {
		return asLocator("javascript", selector);
	} catch {
		return `locator('${selector}')`;
	}
}

/** Like Playwright's escapeForTextSelector: "text"i (part of, any case), "text"s (exact), or /regex/. */
export function textValue(text, exact = false) {
	if (typeof text !== "string") {
		return escapeRegex(text);
	}
	return `${JSON.stringify(text)}${exact ? "s" : "i"}`;
}

function escapeRegex(regex) {
	if (regex.unicode || regex.unicodeSets) {
		return String(regex);
	}
	return String(regex).replace(/(^|[^\\])(\\\\)*(["'`])/g, "$1$2\\$3").replace(/>>/g, "\\>\\>");
}

/** For strict mode errors: `<button>Delete</button> aka getByRole('button', { name: 'Delete' }).nth(1)`. */
export function preview(element) {
	const ivya = engine();
	let aka = "";
	try {
		aka = ` aka ${describe(ivya.generateSelectorSimple(element))}`;
	} catch {
		// generating a selector is a nicety
	}
	return `${ivya.previewNode(element)}${aka}`;
}
