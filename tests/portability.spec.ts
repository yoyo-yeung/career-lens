import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("CSV preview, import and JSON download and replacement", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Import / export" }).click();
  const dialog = page.getByRole("dialog", { name: "Data portability" });
  await dialog.getByRole("button", { name: "Import CSV" }).click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "jobs.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'Employer,Job title,Date applied,Notes\nCafé,Engineer,22/12/2026,"hello\nworld"',
    ),
  });
  await expect(dialog.getByText("1 ready · 0 need attention")).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm CSV import" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Café", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Import / export" }).click();
  const csvPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "All applications (1)" }).click();
  const csv = await csvPromise;
  expect(await readFile((await csv.path())!, "utf8")).toContain(
    "Café,Engineer",
  );
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download JSON backup" }).click();
  const download = await downloadPromise;
  const bytes = await readFile((await download.path())!);
  expect(JSON.parse(bytes.toString()).portable.preferences.table).toBe(true);
  await dialog.getByRole("button", { name: "Import CSV" }).click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "round-trip.csv",
    mimeType: "text/csv",
    buffer: await readFile((await csv.path())!),
  });
  await expect(dialog.getByText("0 ready · 1 need attention")).toBeVisible();
  await dialog.getByLabel("Duplicate strategy").selectOption("skip");
  await dialog.getByRole("button", { name: "Confirm CSV import" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  const application = page.getByRole("dialog", { name: "Application details" });
  page.once("dialog", (confirmation) => confirmation.accept());
  await application.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Start your job search")).toBeVisible();
  await page.getByRole("button", { name: "Import / export" }).click();
  await dialog.getByRole("button", { name: "Restore JSON" }).click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: bytes,
  });
  await dialog.getByLabel("Restore method").selectOption("replace");
  await expect(
    dialog.getByRole("button", { name: "Confirm JSON restore" }),
  ).toBeDisabled();
  await dialog.getByLabel("Type REPLACE to confirm").fill("REPLACE");
  await dialog.getByRole("button", { name: "Confirm JSON restore" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Café", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Table", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  await expect(application.getByLabel("Notes")).toHaveValue("hello\nworld");
  await expect(application.getByText("Imported from CSV")).toBeVisible();
});
