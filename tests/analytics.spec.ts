import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import Papa from "papaparse";
test("personal analytics reflect real application history and filtered CSV", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "View analytics" }).click();
  await expect(
    page.getByRole("heading", { name: "Application analytics" }),
  ).toBeVisible();
  await expect(
    page.getByText("No applications match this cohort.", { exact: false }),
  ).toBeVisible();
  const metric = (name: string) =>
    page
      .locator(".metric-box")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(metric("Employer response rate").locator("strong")).toHaveText(
    "—",
  );
  await page.goto("./#personal");
  await page.getByRole("button", { name: "Add application" }).click();
  const panel = page.getByRole("dialog", { name: "Application details" });
  await panel.getByLabel("Company", { exact: true }).fill("Analytics Example");
  await panel.getByLabel("Job title", { exact: true }).fill("Engineer");
  await panel
    .getByLabel("Application date", { exact: true })
    .fill("2026-01-05");
  await panel.getByLabel("Status", { exact: true }).selectOption("Applied");
  await panel.getByLabel("Advertised minimum").fill("40000");
  await panel.getByLabel("Advertised maximum").fill("60000");
  await panel.getByLabel("Salary currency").fill("GBP");
  await panel.getByLabel("Salary period").fill("year");
  await panel.getByLabel("Required skills").fill("JS, Postgres");
  await panel.getByRole("button", { name: "Create application" }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  const status = page.getByLabel("Status for Analytics Example Engineer");
  await status.selectOption("Interview");
  await expect(status).toHaveValue("Interview");
  await status.selectOption("Rejected");
  await expect(status).toHaveValue("Rejected");
  await page.getByRole("button", { name: "View analytics" }).click();
  await expect(metric("Interview conversion").locator("strong")).toHaveText(
    "100%",
  );
  await expect(metric("Rejection rate").locator("strong")).toHaveText("100%");
  await expect(metric("Submitted applications").locator("strong")).toHaveText(
    "1",
  );
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await page
    .getByLabel("Analytics Company", { exact: true })
    .selectOption("Analytics Example");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export analytics CSV" }).click();
  const download = await downloadPromise;
  const csv = await readFile((await download.path())!, "utf8");
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: true,
  });
  expect(parsed.data).toContainEqual(
    expect.objectContaining({
      section: "summary",
      metric: "interview",
      value: "100",
      numerator: "1",
      denominator: "1",
    }),
  );
  await page.getByRole("button", { name: "Salary & location" }).click();
  await expect(page.getByLabel("Currency and period")).toHaveValue(
    "GBP / year",
  );
  await page.getByRole("button", { name: "Skill analysis" }).click();
  await page
    .getByLabel("Confirmed skills (one per line or comma separated)")
    .fill("JS");
  await page.getByText("Import CV text (optional)").click();
  await page
    .getByLabel("Paste CV text")
    .fill("Experience with Postgres and Python");
  await page.getByRole("button", { name: "Scan for skill mentions" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm PostgreSQL" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm PostgreSQL" }).click();
  await page.getByRole("button", { name: "Save skill profile" }).click();
  await expect(page.getByText("Skill profile saved.")).toBeVisible();
  await expect(
    page.getByRole("row", { name: /JavaScript.*Confirmed/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /PostgreSQL.*Confirmed/ }),
  ).toBeVisible();
  await page.goto("./#analytics");
  await page.getByRole("button", { name: "Skill analysis" }).click();
  await expect(
    page.getByLabel("Confirmed skills (one per line or comma separated)"),
  ).toHaveValue("JavaScript\nPostgreSQL");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("fictional demo analytics use seeded history and grouped salary data", async ({
  page,
}) => {
  await page.goto("./#demo-analytics");
  await expect(
    page.getByRole("heading", { name: "Application analytics" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Fictional demo data. Metrics reflect the separate editable demo workspace.",
    ),
  ).toBeVisible();
  const metric = (name: string) =>
    page
      .locator(".metric-box")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(metric("Total saved vacancies").locator("strong")).toHaveText(
    "22",
  );
  await expect(
    metric("First meaningful response").locator("strong"),
  ).not.toHaveText("—");
  await page.getByRole("button", { name: "Salary & location" }).click();
  await expect(
    page.getByRole("heading", { name: "Advertised salary distribution" }),
  ).toBeVisible();
  await expect(page.getByLabel("Currency and period")).not.toHaveValue("");
  await page.getByRole("button", { name: "Skill analysis" }).click();
  await expect(
    page.getByRole("row", { name: /JavaScript/ }).first(),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
