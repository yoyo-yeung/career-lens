import { test, expect } from "@playwright/test";
test("local extraction populates a review form, saves corrections and detects duplicate", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Extract job advertisement" }).click();
  const extract = page.getByRole("dialog", {
    name: "Extract job advertisement",
  });
  await extract.getByRole("button", { name: "Use fictional example" }).click();
  await extract.getByRole("button", { name: "Extract locally" }).click();
  await expect(extract.getByText("Extraction preview")).toBeVisible();
  await extract
    .getByRole("button", { name: "Review application form" })
    .click();
  const panel = page.getByRole("dialog", { name: "Application details" });
  await expect(panel.getByLabel("Company", { exact: true })).toHaveValue(
    "Northstar Studio (fictional)",
  );
  await expect(panel.getByLabel("Advertised minimum")).toHaveValue("45000");
  await expect(panel.getByLabel("Personal expected salary")).toHaveValue("");
  await panel.getByLabel("Location", { exact: true }).fill("Manchester, UK");
  await panel.getByRole("button", { name: "Create application" }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page
    .getByRole("button", { name: "Product Designer", exact: true })
    .click();
  await expect(panel.getByLabel("Location", { exact: true })).toHaveValue(
    "Manchester, UK",
  );
  await expect(
    panel.getByText("deterministic · Explicit · Reviewed · Modified", {
      exact: true,
    }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Extract job advertisement" }).click();
  await extract.getByRole("button", { name: "Use fictional example" }).click();
  await extract.getByRole("button", { name: "Extract locally" }).click();
  await extract
    .getByRole("button", { name: "Review application form" })
    .click();
  await panel.getByRole("button", { name: "Create application" }).click();
  await expect(panel.getByRole("alert")).toContainText("Possible duplicate");
});
