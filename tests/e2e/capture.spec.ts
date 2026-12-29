import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('downloads the extension and shows installation instructions', async ({
  page,
}) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const downloadLink = page.getByRole('link', {
    name: 'Download extension (ZIP)',
  });
  const dashboardExtension = page.getByRole('region', {
    name: 'CareerLens browser extension',
  });
  await expect(
    dashboardExtension.getByRole('link', { name: 'Download extension (ZIP)' }),
  ).toBeVisible();
  await dashboardExtension
    .getByText('Installation and usage instructions', { exact: true })
    .click();
  await expect(
    page.getByText('chrome://extensions', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('edge://extensions', { exact: true }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await downloadLink.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('careerlens-job-capture.zip');
  const archive = await readFile(await download.path());
  expect(archive.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  expect(archive.includes('manifest.json')).toBe(true);
  await nav.getByRole('button', { name: 'Settings' }).click();
  await expect(downloadLink).toBeVisible();
  await expect(
    page.getByText('chrome://extensions', { exact: true }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Capture method').selectOption('extension');
  await expect(downloadLink).toBeVisible();
  await page
    .getByText('Installation and usage instructions', { exact: true })
    .click();
  await expect(
    page.getByText('chrome://extensions', { exact: true }),
  ).toBeVisible();
});

test('local job capture preserves raw source and allows independent summary changes', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const external: string[] = [];
  await page.route('https://**/*', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Capture method').selectOption('paste');
  await expect(
    page.getByLabel('Use AI extraction', { exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel('Reference job URL (optional)')
    .fill('https://vacancy.example.test/job');
  const source =
    '<p>Company: Fictional Cedar Lab</p><p>Job title: QA Engineer</p><p>Salary: £45k–£55k per annum</p><p>Working arrangement: Hybrid</p><p>Required skills: TypeScript, Playwright</p><img src="https://tracker.example.test/pixel"><script>window.injected = true</script>';
  await page.getByLabel('Advertisement text or HTML').fill(source);
  await page.getByLabel('Summarisation', { exact: true }).selectOption('local');
  await page.getByRole('button', { name: 'Extract and preview' }).click();
  await expect(
    page.getByRole('region', { name: 'Extracted field preview' }),
  ).toBeVisible();
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue(
    'Fictional Cedar Lab',
  );
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(
    'QA Engineer',
  );
  await expect(page.getByLabel('Advertised minimum salary')).toHaveValue(
    '45000',
  );
  await expect(page.getByLabel('Original job description')).toHaveValue(source);
  await expect(page.getByLabel('Generated summary')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Application created');
  await page.getByRole('button', { name: 'QA Engineer', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText(source);
  await page.getByRole('button', { name: 'Edit application' }).click();
  await page.getByRole('button', { name: 'Delete summary' }).click();
  await expect(page.getByLabel('Generated summary')).toHaveValue('');
  await page.getByRole('button', { name: 'Save application' }).click();
  // The save handler commits IndexedDB before closing the drawer. Reloading
  // immediately after the click can interrupt the pending transaction in CI.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Application updated');
  await page.reload();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'QA Engineer', exact: true }).click();
  await page.getByRole('button', { name: 'Edit application' }).click();
  await expect(page.getByLabel('Generated summary')).toHaveValue('');
  await expect(page.getByLabel('Original job description')).toHaveValue(source);
  await page.getByRole('button', { name: 'Regenerate summary' }).click();
  await expect(page.getByLabel('Generated summary')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Application updated');
  await page.reload();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'QA Engineer', exact: true }).click();
  await page.getByRole('button', { name: 'Edit application' }).click();
  await expect(page.getByLabel('Generated summary')).not.toHaveValue('');
  await expect(page.getByLabel('Original job description')).toHaveValue(source);
  expect(external).toEqual([]);
  expect(
    await page.evaluate(
      () => (window as Window & { injected?: boolean }).injected,
    ),
  ).toBeUndefined();
});

test('AI settings and per-capture consent gate mocked free-model requests', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('https://openrouter.ai/api/v1/**', async (route) => {
    const req = route.request();
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization,content-type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    };
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    requests.push(req.url());
    if (req.url().endsWith('/models')) {
      await route.fulfill({
        json: {
          data: [
            {
              id: 'openrouter/free',
              pricing: { prompt: '0', completion: '0' },
              supported_parameters: ['structured_outputs'],
            },
          ],
        },
        headers,
      });
    } else {
      expect(req.headers().authorization).toBe('Bearer test-session-key');
      expect(req.postDataJSON().model).toBe('openrouter/free');
      await route.fulfill({
        json: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  findings: [
                    {
                      field: 'company',
                      value: 'Fictional Harbor Co',
                      evidence: 'We are hiring at Fictional Harbor Co.',
                    },
                  ],
                }),
              },
            },
          ],
        },
        headers,
      });
    }
  });
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('OpenRouter API key').fill('test-session-key');
  await page.getByRole('button', { name: 'Use session key' }).click();
  await expect(
    page.getByRole('button', { name: 'Refresh free models' }),
  ).toBeDisabled();
  expect(requests).toEqual([]);
  await page.getByLabel('Enable AI processing').check();
  await expect(page.getByLabel('Use AI extraction by default')).toBeEnabled();
  await page.getByLabel('Use AI extraction by default').check();
  await expect(page.getByLabel('Use AI extraction by default')).toBeChecked();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Capture method').selectOption('paste');
  await page
    .getByLabel('Advertisement text or HTML')
    .fill('Job title: Product Analyst\nWe are hiring at Fictional Harbor Co.');
  await expect(
    page.getByLabel('Use AI extraction', { exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole('button', { name: 'Extract and preview' }),
  ).toBeDisabled();
  await page
    .getByLabel(
      'I confirm this is a job advertisement and agree to send its text to OpenRouter.',
    )
    .check();
  await page.getByRole('button', { name: 'Extract and preview' }).click();
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue(
    'Fictional Harbor Co',
  );
  await expect(page.getByLabel('Generated summary')).toHaveValue('');
  expect(requests).toHaveLength(2);
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Application created');
  await page.reload();
  await nav.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Clear key' })).toBeDisabled();
  await expect(page.getByLabel('Enable AI processing')).toBeChecked();
  expect(requests).toHaveLength(2);
});
