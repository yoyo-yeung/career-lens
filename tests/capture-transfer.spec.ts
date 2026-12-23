import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { captureActivePosting } from "../extension/src/page-capture";
import { captureSchema, serializeCapture } from "../src/domain/capture";
test("serialized page capture transfers through JSON with final save confirmation", async ({
  page,
  baseURL,
}) => {
  await page.goto(baseURL + "?session=private#fixture");
  const html = await readFile(
    "tests/fixtures/extension/structured.html",
    "utf8",
  );
  await page.setContent(html);
  const raw = await page.evaluate(captureActivePosting);
  if ("error" in raw) throw new Error(raw.error);
  const capture = captureSchema.parse(raw.capture);
  expect(capture.url).not.toContain("private");
  const payload = serializeCapture(capture);
  await page.goto(baseURL + "#capture");
  const dialog = page.getByRole("dialog", {
    name: "Extract job advertisement",
  });
  await dialog.getByLabel("Capture JSON file").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...capture, version: 99 })),
  });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Review application form" }),
  ).toHaveCount(0);
  await dialog.getByLabel("Capture JSON file").setInputFiles({
    name: "careerlens-capture.json",
    mimeType: "application/json",
    buffer: Buffer.from(payload),
  });
  await expect(
    dialog.getByText(
      "Capture imported. Review the application form before saving.",
    ),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Review application form" }).click();
  const panel = page.getByRole("dialog", { name: "Application details" });
  await expect(panel.getByLabel("Company", { exact: true })).toHaveValue(
    "Example Labs",
  );
  await expect(panel.getByLabel("Job title", { exact: true })).toHaveValue(
    "Data engineer",
  );
  await expect(panel.getByLabel("Advertised minimum")).toHaveValue("40000");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText("Start your job search")).toBeVisible();
  await page.getByRole("button", { name: "Extract job advertisement" }).click();
  await dialog.getByLabel("Paste capture JSON").fill(payload);
  await dialog.getByRole("button", { name: "Preview capture" }).click();
  await dialog.getByRole("button", { name: "Review application form" }).click();
  await panel.getByRole("button", { name: "Create application" }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Data engineer", exact: true }),
  ).toBeVisible();
});
