import JobCapture, { SummaryControls } from './JobCapture';
import { extractedFieldsSchema } from '../domain/jobs/source';
import { exportCsv } from '../domain/portability';
import { download } from './download';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowDownUp,
  CalendarClock,
  Columns3,
  ExternalLink,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import {
  applicationInputSchema,
  duplicates,
  duplicateVacancyEvidence,
  followUpDue,
  localDate,
  queryApplications,
  statuses,
  type ApplicationInput,
  type ApplicationActivity,
  type JobApplication,
  type SortField,
  type Status,
} from '../domain/application';
import type { UndoReceipt } from '../domain/applicationService';
import { repository, service, storageMessage } from './applicationContext';
import { useNavigation } from '../state/navigation';
import { useWorkspacePreferences } from './useWorkspacePreferences';
import {
  queueLabels,
  queueRecords,
  queueSchema,
  savedFilterSchema,
  type ApplicationQueue,
  type SavedFilter,
} from '../domain/productivity';
import { matchSkills } from '../domain/skills';

function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="drawer-title"
      onCancel={close}
    >
      <header className="drawer-header">
        <h2 id="drawer-title">{title}</h2>
        <button
          className="icon-button"
          aria-label="Close details"
          onClick={close}
        >
          <X size={22} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

const textFields = [
  ['jobUrl', 'Job URL', 'url'],
  ['dateApplied', 'Date applied', 'date'],
  ['followUpDate', 'Follow-up date', 'date'],
  ['interviewDate', 'Interview date', 'date'],
  ['assessmentDeadline', 'Assessment deadline', 'date'],
  ['jobReference', 'Job reference', 'text'],
  ['location', 'Location', 'text'],
  ['employmentType', 'Employment type', 'text'],
  ['experienceLevel', 'Experience level', 'text'],
  ['visaSponsorship', 'Visa sponsorship', 'text'],
  ['applicationSource', 'Application source', 'text'],
  ['deadline', 'Application deadline', 'date'],
  ['cvVersion', 'CV version', 'text'],
  ['recruiterContact', 'Recruiter contact', 'text'],
  ['salaryMin', 'Advertised minimum salary', 'number'],
  ['salaryMax', 'Advertised maximum salary', 'number'],
  ['salaryCurrency', 'Salary currency (e.g. GBP)', 'text'],
  ['expectedSalary', 'Personal expected salary', 'number'],
  ['expectedSalaryCurrency', 'Personal salary currency (optional)', 'text'],
] as const;
const multiFields = [
  ['requiredSkills', 'Required skills'],
  ['desirableSkills', 'Desirable skills'],
  ['tags', 'Tags'],
] as const;
const longFields = [
  ['originalDescription', 'Original job description'],
  ['generatedSummary', 'Generated summary'],
  ['notes', 'Notes'],
] as const;

function StatusSelect({
  value,
  onChange,
  label,
}: {
  value: Status;
  onChange: (value: Status) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as Status)}
    >
      {statuses.map((status) => (
        <option key={status}>{status}</option>
      ))}
    </select>
  );
}

