import { test, expect } from "@playwright/test";
test("personal records, history and undo survive workspace interactions", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Add application" }).click();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Company").fill("Juniper");
  await panel.getByLabel("Job title").fill("Engineer");
  await panel.getByLabel("Follow-up date").fill("2020-01-01");
  await panel.getByLabel("Notes").fill("Call tomorrow");
  await panel.getByLabel("Custom tags").fill("priority, remote");
  await panel.getByRole("button", { name: "Create application" }).click();
  await expect(page.getByText("priority")).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 follow-ups due or overdue")).toBeVisible();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  const status = page.getByLabel("Status for Juniper Engineer");
  await status.selectOption("Offer");
  await expect(status).toHaveValue("Offer");
  await page.getByText("Undo last change").click();
  await expect(status).toHaveValue("Saved");
  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  await expect(panel.getByText("Offer → Saved")).toBeVisible();
  await expect(panel.getByLabel("Notes")).toHaveValue("Call tomorrow");
  await panel.getByLabel("CV version").fill("v2");
  await panel.getByText("Save changes").click();
  await expect(panel).toHaveCount(0);
  await page.getByLabel("Select all").check();
  await page.getByLabel("Bulk status").selectOption("Rejected");
  await expect(status).toHaveValue("Rejected");
  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  page.once("dialog", (d) => d.accept());
  await panel.getByRole("button", { name: "Delete" }).click();
  await expect(status).toHaveCount(0);
  await page.getByText("Undo last change").click();
  await expect(status).toHaveValue("Rejected");
  await page.reload();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  await expect(panel.getByLabel("CV version")).toHaveValue("v2");
  await expect(panel.getByText("Saved → Rejected")).toBeVisible();
});
test("demo is isolated", async ({ page }, info) => {
  await page.goto("./#demo");
  await expect(page.locator("article").first()).toBeVisible();
  if (info.project.name === "desktop") {
    const card = page.locator(".lane").nth(1).locator("article").first();
    const company = await card.locator(".title").textContent();
    const target = page.locator(".lane").first();
    await card.dragTo(target, { targetPosition: { x: 30, y: 40 } });
    await expect(
      target.locator("article").filter({
        has: page.getByRole("button", { name: company!, exact: true }),
      }),
    ).toHaveCount(1);
  }
  await page.getByText("Return to personal workspace").click();
  await expect(page.getByText("Start your job search")).toBeVisible();
});
test("storage failure is visible", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", { value: undefined }),
  );
  await page.goto("./");
  await expect(page.getByRole("alert")).toContainText(/storage|IndexedDB/i);
  await expect(
    page.getByRole("button", { name: "Add application" }),
  ).toBeDisabled();
});

test("large board and table page through filtered records while selecting all results", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Import / export" }).click();
  const dialog = page.getByRole("dialog", { name: "Data portability" });
  await dialog.getByRole("button", { name: "Import CSV" }).click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "large.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Company,Role,Status\n" +
        Array.from(
          { length: 120 },
          (_, i) => `Company ${i + 1},Engineer,Saved`,
        ).join("\n"),
    ),
  });
  await expect(dialog.getByText("120 ready · 0 need attention")).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm CSV import" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".lane article")).toHaveCount(50);
  await page
    .getByRole("button", { name: "Show more Saved (70 remaining)" })
    .click();
  await expect(page.locator(".lane article")).toHaveCount(100);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(100);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await page.getByLabel("Select all results").check();
  await expect(page.getByText("120 selected")).toBeVisible();
  await page.getByLabel("Search applications").fill("Company 120");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Company 120", exact: true }),
  ).toBeVisible();
});
