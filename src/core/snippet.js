// The code to paste for a step no definition matches. The expression comes from
// cucumber-expressions' generator (Registry.suggest); this only formats it.

/**
 * @typedef {object} SnippetInfo
 * @property {"Given" | "When" | "Then"} keyword
 * @property {string} expression   e.g. `I add the todo {string}`
 * @property {string[]} parameters e.g. ["string"]
 * @property {boolean} dataTable
 * @property {boolean} docString
 */

/**
 * @param {SnippetInfo} info
 * @param {{ world?: string, body?: string }} [options]
 *   world: how the step function's first parameter is written, e.g. "{ page }"
 *   body:  the lines inside the function
 */
export function formatSnippet({ keyword, expression, parameters, dataTable, docString }, {
	world = "world",
	body = "// Write code here that turns the phrase above into concrete actions\nreturn \"pending\";"
} = {}) {
	const args = [world, ...parameters, ...(dataTable ? ["dataTable"] : []), ...(docString ? ["docString"] : [])];
	const pattern = expression.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
	const indented = body.split("\n").map((line) => "  " + line).join("\n");
	return `${keyword}('${pattern}', async (${args.join(", ")}) => {\n${indented}\n});\n`;
}
