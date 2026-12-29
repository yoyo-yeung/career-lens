import { expect, test } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import Papa from 'papaparse';

test('public demo completes the whole credential-free workflow with fictional data', async ({
  page,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const external: string[] = [];
  const origin = new URL(baseURL!).origin;
  await page.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin === origin) {
      await route.continue();
    } else {
      external.push(route.request().url());
      await route.abort();
    }
  });

  const screenshots =
    process.env.CAREERLENS_SCREENSHOTS === '1' &&
    testInfo.project.name === 'chromium';
  const screenshotDirectory = resolve('docs/screenshots');
  if (screenshots) {
    await mkdir(screenshotDirectory, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 1300 });
  }
  async function capture(name: string, fullPage = false) {
    if (screenshots) {
      await page.screenshot({
        path: resolve(screenshotDirectory, name + '.png'),
        animations: 'disabled',
        fullPage,
      });
    }
  }

  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await page.getByRole('button', { name: 'Load fictional workspace' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Added 11 fictional applications and 21 sample email suggestions',
  );
  await expect(page.getByText('11 tracked vacancies')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Upcoming interviews' }),
  ).toContainText('Fable Grove');
  await expect(
    page.getByRole('region', { name: 'Pending assessments' }),
  ).toContainText('Orchid Signal');
  await expect(
    page.getByRole('region', { name: 'New email update suggestions' }),
  ).toContainText('21');
  await capture('dashboard', true);
  await page.getByRole('button', { name: 'Load fictional workspace' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Fictional examples are already loaded',
  );
  await expect(page.getByText('11 tracked vacancies')).toBeVisible();

  await page.getByRole('button', { name: 'New application' }).click();
  await page
    .getByLabel('Company', { exact: true })
    .fill('Example Portfolio Studio');
  await page
    .getByLabel('Job title', { exact: true })
    .fill('Demo walkthrough role');
  await page.getByRole('checkbox', { name: /Fictional example/ }).check();
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(
    page.getByRole('button', { name: 'Demo walkthrough role', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Capture method').selectOption('paste');
  await page
    .getByLabel('Try a fictional advertisement')
    .selectOption('english-hybrid');
  await expect(
    page.getByLabel('Use AI extraction', { exact: true }),
  ).toBeDisabled();
  await page.getByLabel('Summarisation', { exact: true }).selectOption('local');
  await page.getByRole('button', { name: 'Extract and preview' }).click();
  await expect(
    page.getByRole('region', { name: 'Extracted field preview' }),
  ).toBeVisible();
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue(
    'Lantern Grove Labs (fictional)',
  );
  await expect(page.getByLabel('Generated summary')).not.toHaveValue('');
  await expect(
    page.getByRole('checkbox', { name: /Fictional example/ }),
  ).toBeChecked();
  await page
    .getByLabel('Summarisation', { exact: true })
    .selectOption('disabled');
  await page.getByRole('button', { name: 'Extract and preview' }).click();
  await expect(page.getByLabel('Generated summary')).toHaveValue('');
  await page.getByRole('button', { name: 'Save application' }).click();
  const capturedJob = page
    .getByRole('row')
    .filter({ hasText: 'Lantern Grove Labs' });
  await expect(capturedJob).toContainText('Fictional');
  await capture('applications');

  await nav.getByRole('button', { name: 'Email updates' }).click();
  await page.getByLabel('Try one fictional example').selectOption('ack-1');
  await page.getByRole('button', { name: 'Analyse email' }).click();
  const review = page.getByRole('region', {
    name: 'Email review',
    exact: true,
  });
  await expect(review).toContainText('Application acknowledgement');
  await expect(review.getByLabel('Proposed status')).toHaveValue(
    'Acknowledged',
  );
  await review.getByRole('button', { name: 'Confirm update' }).click();
  await expect(review).toContainText('Status recorded: Acknowledged');
  await page
    .getByLabel('Try one fictional example')
    .selectOption('ambiguous-1');
  await page.getByRole('button', { name: 'Analyse email' }).click();
  await expect(review).toContainText('need clarification');
  await expect(
    review.getByRole('button', { name: 'Confirm update' }),
  ).toBeDisabled();
  if (screenshots) {
    await page.locator('.email-workspace').screenshot({
      path: resolve(screenshotDirectory, 'email-review.png'),
      animations: 'disabled',
    });
  }

  await nav.getByRole('button', { name: 'Analytics' }).click();
  await page.getByLabel('Include fictional examples').check();
  await expect(
    page
      .locator('.metric-card')
      .filter({ hasText: 'Total submitted applications' }),
  ).toContainText('10');
  await expect(
    page.locator('.metric-card').filter({ hasText: 'Rejection rate' }),
  ).toContainText('10%');
  await capture('analytics');

  await nav.getByRole('button', { name: 'Settings' }).click();
  const csvEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const csv = await readFile(await (await csvEvent).path(), 'utf8');
  const exported = Papa.parse<Record<string, string>>(csv, {
    header: true,
  }).data;
  expect(exported).toHaveLength(13);
  expect(exported.every((record) => record.fictional === 'true')).toBe(true);
  expect(
    exported.find(
      (record) => record.company === 'Lantern Grove Labs (fictional)',
    )?.originalDescription,
  ).toContain('Frontend Engineer');
  await page.getByLabel('Import CSV', { exact: true }).setInputFiles({
    name: 'fictional-import.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Organisation,Position,Result,fictional\r\nPortfolio Sample Co,CSV walkthrough,Saved,true',
    ),
  });
  await page.getByRole('button', { name: 'Preview records' }).click();
  await page.getByRole('button', { name: 'Review import summary' }).click();
  await page
    .getByRole('button', { name: 'Confirm import', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Imported 1 new');
  const backupEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const backup = await readFile(await (await backupEvent).path());
  expect(JSON.parse(backup.toString()).applications).toHaveLength(14);
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page
    .getByLabel('Company', { exact: true })
    .fill('Temporary fictional company');
  await page
    .getByLabel('Job title', { exact: true })
    .fill('Temporary backup test');
  await page.getByRole('checkbox', { name: /Fictional example/ }).check();
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(
    page.getByRole('button', { name: 'Temporary backup test', exact: true }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Restore JSON backup', { exact: true }).setInputFiles({
    name: 'demo-backup.json',
    mimeType: 'application/json',
    buffer: backup,
  });
  await page.getByRole('radio', { name: /Replace/ }).check();
  await page.getByLabel('Type REPLACE to confirm').fill('REPLACE');
  await page.getByRole('button', { name: 'Confirm replace restore' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Restored 14 applications',
  );
  const policy = await page.request.get(new URL('privacy.html', baseURL!).href);
  expect(policy.ok()).toBe(true);
  expect(await policy.text()).toContain('CareerLens privacy policy');
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Dashboard', level: 1 }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await expect(
    page.getByRole('button', { name: 'CSV walkthrough', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Temporary backup test', exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(external).toEqual([]);
});
