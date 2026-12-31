// The runner in plain Node: no DOM anywhere. Steps work on a fake world that records calls.

import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { describe, it } from "node:test";
import { createRegistry, DataTable, parse, runFeatures } from "sandbox-playwright-gherkin";

const fixture = (path) => readFile(new URL(`../../fixtures/${path}`, import.meta.url), "utf8");
const todo = await fixture("listo/todo.feature");

/** The Listo steps' expressions, acting on an in-memory list instead of a page. */
function fakeListo(registry = createRegistry()) {
	const { Given, When, Then } = registry;
	const check = (ok, message) => {
		if (!ok) throw new Error(message);
	};
	Given("I open the app", (w) => { w.user = null; });
	Given("I am signed in as {string}", (w, user) => { w.user = user; });
	When("I sign in as {string} with password {string}", (w, user, password) => { w.error = password === "secret" ? "" : "Wrong username or password"; });
	When("I add the todo {string}", (w, text) => { w.todos.push({ text, done: false }); });
	When("I add these todos:", (w, table) => {
		for (const [text] of table) w.todos.push({ text, done: false });
	});
	When("I complete {string}", (w, text) => { w.todos.find((t) => t.text === text).done = true; });
	When("I delete {string}", (w, text) => { w.todos = w.todos.filter((t) => t.text !== text); });
	When("I filter by {string}", (w, name) => { w.filter = name; });
	Then("I should see {string}", (w, text) => check(w.todos.some((t) => t.text === text), `"${text}" not found`));
	Then("I should not see {string}", (w, text) => check(!w.todos.some((t) => t.text === text), `"${text}" found`));
	Then("I should see the error {string}", (w, message) => check(w.error === message, `error is "${w.error}"`));
	Then("the counter should say {string}", (w, text) => {
		const left = w.todos.filter((t) => !t.done).length;
		const actual = `${left} ${left === 1 ? "item" : "items"} left`;
		check(actual === text, `Expected "${text}", received "${actual}"`);
	});
	Then("the list should have {int} item(s)", (w, count) => {
		const shown = w.todos.filter((t) => w.filter !== "Completed" || t.done);
		check(shown.length === count, `Expected ${count}, received ${shown.length}`);
	});
	Then("{string} should be marked done", (w, text) => check(w.todos.find((t) => t.text === text)?.done, `"${text}" not done`));
	return registry;
}

const world = () => ({ todos: [], filter: "All", error: "" });

async function runOne(source, options = {}) {
	const run = runFeatures([{ uri: "test.feature", source }], { registry: options.registry ?? fakeListo(), createWorld: world, ...options });
	const events = [];
	for await (const event of run) {
		events.push(event);
	}
	return { events, summary: await run.result };
}

describe("parse", () => {
	it("compiles the sample into 5 scenarios, the outline once per example", () => {
		const { scenarios, errors } = parse(todo, { uri: "todo.feature" });
		assert.deepEqual(errors, []);
		assert.deepEqual(scenarios.map((s) => s.name), [
			"Wrong password shows an error", "Add a todo", "Complete and filter", "Add and delete", "Add and delete"
		]);
		const outline = scenarios[3];
		assert.equal(outline.keyword, "Scenario Outline");
		assert.equal(outline.line, 28);
		assert.deepEqual(outline.example, { line: 38, values: { user: "ada", keep: "Feed the cat", drop: "Nap" } });
		assert.equal(outline.steps[0].text, 'I am signed in as "ada"');
		assert.deepEqual(outline.steps.map((s) => [s.keyword, s.type]), [
			["Given", "Given"], ["When", "When"], ["And", "When"], ["And", "When"], ["Then", "Then"], ["And", "Then"]
		]);
		assert.deepEqual(scenarios[2].steps[1].dataTable, [["Write tests"], ["Ship it"]]);
		assert.equal(scenarios[2].steps[1].line, 19);
	});

	it("returns syntax errors with line and column instead of throwing", async () => {
		const { scenarios, errors } = parse(await fixture("failures/parse-error.feature"), { uri: "bad.feature" });
		assert.equal(scenarios.length, 0);
		assert.equal(errors.length, 1);
		assert.equal(errors[0].uri, "bad.feature");
		assert.equal(errors[0].line, 6);
		assert.equal(errors[0].column, 5);
		assert.match(errors[0].message, /^expected: .*got 'Whne I add the todo "Buy milk"'$/);
	});

	it("keeps doc strings and Rule names", () => {
		const { scenarios } = parse('Feature: F\n  Rule: R\n    Scenario: S\n      Given a note:\n        """markdown\n        # Hi\n        """\n');
		assert.equal(scenarios[0].rule, "R");
		assert.deepEqual(scenarios[0].steps[0].docString, { content: "# Hi", mediaType: "markdown" });
	});
});

