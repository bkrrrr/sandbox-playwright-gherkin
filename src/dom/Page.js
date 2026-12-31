// A Playwright-style page over an iframe (or any document in this browser). The page draws
// nothing: it tells onAction what it is about to do and waits `delay` ms, so a UI can show it.

import { literal, keySyntax, user } from "./input.js";
import { Locator } from "./Locator.js";
import { sleep, throwIfAborted, TimeoutError } from "./wait.js";

/**
 * @typedef {object} Action
 * @property {Element} element
 * @property {string} kind      click, fill, press, check, uncheck, hover, select, expect ...
 * @property {string} label     e.g. "press Enter", "toHaveText"
 * @property {string} locator   e.g. "getByRole('button', { name: 'Save' })"
 * @property {boolean} [passed] for kind "expect": the assertion passed
 *
 * @typedef {object} PageOptions
 * @property {HTMLIFrameElement} [frame]   the app runs in this iframe (same origin)
 * @property {Document} [document]         or: drive this document directly (no goto)
 * @property {string} [html]               goto() loads this HTML into the frame (srcdoc) instead of a URL
 * @property {string} [baseURL]            goto(url) resolves url against it; with html, only shown in url()
 * @property {number} [timeout]            ms actions and waits wait, default 5000
 * @property {number} [expectTimeout]      ms assertions wait, default timeout
 * @property {number | (() => number)} [delay]  ms to pause after showing each action, default 0
 * @property {(action: Action) => void | Promise<void>} [onAction]  before each action and passed assertion
 * @property {(url: string) => void} [onNavigate]
 * @property {AbortSignal} [signal]        cancels waits and pauses
 * @property {string} [testIdAttribute]    for getByTestId, default "data-testid"
 */

/** @param {PageOptions} options */
export function createPage(options) {
	return new Page(options);
}

/**
 * Functions recreated in a frame, per document: a frame's window object stays the same across its
 * navigations, but a function made in an earlier document belongs to that document. It sees its old DOM,
 * and an async one never completes once that document is gone.
 */
const compiled = new WeakMap();
/** The page that drives each frame: the newest one, as each scenario gets a new page on the same frame. */
const owners = new WeakMap();

export class Page {
	#frame;
	#document;
	#html;
	#baseURL;
	#url = "about:blank";
	#loads = 0;
	/** This page has loaded the frame's document itself: until then, goto always loads (a new page in Playwright starts fresh). */
	#ownDocument = false;
	#delay;
	#onAction;
	#onNavigate;
	#listeners = new Map();
	#root;
	#initScripts = [];
	#bindings = new Map();
	#prepared = new WeakSet();

	/** @param {PageOptions} options */
	constructor({
		frame, document, html, baseURL, timeout = 5000, expectTimeout = timeout, delay = 0,
		onAction, onNavigate, signal, testIdAttribute = "data-testid"
	} = {}) {
		if (!frame && !document) {
			throw new TypeError("createPage needs a frame or a document");
		}
		this.#frame = frame;
		this.#document = document;
		this.#html = html;
		this.#baseURL = baseURL ?? (html != null ? "https://app.example/" : undefined);
		this.#delay = delay;
		this.#onAction = onAction;
		this.#onNavigate = onNavigate;
		this.timeout = timeout;
		this.expectTimeout = expectTimeout;
		this.signal = signal;
		this.testIdAttribute = testIdAttribute;
		this.#root = new Locator(this, "");
		if (frame) {
			owners.set(frame, this);
			// every document the frame loads: a goto, a link or a reload in the app
			frame.addEventListener("load", () => {
				if (owners.get(frame) === this) this.#loaded();
			});
		}
		if (frame?.contentWindow && frame.contentDocument?.readyState === "complete") {
			this.#watch(frame.contentWindow);
		}
	}

