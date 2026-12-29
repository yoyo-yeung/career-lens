import { expect, test } from '@playwright/test';

test('daily dashboard, contact reuse, saved filters and historical analytics work locally', async ({
  page,
}) => {
  const external: string[] = [];
  await page.route('https://**/*', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Company', { exact: true }).fill('Local Example');
  await page.getByLabel('Job title', { exact: true }).fill('Backend Engineer');
  await page
    .getByRole('combobox', { name: 'Status', exact: true })
    .selectOption('Applied');
  await page.getByLabel('Date applied', { exact: true }).fill('2025-01-01');
  await page.getByLabel('Follow-up date', { exact: true }).fill('2025-01-02');
  await page
    .getByLabel('Assessment deadline', { exact: true })
    .fill('2025-01-03');
  await page
    .getByLabel('Recruiter contact', { exact: true })
    .fill('Recruiter <recruiter@example.test>');
  await page
    .getByLabel('Required skills (comma-separated)')
    .fill('JS, PostgreSQL, React Native');
  await page
    .getByLabel('Desirable skills (comma-separated)')
    .fill('Communication');
  await page
    .getByLabel('Job URL', { exact: true })
    .fill('https://example.test/vacancy/1');
  await page.getByLabel('Advertised minimum salary').fill('40000');
  await page.getByLabel('Advertised maximum salary').fill('60000');
  await page
    .getByLabel('Salary currency (e.g. GBP)', { exact: true })
    .fill('GBP');
  await page
    .getByRole('combobox', { name: 'Salary period', exact: true })
    .selectOption('Annual');
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(
    page.getByRole('button', { name: 'Backend Engineer', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', {
      name: 'Open vacancy for Backend Engineer at Local Example',
    }),
  ).toHaveAttribute('href', 'https://example.test/vacancy/1');
  await nav.getByRole('button', { name: 'Dashboard' }).click();
  const assessment = page.getByRole('region', { name: 'Pending assessments' });
  await expect(assessment).toContainText('Backend Engineer');
  await expect(assessment).toContainText('Overdue · 2025-01-03');
  const due = page.getByRole('region', { name: 'Follow-ups due' });
  await expect(due).toContainText('Backend Engineer');
  await due.getByRole('button', { name: /Backend Engineer/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Interview date', { exact: true }).fill('2030-02-01');
  await page.getByRole('button', { name: 'Save dates' }).click();
  await expect(page.getByRole('dialog')).toContainText('2030-02-01');
  await page
    .getByLabel('Application status', { exact: true })
    .selectOption('Interview');
  await expect(page.getByRole('dialog')).toContainText('Applied → Interview');
  await page.getByRole('button', { name: 'Close details' }).click();
  await page
    .getByLabel('Status for Backend Engineer at Local Example')
    .selectOption('Rejected');
  await expect(page.getByRole('status')).toContainText('Status updated');
  await page.getByLabel('Search applications').fill('Backend');
  await page.getByLabel('Filter name', { exact: true }).fill('Backend jobs');
  await page.getByRole('button', { name: 'Save filter', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Filter saved');
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Reuse company and recruiter').selectOption({
    label: 'Local Example · Recruiter <recruiter@example.test>',
  });
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue(
    'Local Example',
  );
  await expect(
    page.getByLabel('Recruiter contact', { exact: true }),
  ).toHaveValue('Recruiter <recruiter@example.test>');
  await page.getByRole('button', { name: 'Close details' }).click();
  await page.reload();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page
    .getByRole('combobox', { name: 'Saved filters', exact: true })
    .selectOption({ label: 'Backend jobs' });
  await expect(page.getByLabel('Search applications')).toHaveValue('Backend');
  await nav.getByRole('button', { name: 'Analytics' }).click();
  const interview = page
    .locator('.metric-card')
    .filter({ hasText: 'Interview conversion rate' });
  const rejection = page
    .locator('.metric-card')
    .filter({ hasText: 'Rejection rate' });
  await expect(interview).toContainText('100%');
  await expect(rejection).toContainText('100%');
  await expect(
    page.getByRole('heading', { name: 'Salary and expectations' }),
  ).toBeVisible();
  await expect(
    page.getByText('1 recorded value · Median 50,000 (GBP / Annual)'),
  ).toBeVisible();
  await expect(
    page.getByRole('rowheader', { name: 'Communication', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('checkbox', { name: 'Show recognised technical skills' })
    .check();
  await expect(
    page.getByRole('rowheader', { name: 'Communication', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('rowheader', { name: 'JavaScript', exact: true }),
  ).toBeVisible();
  await page
    .getByText('Import skill mentions from CV text', { exact: true })
    .click();
  await page
    .getByLabel('CV text', { exact: true })
    .fill('熟悉JavaScript和React Native。');
  await page.getByRole('button', { name: 'Find skill mentions' }).click();
  await page.getByRole('checkbox', { name: 'JavaScript', exact: true }).check();
  await page.getByRole('button', { name: 'Add confirmed skills' }).click();
  await expect(
    page.getByLabel('Your confirmed skills (comma-separated)'),
  ).toHaveValue('JavaScript');
  await expect(
    page.getByText('PostgreSQL, React Native', { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('heading', { name: 'Analytics', level: 1 }).click();
  await page.keyboard.press('Alt+f');
  await expect(page.getByLabel('Search applications')).toBeFocused();
  await page.getByRole('heading', { name: 'Applications', level: 1 }).click();
  await page.keyboard.press('Alt+n');
  await expect(
    page.getByRole('dialog', { name: 'New application' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(external).toEqual([]);
});