describe("runFeatures", () => {
	it("runs the sample: 5 scenarios, 26 steps, events in order", async () => {
		const { events, summary } = await runOne(todo);
		assert.equal(summary.success, true);
		assert.deepEqual(summary.scenarios, { total: 5, passed: 5, failed: 0, ambiguous: 0, undefined: 0, pending: 0, skipped: 0 });
		assert.equal(summary.steps.total, 26);
		assert.equal(events[0].type, "run-started");
		assert.equal(events[0].scenarios.length, 5);
		assert.equal(events.at(-1).type, "run-finished");
		assert.deepEqual(events.slice(1, 5).map((e) => e.type), ["scenario-started", "step-started", "step-finished", "step-started"]);
		const finished = events.find((e) => e.type === "step-finished");
		assert.equal(finished.step.text, "I open the app");
		assert.equal(finished.result.definition.pattern, "I open the app");
		assert.equal(typeof finished.result.duration, "number");
	});

	it("tells listeners the same events as the iterator", async () => {
		const run = runFeatures([{ uri: "t.feature", source: todo }], { registry: fakeListo(), createWorld: world });
		const heard = [];
		const steps = [];
		run.on("*", (e) => heard.push(e.type));
		run.on("step-finished", (e) => steps.push(e.result.status));
		await run.result;
		const replayed = [];
		for await (const e of run) replayed.push(e.type);
		assert.deepEqual(heard, replayed);
		assert.equal(steps.length, 26);
	});

	it("fails a step with message and stack, skips the rest", async () => {
		const { summary } = await runOne(await fixture("failures/wrong-assertion.feature"));
		const [scenario] = summary.results;
		assert.equal(scenario.status, "failed");
		assert.deepEqual(scenario.steps.map((s) => s.status), ["passed", "passed", "failed", "skipped"]);
		const failed = scenario.steps[2];
		assert.equal(failed.error.message, 'Expected "2 items left", received "1 item left"');
		assert.match(failed.error.stack, /run\.test\.js/);
		assert.equal(failed.keyword, "Then");
		assert.equal(failed.line, 7);
		assert.equal(summary.success, false);
	});

	it("gives undefined steps a snippet, also after an earlier problem", async () => {
		const { summary } = await runOne(await fixture("failures/undefined-step.feature"));
		const steps = summary.results[0].steps;
		assert.deepEqual(steps.map((s) => s.status), ["passed", "passed", "passed", "undefined", "undefined", "skipped"]);
		assert.equal(steps[3].snippet, `When('I clear completed', async (world) => {
  // Write code here that turns the phrase above into concrete actions
  return "pending";
});
`);
		assert.match(steps[4].snippet, /^When\('I rename \{string\} to \{string\} \{int\} times', async \(world, string, string2, int\) => \{/);
		assert.equal(summary.results[0].status, "undefined");
	});

	it("formats snippets with the given template", async () => {
		const { summary } = await runOne("Feature: F\n  Scenario: S\n    Then it's done:\n      | a |\n", {
			snippet: ({ keyword, expression, parameters, dataTable }) => `${keyword} ${expression} ${parameters} ${dataTable}`
		});
		assert.equal(summary.results[0].steps[0].snippet, "Then it's done:  true");
	});

	it("reports ambiguous steps with every match", async () => {
		const registry = fakeListo();
		registry.group("extra").When("I add the todo {}", () => {});
		const { summary } = await runOne('Feature: F\n  Scenario: S\n    When I add the todo "x"\n', { registry });
		const [step] = summary.results[0].steps;
		assert.equal(step.status, "ambiguous");
		assert.deepEqual(step.matches.map((m) => [m.pattern, m.group]), [["I add the todo {string}", undefined], ["I add the todo {}", "extra"]]);
		assert.match(step.error.message, /^Ambiguous step "I add the todo \\?"x\\?"" matches 2 definitions:/);
	});

	it("marks a step pending when it returns 'pending'", async () => {
		const registry = createRegistry();
		registry.Given("later", () => "pending");
		registry.Then("never", () => assert.fail("must not run"));
		const { summary } = await runOne("Feature: F\n  Scenario: S\n    Given later\n    Then never\n", { registry });
		assert.deepEqual(summary.results[0].steps.map((s) => s.status), ["pending", "skipped"]);
		assert.equal(summary.success, false);
	});

	it("times out a step after stepTimeout, or the definition's own timeout", async () => {
		const registry = createRegistry();
		registry.Given("slow", () => new Promise(() => {}));
		registry.Given("slow too", { timeout: 20 }, () => new Promise(() => {}));
		const { summary } = await runOne("Feature: F\n  Scenario: A\n    Given slow\n  Scenario: B\n    Given slow too\n", { registry, stepTimeout: 30 });
		assert.equal(summary.results[0].steps[0].error.message, "Step timed out after 30 ms");
		assert.equal(summary.results[1].steps[0].error.message, "Step timed out after 20 ms");
	});

	it("stops on abort: the running step and everything after it are skipped", async () => {
		const controller = new AbortController();
		const registry = createRegistry();
		registry.Given("one", () => {});
		registry.Given("wait", () => {
			setTimeout(() => controller.abort(), 10);
			return new Promise(() => {});
		});
		const { summary } = await runOne("Feature: F\n  Scenario: A\n    Given one\n    Given wait\n    Given one\n  Scenario: B\n    Given one\n", { registry, signal: controller.signal });
		assert.equal(summary.stopped, true);
		assert.equal(summary.success, false);
		assert.deepEqual(summary.results.map((r) => r.steps.map((s) => s.status)), [["passed", "skipped", "skipped"], ["skipped"]]);
	});

	it("passes the signal to createWorld", async () => {
		const controller = new AbortController();
		let seen;
		await runOne("Feature: F\n  Scenario: S\n    Given I open the app\n", {
			signal: controller.signal,
			createWorld: ({ signal, scenario }) => ((seen = { signal, name: scenario.name }), world())
		});
		assert.deepEqual(seen, { signal: controller.signal, name: "S" });
	});

	it("filters by tag expression and by name", async () => {
		const source = "Feature: F\n  @smoke\n  Scenario: One\n    Given I open the app\n  @smoke @wip\n  Scenario: Two\n    Given I open the app\n  Scenario: Three\n    Given I open the app\n";
		const names = async (filter) => (await runOne(source, { filter })).summary.results.map((r) => r.scenario.name);
		assert.deepEqual(await names({ tags: "@smoke and not @wip" }), ["One"]);
		assert.deepEqual(await names({ names: ["Thr", /^Tw/] }), ["Two", "Three"]);
		const { summary } = await runOne(source, { filter: { tags: "@smoke and" } });
		assert.equal(summary.results.length, 0);
		assert.match(summary.errors[0].message, /^Invalid tag expression "@smoke and"/);
	});

	it("puts parse errors in the summary without throwing", async () => {
		const { events, summary } = await runOne(await fixture("failures/parse-error.feature"));
		assert.equal(events[0].errors[0].line, 6);
		assert.equal(summary.errors.length, 1);
		assert.equal(summary.status, "failed");
		assert.equal(summary.success, false);
	});

	it("runs Before and After hooks per scenario, by tag", async () => {
		const registry = createRegistry();
		const log = [];
		registry.Before((w, { scenario }) => log.push(`before ${scenario.name}`));
		registry.Before({ tags: "@db", name: "seed" }, () => log.push("seed"));
		registry.After((w, { scenario, status }) => log.push(`after ${scenario.name} ${status}`));
		registry.Given("ok", () => log.push("ok"));
		registry.Given("bad", () => { throw new Error("no"); });
		await runOne("Feature: F\n  @db\n  Scenario: A\n    Given ok\n  Scenario: B\n    Given bad\n", { registry });
		assert.deepEqual(log, ["before A", "seed", "ok", "after A passed", "before B", "after B failed"]);
	});

	it("skips the steps when a Before hook or createWorld fails", async () => {
		const registry = createRegistry();
		registry.Before(() => { throw new Error("no database"); });
		registry.Given("ok", () => {});
		const { summary } = await runOne("Feature: F\n  Scenario: S\n    Given ok\n", { registry });
		assert.equal(summary.results[0].status, "failed");
		assert.equal(summary.results[0].hooks[0].error.message, "no database");
		assert.equal(summary.results[0].steps[0].status, "skipped");

		const broken = await runOne("Feature: F\n  Scenario: S\n    Given ok\n", { registry: createRegistry(), createWorld: () => { throw new Error("no page"); } });
		assert.equal(broken.summary.results[0].hooks[0].kind, "world");
		assert.equal(broken.summary.results[0].status, "failed");
	});

	it("passes data tables and doc strings as the last argument", async () => {
		const registry = createRegistry();
		let got;
		registry.Given("users:", (w, table) => { got = table; });
		registry.Given("the text {word}:", (w, word, text) => { got = [word, text]; });
		await runOne("Feature: F\n  Scenario: S\n    Given users:\n      | name | role  |\n      | ada  | admin |\n", { registry });
		assert.ok(got instanceof DataTable);
		assert.deepEqual(got.hashes(), [{ name: "ada", role: "admin" }]);
		assert.deepEqual([...got], [["name", "role"], ["ada", "admin"]]);
		await runOne('Feature: F\n  Scenario: S\n    Given the text hi:\n      """\n      line 1\n      line 2\n      """\n', { registry });
		assert.deepEqual(got, ["hi", "line 1\nline 2"]);
	});

	it("uses parameter types defined after the steps that use them", async () => {
		const registry = createRegistry();
		let got;
		registry.Given("the colour {color}", (w, color) => { got = color; });
		registry.defineParameterType({ name: "color", regexp: /red|blue/, transformer: (s) => s.toUpperCase() });
		await runOne("Feature: F\n  Scenario: S\n    Given the colour red\n", { registry });
		assert.equal(got, "RED");
	});

	it("reports definitions that do not compile", async () => {
		const registry = createRegistry();
		registry.Given("a {nope}", () => {});
		const { events } = await runOne("Feature: F\n  Scenario: S\n    Given a x\n", { registry });
		assert.match(events[0].definitionErrors[0].message, /nope/);
	});

	it("emits @cucumber/messages envelopes on request", async () => {
		const { events } = await runOne(todo, { messages: true });
		const kinds = events.filter((e) => e.type === "message").map((e) => Object.keys(e.envelope)[0]);
		assert.deepEqual(kinds.slice(0, 3), ["meta", "source", "gherkinDocument"]);
		assert.equal(kinds.filter((k) => k === "pickle").length, 5);
		assert.equal(kinds.filter((k) => k === "testCase").length, 5);
		assert.equal(kinds.filter((k) => k === "testStepFinished").length, 26);
		assert.equal(kinds.at(-1), "testRunFinished");
		const finished = events.find((e) => e.envelope?.testStepFinished).envelope.testStepFinished;
		assert.equal(finished.testStepResult.status, "PASSED");
		const testCase = events.find((e) => e.envelope?.testCase).envelope.testCase;
		assert.equal(testCase.testSteps[1].stepMatchArgumentsLists[0].stepMatchArguments[0].parameterTypeName, "string");
	});
});

describe("messages", () => {
	it("say hooks, regular expressions, parse errors and what failed", async () => {
		const registry = createRegistry();
		registry.Before({ name: "seed", tags: "@db" }, () => {});
		registry.Before("@db", () => {});
		registry.After(() => {});
		registry.Given(/^a (\d+)$/, () => { throw "just text"; }); // eslint-disable-line no-throw-literal
		const run = runFeatures([
			{ uri: "a.feature", source: "Feature: F\n  @db\n  Scenario: S\n    Given a 1\n" },
			{ uri: "bad.feature", source: await fixture("failures/parse-error.feature") }
		], { registry, messages: true });
		const sent = [];
		for await (const event of run) if (event.type === "message") sent.push(event.envelope);
		const all = (kind) => sent.filter((envelope) => envelope[kind]).map((envelope) => envelope[kind]);
		assert.deepEqual(all("hook").map((hook) => [hook.name, hook.tagExpression]), [["seed", "@db"], [undefined, "@db"], [undefined, undefined]]);
		assert.deepEqual(all("stepDefinition")[0].pattern, { source: "^a (\\d+)$", type: "REGULAR_EXPRESSION" });
		assert.equal(all("parseError")[0].source.location.line, 6);
		assert.equal(all("testCase")[0].testSteps.length, 4);
		assert.deepEqual(all("testStepFinished").map((step) => step.testStepResult.status), ["PASSED", "PASSED", "FAILED", "PASSED"]);
		assert.equal(all("testStepFinished")[2].testStepResult.message, "just text");
	});
});

describe("registry", () => {
	it("refuses a step without a function, and lets a listener go", async () => {
		assert.throws(() => createRegistry().defineStep("x"), /defineStep\('x'\) needs a function/);
		const heard = [], run = runFeatures([{ uri: "t.feature", source: todo }], { registry: fakeListo(), createWorld: world });
		run.on("*", (event) => heard.push(event))();
		await run.result;
		assert.deepEqual(heard, []);
	});
});

describe("DataTable", () => {
	const table = new DataTable([["a", "1"], ["b", "2"]]);
	it("reads a table by rows, by its first column, turned around and as JSON", () => {
		assert.deepEqual(table.rows(), [["b", "2"]]);
		assert.deepEqual(table.rowsHash(), { a: "1", b: "2" });
		assert.deepEqual(table.transpose().raw(), [["a", "b"], ["1", "2"]]);
		assert.deepEqual(new DataTable([]).transpose().raw(), []);
		assert.equal(JSON.stringify(table), '[["a","1"],["b","2"]]');
		assert.throws(() => new DataTable([["a"]]).rowsHash(), /needs 2 columns, this row has 1/);
	});
});

describe("no DOM", () => {
	it("core has no document, window or HTMLElement", async () => {
		assert.equal(typeof globalThis.document, "undefined");
		const dir = new URL("../../src/core/", import.meta.url);
		for (const file of await readdir(dir)) {
			const code = await readFile(new URL(file, dir), "utf8");
			assert.doesNotMatch(code, /\b(document|window|HTMLElement)\b/, file);
		}
	});
});
