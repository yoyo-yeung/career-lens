import { expect, test, chromium, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { capturePolicy } from '../src/capturePolicy';
import { readPageSnapshot } from '../src/readPage';
import {
  choosePosting,
  firstChoice,
  payloadForChoice,
  previewPayload,
  validateSnapshot,
} from '../src/capturePayload';

const fixture = (name: string) => '/extension/tests/fixtures/' + name + '.html';
async function capture(page: Page) {
  return validateSnapshot(await page.evaluate(readPageSnapshot, capturePolicy));
}

test('structured metadata takes priority and unrelated or sensitive content is excluded', async ({
  page,
}) => {
  await page.goto(
    fixture('structured') + '?jobId=123&token=private-token#secret',
  );
  const snapshot = await capture(page);
  expect(snapshot.title).toBe('Software Engineer | Fictional Lantern Lab');
  expect(snapshot.url).toMatch(/\?jobId=123$/);
  expect(snapshot.postings).toHaveLength(1);
  const serialized = JSON.stringify(snapshot);
  for (const unwanted of [
    'fixture-secret',
    'fixture-password',
    'private-token',
    'private@example.test',
    'Unrelated Private Person',
    'Hidden private content',
    'Hidden secret',
    'Applicant draft private data',
    'Unrelated recommendations',
    'Unrelated footer',
    'candidate@example.test',
    'window.__injected',
  ]) {
    expect(serialized).not.toContain(unwanted);
  }
  const choice = firstChoice(snapshot)!;
  expect(choice.textSource).toBe('metadata');
  const payload = payloadForChoice(snapshot, choice);
  expect(payload.description).toContain('Build accessible software.');
  const result = await previewPayload(payload);
  expect(result.fields).toMatchObject({
    company: 'Fictional Lantern Lab',
    jobTitle: 'Software Engineer',
    jobReference: 'LL-100',
    salaryMin: 45000,
    salaryMax: 55000,
    salaryCurrency: 'GBP',
    salaryPeriod: 'Annual',
    workingArrangement: 'Remote',
  });
  expect(
    await page.evaluate(
      () => (window as Window & { __injected?: boolean }).__injected,
    ),
  ).toBeUndefined();
});

test('visible content and selection capture work without metadata', async ({
  page,
}) => {
  await page.goto(fixture('visible'));
  const snapshot = await capture(page);
  expect(snapshot.postings).toHaveLength(0);
  expect(snapshot.pageText).toContain('Company: Fictional Studio');
  expect(snapshot.pageText).not.toContain('Unrelated profile');
  expect(snapshot.pageText).not.toContain('Do not capture');
  expect(snapshot.pageText).not.toContain('private-password');
  expect(firstChoice(snapshot)?.textSource).toBe('visible');
  await page.locator('#selectable').evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  const selected = await capture(page);
  expect(selected.selectionText).toBe(
    'Required skills: design systems, accessibility',
  );
  expect(payloadForChoice(selected, firstChoice(selected)!).description).toBe(
    selected.selectionText,
  );
});

test('multiple postings require one choice, malformed metadata is ignored, and dynamic content is captured on refresh', async ({
  page,
}) => {
  await page.goto(fixture('multiple'));
  const snapshot = await capture(page);
  expect(snapshot.postings).toHaveLength(2);
  expect(snapshot.pageText).toBe('');
  expect(snapshot.warnings).toContain('Malformed JSON-LD was skipped.');
  expect(firstChoice(snapshot)).toBeUndefined();
  const second = payloadForChoice(snapshot, choosePosting(snapshot, 1));
  expect(second.description).toBe('Designer description for Beta only');
  expect(JSON.stringify(second)).not.toContain('Fictional Alpha');
  await page.goto(fixture('dynamic'));
  expect(firstChoice(await capture(page))).toBeUndefined();
  await page.getByRole('button', { name: 'Render vacancy' }).click();
  expect((await capture(page)).pageText).toContain(
    'Company: Fictional Dynamic Co',
  );
});

test('captures the full editorial career article instead of a short metadata teaser', async ({
  page,
}) => {
  await page.goto(fixture('editorial-career'));
  const snapshot = await capture(page);
  expect(snapshot.postings).toHaveLength(1);
  expect(snapshot.pageText).toContain(
    'Develop accessible interfaces and robust backend services.',
  );
  expect(snapshot.pageText).toContain(
    'Experience building web applications with TypeScript.',
  );
  expect(snapshot.pageText).not.toContain('Recommended reading');
  expect(snapshot.pageText).not.toContain('Unrelated sidebar');
  expect(firstChoice(snapshot)).toEqual({
    postingIndex: 0,
    textSource: 'visible',
  });
  const payload = payloadForChoice(snapshot, firstChoice(snapshot)!);
  expect(payload.description).toBe(snapshot.pageText);
  expect((await previewPayload(payload)).fields).toMatchObject({
    company: 'Fictional Grove Labs',
    jobTitle: 'Fullstack Engineer',
  });
  await page
    .locator('script[type="application/ld+json"]')
    .evaluate((element) => element.remove());
  const withoutMetadata = await capture(page);
  expect(withoutMetadata.postings).toHaveLength(0);
  expect(firstChoice(withoutMetadata)?.textSource).toBe('visible');
  expect(withoutMetadata.pageText).toBe(snapshot.pageText);
});

test('unsupported pages require selected text and input selections are ignored', async ({
  page,
}) => {
  await page.goto(fixture('unsupported'));
  const snapshot = await capture(page);
  expect(firstChoice(snapshot)).toBeUndefined();
  await page.locator('#private').evaluate((element: HTMLTextAreaElement) => {
    element.focus();
    element.select();
  });
  expect((await capture(page)).selectionText).toBe('');
  await page.locator('#selectable').evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  const selected = await capture(page);
  expect(selected.selectionText).toBe('A user-selected excerpt.');
});

test('popup copies and downloads one capture and the app imports it only after review', async ({
  page,
  context,
}) => {
  await page.goto(fixture('multiple'));
  const snapshot = await capture(page);
  const popup = await context.newPage();
  await popup.addInitScript((value) => {
    const testWindow = window as Window & { copiedCapture?: string };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          testWindow.copiedCapture = text;
        },
      },
    });
    const api = {
      tabs: { query: async () => [{ id: 42, url: value.url }] },
      scripting: {
        executeScript: async (options: {
          target: { tabId: number };
          world: string;
        }) => {
          if (options.target.tabId !== 42 || options.world !== 'ISOLATED')
            throw new Error('Unexpected capture scope');
          return [{ result: value }];
        },
      },
    };
    if (window.chrome) Object.assign(window.chrome, api);
    else
      Object.defineProperty(window, 'chrome', {
        configurable: true,
        value: api,
      });
  }, snapshot);
  await popup.goto('/extension/dist/index.html');
  await expect(popup.getByLabel('Choose one vacancy')).toBeVisible();
  await expect(
    popup.getByRole('button', { name: 'Copy capture JSON' }),
  ).toHaveCount(0);
  await popup.getByLabel('Choose one vacancy').selectOption('1');
  await expect(
    popup.getByRole('region', { name: 'Capture preview' }),
  ).toContainText('Fictional Beta');
  await popup.getByRole('button', { name: 'Copy capture JSON' }).click();
  await expect(popup.getByRole('status')).toContainText('Capture copied');
  const copied = await popup.evaluate(
    () => (window as Window & { copiedCapture?: string }).copiedCapture,
  );
  expect(copied).toBeTruthy();
  const downloadPromise = popup.waitForEvent('download');
  await popup.getByRole('button', { name: 'Download JSON' }).click();
  const downloaded = await downloadPromise;
  expect(await readFile(await downloaded.path(), 'utf8')).toBe(copied);
  expect(copied).not.toContain('Fictional Alpha');

  await page.goto('/');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Applications' })
    .click();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Capture method').selectOption('extension');
  await page.getByLabel('Extension capture JSON').fill(copied!);
  await page.getByRole('button', { name: 'Extract and preview' }).click();
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue(
    'Fictional Beta',
  );
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(
    'Designer',
  );
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(page.getByText('0 of 0 applications')).toBeVisible();
  await page.getByRole('button', { name: 'New application' }).click();
  await page.getByLabel('Capture method').selectOption('extension');
  await page.getByLabel('Choose capture JSON file').setInputFiles({
    name: downloaded.suggestedFilename(),
    mimeType: 'application/json',
    buffer: Buffer.from(copied!),
  });
  await page.getByRole('button', { name: 'Extract and preview' }).click();
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue(
    'Fictional Beta',
  );
  await page.getByRole('button', { name: 'Save application' }).click();
  await expect(
    page.getByRole('button', { name: 'Designer', exact: true }),
  ).toBeVisible();
});

