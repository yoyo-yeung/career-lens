import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import Papa from 'papaparse';

test('create, refresh, change status, view history, delete and undo', async ({
  page,
}) => {
  await page.goto('./');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Applications' })
    .click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Company', { exact: true }).fill('Example Company');
  await page.getByLabel('Job title', { exact: true }).fill('Software Engineer');
  await page.getByLabel('Notes', { exact: true }).fill('Prepare for interview');
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(
    page.getByRole('button', { name: 'Software Engineer', exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Applications' })
    .click();
  await page
    .getByLabel('Status for Software Engineer at Example Company')
    .selectOption('Interview');
  await expect(page.getByRole('status')).toContainText('Status updated');
  await page
    .getByRole('button', { name: 'Software Engineer', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Prepare for interview');
  await expect(page.getByRole('dialog')).toContainText('Status changed');
  await page.getByRole('button', { name: 'Delete application' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(
    page.getByRole('button', { name: 'Software Engineer', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Software Engineer', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await expect(
    page.getByLabel('Move Software Engineer at Example Company'),
  ).toHaveValue('Interview');
  await page.getByLabel('Search applications').fill('nonexistent');
  await expect(page.getByText('No matching applications')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('stores a job URL as a reference without requesting the job website', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('https://**/*', (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto('./');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Applications' })
    .click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Company', { exact: true }).fill('Reference company');
  await page.getByLabel('Job title', { exact: true }).fill('Reference job');
  await page
    .getByLabel('Job URL', { exact: true })
    .fill('https://jobs.example.test/job/42');
  await page.getByRole('button', { name: 'Save application' }).click();
  await page
    .getByRole('button', { name: 'Reference job', exact: true })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('link', { name: 'https://jobs.example.test/job/42' }),
  ).toHaveAttribute('href', 'https://jobs.example.test/job/42');
  expect(requests).toEqual([]);
});

test('paginates large tables and preserves selections and filtered exports across pages', async ({
  page,
}) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Settings' }).click();
  const timestamp = '2026-01-01T12:00:00.000Z';
  const applications = Array.from({ length: 105 }, (_, index) => ({
    id: `large-${index}`,
    company: 'Example Company',
    jobTitle: `Engineer ${index}`,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
  await page.getByLabel('Restore JSON backup', { exact: true }).setInputFiles({
    name: 'large.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ version: 1, applications, activities: [] }),
    ),
  });
  await page.getByRole('button', { name: 'Confirm merge restore' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Restored 105 applications',
  );
  await nav.getByRole('button', { name: 'Applications' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(100);
  await expect(
    page.getByRole('button', { name: 'Previous page' }),
  ).toBeDisabled();
  await page.getByLabel('Select all visible applications').check();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await page.getByLabel('Select all visible applications').check();
  await expect(page.getByText('105 selected')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export selected' }).click();
  const file = await download;
  expect(
    Papa.parse(await readFile(await file.path(), 'utf8'), {
      header: true,
      skipEmptyLines: true,
    }).data,
  ).toHaveLength(105);
  await page.getByLabel('Search applications').fill('Engineer 104');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Engineer 104', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next page' })).toHaveCount(0);
});
