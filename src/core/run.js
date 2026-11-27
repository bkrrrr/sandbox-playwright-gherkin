// Running scenarios: one world per scenario, steps in order, everything reported as events.
// Knows nothing about what the world contains or where it runs.

import { IdGenerator } from "@cucumber/messages";
import parseTagExpression from "@cucumber/tag-expressions";
import { DataTable } from "./DataTable.js";
import { Messages } from "./messages.js";
import { parse } from "./parse.js";
import { summary as definitionSummary } from "./registry.js";
import { formatSnippet } from "./snippet.js";

/** Step and scenario statuses, worst first. */
export const STATUSES = ["failed", "ambiguous", "undefined", "pending", "skipped", "passed"];

/**
 * @typedef {import("./parse.js").Scenario} Scenario
 * @typedef {import("./parse.js").Step} Step
 * @typedef {import("./parse.js").ParseError} ParseError
 * @typedef {"passed" | "failed" | "undefined" | "ambiguous" | "skipped" | "pending"} Status
 *
 * @typedef {object} StepResult  the step's fields (text, keyword, line ...) and:
 * @property {Status} status
 * @property {number} duration   ms
 * @property {{ name?: string, message: string, stack?: string }} [error]
 * @property {string} [snippet]  for undefined steps
 * @property {{ id: string, keyword?: string, pattern: string, group?: string }} [definition]  the one that ran
 * @property {{ id: string, keyword?: string, pattern: string, group?: string }[]} [matches]   for ambiguous steps
 *
 * @typedef {object} ScenarioResult
 * @property {Scenario} scenario
 * @property {Status} status
 * @property {number} duration
 * @property {(StepResult & Step)[]} steps
 * @property {(StepResult & { kind: "before" | "after" | "world", name?: string })[]} hooks
 *
 * @typedef {{ total: number } & Record<Status, number>} Counts
 *
 * @typedef {object} Summary
 * @property {boolean} success   nothing failed, undefined, ambiguous or pending; no parse errors; not stopped
 * @property {Status} status
 * @property {boolean} stopped
 * @property {number} duration
 * @property {Counts} scenarios
 * @property {Counts} steps
 * @property {ScenarioResult[]} results
 * @property {ParseError[]} errors
 * @property {{ message: string, pattern: string }[]} definitionErrors
 *
 * @typedef {{ type: "run-started", scenarios: Scenario[], errors: ParseError[], definitionErrors: object[] }
 *   | { type: "scenario-started", scenario: Scenario }
 *   | { type: "step-started", scenario: Scenario, step: Step }
 *   | { type: "step-finished", scenario: Scenario, step: Step, result: StepResult }
 *   | { type: "scenario-finished", scenario: Scenario, result: ScenarioResult }
 *   | { type: "run-finished", summary: Summary }
 *   | { type: "message", envelope: object }} RunEvent
 *
 * @typedef {object} RunOptions
 * @property {import("./registry.js").Registry} registry
 * @property {(info: { scenario: Scenario, signal?: AbortSignal }) => any} [createWorld]  a fresh world per scenario
 * @property {AbortSignal} [signal]   stops the run: the running step and all after it are skipped
 * @property {{ tags?: string, names?: (string | RegExp)[] }} [filter]
 * @property {number} [stepTimeout]   ms per step and hook; none by default
 * @property {(info: import("./snippet.js").SnippetInfo) => string} [snippet]  formats snippets for undefined steps
 * @property {boolean} [messages]     also emit @cucumber/messages envelopes as "message" events
 */

/**
 * Runs feature files. Starts on the next microtask, so listeners added right away see every
 * event; iterating the run replays events from the start.
 *
 * @param {{ uri: string, source: string }[]} features
 * @param {RunOptions} options
 * @returns {Run}
 */
export function runFeatures(features, options) {
	return new Run((emit) => execute(features, options, emit));
}

export class Run {
	/** @type {RunEvent[]} */
	#events = [];
	#listeners = new Set();
	#waiting = new Set();
	#done = false;

