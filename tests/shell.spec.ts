import { expect, test } from "@playwright/test";
test("works under the Pages base without external services", async ({
  page,
  baseURL,
}) => {
  const external: string[] = [];
  page.on("request", (req) => {
    if (!req.url().startsWith(baseURL!)) external.push(req.url());
  });
  await page.goto("./#sample");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(5);
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await page.getByLabel("Date range").selectOption("4");
  await page.getByText("View all").click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await page.getByLabel("Filter by status").selectOption("Offer");
  await expect(page.locator("tbody tr").first()).toContainText("Offer");
  await expect(
    page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).resolves.toBe(true);
  expect(external).toEqual([]);
});

test("static Pages entry points and hash refresh work without a server fallback", async ({
  page,
  request,
  baseURL,
}) => {
  const bridge = await request.get(
    new URL("email-redirect.html", baseURL).href,
  );
  expect(bridge.ok()).toBe(true);
  expect(await bridge.text()).toContain("CareerLens Microsoft authorisation");
  const privacy = await request.get(new URL("privacy.html", baseURL).href);
  expect(privacy.ok()).toBe(true);
  expect(
    (await request.get(new URL("missing-page", baseURL).href)).status(),
  ).toBe(404);
  await page.goto("./#demo-analytics");
  await expect(
    page.getByRole("heading", { name: "Application analytics" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Application analytics" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Fictional demo data. Metrics reflect the separate editable demo workspace.",
    ),
  ).toBeVisible();
});
