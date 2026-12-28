import { useEffect, useRef, useState } from 'react';
import { Clipboard, Download, RefreshCw, Target, FileText } from 'lucide-react';
import { captureActiveTab } from './browserCapture';
import {
  choosePosting,
  firstChoice,
  payloadForChoice,
  postingLabel,
  previewPayload,
  type CaptureChoice,
  type TextSource,
} from './capturePayload';
import type { PageSnapshot } from './readPage';
import type { Extraction } from '../../src/domain/jobs/source';
import type { ExtensionCapturePayload } from '../../src/domain/jobs/source';

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Capture failed. Please try again.';
}
function saveJson(payload: string) {
  const url = URL.createObjectURL(
    new Blob([payload], { type: 'application/json;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'careerlens-job-capture.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Popup() {
  const [snapshot, setSnapshot] = useState<PageSnapshot>();
  const [choice, setChoice] = useState<CaptureChoice>();
  const [payload, setPayload] = useState<ExtensionCapturePayload>();
  const [preview, setPreview] = useState<Extraction>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [showJson, setShowJson] = useState(false);
  const jsonRef = useRef<HTMLTextAreaElement>(null);
  const request = useRef({ generation: 0 });
  const json = payload ? JSON.stringify(payload, null, 2) : '';
  function selectChoice(next: CaptureChoice | undefined) {
    setPayload(undefined);
    setPreview(undefined);
    setChoice(next);
  }

  async function refresh() {
    const generation = ++request.current.generation;
    setLoading(true);
    setError('');
    setStatus('');
    setSnapshot(undefined);
    setChoice(undefined);
    setPayload(undefined);
    setPreview(undefined);
    setShowJson(false);
    try {
      const captured = await captureActiveTab();
      if (request.current.generation !== generation) return;
      setSnapshot(captured);
      setChoice(firstChoice(captured));
    } catch (error) {
      if (request.current.generation === generation) setError(message(error));
    } finally {
      if (request.current.generation === generation) setLoading(false);
    }
  }
  useEffect(() => {
    const counter = request.current;
    void refresh();
    return () => {
      counter.generation++;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setPayload(undefined);
    setPreview(undefined);
    setStatus('');
    setShowJson(false);
    if (snapshot && choice) {
      setError('');
      try {
        const next = payloadForChoice(snapshot, choice);
        void previewPayload(next)
          .then((extraction) => {
            if (active) {
              setPayload(next);
              setPreview(extraction);
            }
          })
          .catch((error) => {
            if (active) setError(message(error));
          });
      } catch (error) {
        setError(message(error));
      }
    }
    return () => {
      active = false;
    };
  }, [snapshot, choice]);

  async function copy() {
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setStatus(
        'Capture copied. Open CareerLens → Applications → New application → Import extension capture, then paste and review.',
      );
    } catch {
      setShowJson(true);
      setStatus(
        'Clipboard access was unavailable. Select the JSON below and copy it manually, or download the JSON file.',
      );
      requestAnimationFrame(() => {
        jsonRef.current?.focus();
        jsonRef.current?.select();
      });
    }
  }
  function download() {
    if (!json) return;
    saveJson(json);
    setStatus(
      'JSON download started. Import the file from CareerLens → Applications → New application → Import extension capture.',
    );
  }
  const structured =
    choice?.postingIndex === undefined
      ? undefined
      : snapshot?.postings[choice.postingIndex];
  const visibleAvailable = Boolean(
    snapshot?.pageText && snapshot.postings.length <= 1,
  );

  return (
    <main className="popup">
      <header>
        <div className="brand">
          <span className="brand-icon">
            <Target size={21} aria-hidden="true" />
          </span>
          <div>
            <h1>CareerLens</h1>
            <p>Job capture</p>
          </div>
        </div>
        <button
          className="icon-button"
          onClick={() => void refresh()}
          disabled={loading}
          aria-label="Refresh capture"
          title="Read the current tab again"
        >
          <RefreshCw size={19} />
        </button>
      </header>
      <p className="intro">
        Capture a vacancy from the current tab. Review the content before
        copying or downloading it.
      </p>
      {loading && (
        <p role="status" className="notice">
          Reading current tab…
        </p>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {snapshot && (
        <>
          <section className="page-reference">
            <FileText size={18} aria-hidden="true" />
            <div>
              <strong>{snapshot.title || 'Untitled page'}</strong>
              <p>{snapshot.url}</p>
            </div>
          </section>
          {snapshot.warnings.length > 0 && (
            <ul className="warnings">
              {snapshot.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          {snapshot.postings.length > 1 && (
            <label className="control">
              Choose one vacancy
              <select
                aria-label="Choose one vacancy"
                value={
                  choice?.postingIndex === undefined
                    ? choice?.textSource === 'selection'
                      ? 'selection'
                      : ''
                    : String(choice.postingIndex)
                }
                onChange={(event) => {
                  const value = event.target.value;
                  selectChoice(
                    value === ''
                      ? undefined
                      : value === 'selection'
                        ? { textSource: 'selection' }
                        : choosePosting(snapshot, Number(value)),
                  );
                }}
              >
                <option value="">Select a job posting</option>
                {snapshot.postings.map((posting, index) => (
                  <option key={index} value={String(index)}>
                    {postingLabel(posting, index)}
                  </option>
                ))}
                {snapshot.selectionText && (
                  <option value="selection">Selected text only</option>
                )}
              </select>
            </label>
          )}
          {snapshot.postings.length === 1 && (
            <p className="source-badge">JobPosting metadata detected</p>
          )}
          {choice && (
            <label className="control">
              Description source
              <select
                aria-label="Description source"
                value={choice.textSource}
                onChange={(event) =>
                  selectChoice({
                    ...choice,
                    textSource: event.target.value as TextSource,
                  })
                }
              >
                {structured && (
                  <option value="metadata">
                    {structured.description
                      ? 'Structured job description'
                      : 'Structured metadata only'}
                  </option>
                )}
                {visibleAvailable && (
                  <option value="visible">Visible job content</option>
                )}
                {snapshot.selectionText && (
                  <option value="selection">Selected text</option>
                )}
              </select>
            </label>
          )}
          {choice && payload && preview && (
            <>
              <section className="preview" aria-label="Capture preview">
                <h2>Capture preview</h2>
                <dl>
                  {(
                    [
                      'jobTitle',
                      'company',
                      'jobReference',
                      'location',
                      'workingArrangement',
                      'employmentType',
                      'salaryMin',
                      'salaryMax',
                      'salaryCurrency',
                      'salaryPeriod',
                    ] as const
                  ).map((field) => (
                    <div key={field}>
                      <dt>{field.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
                      <dd>{preview.fields[field] ?? 'Unknown'}</dd>
                    </div>
                  ))}
                </dl>
                {preview.warnings.length > 0 && (
                  <ul className="warnings">
                    {preview.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                )}
                <label className="control">
                  Captured description
                  <textarea
                    readOnly
                    rows={7}
                    value={payload.description ?? ''}
                    placeholder="No job description supplied"
                  />
                </label>
                <p className="muted">
                  The structured data and reference URL will accompany this
                  description. You can correct suggested fields in CareerLens.
                </p>
                <button
                  className="text-button"
                  onClick={() => setShowJson(!showJson)}
                  aria-expanded={showJson}
                >
                  {showJson ? 'Hide structured JSON' : 'View structured JSON'}
                </button>
                {showJson && (
                  <label className="control">
                    Capture JSON
                    <textarea ref={jsonRef} readOnly rows={7} value={json} />
                  </label>
                )}
              </section>
              <div className="actions">
                <button className="primary" onClick={() => void copy()}>
                  <Clipboard size={17} /> Copy capture JSON
                </button>
                <button className="secondary" onClick={download}>
                  <Download size={17} /> Download JSON
                </button>
              </div>
            </>
          )}
          {!choice && snapshot.postings.length <= 1 && (
            <p className="notice">
              Select the job description on the original page, then reopen the
              extension.
            </p>
          )}
        </>
      )}
      {status && (
        <p role="status" className="notice">
          {status}
        </p>
      )}
      <footer>
        To import, open CareerLens → Applications → New application → Import
        extension capture. Paste the JSON or choose the downloaded file, then
        confirm the application.
      </footer>
    </main>
  );
}
