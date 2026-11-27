// Builds the page the browser tests run in, into dist/ (not published): our modules as they
// are, the third-party ones bundled into ESM by Rolldown (some of their dependencies are
// CommonJS), and an import map so `import "sandbox-playwright-gherkin"` works without a bundler.
//
//   dist/modules.html    an empty page with the import map (for tests and experiments)
//   dist/src/            this package's modules, unchanged
//   dist/vendor/         @cucumber/*, ivya, user-event as ESM
//   dist/fixtures/       Listo, the sample features and the failure cases

import { rolldown } from "rolldown";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);

/** Bare specifiers our modules import, and the file each becomes in vendor/. */
const VENDOR = {
	"@cucumber/gherkin": "cucumber-gherkin",
	"@cucumber/messages": "cucumber-messages",
	"@cucumber/cucumber-expressions": "cucumber-expressions",
	"@cucumber/tag-expressions": "cucumber-tag-expressions",
	"ivya": "ivya",
	"ivya/utils": "ivya-utils",
	"@testing-library/user-event": "user-event"
};

const importMap = {
	imports: {
		"sandbox-playwright-gherkin": "./src/core/index.js",
		"sandbox-playwright-gherkin/dom": "./src/dom/index.js",
		...Object.fromEntries(Object.entries(VENDOR).map(([name, file]) => [name, `./vendor/${file}.js`]))
	}
};

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const bundle = await rolldown({
	input: Object.fromEntries(Object.entries(VENDOR).map(([name, file]) => [file, name])),
	platform: "browser",
	transform: { define: { "process.env.NODE_ENV": '"production"' } },
	logLevel: "warn"
});
await bundle.write({
	dir: new URL("vendor/", dist).pathname,
	format: "esm",
	minify: true,
	entryFileNames: "[name].js",
	chunkFileNames: "chunk-[hash].js" // ivya and ivya/utils share their code
});
await bundle.close();

await cp(new URL("src/", root), new URL("src/", dist), { recursive: true });
await cp(new URL("fixtures/", root), new URL("fixtures/", dist), { recursive: true });

const stamp = (html) => html.replace("<!-- import map -->", `<script type="importmap">${JSON.stringify(importMap, null, 2)}</script>`);
await writeFile(new URL("modules.html", dist), stamp(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>sandbox-playwright-gherkin modules</title><!-- import map --></head>
<body><p>An empty page with sandbox-playwright-gherkin's import map: <code>await import("sandbox-playwright-gherkin")</code> in the console.</p></body>
</html>
`));

console.log(`Built ${dist.pathname}`);
