// Feature files to scenarios: @cucumber/gherkin parses and compiles them into pickles; this module
// adds what a runner and a UI need (keywords and lines from the source) and never throws.

import { AstBuilder, GherkinClassicTokenMatcher, Parser, compile } from "@cucumber/gherkin";
import { IdGenerator } from "@cucumber/messages";

/**
 * @typedef {{ uri: string, line: number, column: number, message: string }} ParseError
 *
 * @typedef {object} Step
 * @property {string} id
 * @property {string} keyword    as written: "Given", "And", "*" ...
 * @property {"Given" | "When" | "Then"} type  what the keyword means here (And after When is When)
 * @property {string} text
 * @property {number} line
 * @property {string[][]} [dataTable]
 * @property {{ content: string, mediaType?: string }} [docString]
 *
 * @typedef {object} Scenario
 * @property {string} id
 * @property {string} uri
 * @property {string} feature     the feature's name
 * @property {string} [rule]      the rule's name, when the scenario is inside a Rule
 * @property {string} keyword     "Scenario", "Scenario Outline", "Example" ...
 * @property {string} name        with <placeholders> filled in
 * @property {number} line        the Scenario line
 * @property {string[]} tags
 * @property {{ line: number, values: Record<string, string> }} [example]  the Examples row of an outline
 * @property {Step[]} steps       Background steps first
 */

/**
 * Parses one feature file. Syntax errors come back in `errors` with line and column.
 *
 * @param {string} source
 * @param {{ uri?: string, newId?: () => string }} [options]
 * @returns {{ uri: string, source: string, gherkinDocument?: object, pickles: object[], scenarios: Scenario[], errors: ParseError[] }}
 */
export function parse(source, { uri = "features/sample.feature", newId = IdGenerator.incrementing() } = {}) {
	const parser = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher());
	parser.stopAtFirstError = false;
	let gherkinDocument;
	try {
		gherkinDocument = { uri, ...parser.parse(source) };
	} catch (error) {
		return { uri, source, pickles: [], scenarios: [], errors: (error.errors ?? [error]).map((e) => parseError(e, uri)) };
	}
	const pickles = compile(gherkinDocument, uri, newId);
	const nodes = indexNodes(gherkinDocument);
	return { uri, source, gherkinDocument, pickles, scenarios: pickles.map((p) => describe(p, nodes, gherkinDocument)), errors: [] };
}

function parseError(error, uri) {
	return {
		uri,
		line: error.location?.line ?? 1,
		column: error.location?.column ?? 1,
		message: String(error.message).replace(/^\(\d+:\d+\): /, "")
	};
}

const TYPES = { Context: "Given", Action: "When", Outcome: "Then" };

/** A pickle as the runner and the UI see it: names, keywords and lines included. */
function describe(pickle, nodes, gherkinDocument) {
	const [scenarioId, rowId] = pickle.astNodeIds;
	const node = nodes.get(scenarioId);
	const row = rowId && nodes.get(rowId);
	let previous = "Given";
	return {
		id: pickle.id,
		uri: pickle.uri,
		feature: gherkinDocument.feature?.name ?? "",
		rule: node.rule,
		keyword: node.keyword,
		name: pickle.name,
		line: node.location.line,
		tags: pickle.tags.map((t) => t.name),
		example: row ? { line: row.location.line, values: Object.fromEntries(row.header.map((h, i) => [h, row.cells[i].value])) } : undefined,
		steps: pickle.steps.map((step) => {
			const source = nodes.get(step.astNodeIds[0]);
			const keyword = source.keyword.trim();
			previous = TYPES[step.type] ?? (["Given", "When", "Then"].includes(keyword) ? keyword : previous);
			return {
				id: step.id,
				keyword,
				type: previous,
				text: step.text,
				line: source.location.line,
				dataTable: step.argument?.dataTable?.rows.map((r) => r.cells.map((c) => c.value)),
				docString: step.argument?.docString && { content: step.argument.docString.content, mediaType: step.argument.docString.mediaType }
			};
		})
	};
}

/** Scenarios, steps and example rows of the Gherkin AST by id. */
function indexNodes(gherkinDocument) {
	const nodes = new Map();
	const visit = (children, rule) => {
		for (const child of children ?? []) {
			if (child.rule) {
				visit(child.rule.children, child.rule.name);
			}
			const container = child.scenario ?? child.background;
			if (!container) {
				continue;
			}
			nodes.set(container.id, { ...container, rule });
			for (const step of container.steps) {
				nodes.set(step.id, step);
			}
			for (const examples of container.examples ?? []) {
				const header = examples.tableHeader?.cells.map((c) => c.value) ?? [];
				for (const row of examples.tableBody) {
					nodes.set(row.id, { ...row, header });
				}
			}
		}
	};
	visit(gherkinDocument.feature?.children);
	return nodes;
}