test('built manifest loads as an unpacked extension with minimal permissions', async ({
  baseURL,
}) => {
  const path = fileURLToPath(new URL('../dist', import.meta.url));
  const manifest = JSON.parse(await readFile(path + '/manifest.json', 'utf8'));
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions).toEqual(['activeTab', 'scripting']);
  expect(manifest).not.toHaveProperty('host_permissions');
  expect(manifest).not.toHaveProperty('background');
  expect(manifest).not.toHaveProperty('externally_connectable');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + path,
      '--load-extension=' + path,
      '--enable-unsafe-extension-debugging',
    ],
  });
  try {
    const tab = context.pages()[0] ?? (await context.newPage());
    await tab.goto(baseURL + fixture('structured'));
    const session = await context.newCDPSession(tab);
    const browserSession = await context.browser()?.newBrowserCDPSession();
    const { extensions } = await (browserSession ?? session).send(
      'Extensions.getExtensions',
    );
    const extension = extensions.find((item) => item.name === manifest.name);
    expect(extension?.enabled).toBe(true);
    // The extension devtools action uses the browser's activeTab grant, mirroring
    // the toolbar click instead of granting the extension persistent host access.
    const { targetInfo } = await session.send('Target.getTargetInfo');
    const control = browserSession ?? session;
    const { targetInfos } = await control.send('Target.getTargets', {
      filter: [{ type: 'tab', exclude: false }, { exclude: true }],
    });
    const tabTarget =
      targetInfos.find((target) => target.url === tab.url()) ??
      targetInfos.find(
        (target) => target.browserContextId === targetInfo.browserContextId,
      );
    expect(
      tabTarget,
      JSON.stringify(
        targetInfos.map((target) => ({ type: target.type, url: target.url })),
      ),
    ).toBeDefined();
    await control.send('Extensions.triggerAction', {
      id: extension!.id,
      targetId: tabTarget!.targetId,
    });
    const extensionUrl = 'chrome-extension://' + extension!.id + '/index.html';
    let popupTargetId = '';
    await expect
      .poll(
        async () => {
          const { targetInfos } = await control.send('Target.getTargets', {
            filter: [{}],
          });
          popupTargetId =
            targetInfos.find((target) => target.url === extensionUrl)
              ?.targetId ?? '';
          return (
            popupTargetId ||
            JSON.stringify(
              targetInfos.map((target) => ({
                type: target.type,
                url: target.url,
              })),
            )
          );
        },
        { timeout: 6000 },
      )
      .not.toMatch(/^\[/);
    const { sessionId } = await control.send('Target.attachToTarget', {
      targetId: popupTargetId,
      flatten: false,
    });
    let messageId = 0;
    async function popupText() {
      const id = ++messageId;
      return new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => {
          control.off('Target.receivedMessageFromTarget', receive);
          reject(new Error('Popup evaluation timed out'));
        }, 3000);
        function receive(event: { sessionId: string; message: string }) {
          if (event.sessionId !== sessionId) return;
          const reply = JSON.parse(event.message);
          if (reply.id !== id) return;
          clearTimeout(timeout);
          control.off('Target.receivedMessageFromTarget', receive);
          if (reply.error) reject(new Error(reply.error.message));
          else resolve(String(reply.result?.result?.value ?? ''));
        }
        control.on('Target.receivedMessageFromTarget', receive);
        void control
          .send('Target.sendMessageToTarget', {
            sessionId,
            message: JSON.stringify({
              id,
              method: 'Runtime.evaluate',
              params: {
                expression: `document.querySelector('[aria-label="Capture preview"]')?.textContent ?? ''`,
                returnByValue: true,
              },
            }),
          })
          .catch((error) => {
            clearTimeout(timeout);
            control.off('Target.receivedMessageFromTarget', receive);
            reject(error);
          });
      });
    }
    await expect
      .poll(popupText, { timeout: 6000 })
      .toContain('Fictional Lantern Lab');
    await expect.poll(popupText).toContain('Software Engineer');
  } finally {
    await context.close();
  }
});