function ApplicationForm({
  record,
  records,
  save,
  close,
}: {
  record?: JobApplication | undefined;
  records: JobApplication[];
  save: (input: ApplicationInput, fictional: boolean) => Promise<void>;
  close: () => void;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmedDuplicate, setConfirmedDuplicate] = useState(false);
  const [fictional, setFictional] = useState(record?.fictional ?? false);
  const [draft, setDraft] = useState<ApplicationInput | undefined>(record);
  const [revision, setRevision] = useState(0);
  const [company, setCompany] = useState(record?.company ?? '');
  const [recruiter, setRecruiter] = useState(record?.recruiterContact ?? '');
  const [potential, setPotential] = useState<JobApplication[]>([]);
  const reusable = useMemo(
    () =>
      [
        ...new Map(
          records
            .filter(
              (item) =>
                !item.deletedAt && !item.fictional && item.recruiterContact,
            )
            .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
            .map((item) => [item.company + '\0' + item.recruiterContact, item]),
        ).values(),
      ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [records],
  );
  const companies = useMemo(
    () =>
      [
        ...new Set(
          records
            .filter((item) => !item.deletedAt && !item.fictional)
            .map((item) => item.company),
        ),
      ].sort(),
    [records],
  );
  function updatePotential() {
    if (!formRef.current) return;
    const data = new FormData(formRef.current);
    setPotential(
      duplicates(
        {
          company: String(data.get('company') ?? ''),
          jobTitle: String(data.get('jobTitle') ?? ''),
          jobUrl: String(data.get('jobUrl') ?? ''),
          jobReference: String(data.get('jobReference') ?? ''),
        },
        records,
        record?.id,
      ),
    );
  }
  const [summary, setSummary] = useState(record?.generatedSummary ?? '');
  const [summaryMethod, setSummaryMethod] = useState<
    JobApplication['summaryMethod']
  >(record?.summaryMethod);
  const formRef = useRef<HTMLFormElement>(null);
  const preservedSource =
    (draft?.captureMethod || record) && draft?.originalDescription !== undefined
      ? draft.originalDescription
      : undefined;
  function currentSource() {
    return (
      preservedSource ??
      String(
        formRef.current
          ? (new FormData(formRef.current).get('originalDescription') ?? '')
          : '',
      )
    );
  }
  function currentFields() {
    const values = formRef.current
      ? Object.fromEntries(new FormData(formRef.current))
      : {};
    const fields = extractedFieldsSchema.safeParse({
      company:
        typeof values.company === 'string' && values.company.trim()
          ? values.company
          : undefined,
      jobTitle:
        typeof values.jobTitle === 'string' && values.jobTitle.trim()
          ? values.jobTitle
          : undefined,
      location:
        typeof values.location === 'string' ? values.location : undefined,
      workingArrangement: values.workingArrangement || undefined,
      employmentType:
        typeof values.employmentType === 'string'
          ? values.employmentType
          : undefined,
      requiredSkills:
        typeof values.requiredSkills === 'string'
          ? values.requiredSkills
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean)
          : undefined,
      desirableSkills:
        typeof values.desirableSkills === 'string'
          ? values.desirableSkills
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean)
          : undefined,
    });
    return fields.success ? fields.data : {};
  }
  function updateSummary(
    value: string | undefined,
    method?: JobApplication['summaryMethod'],
  ) {
    setSummary(value ?? '');
    setSummaryMethod(method);
    setConfirmedDuplicate(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input: Record<string, unknown> = {};
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string' && value.trim()) input[key] = value;
    }
    for (const [key, , type] of textFields)
      if (type === 'number' && input[key] !== undefined)
        input[key] = Number(input[key]);
    for (const [key] of multiFields) {
      const raw = String(input[key] ?? '');
      input[key] =
        raw === draft?.[key]?.join(', ')
          ? draft[key]
          : raw
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean);
    }
    if (preservedSource !== undefined)
      input.originalDescription = preservedSource;
    if (draft?.captureMethod) input.captureMethod = draft.captureMethod;
    else if (!record) input.captureMethod = 'manual';
    if (draft?.extractionEvidence)
      input.extractionEvidence = draft.extractionEvidence;
    if (summary.trim()) {
      input.generatedSummary = summary;
      if (summaryMethod) input.summaryMethod = summaryMethod;
    } else {
      delete input.generatedSummary;
    }
    for (const field of ['salaryCurrency', 'expectedSalaryCurrency'])
      if (typeof input[field] === 'string')
        input[field] = input[field].toUpperCase();
    const validated = applicationInputSchema.safeParse(input);
    if (!validated.success) {
      setError(validated.error.issues.map((issue) => issue.message).join('. '));
      return;
    }
    const values = validated.data;
    const matches = duplicates(values, records, record?.id);
    if (matches.length && !confirmedDuplicate) {
      setError(
        'Possible duplicate: ' +
          matches
            .map(
              (match) =>
                match.company +
                ' · ' +
                match.jobTitle +
                ' (' +
                duplicateVacancyEvidence(values, match).reasons.join('; ') +
                ')',
            )
            .join(', ') +
          '. Save again to confirm.',
      );
      setConfirmedDuplicate(true);
      return;
    }
    setPending(true);
    setError('');
    try {
      await save(values, fictional);
    } catch (error) {
      setError(storageMessage(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal
      title={record ? 'Edit application' : 'New application'}
      close={close}
    >
      {!record && (
        <JobCapture
          onCapture={({ draft: captured, fictional: sample }) => {
            setFictional(sample);
            setDraft(captured);
            setCompany(captured.company ?? '');
            setRecruiter(captured.recruiterContact ?? '');
            setPotential(duplicates(captured, records));
            setRevision((previous) => previous + 1);
            updateSummary(captured.generatedSummary, captured.summaryMethod);
            setError('');
          }}
        />
      )}
      <form
        key={revision}
        ref={formRef}
        className="application-form"
        onSubmit={submit}
        onChange={() => {
          setConfirmedDuplicate(false);
          setError('');
          updatePotential();
        }}
      >
        <p className="capture-hint">
          Company and job title are required to save. Use Unknown if the
          advertisement does not identify them.
        </p>
        {!record && (
          <label className="filter-check">
            <input
              type="checkbox"
              checked={fictional}
              onChange={(event) => setFictional(event.target.checked)}
            />{' '}
            Fictional example (excluded from real analytics by default)
          </label>
        )}
        {!record && reusable.length > 0 && (
          <label>
            Reuse company and recruiter
            <select
              aria-label="Reuse company and recruiter"
              value=""
              onChange={(event) => {
                const chosen = reusable.find(
                  (item) => item.id === event.target.value,
                );
                if (chosen) {
                  setCompany(chosen.company);
                  setRecruiter(chosen.recruiterContact ?? '');
                  setConfirmedDuplicate(false);
                }
              }}
            >
              <option value="">Choose a previous contact</option>
              {reusable.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.company} · {item.recruiterContact}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="form-grid">
          <label>
            Company{' '}
            <input
              name="company"
              required
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              list="known-companies"
              autoFocus
            />
          </label>
          <datalist id="known-companies">
            {companies.map((company) => (
              <option value={company} key={company} />
            ))}
          </datalist>
          <label>
            Job title{' '}
            <input name="jobTitle" required defaultValue={draft?.jobTitle} />
          </label>
          <label>
            Status{' '}
            <select name="status" defaultValue={draft?.status ?? 'Saved'}>
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <label>
            Working arrangement{' '}
            <select
              name="workingArrangement"
              defaultValue={draft?.workingArrangement ?? ''}
            >
              <option value="">Unknown</option>
              {['On-site', 'Hybrid', 'Remote'].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {textFields.map(([key, label, type]) => (
            <label key={key}>
              {label}
              <input
                name={key}
                type={type}
                placeholder={
                  key === 'expectedSalaryCurrency'
                    ? 'Use salary currency'
                    : undefined
                }
                {...(key === 'recruiterContact'
                  ? {
                      value: recruiter,
                      onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                        setRecruiter(event.target.value),
                      list: 'known-recruiters',
                    }
                  : { defaultValue: draft?.[key] })}
                {...(type === 'number' ? { min: 0, step: 'any' } : {})}
              />
            </label>
          ))}
          <label>
            Salary period{' '}
            <select
              name="salaryPeriod"
              defaultValue={draft?.salaryPeriod ?? ''}
            >
              <option value="">Unknown</option>
              {['Hourly', 'Daily', 'Weekly', 'Monthly', 'Annual'].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </label>
          <datalist id="known-recruiters">
            {[
              ...new Set(
                reusable
                  .filter(
                    (item) =>
                      item.company.toLowerCase() ===
                      company.trim().toLowerCase(),
                  )
                  .map((item) => item.recruiterContact!),
              ),
            ].map((contact) => (
              <option value={contact} key={contact} />
            ))}
          </datalist>
          <label>
            Personal salary period (optional)
            <select
              name="expectedSalaryPeriod"
              defaultValue={draft?.expectedSalaryPeriod ?? ''}
            >
              <option value="">Use salary period</option>
              {['Hourly', 'Daily', 'Weekly', 'Monthly', 'Annual'].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </label>
          {multiFields.map(([key, label]) => (
            <label key={key}>
              {label} (comma-separated)
              <input name={key} defaultValue={draft?.[key]?.join(', ')} />
            </label>
          ))}
        </div>
        {potential.length > 0 && !confirmedDuplicate && (
          <p className="email-warning">
            Possible duplicate vacancy —{' '}
            {potential
              .map((item) => item.company + ' · ' + item.jobTitle)
              .join(', ')}
            . Review before saving.
          </p>
        )}
        <label>
          Original job description
          <textarea
            name="originalDescription"
            rows={5}
            defaultValue={draft?.originalDescription}
            readOnly={preservedSource !== undefined}
          />
        </label>
        <label>
          Generated summary
          <textarea
            name="generatedSummary"
            rows={4}
            value={summary}
            onChange={(event) =>
              updateSummary(
                event.target.value,
                event.target.value.trim() ? 'manual' : undefined,
              )
            }
          />
        </label>
        <SummaryControls
          source={currentSource}
          fields={currentFields}
          onSummary={updateSummary}
          disabled={pending}
        />
        <label>
          Notes
          <textarea name="notes" rows={4} defaultValue={draft?.notes} />
        </label>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="drawer-actions">
          <button type="button" className="secondary-button" onClick={close}>
            Cancel
          </button>
          <button className="primary-button" disabled={pending}>
            {pending
              ? 'Saving…'
              : confirmedDuplicate
                ? 'Save anyway'
                : 'Save application'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Details({
  record,
  close,
  edit,
  remove,
  changeStatus,
  schedule,
}: {
  record: JobApplication;
  close: () => void;
  edit: () => void;
  remove: () => Promise<void>;
  changeStatus: (status: Status) => Promise<void>;
  schedule: (input: ApplicationInput) => Promise<void>;
}) {
  const [activities, setActivities] = useState<ApplicationActivity[]>([]);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { preferences } = useWorkspacePreferences();
  const skills = matchSkills(record, preferences.personalSkills);
  const sourceRef = useRef<HTMLElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const historyRef = useRef<HTMLElement>(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setScheduleBusy(true);
    setError('');
    try {
      await schedule({
        ...record,
        followUpDate: String(data.get('followUpDate') ?? '') || undefined,
        interviewDate: String(data.get('interviewDate') ?? '') || undefined,
        assessmentDeadline:
          String(data.get('assessmentDeadline') ?? '') || undefined,
      });
    } catch (error) {
      setError(storageMessage(error));
    } finally {
      setScheduleBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    service
      .activities(record.id)
      .then((items) => {
        if (active) setActivities(items);
      })
      .catch((error) => {
        if (active) setError(storageMessage(error));
      });
    return () => {
      active = false;
    };
  }, [record.id, record.updatedAt]);
  return (
    <Modal title="Application details" close={close}>
      <div className="detail-content">
        <p>
          {record.company}{' '}
          {record.fictional && <span className="tag">Fictional demo</span>}
        </p>
        <h2 className="detail-title">{record.jobTitle}</h2>
        <div className="inline-actions">
          <StatusSelect
            label="Application status"
            value={record.status}
            onChange={(status) => {
              void changeStatus(status).catch((error) =>
                setError(storageMessage(error)),
              );
            }}
          />
          <button className="secondary-button" onClick={edit}>
            Edit application
          </button>
        </div>
        <div className="inline-actions detail-shortcuts">
          {record.jobUrl && (
            <a
              className="secondary-button"
              href={record.jobUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open vacancy <ExternalLink size={15} />
            </a>
          )}
          <button
            className="secondary-button"
            onClick={() =>
              sourceRef.current?.scrollIntoView({ block: 'start' })
            }
          >
            Original description
          </button>
          {record.generatedSummary && (
            <button
              className="secondary-button"
              onClick={() =>
                summaryRef.current?.scrollIntoView({ block: 'start' })
              }
            >
              Summary
            </button>
          )}
          <button
            className="secondary-button"
            onClick={() =>
              historyRef.current?.scrollIntoView({ block: 'start' })
            }
          >
            Status history
          </button>
        </div>
        <form
          className="detail-schedule"
          onSubmit={saveSchedule}
          key={record.updatedAt}
        >
          <h3>Next steps</h3>
          <div className="form-grid">
            <label className="workflow-label">
              Follow-up date
              <input
                name="followUpDate"
                type="date"
                defaultValue={record.followUpDate}
              />
            </label>
            <label className="workflow-label">
              Interview date
              <input
                name="interviewDate"
                type="date"
                defaultValue={record.interviewDate}
              />
            </label>
            <label className="workflow-label">
              Assessment deadline
              <input
                name="assessmentDeadline"
                type="date"
                defaultValue={record.assessmentDeadline}
              />
            </label>
          </div>
          <button className="secondary-button" disabled={scheduleBusy}>
            Save dates
          </button>
        </form>
        {record.followUpDate && (
          <p className="follow-up">
            <CalendarClock size={16} />{' '}
            {followUpDue(record) ? 'Follow-up due' : 'Follow-up scheduled'} ·{' '}
            {record.followUpDate}
          </p>
        )}
        <dl className="detail-grid">
          {textFields.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {key === 'jobUrl' && record.jobUrl ? (
                  <a href={record.jobUrl} target="_blank" rel="noreferrer">
                    {record.jobUrl}
                  </a>
                ) : key === 'expectedSalaryCurrency' ? (
                  (record.expectedSalaryCurrency ??
                  record.salaryCurrency ??
                  'Unknown')
                ) : (
                  (record[key] ?? 'Unknown')
                )}
              </dd>
            </div>
          ))}
          <div>
            <dt>Working arrangement</dt>
            <dd>{record.workingArrangement ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Personal salary period</dt>
            <dd>
              {record.expectedSalaryPeriod ?? record.salaryPeriod ?? 'Unknown'}
            </dd>
          </div>
          <div>
            <dt>Salary period</dt>
            <dd>{record.salaryPeriod ?? 'Unknown'}</dd>
          </div>
          {multiFields.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{record[key].join(', ') || 'None provided'}</dd>
            </div>
          ))}
        </dl>
        {longFields.map(([key, label]) => (
          <section
            className="detail-section"
            key={key}
            ref={
              key === 'originalDescription'
                ? sourceRef
                : key === 'generatedSummary'
                  ? summaryRef
                  : undefined
            }
          >
            <h3>{label}</h3>
            <p className="preserved-text">{record[key] || 'None provided'}</p>
          </section>
        ))}
        {record.captureMethod && (
          <section className="detail-section">
            <h3>Capture provenance</h3>
            <p>
              Method: {record.captureMethod}
              {record.summaryMethod
                ? ' · Summary: ' + record.summaryMethod
                : ''}
            </p>
            {record.extractionEvidence?.length ? (
              <details>
                <summary>Review original extraction evidence</summary>
                <dl className="detail-grid">
                  {record.extractionEvidence.map((item, index) => (
                    <div key={index}>
                      <dt>
                        {item.field} · {item.provider}
                        {item.uncertain ? ' · uncertain' : ''}
                      </dt>
                      <dd>
                        {item.value}
                        <p className="preserved-text">{item.evidence}</p>
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            ) : null}
          </section>
        )}
        {(record.requiredSkills.length > 0 ||
          record.desirableSkills.length > 0) && (
          <section className="detail-section">
            <h3>Skill profile comparison</h3>
            <p>
              Required matched:{' '}
              {skills.required.matched.join(', ') || 'None recorded'}
            </p>
            <p>
              Required absent from profile:{' '}
              {skills.required.missing.join(', ') || 'None listed'}
            </p>
            <p>
              Desirable matched:{' '}
              {skills.desirable.matched.join(', ') || 'None recorded'}
            </p>
            <p>
              Desirable absent from profile:{' '}
              {skills.desirable.missing.join(', ') || 'None listed'}
            </p>
          </section>
        )}
        <section className="detail-section" ref={historyRef}>
          <h3>Activity history</h3>
          <ol className="timeline">
            {activities.map((activity) => (
              <li key={activity.id}>
                <strong>{activity.description}</strong>
                {activity.newStatus && (
                  <p>
                    {[activity.previousStatus, activity.newStatus]
                      .filter(Boolean)
                      .join(' → ')}
                  </p>
                )}
                {activity.emailReceivedAt && (
                  <p className="email-received-date">
                    Email received{' '}
                    {new Date(activity.emailReceivedAt).toLocaleString()}
                  </p>
                )}
                <time dateTime={activity.timestamp}>
                  {new Date(activity.timestamp).toLocaleString()}
                </time>
              </li>
            ))}
          </ol>
        </section>
        {error && <p role="alert">{error}</p>}
        {confirmDelete ? (
          <div className="inline-actions">
            <p>Delete this application?</p>
            <button
              className="danger-button"
              onClick={() => {
                void remove().catch((error) => setError(storageMessage(error)));
              }}
            >
              Confirm delete
            </button>
            <button
              className="secondary-button"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            className="danger-button"
            onClick={() => setConfirmDelete(true)}
          >
            Delete application
          </button>
        )}
      </div>
    </Modal>
  );
}

export default function Applications() {
  const [records, setRecords] = useState<JobApplication[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [sort, setSort] = useState<SortField>('updatedAt');
  const [descending, setDescending] = useState(true);
  const [due, setDue] = useState(false);
  const [queue, setQueue] = useState<ApplicationQueue>();
  const [includeFictional, setIncludeFictional] = useState(true);
  const [filterName, setFilterName] = useState('');
  const [savedFilterId, setSavedFilterId] = useState('');
  const { preferences } = useWorkspacePreferences();
  const { applicationIntent, clearApplicationIntent } = useNavigation();
  const searchRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<'table' | 'board'>('table');
  const [selected, setSelected] = useState<string[]>([]);
  const [requestedPage, setRequestedPage] = useState(1);
  const [bulkStatus, setBulkStatus] = useState<Status>('Applied');
  const [drawer, setDrawer] = useState<{ id?: string; editing: boolean }>();
  const [undo, setUndo] = useState<UndoReceipt>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const refresh = async () => setRecords(await service.list());
  useEffect(() => {
    let active = true;
    service
      .list()
      .then((data) => {
        if (active) setRecords(data);
      })
      .catch((error) => {
        if (active) setError(storageMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!applicationIntent) return;
    if (applicationIntent.action === 'new') setDrawer({ editing: true });
    else if (applicationIntent.action === 'search') searchRef.current?.focus();
    else {
      setQueue(applicationIntent.queue);
      setQuery('');
      setStatus('');
      setDue(false);
      setSelected([]);
      setIncludeFictional(applicationIntent.includeFictional ?? true);
      if (applicationIntent.queue === 'interviews') {
        setSort('interviewDate');
        setDescending(false);
      } else if (applicationIntent.queue === 'assessments') {
        setSort('assessmentDeadline');
        setDescending(false);
      } else if (applicationIntent.queue === 'follow-ups') {
        setSort('followUpDate');
        setDescending(false);
      } else if (applicationIntent.queue === 'awaiting') {
        setSort('dateApplied');
        setDescending(false);
      } else {
        setSort('updatedAt');
        setDescending(true);
      }
      if (applicationIntent.id)
        setDrawer({ id: applicationIntent.id, editing: false });
    }
    clearApplicationIntent();
  }, [applicationIntent, clearApplicationIntent]);
  const scoped = useMemo(
    () => records.filter((record) => includeFictional || !record.fictional),
    [records, includeFictional],
  );
  const today = localDate();
  const visible = useMemo(
    () =>
      queryApplications(
        queue ? queueRecords(scoped, queue, today) : scoped,
        query,
        status,
        sort,
        descending,
        due,
        today,
      ),
    [scoped, queue, query, status, sort, descending, due, today],
  );
  const pageSize = 100;
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const pageRecords = visible.slice((page - 1) * pageSize, page * pageSize);
  useEffect(
    () => setRequestedPage(1),
    [query, status, sort, descending, due, queue, includeFictional],
  );
  const current = records.find(
    (record) => record.id === drawer?.id && !record.deletedAt,
  );
  const count = scoped.filter((record) => !record.deletedAt).length;
  const dueCount = scoped.filter((record) => followUpDue(record, today)).length;
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const checked = visible.filter((record) => selectedIds.has(record.id));
  const allPageSelected = pageRecords.every((record) =>
    selectedIds.has(record.id),
  );
  function togglePage() {
    const pageIds = new Set(pageRecords.map((record) => record.id));
    setSelected((previous) =>
      allPageSelected
        ? previous.filter((id) => !pageIds.has(id))
        : [...new Set([...previous, ...pageIds])],
    );
  }
  const selectedRecords = records.filter(
    (record) => !record.deletedAt && selectedIds.has(record.id),
  );
  async function run(
    action: () => Promise<UndoReceipt | void>,
    success: string,
    close = false,
    propagate = false,
  ) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const receipt = await action();
      if (receipt?.length) setUndo(receipt);
      await refresh();
      setMessage(success);
      if (close) setDrawer(undefined);
    } catch (error) {
      setError(storageMessage(error));
      if (propagate) throw error;
    } finally {
      setBusy(false);
    }
  }
  function applySavedFilter(filter: SavedFilter) {
    setSavedFilterId(filter.id);
    setFilterName(filter.name);
    setQuery(filter.query);
    setStatus(filter.status);
    setDue(filter.due);
    setQueue(filter.queue);
    setSort(filter.sort);
    setDescending(filter.descending);
    setIncludeFictional(filter.includeFictional);
    setSelected([]);
  }
  async function saveFilter() {
    try {
      const named = preferences.savedFilters.find(
        (item) => item.name.toLowerCase() === filterName.trim().toLowerCase(),
      );
      const filter = savedFilterSchema.parse({
        id: named?.id ?? crypto.randomUUID(),
        name: filterName,
        query,
        status,
        due,
        queue,
        sort,
        descending,
        includeFictional,
      });
      await repository.updatePreferences({
        savedFilters: [
          ...preferences.savedFilters.filter((item) => item.id !== filter.id),
          filter,
        ],
      });
      setSavedFilterId(filter.id);
      setMessage('Filter saved');
      setError('');
    } catch (error) {
      setError(storageMessage(error));
    }
  }
  async function deleteFilter() {
    try {
      await repository.updatePreferences({
        savedFilters: preferences.savedFilters.filter(
          (item) => item.id !== savedFilterId,
        ),
      });
      setSavedFilterId('');
      setFilterName('');
      setMessage('Saved filter removed');
    } catch (error) {
      setError(storageMessage(error));
    }
  }
  function sortBy(field: SortField) {
    setDescending(sort === field ? !descending : false);
    setSort(field);
  }
  function toggle(id: string) {
    setSelected((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  }
  return (
    <>
      <div className="tracker-heading">
        <div className="page-heading">
          <h1>Applications</h1>
          <p>Track opportunities and manage your next steps.</p>
        </div>
        <button
          className="primary-button"
          onClick={() => setDrawer({ editing: true })}
        >
          <Plus size={18} /> New application
        </button>
      </div>
      <div className="tracker-stats">
        <div>
          <span>Total applications</span>
          <strong>{count}</strong>
        </div>
        <div>
          <span>In progress</span>
          <strong>
            {
              scoped.filter(
                (record) =>
                  !record.deletedAt &&
                  !['Saved', 'Accepted', 'Rejected', 'Withdrawn'].includes(
                    record.status,
                  ),
              ).length
            }
          </strong>
        </div>
        <button onClick={() => setDue(!due)} aria-pressed={due}>
          <span>
            <CalendarClock size={16} /> Follow-ups due
          </span>
          <strong>{dueCount}</strong>
        </button>
      </div>
      <section className="tracker-panel" aria-label="Application tracker">
        <div className="tracker-toolbar">
          <label className="search-box">
            <Search size={18} />
            <input
              ref={searchRef}
              aria-label="Search applications"
              placeholder="Search applications…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select
            aria-label="Filter status"
            value={status}
            onChange={(event) => setStatus(event.target.value as Status | '')}
          >
            <option value="">All statuses</option>
            {statuses.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={due}
              onChange={(event) => setDue(event.target.checked)}
            />{' '}
            Due follow-ups
          </label>
          <select
            aria-label="Workflow filter"
            value={queue ?? ''}
            onChange={(event) => {
              const parsed = queueSchema.safeParse(event.target.value);
              setQueue(parsed.success ? parsed.data : undefined);
              setSelected([]);
            }}
          >
            <option value="">All workflows</option>
            {queueSchema.options.map((value) => (
              <option value={value} key={value}>
                {queueLabels[value]}
              </option>
            ))}
          </select>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={includeFictional}
              onChange={(event) => setIncludeFictional(event.target.checked)}
            />{' '}
            Include fictional
          </label>
          <div className="view-toggle">
            <button
              aria-pressed={view === 'table'}
              onClick={() => setView('table')}
            >
              <Table2 size={17} /> Table
            </button>
            <button
              aria-pressed={view === 'board'}
              onClick={() => setView('board')}
            >
              <Columns3 size={17} /> Board
            </button>
          </div>
        </div>
        <div className="tracker-toolbar saved-filter-toolbar">
          <label className="workflow-label">
            Saved filters
            <select
              value={savedFilterId}
              onChange={(event) => {
                const filter = preferences.savedFilters.find(
                  (item) => item.id === event.target.value,
                );
                if (filter) applySavedFilter(filter);
                else {
                  setSavedFilterId('');
                  setFilterName('');
                }
              }}
            >
              <option value="">Choose saved filter</option>
              {preferences.savedFilters.map((filter) => (
                <option value={filter.id} key={filter.id}>
                  {filter.name}
                </option>
              ))}
            </select>
          </label>
          <label className="workflow-label">
            Filter name
            <input
              value={filterName}
              maxLength={80}
              placeholder="e.g. Interview pipeline"
              onChange={(event) => setFilterName(event.target.value)}
            />
          </label>
          <button
            className="secondary-button"
            disabled={!filterName.trim()}
            onClick={() => void saveFilter()}
          >
            Save filter
          </button>
          <button
            className="secondary-button"
            disabled={!savedFilterId}
            onClick={() => void deleteFilter()}
          >
            Remove saved filter
          </button>
          <button
            className="secondary-button"
            onClick={() => {
              setQuery('');
              setStatus('');
              setDue(false);
              setQueue(undefined);
              setIncludeFictional(true);
              setSavedFilterId('');
              setFilterName('');
              setSelected([]);
            }}
          >
            Clear filters
          </button>
        </div>
        <div className="tracker-caption">
          <span>
            {visible.length} of {count} applications
          </span>
          <div className="inline-actions">
            <button
              className="secondary-button"
              disabled={loading || !visible.length}
              onClick={() =>
                download(
                  'careerlens-filtered.csv',
                  exportCsv(visible),
                  'text/csv;charset=utf-8',
                )
              }
            >
              Export filtered
            </button>
            <button
              className="secondary-button"
              disabled={loading || !selectedRecords.length}
              onClick={() =>
                download(
                  'careerlens-selected.csv',
                  exportCsv(selectedRecords),
                  'text/csv;charset=utf-8',
                )
              }
            >
              Export selected
            </button>
          </div>
          {checked.length > 0 && (
            <div className="inline-actions">
              <span>{checked.length} selected</span>
              <StatusSelect
                value={bulkStatus}
                onChange={setBulkStatus}
                label="Bulk status"
              />
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const receipt = await service.setStatus(
                      checked,
                      bulkStatus,
                    );
                    const ids = new Set(checked.map((record) => record.id));
                    setSelected((previous) =>
                      previous.filter((id) => !ids.has(id)),
                    );
                    return receipt;
                  }, 'Selected applications updated')
                }
              >
                Apply status
              </button>
            </div>
          )}
        </div>
        {loading ? (
          <p className="tracker-empty">Loading applications…</p>
        ) : visible.length === 0 ? (
          <div className="tracker-empty">
            <h2>
              {count
                ? 'No matching applications'
                : 'Start tracking your job search'}
            </h2>
            <p>
              {count
                ? 'Adjust your search or filters.'
                : 'Add an application whenever you find an opportunity.'}
            </p>
            {!count && (
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await service.loadDemo();
                  }, 'Fictional demo data loaded')
                }
              >
                Load fictional demo data
              </button>
            )}
          </div>
        ) : view === 'table' ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select all visible applications"
                        checked={allPageSelected}
                        onChange={togglePage}
                      />
                    </th>
                    {(
                      [
                        ['jobTitle', 'Role'],
                        ['company', 'Company'],
                        ['status', 'Status'],
                        ['dateApplied', 'Applied'],
                        ['followUpDate', 'Follow-up'],
                        ['updatedAt', 'Updated'],
                      ] as const
                    ).map(([field, label]) => (
                      <th
                        key={field}
                        aria-sort={
                          sort === field
                            ? descending
                              ? 'descending'
                              : 'ascending'
                            : 'none'
                        }
                      >
                        <button onClick={() => sortBy(field)}>
                          {label}
                          <ArrowDownUp size={12} />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageRecords.map((record) => (
                    <tr key={record.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={
                            'Select ' +
                            record.jobTitle +
                            ' at ' +
                            record.company
                          }
                          checked={selectedIds.has(record.id)}
                          onChange={() => toggle(record.id)}
                        />
                      </td>
                      <td>
                        <button
                          className="role-link"
                          onClick={() =>
                            setDrawer({ id: record.id, editing: false })
                          }
                        >
                          {record.jobTitle}
                        </button>
                        {record.jobUrl && (
                          <a
                            className="vacancy-shortcut"
                            href={record.jobUrl}
                            aria-label={
                              'Open vacancy for ' +
                              record.jobTitle +
                              ' at ' +
                              record.company
                            }
                            target="_blank"
                            rel="noreferrer"
                          >
                            <ExternalLink size={15} />
                          </a>
                        )}
                        <div className="record-tags">
                          {record.fictional && (
                            <span className="tag">Fictional</span>
                          )}
                          {record.tags.map((tag) => (
                            <span className="tag" key={tag}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>{record.company}</td>
                      <td>
                        <StatusSelect
                          label={
                            'Status for ' +
                            record.jobTitle +
                            ' at ' +
                            record.company
                          }
                          value={record.status}
                          onChange={(value) =>
                            void run(
                              () => service.setStatus([record], value),
                              'Status updated',
                            )
                          }
                        />
                      </td>
                      <td>{record.dateApplied ?? '—'}</td>
                      <td className={followUpDue(record) ? 'due-date' : ''}>
                        {record.followUpDate ?? '—'}
                      </td>
                      <td>{record.updatedAt.slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pageCount > 1 && (
              <nav
                aria-label="Application pages"
                className="tracker-caption inline-actions"
              >
                <button
                  type="button"
                  className="secondary-button"
                  disabled={page === 1}
                  onClick={() => setRequestedPage(page - 1)}
                >
                  Previous page
                </button>
                <span aria-live="polite">
                  Page {page} of {pageCount} · {(page - 1) * pageSize + 1}–
                  {Math.min(page * pageSize, visible.length)} of{' '}
                  {visible.length}
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={page === pageCount}
                  onClick={() => setRequestedPage(page + 1)}
                >
                  Next page
                </button>
              </nav>
            )}
          </>
        ) : (
          <div className="kanban">
            {statuses
              .filter((value) => !status || value === status)
              .map((value) => (
                <section className="kanban-column" key={value}>
                  <h3>
                    {value}{' '}
                    <span>
                      {
                        visible.filter((record) => record.status === value)
                          .length
                      }
                    </span>
                  </h3>
                  {visible
                    .filter((record) => record.status === value)
                    .map((record) => (
                      <article key={record.id} className="kanban-card">
                        <button
                          className="role-link"
                          onClick={() =>
                            setDrawer({ id: record.id, editing: false })
                          }
                        >
                          {record.jobTitle}
                        </button>
                        <p>{record.company}</p>
                        {record.jobUrl && (
                          <a
                            className="vacancy-shortcut"
                            href={record.jobUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open vacancy <ExternalLink size={13} />
                          </a>
                        )}
                        {record.fictional && (
                          <span className="tag">Fictional</span>
                        )}
                        <StatusSelect
                          value={record.status}
                          label={
                            'Move ' + record.jobTitle + ' at ' + record.company
                          }
                          onChange={(value) =>
                            void run(
                              () => service.setStatus([record], value),
                              'Status updated',
                            )
                          }
                        />
                      </article>
                    ))}
                </section>
              ))}
          </div>
        )}
      </section>
      {error && (
        <p className="error-message" role="alert">
          {error}{' '}
          <button
            onClick={() => void run(async () => {}, 'Applications refreshed')}
          >
            Retry
          </button>
        </p>
      )}
      {(message || undo) && (
        <div className="notification" role="status">
          {message}
          {undo && (
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await service.undo(undo);
                  setUndo(undefined);
                }, 'Change undone')
              }
            >
              Undo
            </button>
          )}
          <button
            aria-label="Dismiss notification"
            onClick={() => setMessage('')}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {drawer &&
        (drawer.editing ? (
          <ApplicationForm
            key={drawer.id ?? 'new'}
            record={current}
            records={records}
            close={() => setDrawer(undefined)}
            save={(input, fictional) =>
              run(
                () =>
                  current
                    ? service.edit(current, input)
                    : service.create(input, fictional),
                current ? 'Application updated' : 'Application created',
                true,
                true,
              )
            }
          />
        ) : (
          current && (
            <Details
              record={current}
              close={() => setDrawer(undefined)}
              edit={() => setDrawer({ id: current.id, editing: true })}
              remove={() =>
                run(
                  () => service.delete(current),
                  'Application deleted',
                  true,
                  true,
                )
              }
              schedule={(input) =>
                run(
                  () => service.edit(current, input),
                  'Dates updated',
                  false,
                  true,
                )
              }
              changeStatus={(value) =>
                run(
                  () => service.setStatus([current], value),
                  'Status updated',
                  false,
                  true,
                )
              }
            />
          )
        ))}
    </>
  );
}
