// Steps for Listo, the sample todo app (fixtures/listo/app.html). Each gets the world { page }.

import { expect } from "sandbox-playwright-gherkin/dom";

/** @param {import("sandbox-playwright-gherkin").Registrar} registrar */
export default function listoSteps({ Given, When, Then }) {
	Given("I open the app", async ({ page }) => {
		await page.goto("/");
	});

	Given("I am signed in as {string}", async ({ page }, user) => {
		await page.goto("/");
		await page.getByLabel("Username").fill(user);
		await page.getByLabel("Password").fill("secret");
		await page.getByRole("button", { name: "Sign in" }).click();
		await expect(page.getByRole("heading", { name: "Todos" })).toBeVisible();
	});

	When("I sign in as {string} with password {string}", async ({ page }, user, password) => {
		await page.getByLabel("Username").fill(user);
		await page.getByLabel("Password").fill(password);
		await page.getByRole("button", { name: "Sign in" }).click();
	});

	When("I add the todo {string}", async ({ page }, text) => {
		await page.getByPlaceholder("What needs to be done?").fill(text);
		await page.getByPlaceholder("What needs to be done?").press("Enter");
	});

	When("I add these todos:", async ({ page }, table) => {
		for (const [text] of table) {
			await page.getByPlaceholder("What needs to be done?").fill(text);
			await page.getByRole("button", { name: "Add", exact: true }).click();
		}
	});

	When("I complete {string}", async ({ page }, text) => {
		await page.getByRole("listitem").filter({ hasText: text }).getByRole("checkbox").check();
	});

	When("I delete {string}", async ({ page }, text) => {
		await page.getByRole("listitem").filter({ hasText: text }).getByRole("button", { name: "Delete" }).click();
	});

	When("I filter by {string}", async ({ page }, name) => {
		// exact: true, or "Completed" would also match "Clear completed"
		await page.getByRole("button", { name, exact: true }).click();
	});

	Then("I should see {string}", async ({ page }, text) => {
		await expect(page.getByText(text)).toBeVisible();
	});

	Then("I should not see {string}", async ({ page }, text) => {
		await expect(page.getByText(text)).not.toBeVisible();
	});

	Then("I should see the error {string}", async ({ page }, message) => {
		await expect(page.getByRole("alert")).toHaveText(message);
	});

	Then("the counter should say {string}", async ({ page }, text) => {
		await expect(page.getByTestId("counter")).toHaveText(text);
	});

	Then("the list should have {int} item(s)", async ({ page }, count) => {
		await expect(page.getByRole("listitem")).toHaveCount(count);
	});

	Then("{string} should be marked done", async ({ page }, text) => {
		await expect(page.getByRole("listitem").filter({ hasText: text }).getByRole("checkbox")).toBeChecked();
	});
}
