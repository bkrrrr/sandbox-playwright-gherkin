// Step definitions, parameter types and hooks. Expressions are Cucumber Expressions (or regular
// expressions) from @cucumber/cucumber-expressions, compiled when first matched, so parameter
// types may be defined after the steps that use them.

import {
	CucumberExpression,
	CucumberExpressionGenerator,
	ParameterType,
	ParameterTypeRegistry,
	RegularExpression
} from "@cucumber/cucumber-expressions";
import parseTagExpression from "@cucumber/tag-expressions";

/**
 * @typedef {(world: any, ...args: any[]) => any} StepFunction
 *   Gets the world, the expression's arguments, then the data table or doc string.
 *   Return "pending" to mark the step as not done yet.
 *
 * @typedef {object} StepDefinition
 * @property {string} id
 * @property {"Given" | "When" | "Then" | undefined} keyword  for display; matching ignores it, as in Cucumber
 * @property {string | RegExp} pattern
 * @property {StepFunction} fn
 * @property {string} [group]     who registered it, e.g. a package name
 * @property {number} [timeout]   ms, overrides the run's stepTimeout
 *
 * @typedef {object} Hook
 * @property {string} id
 * @property {"before" | "after"} when
 * @property {(world: any, info: { scenario: object, status?: string }) => any} fn
 * @property {string} [name]
 * @property {string} [tags]      tag expression: runs only for scenarios it matches
 * @property {string} [group]
 * @property {number} [timeout]
 *
 * @typedef {object} Registrar
 * @property {(pattern: string | RegExp, optionsOrFn: object | StepFunction, fn?: StepFunction) => StepDefinition} Given
 * @property {(pattern: string | RegExp, optionsOrFn: object | StepFunction, fn?: StepFunction) => StepDefinition} When
 * @property {(pattern: string | RegExp, optionsOrFn: object | StepFunction, fn?: StepFunction) => StepDefinition} Then
 * @property {(pattern: string | RegExp, optionsOrFn: object | StepFunction, fn?: StepFunction) => StepDefinition} defineStep
 * @property {(optionsOrFn: object | Function, fn?: Function) => Hook} Before
 * @property {(optionsOrFn: object | Function, fn?: Function) => Hook} After
 * @property {(type: { name: string, regexp: RegExp | string | (RegExp | string)[], transformer?: Function, useForSnippets?: boolean, preferForRegexpMatch?: boolean }) => void} defineParameterType
 */

/** @returns {Registry} */
export function createRegistry() {
	return new Registry();
}

export class Registry {
	/** @type {StepDefinition[]} */
	steps = [];
	/** @type {Hook[]} */
	hooks = [];
	parameterTypes = new ParameterTypeRegistry();
	#compiled = new Map();
	#nextId = 0;

	constructor() {
		Object.assign(this, this.group(undefined));
	}

	/**
	 * Given, When, Then ... that mark what they register as coming from `name`,
	 * so a UI can show steps by package.
	 * @param {string | undefined} name
	 * @returns {Registrar}
	 */
	group(name) {
		const step = (keyword) => (pattern, optionsOrFn, maybeFn) => {
			const [options, fn] = typeof optionsOrFn === "function" ? [{}, optionsOrFn] : [optionsOrFn ?? {}, maybeFn];
			if (typeof fn !== "function") {
				throw new TypeError(`${keyword ?? "defineStep"}('${pattern}') needs a function`);
			}
			const definition = { id: `step-${++this.#nextId}`, keyword, pattern, fn, group: name, timeout: options.timeout };
			this.steps.push(definition);
			return definition;
		};
		const hook = (when) => (optionsOrFn, maybeFn) => {
			const [options, fn] = typeof optionsOrFn === "function" ? [{}, optionsOrFn]
				: typeof optionsOrFn === "string" ? [{ tags: optionsOrFn }, maybeFn] : [optionsOrFn ?? {}, maybeFn];
			const tags = options.tags && parseTagExpression(options.tags);
			const definition = {
				id: `hook-${++this.#nextId}`, when, fn, group: name, name: options.name, tags: options.tags, timeout: options.timeout,
				appliesTo: (scenarioTags) => !tags || tags.evaluate(scenarioTags)
			};
			this.hooks.push(definition);
			return definition;
		};
		return {
			Given: step("Given"),
			When: step("When"),
			Then: step("Then"),
			defineStep: step(undefined),
			Before: hook("before"),
			After: hook("after"),
			defineParameterType: (type) => this.#defineParameterType(type)
		};
	}

	#defineParameterType({ name, regexp, transformer = (...groups) => groups.length > 1 ? groups : groups[0], useForSnippets = true, preferForRegexpMatch = false }) {
		this.parameterTypes.defineParameterType(new ParameterType(name, regexp, null, transformer, useForSnippets, preferForRegexpMatch));
		this.#compiled.clear();
	}

	/** Definitions whose expression does not compile (unknown {type}, bad syntax), with the reason. */
	problems() {
		return this.steps.map((definition) => ({ definition, error: this.#expression(definition).error }))
			.filter((p) => p.error)
			.map(({ definition, error }) => ({ ...summary(definition), message: error.message }));
	}

	/**
	 * Every definition that matches the text, with its arguments.
	 * @returns {{ definition: StepDefinition, args: import("@cucumber/cucumber-expressions").Argument[] }[]}
	 */
	match(text) {
		return this.steps.flatMap((definition) => {
			const { expression } = this.#expression(definition);
			const args = expression?.match(text);
			return args ? [{ definition, args }] : [];
		});
	}

	/**
	 * Expressions for a step that no definition matches, from cucumber-expressions'
	 * generator: `I add {int} todos` with parameter names ["int"].
	 * @returns {{ expression: string, parameters: string[] }}
	 */
	suggest(text) {
		const generator = new CucumberExpressionGenerator(() => this.parameterTypes.parameterTypes);
		const [generated] = generator.generateExpressions(text);
		return { expression: generated.source, parameters: generated.parameterNames };
	}

	#expression(definition) {
		if (!this.#compiled.has(definition)) {
			try {
				const { pattern } = definition;
				const expression = typeof pattern === "string"
					? new CucumberExpression(pattern, this.parameterTypes)
					: new RegularExpression(pattern, this.parameterTypes);
				this.#compiled.set(definition, { expression });
			} catch (error) {
				this.#compiled.set(definition, { error });
			}
		}
		return this.#compiled.get(definition);
	}
}

/** A definition as plain data, for events and messages. */
export function summary({ id, keyword, pattern, group }) {
	return { id, keyword, pattern: String(pattern), group };
}
