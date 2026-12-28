import { expect, test } from '@playwright/test';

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
