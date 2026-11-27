// The driver needs a real browser: these tests run them in Chromium, from dist/.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
	testDir: "test/browser",
	fullyParallel: true,
	reporter: process.env.CI ? "github" : "list",
	use: { baseURL: "http://localhost:4321/", ...devices["Desktop Chrome"] },
	webServer: { command: "node scripts/serve.js dist 4321", url: "http://localhost:4321/modules.html", reuseExistingServer: !process.env.CI }
});
