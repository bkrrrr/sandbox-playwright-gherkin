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

/**
 * Where the mouse lands on `element`: its centre, scrolled into view, and what is on top there
 * (through shadow roots). `covered` is that element when it is neither `element` nor inside it.
 */
export function hitPoint(element) {
	element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
	const r = element.getBoundingClientRect();
	const coords = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
	let hit = element.ownerDocument.elementFromPoint(coords.clientX, coords.clientY);
	while (hit?.shadowRoot) {
		const inner = hit.shadowRoot.elementFromPoint(coords.clientX, coords.clientY);
		if (!inner || inner === hit) break;
		hit = inner;
	}
	let inside = false;
	for (let node = hit; node; node = node.parentNode ?? node.host) {
		if (node === element) {
			inside = true;
			break;
		}
	}
	return { coords, target: inside ? hit : element, covered: hit && !inside ? hit : null };
}

/**
 * A click as a browser makes it from the mouse: at the element's centre, on what is on top there
 * (a cell's text in a table row), with coordinates. Apps read both: UI5 takes a row's press from
 * the cell under the pointer. Actions check first that nothing covers the element (Locator).
 */
export async function clickAt(element, { count = 1, button = "MouseLeft" } = {}) {
	const { coords, target } = hitPoint(element);
	await user(element).pointer([{ target, coords }, { keys: `[${button}]`.repeat(count), target, coords }]);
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
