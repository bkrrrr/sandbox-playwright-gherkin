// A static file server for dist/: `node scripts/serve.js [dir] [port]`.

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? "dist");
const port = Number(process.argv[3] ?? process.env.PORT ?? 4321);

const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json",
	".svg": "image/svg+xml",
	".feature": "text/plain; charset=utf-8"
};

createServer(async (request, response) => {
	const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname));
	let file = join(dir, path);
	if (!file.startsWith(dir)) {
		response.writeHead(403).end();
		return;
	}
	try {
		if ((await stat(file)).isDirectory()) {
			file = join(file, "index.html");
		}
		const body = await readFile(file);
		response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
	} catch {
		response.writeHead(404, { "content-type": "text/plain" }).end("Not found");
	}
}).listen(port, () => console.log(`Serving ${dir} at http://localhost:${port}/`));
