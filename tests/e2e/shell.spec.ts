import { expect, test } from '@playwright/test';

test('credential-free shell navigation and data management', async ({
  page,
}) => {
  await page.goto('./');
  await expect(
    page.getByRole('heading', { name: 'Dashboard', level: 1 }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'View applications' }).click();
  await expect(
    page.getByRole('heading', { name: 'Applications', level: 1 }),
  ).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  for (const name of ['Email updates', 'Analytics', 'Settings']) {
    await nav.getByRole('button', { name }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }
  await expect(
    page.getByRole('heading', { name: 'Data management' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('shows recovery controls if a deferred workspace module cannot load', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('heading', { name: 'Dashboard', level: 1 }).waitFor();
  await page.route('**/assets/Applications-*.js', (route) => route.abort());
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Applications' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Unable to open this section',
  );
  await expect(
    page.getByRole('button', { name: 'Reload CareerLens' }),
  ).toBeEnabled();
  await nav.getByRole('button', { name: 'Dashboard' }).click();
  await expect(
    page.getByRole('heading', { name: 'Dashboard', level: 1 }),
  ).toBeVisible();
});
