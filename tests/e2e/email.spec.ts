import { expect, test } from '@playwright/test';

test('fictional email review clarifies ambiguity, prevents stale status, creates unmatched acknowledgement', async ({
  page,
}) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Email updates' }).click();
  await page.getByRole('button', { name: 'Load fictional email demo' }).click();
  await expect(page.getByRole('status')).toContainText('Loaded 21 fictional');
  const queue = page.getByRole('region', { name: 'Email review queue' });
  const review = page.getByRole('region', {
    name: 'Email review',
    exact: true,
  });
  await queue
    .getByRole('button')
    .filter({ hasText: 'Application received — Backend Engineer' })
    .click();
  await expect(review).toContainText('Current status: Applied');
  await expect(review.getByLabel('Proposed status')).toHaveValue(
    'Acknowledged',
  );
  await review.getByRole('button', { name: 'Confirm update' }).click();
  await expect(page.getByRole('status')).toContainText('Email confirmed');
  await expect(review).toContainText('Status recorded: Acknowledged');

  await page.getByLabel('Show updates').selectOption('pending');
  await queue
    .getByRole('button')
    .filter({ hasText: 'Backend Engineer application received' })
    .click();
  await expect(review).toContainText('need clarification');
  await expect(review.getByLabel('Link to application')).toHaveValue('');
  await expect(
    review.getByRole('button', { name: 'Confirm update' }),
  ).toBeDisabled();
  await review
    .getByLabel('Link to application')
    .selectOption('email-demo-aster-backend-2');
  await review.getByLabel('Proposed status').selectOption('Under review');
  await review.getByRole('button', { name: 'Confirm update' }).click();
  await expect(review).toContainText('Status recorded: Under review');

  await page.getByLabel('Show updates').selectOption('pending');
  await queue
    .getByRole('button')
    .filter({ hasText: 'Frontend Engineer application update' })
    .click();
  await expect(review.getByLabel('Proposed status')).toHaveValue('Rejected');
  await review.getByRole('button', { name: 'Confirm update' }).click();
  await expect(review).toContainText('Status recorded: Rejected');
  await page.getByLabel('Show updates').selectOption('pending');
  await queue
    .getByRole('button')
    .filter({ hasText: 'Frontend Engineer acknowledgement' })
    .click();
  await expect(review).toContainText(
    'older than the latest recorded application status',
  );
  await expect(
    review.getByRole('button', { name: 'Confirm update' }),
  ).toBeDisabled();
  await review.getByRole('button', { name: 'Record in history only' }).click();
  await review.getByRole('button', { name: 'Confirm update' }).click();
  await expect(review).toContainText('Recorded in application history');

  await page.getByLabel('Show updates').selectOption('pending');
  await queue
    .getByRole('button')
    .filter({ hasText: 'Application received — Research Coordinator' })
    .click();
  await review
    .getByRole('button', { name: 'Create application from acknowledgement' })
    .click();
  await review
    .getByLabel('Company', { exact: true })
    .fill('Fictional Meadow Works');
  await review
    .getByLabel('Job title', { exact: true })
    .fill('Research Coordinator');
  await review.getByRole('button', { name: 'Confirm new application' }).click();
  await expect(review).toContainText('Status recorded: Acknowledged');
  await page.getByLabel('Show updates').selectOption('pending');
  await queue
    .getByRole('button')
    .filter({ hasText: 'Special offer: 40% off!' })
    .click();
  await review.getByRole('button', { name: 'Dismiss message' }).click();
  await expect(review.getByText('Dismissed', { exact: true })).toBeVisible();

  await page.reload();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await expect(
    page.getByLabel('Status for Frontend Engineer at Aster Bridge (fictional)'),
  ).toHaveValue('Rejected');
  await page
    .getByRole('button', { name: 'Frontend Engineer', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    'Rejection confirmed from imported email',
  );
  await expect(page.getByRole('dialog')).toContainText(
    'Application acknowledgement confirmed from imported email',
  );
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(
    page.getByRole('button', { name: 'Research Coordinator', exact: true }),
  ).toBeVisible();
});

test('imports .eml and pasted messages locally with duplicate detection and safe HTML handling', async ({
  page,
}) => {
  const external: string[] = [];
  await page.route('https://**/*', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Settings' }).click();
  await expect(
    page.getByRole('heading', { name: 'Email integration' }),
  ).toHaveCount(0);
  await expect(page.getByLabel('Google OAuth client ID')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Read the privacy policy.' }),
  ).toBeVisible();
  // Email processing stays local even with a configured and enabled AI adapter.
  await page.getByLabel('OpenRouter API key').fill('test-session-key');
  await page.getByRole('button', { name: 'Use session key' }).click();
  await page.getByLabel('Enable AI processing').check();
  await page.getByLabel('Use AI extraction by default').check();
  await expect(page.getByLabel('Use AI extraction by default')).toBeChecked();
  await nav.getByRole('button', { name: 'Applications' }).click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Company', { exact: true }).fill('Example Meadow Co');
  await page.getByLabel('Job title', { exact: true }).fill('Analyst');
  await page.getByLabel('Job reference').fill('EM-100');
  await page
    .getByRole('combobox', { name: 'Status', exact: true })
    .selectOption('Applied');
  await page.getByLabel('Date applied').fill('2026-01-01');
  await page.getByRole('button', { name: 'Save application' }).click();
  await nav.getByRole('button', { name: 'Email updates' }).click();
  await expect(page.getByRole('button', { name: 'Sync now' })).toHaveCount(0);
  const eml = [
    'From: jobs@example.test',
    'Subject: We have your application! Example Meadow Co',
    'Message-ID: <fixture-100@example.test>',
    'Date: Mon, 05 Jan 2026 12:00:00 +0000',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>Thank you for your interest in the Analyst position. Over the coming days we will review your application. Job reference: EM-100. Thank you again for your application.</p><img src="https://tracker.example.test/pixel"><script>window.emlInjected = true</script>',
  ].join('\r\n');
  const upload = {
    name: 'ack.eml',
    mimeType: 'message/rfc822',
    buffer: Buffer.from(eml),
  };
  await page.getByLabel('Import .eml', { exact: true }).setInputFiles(upload);
  const review = page.getByRole('region', {
    name: 'Email review',
    exact: true,
  });
  await expect(review).toContainText('Application acknowledgement');
  await expect(review).toContainText('Current status: Applied');
  await review.getByRole('button', { name: 'Confirm update' }).click();
  await expect(review).toContainText('Status recorded: Acknowledged');
  await page.getByLabel('Import .eml', { exact: true }).setInputFiles(upload);
  await expect(page.getByRole('status')).toContainText('already imported');

  await page.getByLabel('Email subject').fill('Newsletter special offer');
  await page.getByLabel('Email content').fill('Save 20% on subscriptions.');
  await page.getByRole('button', { name: 'Analyse email' }).click();
  await expect(review).toContainText('Unrelated message');
  await review.getByRole('button', { name: 'Dismiss message' }).click();
  await expect(review.getByText('Dismissed', { exact: true })).toBeVisible();
  expect(external).toEqual([]);
  expect(
    await page.evaluate(
      () => (window as Window & { emlInjected?: boolean }).emlInjected,
    ),
  ).toBeUndefined();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
