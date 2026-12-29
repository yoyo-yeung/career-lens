import { useMemo, useState } from 'react';
import {
  csvFields,
  normalizeCsvRows,
  suggestMapping,
  type ColumnMapping,
  type CsvDocument,
  type CsvField,
} from '../domain/portability';
import {
  buildCsvPlan,
  type DuplicatePolicy,
  type RowDecision,
} from '../domain/csvImport';
import type { JobApplication } from '../domain/application';
import { repository, storageMessage } from './applicationContext';

const fieldLabel = (field: string) =>
  field
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (value) => value.toUpperCase());
const display = (value: unknown) =>
  Array.isArray(value) ? value.join(', ') : String(value ?? '—');

function RecordPreview({
  record,
  before,
}: {
  record: JobApplication;
  before?: JobApplication | undefined;
}) {
  return (
    <details className="record-preview">
      <summary>{before ? 'Review field changes' : 'View all fields'}</summary>
      <dl className="detail-grid">
        {csvFields.map((field) => (
          <div key={field}>
            <dt>{fieldLabel(field)}</dt>
            <dd className="preserved-text">
              {before &&
                JSON.stringify(before[field]) !==
                  JSON.stringify(record[field]) && (
                  <>
                    <span className="previous-value">
                      {display(before[field])}
                    </span>
                    <br />
                  </>
                )}
              {display(record[field])}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default function CsvImportWizard({
  document,
  existing,
  filename,
  onClose,
  onSuccess,
}: {
  document: CsvDocument;
  existing: JobApplication[];
  filename: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [mapping, setMapping] = useState<ColumnMapping>(() =>
    suggestMapping(document.columns),
  );
  const [step, setStep] = useState<'mapping' | 'review' | 'confirm'>('mapping');
  const [policy, setPolicy] = useState<DuplicatePolicy>('review');
  const [decisions, setDecisions] = useState<Record<number, RowDecision>>({});
  const [snapshot, setSnapshot] = useState(existing);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = useMemo(
    () => normalizeCsvRows(document, mapping),
    [document, mapping],
  );
  const plan = useMemo(
    () => buildCsvPlan(rows, snapshot, policy, decisions),
    [rows, snapshot, policy, decisions],
  );
  const requiredMapped =
    mapping.company !== undefined && mapping.jobTitle !== undefined;
  const ready =
    requiredMapped &&
    !plan.unresolved &&
    (!plan.invalid || skipInvalid) &&
    plan.changes.length > 0;
  function mapColumn(index: number, field: CsvField | '') {
    setMapping((previous) => {
      const next = { ...previous };
      for (const key of csvFields) if (next[key] === index) delete next[key];
      if (field) next[field] = index;
      return next;
    });
    setDecisions({});
    setSkipInvalid(false);
  }
  async function commit() {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await repository.commit(plan.changes, snapshot);
      onSuccess(
        `Imported ${plan.added} new and updated ${plan.updated} applications. ${plan.skipped} skipped, ${plan.invalid} invalid rows excluded.`,
      );
    } catch (error) {
      setError(storageMessage(error));
      setStep('review');
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      setSnapshot(await repository.list());
      setDecisions({});
      setPolicy('review');
      setSkipInvalid(false);
    } catch (error) {
      setError(storageMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="portability-workflow"
      aria-labelledby="csv-wizard-title"
    >
      <div className="workflow-heading">
        <div>
          <h3 id="csv-wizard-title">Import CSV</h3>
          <p className="file-name">
            {filename} · {document.rows.length} data rows
          </p>
        </div>
        <button className="secondary-button" disabled={busy} onClick={onClose}>
          Cancel import
        </button>
      </div>
      <ol className="workflow-steps" aria-label="Import steps">
        {(['Map columns', 'Review records', 'Confirm import'] as const).map(
          (label, index) => (
            <li
              key={label}
              aria-current={
                step === ['mapping', 'review', 'confirm'][index]
                  ? 'step'
                  : undefined
              }
            >
              {index + 1}. {label}
            </li>
          ),
        )}
      </ol>
      {step === 'mapping' && (
        <>
          <p>
            Suggested mappings are based on column names. Check the assignments
            and leave unrelated columns unmapped. Company and job title are
            required.
          </p>
          <div className="mapping-list">
            {document.columns.map((column, index) => {
              const selected =
                csvFields.find((field) => mapping[field] === index) ?? '';
              return (
                <div className="mapping-row" key={index}>
                  <div>
                    <strong>{column || 'Unnamed column ' + (index + 1)}</strong>
                    <p className="sample-value">
                      {document.rows[0]?.[index] || 'Empty sample'}
                    </p>
                  </div>
                  <label>
                    <span className="sr-only">
                      Map column {column || index + 1}
                    </span>
                    <select
                      aria-label={`Map column ${column || index + 1}`}
                      value={selected}
                      onChange={(event) =>
                        mapColumn(index, event.target.value as CsvField | '')
                      }
                    >
                      <option value="">Ignore column</option>
                      {csvFields.map((field) => (
                        <option
                          key={field}
                          value={field}
                          disabled={
                            mapping[field] !== undefined &&
                            mapping[field] !== index
                          }
                        >
                          {fieldLabel(field)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              );
            })}
          </div>
          {!requiredMapped && (
            <p role="alert" className="error-message">
              Map Company and Job Title to continue.
            </p>
          )}
          <button
            className="primary-button"
            disabled={!requiredMapped}
            onClick={() => setStep('review')}
          >
            Preview records
          </button>
        </>
      )}
      {step === 'review' && (
        <>
          <div className="review-summary">
            <span>{plan.added} new</span>
            <span>{plan.updated} updates</span>
            <span>{plan.skipped} skipped</span>
            <span>{plan.invalid} invalid</span>
            <span>{plan.unresolved} to review</span>
          </div>
          <label className="workflow-label">
            Potential duplicate handling
            <select
              aria-label="Potential duplicate handling"
              value={policy}
              onChange={(event) => {
                setPolicy(event.target.value as DuplicatePolicy);
                setDecisions({});
              }}
            >
              <option value="review">Review individually</option>
              <option value="skip">Skip potential duplicates</option>
              <option value="separate">Import separately</option>
              <option value="update">
                Update uniquely identified vacancies
              </option>
            </select>
          </label>
          <p>
            Company and role alone are only a possible match. Update existing
            records only after reviewing the matching vacancy. Blank or unmapped
            fields keep existing values. Previously saved original descriptions
            and capture evidence are preserved.
          </p>
          <div className="review-list">
            {plan.rows.map((row) => (
              <article key={row.number} className="review-row">
                <div className="review-row-heading">
                  <strong>
                    Row {row.number} ·{' '}
                    {row.record
                      ? row.record.company + ' — ' + row.record.jobTitle
                      : 'Invalid record'}
                  </strong>
                  <span className="tag">{row.outcome}</span>
                </div>
                {row.record && (
                  <p>
                    {row.record.status} ·{' '}
                    {row.record.jobReference ?? 'No job reference'} ·{' '}
                    {row.record.dateApplied ?? 'No application date'}
                  </p>
                )}
                {row.errors.length > 0 && (
                  <ul className="error-message">
                    {row.errors.map((error, index) => (
                      <li key={index}>{error}</li>
                    ))}
                  </ul>
                )}
                {(row.candidates.length > 0 || row.outcome === 'review') && (
                  <>
                    <div className="candidate-list">
                      {row.candidates.map((candidate) => (
                        <div key={candidate.record.id}>
                          <strong>
                            {candidate.record.company} ·{' '}
                            {candidate.record.jobTitle}
                            {candidate.record.deletedAt ? ' (deleted)' : ''}
                          </strong>
                          <p>{candidate.reasons.join('; ')}</p>
                          <p>
                            {candidate.record.jobReference ?? 'No reference'} ·{' '}
                            {candidate.record.jobUrl ?? 'No URL'} ·{' '}
                            {candidate.record.dateApplied ?? 'No date applied'}
                          </p>
                        </div>
                      ))}
                    </div>
                    <label className="workflow-label">
                      Decision for row {row.number}
                      <select
                        value={row.decision}
                        onChange={(event) =>
                          setDecisions((previous) => ({
                            ...previous,
                            [row.number]: event.target.value as RowDecision,
                          }))
                        }
                      >
                        <option value="review">Review individually</option>
                        <option value="skip">Skip</option>
                        <option value="separate">Import separately</option>
                        {row.candidates.map((candidate) => (
                          <option
                            key={candidate.record.id}
                            value={`update:${candidate.record.id}`}
                          >
                            Update {candidate.record.jobTitle} ·{' '}
                            {candidate.record.jobReference ??
                              candidate.record.dateApplied ??
                              candidate.record.id}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {row.record && (
                  <RecordPreview
                    record={row.after ?? row.record}
                    before={
                      row.candidates.find(
                        (candidate) =>
                          candidate.record.id === row.after?.id &&
                          row.outcome === 'update',
                      )?.record
                    }
                  />
                )}
              </article>
            ))}
          </div>
          {plan.invalid > 0 && (
            <label className="filter-check">
              <input
                type="checkbox"
                checked={skipInvalid}
                onChange={(event) => setSkipInvalid(event.target.checked)}
              />{' '}
              Exclude {plan.invalid} invalid rows and import valid rows only
            </label>
          )}
          <div className="workflow-actions">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => setStep('mapping')}
            >
              Back to mapping
            </button>
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => void refresh()}
            >
              Refresh duplicate review
            </button>
            <button
              className="primary-button"
              disabled={!ready || busy}
              onClick={() => setStep('confirm')}
            >
              Review import summary
            </button>
          </div>
        </>
      )}
      {step === 'confirm' && (
        <>
          <h4>Ready to import</h4>
          <p>
            {plan.added} new applications will be added, {plan.updated} existing
            applications explicitly updated, {plan.skipped} skipped and{' '}
            {plan.invalid} invalid rows excluded. Activity records will be
            created for every change.
          </p>
          <div className="workflow-actions">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => setStep('review')}
            >
              Back to review
            </button>
            <button
              className="primary-button"
              disabled={!ready || busy}
              onClick={() => void commit()}
            >
              {busy ? 'Importing…' : 'Confirm import'}
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </section>
  );
}