	constructor(execute) {
		/** @type {Promise<Summary>} */
		this.result = Promise.resolve()
			.then(() => execute((event) => this.#emit(event)))
			.finally(() => {
				this.#done = true;
				this.#wake();
			});
	}

	/**
	 * @param {RunEvent["type"] | "*"} type
	 * @param {(event: RunEvent) => void} listener
	 * @returns {() => void} removes the listener
	 */
	on(type, listener) {
		const entry = { type, listener };
		this.#listeners.add(entry);
		return () => this.#listeners.delete(entry);
	}

	async *[Symbol.asyncIterator]() {
		for (let i = 0; ;) {
			if (i < this.#events.length) {
				yield this.#events[i++];
			} else if (this.#done) {
				await this.result; // rethrows if the run itself broke
				return;
			} else {
				await new Promise((resolve) => this.#waiting.add(resolve));
			}
		}
	}

	#emit(event) {
		this.#events.push(event);
		for (const { type, listener } of this.#listeners) {
			if (type === event.type || type === "*") {
				try {
					listener(event);
				} catch (error) {
					queueMicrotask(() => { throw error; }); // a broken listener must not break the run
				}
			}
		}
		this.#wake();
	}

	#wake() {
		for (const resolve of this.#waiting) {
			resolve();
		}
		this.#waiting.clear();
	}
}

const now = () => globalThis.performance.now();

async function execute(features, {
	registry, createWorld = () => ({}), signal, filter, stepTimeout, messages = false,
	snippet = (info) => formatSnippet(info)
}, emit) {
	const newId = IdGenerator.incrementing();
	const parsed = features.map(({ uri, source }) => parse(source, { uri, newId }));
	const errors = parsed.flatMap((p) => p.errors);
	let selected;
	try {
		selected = selector(filter);
	} catch (error) {
		errors.push({ uri: "", line: 0, column: 0, message: `Invalid tag expression "${filter.tags}": ${error.message}` });
		selected = () => false;
	}
	const plans = parsed.flatMap((p) => p.scenarios.filter(selected).map((scenario) => plan(scenario, registry)));
	const definitionErrors = registry.problems();
	const report = messages ? new Messages((envelope) => emit({ type: "message", envelope }), newId) : null;
	report?.start(parsed, registry, plans);
	emit({ type: "run-started", scenarios: plans.map((p) => p.scenario), errors, definitionErrors });

	const started = now();
	const context = { registry, createWorld, signal, stepTimeout, snippet, emit, report };
	const results = [];
	for (const p of plans) {
		results.push(await runScenario(p, context));
	}
	const summary = summarize(results, errors, definitionErrors, now() - started, Boolean(signal?.aborted));
	report?.finish(summary);
	emit({ type: "run-finished", summary });
	return summary;
}

function selector({ tags, names } = {}) {
	const expression = tags ? parseTagExpression(tags) : null;
	return (scenario) => (!expression || expression.evaluate(scenario.tags)) &&
		(!names?.length || names.some((n) => typeof n === "string" ? scenario.name.includes(n) : n.test(scenario.name)));
}

/** What will run for a scenario. Steps are matched up front, as Cucumber does. */
function plan(scenario, registry) {
	const hooks = (when) => registry.hooks.filter((h) => h.when === when && h.appliesTo(scenario.tags));
	return {
		scenario,
		before: hooks("before"),
		after: hooks("after").reverse(),
		steps: scenario.steps.map((step) => ({ step, matches: registry.match(step.text) }))
	};
}

async function runScenario(p, { registry, createWorld, signal, stepTimeout, snippet, emit, report }) {
	const { scenario } = p;
	emit({ type: "scenario-started", scenario });
	report?.caseStarted(p);
	const started = now();
	const hooks = [];
	const steps = [];
	let broken = Boolean(signal?.aborted);
	let world;

	if (!broken) {
		try {
			world = await createWorld({ scenario, signal });
		} catch (error) {
			hooks.push({ kind: "world", status: "failed", duration: 0, error: toError(error) });
			broken = true;
		}
	}

	const runHook = async (hook, info) => {
		report?.stepStarted(p, hook);
		const result = broken && hook.when === "before"
			? { status: "skipped", duration: 0 }
			: await call(() => hook.fn(world, info), { timeout: hook.timeout ?? stepTimeout, signal, what: "Hook" });
		hooks.push({ kind: hook.when, name: hook.name, ...result });
		report?.stepFinished(p, hook, result);
		return result;
	};

	for (const hook of p.before) {
		if ((await runHook(hook, { scenario })).status !== "passed") {
			broken = true;
		}
	}

	for (const { step, matches } of p.steps) {
		report?.stepStarted(p, step);
		let result;
		if (!matches.length) {
			result = { status: "undefined", duration: 0, snippet: snippet(snippetInfo(step, registry)) };
		} else if (matches.length > 1) {
			result = { status: "ambiguous", duration: 0, error: { name: "AmbiguousError", message: ambiguous(step, matches) }, matches: matches.map((m) => definitionSummary(m.definition)) };
		} else if (broken || signal?.aborted) {
			result = { status: "skipped", duration: 0 };
		} else {
			emit({ type: "step-started", scenario, step });
			const [{ definition, args }] = matches;
			result = await call(() => definition.fn(world, ...args.map((a) => a.getValue(world)), ...stepArgument(step)), {
				timeout: definition.timeout ?? stepTimeout, signal, what: "Step", pending: true
			});
			result.definition = definitionSummary(definition);
		}
		if (result.status !== "passed" && result.status !== "skipped") {
			broken = true;
		}
		result = { ...step, ...result };
		steps.push(result);
		report?.stepFinished(p, step, result);
		emit({ type: "step-finished", scenario, step, result });
	}

	const statusSoFar = worst([...steps, ...hooks].map((r) => r.status));
	for (const hook of p.after) {
		if (world !== undefined) {
			await runHook(hook, { scenario, status: statusSoFar });
		}
	}

	const result = { scenario, status: worst([...steps, ...hooks].map((r) => r.status)), duration: now() - started, steps, hooks };
	report?.caseFinished(p);
	emit({ type: "scenario-finished", scenario, result });
	return result;
}

/** The data table or doc string, passed after the expression's arguments. */
function stepArgument(step) {
	return step.dataTable ? [new DataTable(step.dataTable)] : step.docString ? [step.docString.content] : [];
}

function snippetInfo(step, registry) {
	return { keyword: step.type, ...registry.suggest(step.text), dataTable: Boolean(step.dataTable), docString: Boolean(step.docString) };
}

function ambiguous(step, matches) {
	const lines = matches.map(({ definition: d }) => `  ${d.keyword ?? "defineStep"}('${d.pattern}')${d.group ? `  from ${d.group}` : ""}`);
	return `Ambiguous step "${step.text}" matches ${matches.length} definitions:\n${lines.join("\n")}`;
}

/** Runs a step or hook: its time, its error, a timeout, and the run's abort signal. */
async function call(fn, { timeout, signal, what, pending = false }) {
	const started = now();
	try {
		const value = await guard(fn, timeout, signal, what);
		return { status: pending && value === "pending" ? "pending" : "passed", duration: now() - started };
	} catch (error) {
		const duration = now() - started;
		return signal?.aborted ? { status: "skipped", duration } : { status: "failed", duration, error: toError(error) };
	}
}

function guard(fn, timeout, signal, what) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			return reject(signal.reason);
		}
		const abort = () => reject(signal.reason);
		signal?.addEventListener("abort", abort, { once: true });
		const timer = timeout && setTimeout(() => reject(new Error(`${what} timed out after ${timeout} ms`)), timeout);
		Promise.resolve().then(fn).then(resolve, reject).finally(() => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", abort);
		});
	});
}

function toError(error) {
	if (error instanceof Error || (error && typeof error.message === "string")) {
		return { name: error.name, message: error.message, stack: error.stack };
	}
	return { name: "Error", message: String(error) };
}

function worst(statuses) {
	return STATUSES.find((s) => statuses.includes(s)) ?? "passed";
}

function count(statuses) {
	return { total: statuses.length, ...Object.fromEntries(STATUSES.map((s) => [s, statuses.filter((x) => x === s).length])) };
}

function summarize(results, errors, definitionErrors, duration, stopped) {
	const scenarioStatuses = results.map((r) => r.status);
	const success = !stopped && !errors.length && scenarioStatuses.every((s) => s === "passed" || s === "skipped");
	return {
		success,
		status: errors.length ? "failed" : worst(scenarioStatuses),
		stopped,
		duration,
		scenarios: count(scenarioStatuses),
		steps: count(results.flatMap((r) => r.steps.map((s) => s.status))),
		results,
		errors,
		definitionErrors
	};
}
