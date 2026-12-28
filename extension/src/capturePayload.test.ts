import { describe, expect, it } from 'vitest';
import { parseCapture } from '../../src/domain/jobs/source';
import {
  choosePosting,
  firstChoice,
  payloadForChoice,
  previewPayload,
  validateSnapshot,
} from './capturePayload';

const base = {
  url: 'https://example.test/vacancy?jobId=123',
  title: 'Fictional job',
  postings: [],
  pageText: '',
  selectionText: '',
  warnings: [],
};
const engineer = {
  '@type': 'JobPosting',
  title: 'Engineer',
  hiringOrganization: { name: 'Fictional Company', password: 'sensitive' },
  description: 'Job title: Engineer',
  oauthToken: 'sensitive',
};
const designer = {
  '@type': 'JobPosting',
  title: 'Designer',
  hiringOrganization: { name: 'Fictional Studio' },
  description: 'Job title: Designer',
};

describe('extension capture contract', () => {
  it('validates and shares structured extraction with the application, excluding unrelated properties', async () => {
    const snapshot = validateSnapshot({ ...base, postings: [engineer] });
    const choice = firstChoice(snapshot)!;
    const payload = payloadForChoice(snapshot, choice);
    expect(payload.description).toBe('Job title: Engineer');
    expect(payload.pageTitle).toBe(base.title);
    expect(JSON.stringify(payload)).not.toContain('sensitive');
    expect(payload.jobPosting).not.toHaveProperty('description');
    const preview = await previewPayload(payload);
    expect(preview.fields).toMatchObject({
      company: 'Fictional Company',
      jobTitle: 'Engineer',
      jobUrl: base.url,
    });
    expect(
      parseCapture('extension', JSON.stringify(payload)).originalDescription,
    ).toBe(payload.description);
  });

  it('requires one posting when multiple are found and avoids mixed descriptions', () => {
    const snapshot = {
      ...base,
      postings: [engineer, designer],
      pageText: 'Both jobs',
      selectionText: 'Selected job',
    };
    expect(firstChoice(snapshot)).toBeUndefined();
    expect(() =>
      payloadForChoice(snapshot, { textSource: 'visible' }),
    ).toThrow();
    const payload = payloadForChoice(snapshot, choosePosting(snapshot, 1));
    expect(payload.description).toBe('Job title: Designer');
    expect(JSON.stringify(payload)).not.toContain('Engineer');
    expect(
      payloadForChoice(snapshot, { textSource: 'selection' }).jobPosting,
    ).toBeUndefined();
  });

  it('uses selection and visible text without metadata and refuses empty or malformed payloads', () => {
    const visible = { ...base, pageText: 'Job title: Analyst' };
    expect(payloadForChoice(visible, firstChoice(visible)!).description).toBe(
      visible.pageText,
    );
    const selection = { ...visible, selectionText: 'Job title: Developer' };
    expect(
      payloadForChoice(selection, firstChoice(selection)!).description,
    ).toBe(selection.selectionText);
    expect(firstChoice(base)).toBeUndefined();
    expect(() => payloadForChoice(base, { textSource: 'visible' })).toThrow();
    expect(() =>
      validateSnapshot({ ...base, url: 'javascript:alert(1)' }),
    ).toThrow();
    expect(() =>
      validateSnapshot({
        ...base,
        url: 'https://example.test/job?token=secret',
      }),
    ).toThrow();
    expect(() =>
      validateSnapshot({ ...base, postings: [{ '@type': 'Person' }] }),
    ).toThrow();
    expect(() =>
      parseCapture(
        'extension',
        '{"type":"careerlens-job-capture","version":9,"description":"test"}',
      ),
    ).toThrow();
    expect(() =>
      parseCapture(
        'extension',
        '{"type":"careerlens-job-capture","version":1,"url":"javascript:alert(1)","description":"test"}',
      ),
    ).toThrow();
    expect(() =>
      parseCapture(
        'extension',
        '{"type":"careerlens-job-capture","version":1,"source":"email","description":"test"}',
      ),
    ).toThrow();
  });

  it('rejects recognizable mailbox content from selected text', () => {
    const snapshot = {
      ...base,
      selectionText: 'From: user\nSubject: private mail\nMessage',
    };
    expect(() =>
      payloadForChoice(snapshot, { textSource: 'selection' }),
    ).toThrow('mailbox');
  });
});
