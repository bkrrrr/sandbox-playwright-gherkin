// @cucumber/messages envelopes for a run (option `messages: true`), so standard reporters
// such as @cucumber/html-formatter can read it. Built from the same plan the runner uses.

const PROTOCOL_VERSION = "35.0.0";

export class Messages {
	#send;
	#newId;
	#testCases = new Map(); // plan -> { id, startedId, steps: Map(step or hook -> testStepId) }

	constructor(send, newId) {
		this.#send = send;
		this.#newId = newId;
	}

	start(parsed, registry, plans) {
		this.#send({
			meta: {
				protocolVersion: PROTOCOL_VERSION,
				implementation: { name: "sandbox-playwright-gherkin", version: "0.1.0" },
				runtime: { name: globalThis.navigator?.userAgent ?? "javascript" },
				os: { name: "" },
				cpu: { name: "" }
			}
		});
		for (const { uri, source, gherkinDocument, pickles, errors } of parsed) {
			this.#send({ source: { uri, data: source, mediaType: "text/x.cucumber.gherkin+plain" } });
			if (gherkinDocument) {
				this.#send({ gherkinDocument });
			}
			for (const { line, column, message } of errors) {
				this.#send({ parseError: { source: { uri, location: { line, column } }, message } });
			}
			for (const pickle of pickles) {
				this.#send({ pickle });
			}
		}
		for (const definition of registry.steps) {
			const regexp = definition.pattern instanceof RegExp;
			this.#send({
				stepDefinition: {
					id: definition.id,
					pattern: { source: regexp ? definition.pattern.source : definition.pattern, type: regexp ? "REGULAR_EXPRESSION" : "CUCUMBER_EXPRESSION" },
					sourceReference: {}
				}
			});
		}
		for (const hook of registry.hooks) {
			this.#send({ hook: { id: hook.id, name: hook.name, tagExpression: hook.tags, sourceReference: {} } });
		}
		this.#send({ testRunStarted: { timestamp: timestamp() } });

		for (const p of plans) {
			const steps = new Map();
			const testSteps = [];
			for (const hook of p.before) {
				steps.set(hook, this.#newId());
				testSteps.push({ id: steps.get(hook), hookId: hook.id });
			}
			for (const { step, matches } of p.steps) {
				steps.set(step, this.#newId());
				testSteps.push({
					id: steps.get(step),
					pickleStepId: step.id,
					stepDefinitionIds: matches.map((m) => m.definition.id),
					stepMatchArgumentsLists: matches.map((m) => ({
						stepMatchArguments: m.args.map((a) => ({ group: group(a.group), parameterTypeName: a.parameterType?.name }))
					}))
				});
			}
			for (const hook of p.after) {
				steps.set(hook, this.#newId());
				testSteps.push({ id: steps.get(hook), hookId: hook.id });
			}
			const testCase = { id: this.#newId(), pickleId: p.scenario.id, testSteps };
			this.#testCases.set(p, { id: testCase.id, steps });
			this.#send({ testCase });
		}
	}

	caseStarted(p) {
		const testCase = this.#testCases.get(p);
		testCase.startedId = this.#newId();
		this.#send({ testCaseStarted: { id: testCase.startedId, testCaseId: testCase.id, attempt: 0, timestamp: timestamp() } });
	}

	stepStarted(p, stepOrHook) {
		const testCase = this.#testCases.get(p);
		this.#send({ testStepStarted: { testCaseStartedId: testCase.startedId, testStepId: testCase.steps.get(stepOrHook), timestamp: timestamp() } });
	}

	stepFinished(p, stepOrHook, { status, duration, error }) {
		const testCase = this.#testCases.get(p);
		this.#send({
			testStepFinished: {
				testCaseStartedId: testCase.startedId,
				testStepId: testCase.steps.get(stepOrHook),
				testStepResult: {
					status: status.toUpperCase(),
					duration: durationOf(duration),
					...(error && { message: error.message, exception: { type: error.name ?? "Error", message: error.message, stackTrace: error.stack } })
				},
				timestamp: timestamp()
			}
		});
	}

	caseFinished(p) {
		this.#send({ testCaseFinished: { testCaseStartedId: this.#testCases.get(p).startedId, timestamp: timestamp(), willBeRetried: false } });
	}

	finish(summary) {
		this.#send({ testRunFinished: { success: summary.success, timestamp: timestamp() } });
	}
}

function group({ start, value, children = [] }) {
	return { start, value, children: children.map(group) };
}

function durationOf(ms) {
	const seconds = Math.floor(ms / 1000);
	return { seconds, nanos: Math.round((ms - seconds * 1000) * 1e6) };
}

function timestamp() {
	return durationOf(Date.now());
}
