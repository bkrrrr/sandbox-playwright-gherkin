// Input as a user makes it: @testing-library/user-event sends the pointer, mouse, focus,
// keyboard and input events a browser would, so controlled inputs (React, UI5) see them.

import userEvent from "@testing-library/user-event";

/** A user-event session in the element's document; `delay` is the pause between keys. */
export function user(element, delay = 0) {
	return userEvent.setup({ document: element.ownerDocument, delay: delay || null });
}

/** user-event reads { and [ as key descriptors: double them to type them. */
export function literal(text) {
	return String(text).replace(/[{[]/g, (c) => c + c);
}

const CONTROL_OR_META = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "") ? "Meta" : "Control";

/**
 * A Playwright key ("Enter", "a", "Control+A", "Shift+ArrowDown") in user-event's keyboard
 * syntax ("{Enter}", "a", "{Control>}A{/Control}", "{Shift>}{ArrowDown}{/Shift}").
 */
export function keySyntax(key) {
	const parts = key === "+" ? ["+"] : key.split("+");
	const main = parts.pop();
	const held = parts.map((m) => (m === "ControlOrMeta" ? CONTROL_OR_META : m));
	const press = main === " " || main === "Space" ? "[Space]" : main.length === 1 ? literal(main) : `{${main}}`;
	return held.map((m) => `{${m}>}`).join("") + press + held.reverse().map((m) => `{/${m}}`).join("");
}

const NOT_TYPED = new Set(["date", "time", "datetime-local", "month", "week", "color", "range"]);

/**
 * Playwright's fill: focus, select all, insert the text, with `beforeinput` and `input` events
 * (no key events). The value goes through the native setter, so controlled inputs (React, UI5)
 * see the change. With a delay the text goes in a character at a time, so typing is visible.
 */
export async function fill(element, value, delay = 0) {
	const text = String(value);
	const window = element.ownerDocument.defaultView;
	element.focus();
	if (element.isContentEditable) {
		window.getSelection().selectAllChildren(element);
		element.ownerDocument.execCommand(text ? "insertText" : "delete", false, text);
		return;
	}
	const prototype = element.matches("textarea") ? window.HTMLTextAreaElement.prototype
		: element.matches("select") ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
	const setValue = Object.getOwnPropertyDescriptor(prototype, "value").set;
	const insert = (next, data) => {
		const inputType = data ? "insertText" : "deleteContentBackward";
		element.dispatchEvent(new window.InputEvent("beforeinput", { bubbles: true, cancelable: true, composed: true, inputType, data }));
		setValue.call(element, next);
		element.dispatchEvent(new window.InputEvent("input", { bubbles: true, composed: true, inputType, data }));
	};
	if (element.matches("input") && NOT_TYPED.has(element.type)) {
		setValue.call(element, text);
		element.dispatchEvent(new window.Event("input", { bubbles: true }));
		element.dispatchEvent(new window.Event("change", { bubbles: true }));
		return;
	}
	try {
		element.select();
	} catch {
		// inputs without a selection (number, email in some browsers)
	}
	if (!delay || !text) {
		insert(text, text || null);
		return;
	}
	for (let i = 1; i <= text.length; i++) {
		insert(text.slice(0, i), text[i - 1]);
		await new Promise((resolve) => setTimeout(resolve, delay));
	}
}
