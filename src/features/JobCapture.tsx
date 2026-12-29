import { useEffect, useRef, useState } from 'react';
import {
  extractionFields,
  summaryModeSchema,
  type SummaryMode,
} from '../domain/jobs/captureSchema';
import {
  parseCapture,
  type Capture,
  type ExtractedFields,
} from '../domain/jobs/source';
import type { ApplicationInput, JobApplication } from '../domain/application';
import { jobFixtures } from '../domain/jobs/fixtures';
import { jobServices, useAiSession } from './aiSession';
import { useWorkspacePreferences } from './useWorkspacePreferences';
import { processingError } from '../domain/jobs/jobExtractionService';
import ExtensionSetup from './ExtensionSetup';

const label = (field: string) =>
  field
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (value) => value.toUpperCase());
type CaptureReview = {
  draft: ApplicationInput;
  warnings: string[];
  fictional: boolean;
};
export default function JobCapture({
  onCapture,
}: {
  onCapture: (review: CaptureReview) => void;
}) {
  const { preferences } = useWorkspacePreferences();
  const apiKey = useAiSession((state) => state.apiKey);
  const [method, setMethod] = useState<Capture['method']>('manual');
  const [fictional, setFictional] = useState(false);
  const [raw, setRaw] = useState('');
  const [url, setUrl] = useState('');
  const [aiOverride, setAiOverride] = useState<boolean>();
  const [summaryOverride, setSummaryOverride] = useState<SummaryMode>();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<CaptureReview>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const useAI =
    preferences.aiEnabled && (aiOverride ?? preferences.aiExtraction);
  const mode = summaryOverride ?? preferences.summaryMode;
  const summaryMode = mode === 'ai' && !preferences.aiEnabled ? 'local' : mode;
  const needsConsent = preferences.aiEnabled && (useAI || summaryMode === 'ai');
  async function process() {
    if (busy || !raw.trim() || (needsConsent && !consent)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const capture = parseCapture(method, raw, url);
      const services = await jobServices(
        preferences.aiEnabled && (useAI || summaryMode === 'ai'),
        apiKey,
        preferences.openRouterModel,
      );
      const extraction = await services.extraction.extract(
        capture,
        { aiEnabled: preferences.aiEnabled, useAI },
        controller.signal,
      );
      const summary = await services.summarisation.summarise(
        capture.originalDescription ?? '',
        extraction.fields,
        summaryMode,
        preferences.aiEnabled,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const next: CaptureReview = {
        draft: {
          ...extraction.fields,
          company: extraction.fields.company ?? '',
          jobTitle: extraction.fields.jobTitle ?? '',
          originalDescription: capture.originalDescription,
          captureMethod: capture.method,
          extractionEvidence: extraction.evidence,
          generatedSummary: summary.summary,
          summaryMethod: summary.method,
        },
        warnings: [...extraction.warnings, ...summary.warnings],
        fictional,
      };
      setReview(next);
      onCapture(next);
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : 'Unable to process the advertisement.',
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className="capture-panel" aria-label="Job capture">
      <label className="workflow-label">
        Capture method
        <select
          value={method}
          disabled={busy}
          onChange={(event) => {
            setMethod(event.target.value as Capture['method']);
            setFictional(false);
            setRaw('');
            setError('');
            setReview(undefined);
            setConsent(false);
          }}
        >
          <option value="manual">Manual entry</option>
          <option value="paste">Paste description or HTML</option>
          <option value="json-ld">Import JobPosting JSON-LD</option>
          <option value="extension">Import extension capture</option>
        </select>
      </label>
      {method !== 'manual' && (
        <>
          <p>
            Paste the complete advertisement or a structured capture. The job
            URL is a reference to the vacancy.
          </p>
          <label className="workflow-label">
            Reference job URL (optional)
            <input
              type="url"
              value={url}
              disabled={busy}
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>
          <label className="workflow-label">
            {method === 'paste'
              ? 'Advertisement text or HTML'
              : method === 'json-ld'
                ? 'JobPosting JSON-LD'
                : 'Extension capture JSON'}
            <textarea
              rows={7}
              value={raw}
              disabled={busy}
              onChange={(event) => {
                setRaw(event.target.value);
                setConsent(false);
                setReview(undefined);
              }}
            />
          </label>
          {method === 'paste' && (
            <label className="workflow-label">
              Try a fictional advertisement
              <select
                disabled={busy}
                value=""
                onChange={(event) => {
                  const fixture = jobFixtures.find(
                    (item) => item.id === event.target.value,
                  );
                  if (fixture) {
                    setRaw(fixture.text);
                    setFictional(true);
                    setConsent(false);
                    setReview(undefined);
                  }
                }}
              >
                <option value="">Choose a demo example</option>
                {jobFixtures.map((fixture) => (
                  <option value={fixture.id} key={fixture.id}>
                    {fixture.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {method === 'extension' && (
            <div className="extension-import-hint">
              <ExtensionSetup />
              <p>
                Copy capture JSON from the CareerLens browser extension, then
                paste it here or choose its downloaded JSON file. Review the
                extracted data before saving.
              </p>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setError('');
                  if (!navigator.clipboard?.readText) {
                    setError(
                      'Clipboard access is unavailable. Paste the capture JSON into the text field manually.',
                    );
                    return;
                  }
                  void navigator.clipboard
                    .readText()
                    .then((value) => {
                      if (!value.trim()) {
                        setError(
                          'Clipboard is empty. Copy a capture from the extension first.',
                        );
                        return;
                      }
                      setRaw(value);
                      setConsent(false);
                      setReview(undefined);
                    })
                    .catch(() =>
                      setError(
                        'Clipboard access was denied. Paste the capture JSON into the text field manually.',
                      ),
                    );
                }}
              >
                Paste from clipboard
              </button>
            </div>
          )}
          {method !== 'paste' && (
            <label className="secondary-button file-action">
              Choose JSON file
              <input
                type="file"
                aria-label="Choose capture JSON file"
                accept=".json,.jsonld,application/json,application/ld+json"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file)
                    void file
                      .text()
                      .then((text) => {
                        setRaw(text);
                        setConsent(false);
                        setReview(undefined);
                      })
                      .catch(() => setError('Unable to read the file.'));
                }}
              />
            </label>
          )}
          <div className="form-grid">
            <label className="filter-check">
              <input
                type="checkbox"
                checked={useAI}
                disabled={busy || !preferences.aiEnabled}
                onChange={(event) => {
                  setAiOverride(event.target.checked);
                  setConsent(false);
                }}
              />{' '}
              Use AI extraction
            </label>
            <label className="workflow-label">
              Summarisation
              <select
                aria-label="Summarisation"
                value={summaryMode}
                disabled={busy}
                onChange={(event) => {
                  setSummaryOverride(
                    summaryModeSchema.parse(event.target.value),
                  );
                  setConsent(false);
                }}
              >
                <option value="disabled">Disabled</option>
                <option value="local">Local extractive</option>
                <option value="ai" disabled={!preferences.aiEnabled}>
                  AI-assisted
                </option>
              </select>
            </label>
          </div>
          {needsConsent && (
            <label className="filter-check">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(event) => setConsent(event.target.checked)}
              />{' '}
              I confirm this is a job advertisement and agree to send its text
              to OpenRouter.
            </label>
          )}
          <div className="workflow-actions">
            <button
              className="primary-button"
              type="button"
              disabled={busy || !raw.trim() || (needsConsent && !consent)}
              onClick={() => void process()}
            >
              {busy ? 'Processing…' : 'Extract and preview'}
            </button>
            {busy && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => request.current?.abort()}
              >
                Cancel processing
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="error-message">
              {error}
            </p>
          )}
        </>
      )}
      {review && (
        <section
          className="extraction-review"
          aria-label="Extracted field preview"
        >
          <h3>Extracted fields</h3>
          <p>
            Review suggestions and correct them in the application form below.
            Missing fields remain blank.
          </p>
          {review.warnings.length > 0 && (
            <ul className="capture-warnings">
              {review.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}
          <dl className="detail-grid">
            {extractionFields.map((field) => {
              const evidence = review.draft.extractionEvidence?.find(
                (item) => item.field === field,
              );
              const value = review.draft[field];
              const missing =
                value === undefined ||
                value === '' ||
                (Array.isArray(value) && !value.length);
              return (
                <div key={field}>
                  <dt>{label(field)}</dt>
                  <dd>
                    {missing ? (
                      <span className="missing-field">Missing</span>
                    ) : Array.isArray(value) ? (
                      value.join(', ')
                    ) : (
                      String(value)
                    )}
                    {evidence?.uncertain && (
                      <span className="tag uncertain-field"> Review</span>
                    )}
                    {evidence && (
                      <details>
                        <summary>{evidence.provider} evidence</summary>
                        <span className="preserved-text">
                          {evidence.evidence}
                        </span>
                      </details>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}
    </section>
  );
}

export function SummaryControls({
  source,
  fields,
  onSummary,
  disabled,
}: {
  source: () => string;
  fields: () => ExtractedFields;
  onSummary: (
    summary: string | undefined,
    method?: JobApplication['summaryMethod'],
  ) => void;
  disabled: boolean;
}) {
  const { preferences } = useWorkspacePreferences();
  const apiKey = useAiSession((state) => state.apiKey);
  const [override, setOverride] = useState<SummaryMode>();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const preferred =
    override ??
    (preferences.summaryMode === 'disabled'
      ? 'local'
      : preferences.summaryMode);
  const mode =
    preferred === 'ai' && !preferences.aiEnabled ? 'local' : preferred;
  async function regenerate() {
    if (busy || (mode === 'ai' && !consent)) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setMessage('');
    try {
      const services = await jobServices(
        preferences.aiEnabled && mode === 'ai',
        apiKey,
        preferences.openRouterModel,
      );
      const result = await services.summarisation.summarise(
        source(),
        fields(),
        mode,
        preferences.aiEnabled,
        request.signal,
      );
      if (!request.signal.aborted) {
        if (result.summary) onSummary(result.summary, result.method);
        setMessage(
          result.warnings.join(' ') ||
            'Summary regenerated. Review before saving.',
        );
      }
    } catch (error) {
      if (!request.signal.aborted) setMessage(processingError(error));
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="summary-controls">
      <label className="workflow-label">
        Summary generation method
        <select
          value={mode}
          disabled={busy || disabled}
          onChange={(event) => {
            setOverride(summaryModeSchema.parse(event.target.value));
            setConsent(false);
          }}
        >
          <option value="local">Local extractive</option>
          <option value="ai" disabled={!preferences.aiEnabled}>
            AI-assisted
          </option>
        </select>
      </label>
      {mode === 'ai' && (
        <label className="filter-check">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            disabled={busy || disabled}
          />{' '}
          I agree to send only the job advertisement to OpenRouter.
        </label>
      )}
      <div className="inline-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={disabled || busy || (mode === 'ai' && !consent)}
          onClick={() => void regenerate()}
        >
          {busy ? 'Generating…' : 'Regenerate summary'}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={disabled || busy}
          onClick={() => {
            onSummary(undefined);
            setMessage('Summary removed. Save to keep this change.');
          }}
        >
          Delete summary
        </button>
        {busy && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => controller.current?.abort()}
          >
            Cancel summary
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
