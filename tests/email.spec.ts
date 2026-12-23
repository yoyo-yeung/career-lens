import { test, expect } from "@playwright/test";
test("manual email is processed locally and approved update persists without raw content", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Add application" }).click();
  const application = page.getByRole("dialog", { name: "Application details" });
  await application.getByLabel("Company", { exact: true }).fill("Example Labs");
  await application.getByLabel("Job title", { exact: true }).fill("Engineer");
  await application.getByRole("button", { name: "Create application" }).click();
  await expect(application).toHaveCount(0);
  await page
    .getByRole("button", { name: "Email updates", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Email integrations" });
  await dialog
    .getByLabel("Sender (optional)")
    .fill("recruiter@example.invalid");
  await dialog
    .getByLabel("Subject", { exact: true })
    .fill("Interview invitation — Engineer at Example Labs");
  await dialog
    .getByLabel("Message text")
    .fill("We invite you to an interview. Private body marker.");
  await dialog.getByRole("button", { name: "Analyse email locally" }).click();
  await expect(dialog.getByText("Suggested status:")).toBeVisible();
  await expect(dialog.getByText("Saved → Interview")).toBeVisible();
  await dialog.getByRole("button", { name: "Approve update" }).click();
  await expect(
    dialog.getByText("No pending recruitment updates."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Close email settings" }).click();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.getByLabel("Status for Example Labs Engineer")).toHaveValue(
    "Interview",
  );
  await page.reload();
  await expect(page.getByLabel("Status for Example Labs Engineer")).toHaveValue(
    "Interview",
  );
  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  await expect(
    application.getByText("Saved → Interview (email approved)"),
  ).toBeVisible();
  await expect(application.getByText("Private body marker.")).toHaveCount(0);
});
test("Gmail browser integration uses only mocked read requests and explicit approval", async ({
  page,
}) => {
  const paths: string[] = [];
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.google={accounts:{oauth2:{initTokenClient(config){return {requestAccessToken(){config.callback({access_token:"mock-token",expires_in:3600,scope:"https://www.googleapis.com/auth/gmail.readonly"})}}},revoke(token,done){done({successful:true})}}}};',
    }),
  );
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
    };
    if (req.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    paths.push(url.pathname);
    expect(req.method()).toBe("GET");
    expect(req.headers().authorization).toBe("Bearer mock-token");
    let body: unknown;
    if (url.pathname.endsWith("/profile"))
      body = { emailAddress: "synthetic@example.invalid" };
    else if (url.pathname.endsWith("/messages"))
      body = { messages: [{ id: "m1" }] };
    else
      body = {
        id: "m1",
        threadId: "t1",
        internalDate: String(Date.now() - 1000),
        payload: {
          mimeType: "text/plain",
          headers: [
            {
              name: "Subject",
              value: "Interview invitation — Designer at Example",
            },
          ],
          body: {
            data: Buffer.from(
              "Invite you to an interview for Designer at Example",
            ).toString("base64"),
          },
        },
      };
    await route.fulfill({ status: 200, headers: cors, json: body });
  });
  await page.goto("./");
  await page
    .getByRole("button", { name: "Email updates", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Email integrations" });
  await dialog.getByLabel("Email provider").selectOption("gmail");
  await dialog
    .getByLabel("Public OAuth client ID")
    .fill("test.apps.googleusercontent.com");
  await expect(
    dialog.getByRole("button", { name: "Prepare sign-in" }),
  ).toBeDisabled();
  await dialog
    .getByText("I authorise read-only mailbox access", { exact: false })
    .click();
  await dialog.getByRole("button", { name: "Prepare sign-in" }).click();
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(dialog.getByText("connected", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Sync now" }).click();
  await expect(
    dialog.getByText("Interview invitation — Designer at Example"),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Approve update" }),
  ).toBeDisabled();
  expect(paths).toEqual([
    "/gmail/v1/users/me/profile",
    "/gmail/v1/users/me/messages",
    "/gmail/v1/users/me/messages/m1",
  ]);
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(dialog.getByText("disconnected", { exact: true })).toBeVisible();
});

test("local email review can dismiss suggestions and explicitly override regressions", async ({
  page,
}) => {
  await page.goto("./");
  const external: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== new URL(page.url()).origin)
      external.push(request.url());
  });
  await page.getByRole("button", { name: "Add application" }).click();
  const application = page.getByRole("dialog", { name: "Application details" });
  await application
    .getByLabel("Company", { exact: true })
    .fill("Northstar Studio (fictional)");
  await application
    .getByLabel("Job title", { exact: true })
    .fill("Product Designer");
  await application.getByLabel("Status", { exact: true }).selectOption("Offer");
  await application.getByRole("button", { name: "Create application" }).click();
  await expect(application).toHaveCount(0);
  await page
    .getByRole("button", { name: "Email updates", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Email integrations" });
  await dialog
    .getByRole("button", { name: "Use fictional email example" })
    .click();
  await dialog.getByRole("button", { name: "Analyse email locally" }).click();
  await expect(dialog.getByText("Offer → Interview")).toBeVisible();
  await expect(dialog.getByText(/earlier or closed stage/)).toBeVisible();
  page.once("dialog", (confirmation) => confirmation.dismiss());
  await dialog.getByRole("button", { name: "Approve update" }).click();
  await expect(dialog.getByText("Offer → Interview")).toBeVisible();
  await dialog.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(
    dialog.getByText("No pending recruitment updates."),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Use fictional email example" })
    .click();
  await dialog
    .getByLabel("Subject", { exact: true })
    .fill(
      "Interview invitation — follow-up for Product Designer at Northstar Studio (fictional)",
    );
  await dialog.getByRole("button", { name: "Analyse email locally" }).click();
  await expect(dialog.getByText("Offer → Interview")).toBeVisible();
  page.once("dialog", (confirmation) => confirmation.accept());
  await dialog.getByRole("button", { name: "Approve update" }).click();
  await expect(
    dialog.getByText("No pending recruitment updates."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Close email settings" }).click();
  await expect(
    page.getByLabel("Status for Northstar Studio (fictional) Product Designer"),
  ).toHaveValue("Interview");
  expect(external).toEqual([]);
});

test("fictional demo messages cover recruitment stages and require ambiguous match review", async ({
  page,
}) => {
  await page.goto("./#demo");
  const external: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== new URL(page.url()).origin)
      external.push(request.url());
  });
  await page
    .getByRole("button", { name: "Email updates", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Email integrations" });
  await dialog.getByLabel("Email provider").selectOption("demo");
  await dialog.getByRole("button", { name: "Load demo emails" }).click();
  const suggestions = dialog.locator(".email-suggestion");
  await expect(suggestions).toHaveCount(6);
  const ambiguous = suggestions.filter({ hasText: "two possible vacancies" });
  await expect(
    ambiguous.getByText("Match is uncertain. Choose the correct application."),
  ).toBeVisible();
  await expect(
    ambiguous.getByRole("button", { name: "Approve update" }),
  ).toBeDisabled();
  await expect(
    ambiguous
      .getByLabel("Choose application")
      .locator("option")
      .filter({ hasText: "Possible match" }),
  ).not.toHaveCount(0);
  expect(external).toEqual([]);
});
