import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import Papa from 'papaparse';

test('review CSV mapping, duplicates and errors, export scopes and restore backup', async ({
  page,
}) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Import CSV', { exact: true }).setInputFiles({
    name: 'applications.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Organisation,Position,Job Reference,Result,Custom Notes\r\n北京科技,Developer,A1,submitted,"第一行\nSecond, line"\r\n北京科技,Developer,A2,Saved,Another vacancy\r\n,Invalid,3,Saved,Missing employer',
    ),
  });
  await expect(page.getByRole('heading', { name: 'Import CSV' })).toBeVisible();
  await expect(page.getByLabel('Map column Organisation')).toHaveValue(
    'company',
  );
  await expect(page.getByLabel('Map column Position')).toHaveValue('jobTitle');
  await page.getByLabel('Map column Custom Notes').selectOption('notes');
  await page.getByRole('button', { name: 'Preview records' }).click();
  await expect(page.getByText('1 to review', { exact: true })).toBeVisible();
  await page.getByLabel('Decision for row 3').selectOption('separate');
  await expect(
    page.getByRole('button', { name: 'Review import summary' }),
  ).toBeDisabled();
  await page
    .getByLabel('Exclude 1 invalid rows and import valid rows only')
    .check();
  await page.getByRole('button', { name: 'Review import summary' }).click();
  await page
    .getByRole('button', { name: 'Confirm import', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Imported 2 new');
  await nav.getByRole('button', { name: 'Applications' }).click();
  await expect(
    page.getByRole('button', { name: 'Developer', exact: true }),
  ).toHaveCount(2);
  await page.getByLabel('Filter status').selectOption('Applied');
  await expect(
    page.getByRole('button', { name: 'Developer', exact: true }),
  ).toHaveCount(1);
  await page.getByLabel('Select all visible applications').check();
  const selectedDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export selected' }).click();
  const selected = await selectedDownload;
  const selectedCsv = Papa.parse<Record<string, string>>(
    await readFile(await selected.path(), 'utf8'),
    { header: true },
  ).data;
  expect(selectedCsv).toHaveLength(1);
  expect(selectedCsv[0]?.notes).toBe('第一行\nSecond, line');
  const filteredDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export filtered' }).click();
  const filtered = await filteredDownload;
  expect(
    Papa.parse(await readFile(await filtered.path(), 'utf8'), { header: true })
      .data,
  ).toHaveLength(1);

  await nav.getByRole('button', { name: 'Settings' }).click();
  const allDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  expect(
    Papa.parse(await readFile(await (await allDownload).path(), 'utf8'), {
      header: true,
    }).data,
  ).toHaveLength(2);
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('Backup reminders').selectOption('7');
  await expect(page.getByRole('status')).toContainText(
    'Backup reminder preference saved',
  );
  const backupDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const backup = await readFile(await (await backupDownload).path());
  const parsed = JSON.parse(backup.toString());
  expect(parsed.version).toBe(2);
  expect(parsed.applications).toHaveLength(2);
  expect(parsed.activities).toHaveLength(2);
  expect(parsed.preferences).toMatchObject({
    theme: 'dark',
    backupReminderDays: 7,
  });
  await expect(page.getByText('No backup created yet')).toHaveCount(0);
  await page.getByRole('button', { name: 'Load fictional demo data' }).click();
  await expect(page.getByRole('status')).toContainText('4 fictional');
  await page.getByLabel('Restore JSON backup', { exact: true }).setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: backup,
  });
  await page.getByRole('radio', { name: /Replace/ }).check();
  await expect(
    page.getByRole('button', { name: 'Confirm replace restore' }),
  ).toBeDisabled();
  await page.getByLabel('Type REPLACE to confirm').fill('REPLACE');
  await page.getByRole('button', { name: 'Confirm replace restore' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Restored 2 applications',
  );
  await page.reload();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await expect(
    page.getByRole('button', { name: 'Developer', exact: true }),
  ).toHaveCount(2);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