	/** A new document in the frame: errors watched, bindings and init scripts in place, "load". */
	#loaded() {
		const window = this.window;
		// by document: a frame's window object stays the same across its navigations
		if (!window || this.#prepared.has(this.document)) return;
		this.#prepared.add(this.document);
		this.#watch(window);
		this.#install(window);
		for (const [fn, arg] of this.#initScripts) {
			try {
				this.inFrame(fn)(arg);
			} catch (error) {
				this.#emit("pageerror", error);
			}
		}
		this.#url = window.location.href;
		this.#emit("load", this);
	}

	#install(window) {
		for (const [name, callback] of this.#bindings) {
			window[name] = (...args) => callback({ page: this, frame: this.#frame }, ...args);
		}
	}

	/**
	 * Runs `fn(arg)` in every document the frame loads from now on, like Playwright's. Here it runs
	 * when the document has loaded, after the app's own scripts: there is no earlier moment from
	 * outside the frame.
	 */
	async addInitScript(fn, arg) {
		this.#initScripts.push([fn, arg]);
	}

	/** `window[name](...args)` in the app calls `callback({ page, frame }, ...args)`, in this and later documents. */
	async exposeBinding(name, callback) {
		this.#bindings.set(name, callback);
		if (this.window) this.#install(this.window);
	}

	/** Like exposeBinding, without the source argument. */
	async exposeFunction(name, callback) {
		await this.exposeBinding(name, (_source, ...args) => callback(...args));
	}

	/** The app's document now; null when the frame is cross-origin. */
	get document() {
		if (!this.#frame) {
			return this.#document;
		}
		try {
			return this.#frame.contentDocument;
		} catch {
			return null;
		}
	}

	get window() {
		return this.document?.defaultView ?? null;
	}

	get frame() {
		return this.#frame;
	}

	// Locators, as on Playwright's page

	getByRole(role, options) {
		return this.#root.getByRole(role, options);
	}

	getByText(text, options) {
		return this.#root.getByText(text, options);
	}

	getByLabel(text, options) {
		return this.#root.getByLabel(text, options);
	}

	getByPlaceholder(text, options) {
		return this.#root.getByPlaceholder(text, options);
	}

	getByTestId(testId) {
		return this.#root.getByTestId(testId);
	}

	getByTitle(text, options) {
		return this.#root.getByTitle(text, options);
	}

	getByAltText(text, options) {
		return this.#root.getByAltText(text, options);
	}

	locator(selectorOrLocator, options) {
		return this.#root.locator(selectorOrLocator, options);
	}

	// Navigation

	/**
	 * Loads a URL (or the page's html) into the frame and waits for its load event. A page's first
	 * goto always loads, as a new page does in Playwright: the frame may still show an earlier
	 * scenario's app, and a hash change would only move within it. After that, a URL that differs
	 * only in its hash navigates in place, as in a browser.
	 */
	async goto(url = "/", { timeout = this.timeout } = {}) {
		const frame = this.#frame;
		if (!frame) {
			throw new Error("page.goto: this page drives a document, not a frame: createPage({ frame })");
		}
		const target = new URL(url, this.#baseURL ?? frame.ownerDocument.baseURI).href;
		owners.set(frame, this);
		if (this.#html == null && this.#ownDocument && this.#sameDocument(target)) {
			this.window.location.href = target; // only the hash changes: no load event
			this.#url = target;
			this.#emit("load", this);
		} else {
			const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
			if (this.#html != null) {
				frame.srcdoc = `${this.#html}\n<!-- load ${++this.#loads} -->`; // a changed srcdoc always reloads
			} else if (this.#sameDocument(target)) {
				// the frame shows this document already: a changed src would only move to the hash
				this.window.location.href = target;
				this.window.location.reload();
			} else {
				frame.src = target;
				frame.removeAttribute("srcdoc"); // an earlier page's html would win over the address
			}
			await within(loaded, timeout, this.signal, () => `page.goto: Timeout ${timeout}ms exceeded.\nCall log:\n  - navigating to "${target}", waiting until "load"`);
			if (!this.document) {
				throw new Error(`page.goto: cannot reach the document of "${target}". The app must have the same origin as this page.`);
			}
			this.#loaded(); // done by the frame's load listener already, unless it fired first
			this.#ownDocument = true;
			this.#url = target;
		}
		this.#onNavigate?.(target);
		const pause = Math.min(this.delay(), 250);
		if (pause) {
			await sleep(pause, this.signal);
		}
		throwIfAborted(this.signal);
	}

	/**
	 * The browser's back button, in the frame: waits for the hash, the history state or a new
	 * document. Returns null when nothing changed within the timeout (no earlier entry), as
	 * Playwright's does when there is nowhere to go. A frame shares the browser's history with its
	 * page: going back further than the frame went would go back in the page around it.
	 */
	goBack(options) {
		return this.#history(-1, "goBack", options);
	}

	goForward(options) {
		return this.#history(1, "goForward", options);
	}

	async #history(delta, method, { timeout = this.timeout } = {}) {
		const window = this.window;
		if (!window || !this.#frame) {
			throw new Error(`page.${method}: this page drives a document, not a frame`);
		}
		const frame = this.#frame;
		let done;
		const moved = new Promise((resolve) => {
			done = resolve;
			window.addEventListener("popstate", resolve, { once: true });
			window.addEventListener("hashchange", resolve, { once: true });
			frame.addEventListener("load", resolve, { once: true });
		});
		window.history.go(delta);
		const changed = await Promise.race([moved.then(() => true), sleep(timeout, this.signal).then(() => false)]);
		done();
		if (!changed) return null;
		await sleep(0, this.signal); // a new document: the frame's load listener has run
		this.#onNavigate?.(this.url());
		return null;
	}

	/** Loads the document again, as Playwright's: also when only a #hash would differ. */
	async reload({ timeout = this.timeout } = {}) {
		const frame = this.#frame;
		if (!frame || !this.window || this.#html != null) {
			await this.goto(this.#url, { timeout });
			return;
		}
		const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
		this.window.location.reload();
		await within(loaded, timeout, this.signal, () => `page.reload: Timeout ${timeout}ms exceeded.`);
		this.#loaded();
		this.#onNavigate?.(this.url());
	}

	/**
	 * The address now, as Playwright's: the app's own changes (a #hash it writes) included. A new
	 * page is at about:blank until its first goto, though the frame may still show an earlier one.
	 */
	url() {
		if (!this.#ownDocument) return this.#url;
		try {
			const live = this.#frame ? this.window?.location.href : null;
			if (live && live !== "about:blank") return live;
		} catch {
			// another origin: what goto loaded
		}
		return this.#url;
	}

	async title() {
		return this.document?.title ?? "";
	}

	async content() {
		return this.document?.documentElement.outerHTML ?? "";
	}

	#sameDocument(target) {
		try {
			const current = new URL(this.window.location.href);
			const next = new URL(target);
			return next.hash && current.href.split("#")[0] === next.href.split("#")[0];
		} catch {
			return false;
		}
	}

	// The page itself

	/**
	 * Runs `fn(arg)` in the app's window, like Playwright: recreated from its source there, so
	 * `document` and `window` are the app's. Closures are not available.
	 */
	async evaluate(fn, arg) {
		return this.inFrame(fn)(arg);
	}

	keyboard = {
		press: (key) => this.#keys(keySyntax(key)),
		type: (text, { delay } = {}) => this.#keys(literal(text), delay ?? this.typingDelay()),
		insertText: (text) => this.#keys(literal(text)),
		down: (key) => this.#keys(`{${key}>}`),
		up: (key) => this.#keys(`{/${key}}`)
	};

	async #keys(syntax, delay) {
		const document = this.document;
		await user(document.activeElement ?? document.body, delay).keyboard(syntax);
	}

	/** Resizes the frame: how phone and tablet layouts are tested. */
	async setViewportSize({ width, height }) {
		if (!this.#frame) {
			throw new Error("page.setViewportSize: this page drives a document, not a frame");
		}
		Object.assign(this.#frame.style, { width: `${width}px`, height: `${height}px`, maxWidth: "none" });
		await sleep(0, this.signal);
	}

	viewportSize() {
		const window = this.window;
		return window ? { width: window.innerWidth, height: window.innerHeight } : null;
	}

	async waitForTimeout(ms) {
		await sleep(ms, this.signal);
	}

	/**
	 * Waits until `fn(arg)`, run in the app's window, returns something truthy; returns it.
	 * @param {{ timeout?: number, polling?: number }} [options]  polling: ms between calls
	 */
	async waitForFunction(fn, arg, { timeout = this.timeout, polling = 100 } = {}) {
		const deadline = performance.now() + timeout;
		for (;;) {
			throwIfAborted(this.signal);
			const value = await this.inFrame(fn)(arg);
			if (value) {
				return value;
			}
			if (performance.now() >= deadline) {
				throw new TimeoutError(`page.waitForFunction: Timeout ${timeout}ms exceeded.`);
			}
			await sleep(polling, this.signal);
		}
	}

	/** Stops in the browser's debugger, when its developer tools are open. */
	async pause() {
		// eslint-disable-next-line no-debugger
		debugger;
	}

	/**
	 * "load" after each goto and each document the app loads itself; "pageerror" with an Error for
	 * uncaught errors in the app.
	 * @returns {() => void} removes the listener
	 */
	on(event, listener) {
		if (!this.#listeners.has(event)) {
			this.#listeners.set(event, new Set());
		}
		this.#listeners.get(event).add(listener);
		return () => this.off(event, listener);
	}

	off(event, listener) {
		this.#listeners.get(event)?.delete(listener);
	}

	#emit(event, value) {
		for (const listener of this.#listeners.get(event) ?? []) {
			listener(value);
		}
	}

	#watch(window) {
		window.addEventListener("error", (e) => this.#emit("pageerror", e.error ?? new Error(e.message)));
		// by its message: the frame has an Error class of its own
		window.addEventListener("unhandledrejection", ({ reason }) =>
			this.#emit("pageerror", typeof reason?.message === "string" ? reason : new Error(String(reason))));
	}

	// For locators and expect

	/** ms to pause after showing an action. */
	delay() {
		return typeof this.#delay === "function" ? this.#delay() : this.#delay;
	}

	/** ms between keys when filling: typing is visible when the page is slowed down. */
	typingDelay() {
		const delay = this.delay();
		return delay ? Math.min(30, delay / 12) : 0;
	}

	/** Scrolls to the element, tells onAction, and pauses. */
	async show({ element, kind, label = kind, locator, passed }) {
		element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
		await this.#onAction?.({ element, kind, label, locator: String(locator), passed });
		const delay = this.delay();
		if (delay) {
			await sleep(delay, this.signal);
		}
	}

	/** `fn` recreated in the app's window (its current document), or `fn` itself when that is blocked (CSP) or not needed. */
	inFrame(fn) {
		const window = this.window;
		if (!window || window === globalThis) {
			return fn;
		}
		const document = window.document;
		if (!compiled.has(document)) {
			compiled.set(document, new Map());
		}
		const cache = compiled.get(document);
		const source = fn.toString();
		if (!cache.has(source)) {
			try {
				cache.set(source, new window.Function(`return (${source})`)());
			} catch {
				cache.set(source, fn);
			}
		}
		return cache.get(source);
	}
}

function within(promise, timeout, signal, message) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new TimeoutError(message())), timeout);
		const abort = () => reject(signal.reason);
		signal?.addEventListener("abort", abort, { once: true });
		promise.then(resolve, reject).finally(() => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", abort);
		});
	});
}
