// Extra steps for the failure cases in this folder.

/** @param {import("sandbox-playwright-gherkin").Registrar} registrar */
export default function failureSteps({ When }) {
	// Two definitions match "I sign out": ambiguous-step.feature
	When("I sign out", async ({ page }) => {
		await page.getByRole("button", { name: "Sign out" }).click();
	});
	When("I sign {word}", async ({ page }, direction) => {
		await page.getByRole("button", { name: `Sign ${direction}` }).click();
	});

	// Finds every checkbox, not one: strict-mode.feature
	When("I tick the checkbox", async ({ page }) => {
		await page.getByRole("checkbox").check();
	});

	// Listo has no "Save" button: timeout.feature
	When("I press {string}", async ({ page }, name) => {
		await page.getByRole("button", { name, exact: true }).click({ timeout: 1000 });
	});
}
