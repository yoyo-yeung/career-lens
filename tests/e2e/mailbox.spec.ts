import { expect, test } from '@playwright/test';

test('mocked Gmail consent and sync stage a local review without changing applications', async ({
  page,
}) => {
  let googleRequests = 0;
  let mailboxRequests = 0;
  await page.route('https://accounts.google.com/gsi/client', async (route) => {
    googleRequests++;
    await route.fulfill({
      contentType: 'application/javascript',
      body: 'window.google={accounts:{oauth2:{initTokenClient:(config)=>({requestAccessToken:()=>config.callback({access_token:"synthetic-token",expires_in:3600,scope:"https://www.googleapis.com/auth/gmail.readonly"})}),revoke:(_token,callback)=>callback({successful:true})}}};',
    });
  });
  await page.route(
    'https://gmail.googleapis.com/gmail/v1/users/me/**',
    async (route) => {
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'authorization',
        'access-control-allow-methods': 'GET, OPTIONS',
      };
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      mailboxRequests++;
      expect(route.request().method()).toBe('GET');
      const url = new URL(route.request().url());
      const body = url.pathname.endsWith('/profile')
        ? { emailAddress: 'synthetic@example.com', historyId: '10' }
        : url.pathname.endsWith('/messages')
          ? { messages: [{ id: 'mock-id' }] }
          : {
              id: 'mock-id',
              threadId: 'mock-thread',
              internalDate: String(Date.now()),
              payload: {
                mimeType: 'text/plain',
                headers: [
                  { name: 'Subject', value: 'We received your application' },
                  { name: 'From', value: 'jobs@example.com' },
                  { name: 'Message-ID', value: '<synthetic@example.com>' },
                ],
                body: {
                  data: Buffer.from(
                    'Thank you for applying for the Software Engineer role. We have received your application.',
                  ).toString('base64url'),
                },
              },
            };
      await route.fulfill({ json: body, headers });
    },
  );
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Settings' }).click();
  expect(googleRequests).toBe(0);
  expect(mailboxRequests).toBe(0);
  await page
    .getByLabel('Google OAuth client ID')
    .fill('synthetic.apps.googleusercontent.com');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(
    'Google authorisation is ready',
  );
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Connected.');
  await page.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Sync complete');
  await expect(page.getByText('1 new suggestions')).toBeVisible();
  await nav.getByRole('button', { name: 'Email updates' }).click();
  await expect(
    page.getByRole('region', { name: 'Email review queue' }),
  ).toContainText('Application acknowledgement');
  await expect(
    page.getByRole('region', { name: 'Email review queue' }),
  ).toContainText('1 pending');
  expect(googleRequests).toBe(1);
  expect(mailboxRequests).toBeGreaterThanOrEqual(3);
  const storage = await page.evaluate(() => JSON.stringify(localStorage));
  expect(storage).not.toContain('synthetic-token');
  await page.reload();
  await nav.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Connection state:')).toContainText(
    'disconnected',
  );
});
