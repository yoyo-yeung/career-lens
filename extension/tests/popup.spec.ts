import { chromium, expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { parseCapture } from "../../src/domain/capture";
test("unpacked MV3 extension loads with minimal permissions and exports capture JSON", async () => {
  const path = resolve("extension/dist");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto("chrome://extensions/");
    const item = page
      .locator("extensions-item")
      .filter({ hasText: "CareerLens Job Capture" });
    await expect(item).toHaveCount(1);
    const id = await item.getAttribute("id");
    expect(id).toMatch(/^[a-p]{32}$/);
    await page.goto("chrome-extension://" + id + "/index.html");
    await expect(
      page.getByRole("heading", { name: "CareerLens" }),
    ).toBeVisible();
    const manifest = await page.evaluate(() => chrome.runtime.getManifest());
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(["activeTab", "scripting"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    await page.getByRole("button", { name: "Capture current job" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByText("Manual text capture").click();
    await page
      .getByLabel("Job URL")
      .fill("https://example.org/job?token=secret");
    await page
      .getByLabel("Selected job description")
      .fill("Job title: Engineer\nCompany: Example\nSalary: £40,000 per year");
    await page.getByRole("button", { name: "Preview pasted text" }).click();
    await expect(page.getByRole("heading", { name: "Engineer" })).toBeVisible();
    await page.getByRole("button", { name: "Copy capture JSON" }).click();
    await expect(page.getByRole("status")).toContainText("Capture copied");
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download capture JSON" }).click();
    const download = await downloadPromise;
    const capture = parseCapture(
      await readFile((await download.path())!, "utf8"),
    );
    expect(capture).toMatchObject({
      url: "https://example.org/job",
      method: "manual",
    });
    expect(
      await page
        .getByRole("link", { name: "Open CareerLens" })
        .getAttribute("href"),
    ).toBe(
      process.env.CAREERLENS_APP_URL
        ? new URL("#capture", process.env.CAREERLENS_APP_URL).href
        : "https://yoyo-yeung.github.io/career-lens/#capture",
    );
    // Test the exact bundled function serialization using a synthetic browser DOM.
    // The real toolbar gesture that grants activeTab is not exposed by Playwright.
    const fixturePage = await context.newPage();
    const fixtureUrl = "https://fixture.invalid/job";
    await fixturePage.route(fixtureUrl, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>Fictional Job</title><main><article><h1>Job title: Analyst</h1><p>Company: Fixture Labs</p><p>Salary: €400 per day</p></article></main>",
      }),
    );
    await fixturePage.goto(fixtureUrl);
    await page.exposeFunction("runCaptureFixture", (source: string) =>
      fixturePage.evaluate("(" + source + ")()"),
    );
    await page.evaluate((url) => {
      const fixtureWindow = window as unknown as Window & {
        runCaptureFixture: (source: string) => Promise<unknown>;
      };
      Object.defineProperty(chrome.tabs, "query", {
        value: async () => [{ id: 1, url }],
      });
      Object.defineProperty(chrome.scripting, "executeScript", {
        value: async (options: { func: () => unknown }) => [
          {
            result: await fixtureWindow.runCaptureFixture(
              options.func.toString(),
            ),
          },
        ],
      });
    }, fixtureUrl);
    await page.bringToFront();
    await page.getByRole("button", { name: "Capture current job" }).click();
    await expect(page.getByRole("heading", { name: "Analyst" })).toBeVisible();
    await expect(page.getByText("Fixture Labs", { exact: true })).toBeVisible();
    const fixtureDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download capture JSON" }).click();
    const captured = parseCapture(
      await readFile((await (await fixtureDownload).path())!, "utf8"),
    );
    expect(captured).toMatchObject({ url: fixtureUrl, method: "visible" });
  } finally {
    await context.close();
  }
});
