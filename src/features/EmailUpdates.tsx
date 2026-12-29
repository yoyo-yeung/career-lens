import { useMailbox, syncMailbox, cancelMailboxSync } from './mailboxContext';
import {
  ManualEmailProvider,
  DemoEmailProvider,
} from '../domain/email/providers/local';
import { syncPreferencesSchema } from '../domain/email/providers/types';
import { useNavigation } from '../state/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mail, FileUp, FlaskConical, CheckCircle2, Clock3 } from 'lucide-react';
import {
  statuses,
  type ApplicationActivity,
  type JobApplication,
  type Status,
} from '../domain/application';
import {
  categoryLabels,
  type EmailMessageInput,
  type EmailUpdate,
} from '../domain/email/models';
import { parseEml } from '../domain/email/eml';
import { statusChangeBlock } from '../domain/email/chronology';
import {
  demoEmailActivities,
  demoEmailApplications,
  duplicateEmailFixture,
  emailFixtures,
} from '../domain/email/fixtures';
import type { EmailReview } from '../domain/email/reviewService';
import { emailService, repository, storageMessage } from './applicationContext';

function localDateTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function isoDate(value: string) {
  return value ? new Date(value).toISOString() : undefined;
}
function applicationLabel(record: JobApplication) {
  return (
    record.company +
    ' · ' +
    record.jobTitle +
    (record.jobReference ? ' · ' + record.jobReference : '')
  );
}

function Review({
  update,
  records,
  activities,
  subject,
  excerpt,
  busy,
  confirm,
  dismiss,
}: {
  update: EmailUpdate;
  records: JobApplication[];
  activities: ApplicationActivity[];
  subject?: string | undefined;
  excerpt?: string | undefined;
  busy: boolean;
  confirm: (review: EmailReview) => Promise<void>;
  dismiss: () => Promise<void>;
}) {
  const [applicationId, setApplicationId] = useState(
    !update.ambiguous ? (update.recommendedApplicationId ?? '') : '',
  );
  const [status, setStatus] = useState<Status | ''>(
    update.suggestedStatus ?? '',
  );
  const [received, setReceived] = useState(localDateTime(update.receivedAt));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const record = records.find(
    (item) => item.id === applicationId && !item.deletedAt,
  );
  const effectiveReceivedAt =
    received === localDateTime(update.receivedAt)
      ? update.receivedAt
      : isoDate(received);
  const blocked =
    record && status
      ? statusChangeBlock(
          record,
          activities.filter((event) => event.applicationId === record.id),
          effectiveReceivedAt,
          status,
        )
      : undefined;
  const reviewedRecord = records.find(
    (item) => item.id === update.applicationId,
  );
  async function apply(review: EmailReview) {
    setError('');
    try {
      await confirm(review);
    } catch (error) {
      setError(storageMessage(error));
    }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await apply({
      action: 'create',
      company: String(data.get('company') ?? ''),
      jobTitle: String(data.get('jobTitle') ?? ''),
      jobReference: String(data.get('jobReference') ?? '').trim() || undefined,
      dateApplied: String(data.get('dateApplied') ?? '') || undefined,
      receivedAt: effectiveReceivedAt ?? null,
    });
  }
  return (
    <section className="panel email-review" aria-label="Email review">
      <div className="workflow-heading">
        <div>
          <p className="eyebrow">Message review</p>
          <h2>{categoryLabels[update.category]}</h2>
          {subject && <p className="preserved-text">{subject}</p>}
        </div>
        <span className="tag">{update.state}</span>
      </div>
      <p>
        {update.senderDomain ?? 'Sender unknown'} ·{' '}
        {update.receivedAt
          ? new Date(update.receivedAt).toLocaleString()
          : 'Received date unknown'}{' '}
        {update.fictional && ' · Fictional demo'}
      </p>
      {update.originalMessageUrl && (
        <p>
          <a href={update.originalMessageUrl} target="_blank" rel="noreferrer">
            Open original message ({update.mailboxProvider})
          </a>
        </p>
      )}
      <h3>Classification evidence</h3>
      <ul className="email-evidence">
        {update.classificationEvidence.map((evidence, index) => (
          <li key={index}>{evidence}</li>
        ))}
      </ul>
      {excerpt && (
        <blockquote className="email-excerpt preserved-text">
          “{excerpt}” <span className="tag">Current session</span>
        </blockquote>
      )}
      {update.state !== 'pending' ? (
        <div className="email-review-result">
          <CheckCircle2 size={18} />
          <div>
            <strong>
              {update.state === 'dismissed' ? 'Dismissed' : 'Confirmed update'}
            </strong>
            {reviewedRecord && <p>{applicationLabel(reviewedRecord)}</p>}
            {update.state === 'confirmed' && (
              <p>
                {update.appliedStatus
                  ? 'Status recorded: ' + update.appliedStatus
                  : 'Recorded in application history'}
              </p>
            )}
            {update.reviewedAt && (
              <p>{new Date(update.reviewedAt).toLocaleString()}</p>
            )}
          </div>
        </div>
      ) : (
        <>
          <h3>Matching applications</h3>
          {update.ambiguous && (
            <p className="email-warning">
              Multiple or weak matches need clarification. Choose the correct
              application yourself.
            </p>
          )}
          {!update.candidates.length && (
            <p>
              No confident match was found. Choose an application manually,
              create one from an acknowledgement, or dismiss the message.
            </p>
          )}
          {update.candidates.length > 0 && (
            <div className="email-candidates">
              {update.candidates.map((candidate) => {
                const item = records.find(
                  (record) =>
                    record.id === candidate.applicationId && !record.deletedAt,
                );
                return (
                  <article
                    key={candidate.applicationId}
                    className={
                      'email-candidate' +
                      (applicationId === candidate.applicationId && !creating
                        ? ' selected'
                        : '')
                    }
                  >
                    <button
                      className="email-candidate-choice"
                      disabled={busy || !item}
                      aria-pressed={
                        applicationId === candidate.applicationId && !creating
                      }
                      onClick={() => {
                        setCreating(false);
                        setApplicationId(candidate.applicationId);
                        setError('');
                      }}
                    >
                      <strong>
                        {item
                          ? applicationLabel(item)
                          : 'Application no longer available'}
                      </strong>
                      <span className="tag">
                        {candidate.score} heuristic points
                      </span>
                    </button>
                    <ul className="email-evidence">
                      {candidate.supportingEvidence.map((evidence) => (
                        <li key={evidence}>{evidence}</li>
                      ))}
                    </ul>
                    {candidate.conflictingEvidence.length > 0 && (
                      <ul className="email-evidence error-message">
                        {candidate.conflictingEvidence.map((evidence) => (
                          <li key={evidence}>{evidence}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <label className="workflow-label">
            Link to application
            <select
              aria-label="Link to application"
              value={creating ? '' : applicationId}
              disabled={busy}
              onChange={(event) => {
                setCreating(false);
                setApplicationId(event.target.value);
                setError('');
              }}
            >
              <option value="">Choose an application</option>
              {records
                .filter((record) => !record.deletedAt)
                .map((record) => (
                  <option value={record.id} key={record.id}>
                    {applicationLabel(record)}
                  </option>
                ))}
            </select>
          </label>
          {update.category === 'acknowledgement' && (
            <button
              className="secondary-button"
              type="button"
              disabled={busy}
              aria-expanded={creating}
              onClick={() => {
                setCreating(!creating);
                setError('');
              }}
            >
              {creating
                ? 'Link to an existing application'
                : 'Create application from acknowledgement'}
            </button>
          )}
          <label className="workflow-label">
            Received date and time
            <input
              type="datetime-local"
              value={received}
              disabled={busy}
              onChange={(event) => {
                setReceived(event.target.value);
                setError('');
              }}
            />
          </label>
          {creating ? (
            <form className="email-create-form" onSubmit={create}>
              <p>
                Enter the vacancy details from the acknowledgement. The new
                application will be created as Acknowledged only after
                confirmation.
              </p>
              <div className="form-grid">
                <label className="workflow-label">
                  Company
                  <input name="company" required />
                </label>
                <label className="workflow-label">
                  Job title
                  <input required name="jobTitle" />
                </label>
                <label className="workflow-label">
                  Job reference
                  <input name="jobReference" />
                </label>
                <label className="workflow-label">
                  Date applied
                  <input name="dateApplied" type="date" />
                </label>
              </div>
              <button className="primary-button" disabled={busy}>
                Confirm new application
              </button>
            </form>
          ) : (
            <>
              {record && (
                <p>
                  Current status: <strong>{record.status}</strong>
                </p>
              )}
              <label className="workflow-label">
                Proposed status
                <select
                  aria-label="Proposed status"
                  value={status}
                  disabled={busy}
                  onChange={(event) => {
                    setStatus(event.target.value as Status | '');
                    setError('');
                  }}
                >
                  <option value="">Record in history only</option>
                  {statuses.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              {blocked && (
                <div className="email-warning">
                  <p>{blocked}</p>
                  <button
                    className="secondary-button"
                    onClick={() => setStatus('')}
                    disabled={busy}
                  >
                    Record in history only
                  </button>
                </div>
              )}
              <button
                className="primary-button"
                disabled={busy || !record || Boolean(blocked)}
                onClick={() =>
                  void apply({
                    action: 'existing',
                    applicationId,
                    status: status || undefined,
                    receivedAt: effectiveReceivedAt ?? null,
                  })
                }
              >
                Confirm update
              </button>
            </>
          )}
          <button
            className="secondary-button email-dismiss"
            disabled={busy}
            onClick={() =>
              void dismiss().catch((error) => setError(storageMessage(error)))
            }
          >
            Dismiss message
          </button>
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

export default function EmailUpdates() {
  const mailbox = useMailbox();
  const [records, setRecords] = useState<JobApplication[]>([]);
  const [activities, setActivities] = useState<ApplicationActivity[]>([]);
  const [updates, setUpdates] = useState<EmailUpdate[]>([]);
  const [selected, setSelected] = useState<string>();
  const { emailIntent, clearEmailIntent } = useNavigation();
  useEffect(() => {
    if (emailIntent) {
      setSelected(emailIntent);
      clearEmailIntent();
    }
  }, [emailIntent, clearEmailIntent]);
  const [filter, setFilter] = useState<
    'pending' | 'all' | 'confirmed' | 'dismissed'
  >('pending');
  const [subjects, setSubjects] = useState<Record<string, string>>({});
  const [excerpts, setExcerpts] = useState<Record<string, string>>({});
  const [sender, setSender] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [received, setReceived] = useState('');
  const [providerId, setProviderId] = useState('');
  const [threadId, setThreadId] = useState('');
  const [sampleSource, setSampleSource] = useState<'paste' | 'demo'>('paste');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const working = useRef(false);
  async function refresh() {
    const snapshot = await repository.snapshot();
    setRecords(snapshot.applications);
    setActivities(snapshot.activities);
    setUpdates(snapshot.emailUpdates ?? []);
  }
  useEffect(() => {
    void refresh()
      .catch((error) => setError(storageMessage(error)))
      .finally(() => setLoading(false));
  }, [mailbox.revision]);
  async function run(action: () => Promise<void>, propagate = false) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      await refresh();
    } catch (error) {
      if (propagate) throw error;
      setError(storageMessage(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function analyse(input: EmailMessageInput) {
    const provider = new ManualEmailProvider([input]);
    await provider.connect();
    try {
      await provider.fetchRelevantMessages({
        preferences: syncPreferencesSchema.parse({}),
        signal: new AbortController().signal,
        onMessage: analyseMessage,
      });
    } finally {
      await provider.disconnect();
    }
  }
  async function analyseMessage(input: EmailMessageInput) {
    const result = await emailService.importMessage(input);
    if (result.excerpt)
      setExcerpts((previous) => ({
        ...previous,
        [result.update.id]: result.excerpt!,
      }));
    if (input.subject)
      setSubjects((previous) => ({
        ...previous,
        [result.update.id]: input.subject ?? '',
      }));
    setSelected(result.update.id);
    setFilter(result.update.state === 'pending' ? 'pending' : 'all');
    setMessage(
      result.duplicate
        ? 'This email was already imported. Pending suggestions were refreshed when possible; completed decisions were retained.'
        : 'Email classified and matched. Review the suggestion before applying an update.',
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      await analyse({
        sender: sender.trim() || undefined,
        subject,
        content,
        receivedAt: isoDate(received),
        providerMessageId: providerId.trim() || undefined,
        threadId: threadId.trim() || undefined,
        source: sampleSource,
      });
      setSender('');
      setSubject('');
      setContent('');
      setReceived('');
      setProviderId('');
      setThreadId('');
      setSampleSource('paste');
    });
  }
  async function demo() {
    await repository.importRecords(demoEmailApplications, demoEmailActivities);
    let added = 0;
    const provider = new DemoEmailProvider(
      emailFixtures
        .filter((fixture) => fixture.id !== 'thread-1')
        .map((fixture) => fixture.message),
    );
    await provider.connect();
    try {
      await provider.fetchRelevantMessages({
        preferences: syncPreferencesSchema.parse({}),
        signal: new AbortController().signal,
        onMessage: async (message) => {
          const result = await emailService.importMessage(message);
          if (!result.duplicate) added++;
          if (result.excerpt)
            setExcerpts((previous) => ({
              ...previous,
              [result.update.id]: result.excerpt!,
            }));
          setSubjects((previous) => ({
            ...previous,
            [result.update.id]: message.subject ?? '',
          }));
        },
      });
    } finally {
      await provider.disconnect();
    }
    const duplicate = await emailService.importMessage(
      duplicateEmailFixture.message,
    );
    setSelected(undefined);
    setFilter('pending');
    setMessage(
      `Loaded ${added} fictional demonstration emails. Duplicate import ${duplicate.duplicate ? 'detected' : 'recorded'}; review the messages to apply any changes.`,
    );
  }
  const visible = updates.filter(
    (update) => filter === 'all' || update.state === filter,
  );
  const current = updates.find((update) => update.id === selected);
  const pending = updates.filter((update) => update.state === 'pending').length;
  return (
    <>
      <div className="page-heading">
        <h1>Email updates</h1>
        {mailbox.status === 'connected' && (
          <div className="workflow-actions">
            <button
              className="primary-button"
              disabled={mailbox.syncing}
              onClick={() => void syncMailbox()}
            >
              Sync now
            </button>
            {mailbox.syncing && (
              <button className="secondary-button" onClick={cancelMailboxSync}>
                Cancel sync
              </button>
            )}
          </div>
        )}
        {mailbox.message && <p role="status">{mailbox.message}</p>}
        <p>
          Classify recruitment messages locally, match applications and review
          suggested updates before applying them.
        </p>
      </div>
      <section
        className="panel email-import"
        aria-labelledby="email-import-title"
      >
        <div className="workflow-heading">
          <div>
            <h2 id="email-import-title">Import a message</h2>
            <p>
              Paste an email or upload an .eml file. Only review details and
              message fingerprints are stored.
            </p>
          </div>
          <Mail size={23} aria-hidden="true" />
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="workflow-label">
              Sender (optional)
              <input
                value={sender}
                onChange={(event) => setSender(event.target.value)}
                placeholder="Recruiter &lt;name@example.com&gt;"
                disabled={busy}
              />
            </label>
            <label className="workflow-label">
              Received date and time (optional)
              <input
                type="datetime-local"
                value={received}
                onChange={(event) => setReceived(event.target.value)}
                disabled={busy}
              />
            </label>
          </div>
          <label className="workflow-label">
            Email subject
            <input
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="workflow-label">
            Email content
            <textarea
              rows={6}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              disabled={busy}
              placeholder="Paste the message text here…"
            />
          </label>
          <details className="email-reference-inputs">
            <summary>Message and conversation identifiers (optional)</summary>
            <div className="form-grid">
              <label className="workflow-label">
                Provider message ID
                <input
                  value={providerId}
                  onChange={(event) => setProviderId(event.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="workflow-label">
                Conversation thread ID
                <input
                  value={threadId}
                  onChange={(event) => setThreadId(event.target.value)}
                  disabled={busy}
                />
              </label>
            </div>
          </details>
          <div className="workflow-actions">
            <button
              className="primary-button"
              disabled={busy || (!subject.trim() && !content.trim())}
            >
              {busy ? 'Working…' : 'Analyse email'}
            </button>
            <label className="secondary-button file-action">
              <FileUp size={16} /> Import .eml
              <input
                type="file"
                aria-label="Import .eml"
                accept=".eml,message/rfc822"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file)
                    void run(async () => {
                      if (file.size > 8 * 1024 * 1024)
                        throw new Error(
                          'Email files must be at most 8 MB. Paste relevant text for larger files.',
                        );
                      await analyse(parseEml(await file.arrayBuffer()));
                    });
                }}
              />
            </label>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void run(demo)}
            >
              <FlaskConical size={16} /> Load fictional email demo
            </button>
          </div>
          <label className="workflow-label">
            Try one fictional example
            <select
              disabled={busy}
              value=""
              onChange={(event) => {
                const fixture = [...emailFixtures, duplicateEmailFixture].find(
                  (item) => item.id === event.target.value,
                );
                if (fixture) {
                  setSampleSource('demo');
                  setSender(fixture.message.sender ?? '');
                  setSubject(fixture.message.subject);
                  setContent(fixture.message.content);
                  setReceived(localDateTime(fixture.message.receivedAt));
                  setProviderId(fixture.message.providerMessageId ?? '');
                  setThreadId(fixture.message.threadId ?? '');
                }
              }}
            >
              <option value="">Choose a sample email</option>
              {[...emailFixtures, duplicateEmailFixture].map((fixture) => (
                <option value={fixture.id} key={fixture.id}>
                  {fixture.label}
                </option>
              ))}
            </select>
          </label>
        </form>
      </section>
      {message && (
        <p role="status" className="notification">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      <div className="email-workspace">
        <section className="panel email-queue" aria-label="Email review queue">
          <div className="workflow-heading">
            <h2>Review queue</h2>
            <span className="tag">{pending} pending</span>
          </div>
          <label className="workflow-label">
            Show updates
            <select
              aria-label="Show updates"
              value={filter}
              onChange={(event) =>
                setFilter(event.target.value as typeof filter)
              }
            >
              <option value="pending">Pending review</option>
              <option value="all">All messages</option>
              <option value="confirmed">Confirmed</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </label>
          {loading ? (
            <p>Loading messages…</p>
          ) : visible.length ? (
            <div className="email-queue-list">
              {visible.map((update) => (
                <button
                  key={update.id}
                  className={
                    'email-queue-item' +
                    (selected === update.id ? ' selected' : '')
                  }
                  aria-pressed={selected === update.id}
                  onClick={() => setSelected(update.id)}
                >
                  <strong>{categoryLabels[update.category]}</strong>
                  <span>
                    {subjects[update.id] ??
                      update.senderDomain ??
                      'Sender unknown'}
                  </span>
                  <span>
                    <Clock3 size={13} />{' '}
                    {update.receivedAt
                      ? new Date(update.receivedAt).toLocaleDateString()
                      : 'Date unknown'}{' '}
                    · {update.fictional ? 'Fictional · ' : ''}
                    {update.state}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="email-empty">No messages in this view.</p>
          )}
        </section>
        {current ? (
          <Review
            key={
              current.id +
              current.state +
              current.category +
              (current.suggestedStatus ?? '') +
              (current.recommendedApplicationId ?? '') +
              current.ambiguous
            }
            update={current}
            records={records}
            activities={activities}
            subject={subjects[current.id]}
            excerpt={excerpts[current.id]}
            busy={busy}
            confirm={(review) =>
              run(async () => {
                await emailService.confirm(current.id, review);
                setFilter('all');
                setMessage('Email confirmed and application history updated.');
              }, true)
            }
            dismiss={() =>
              run(async () => {
                await emailService.dismiss(current.id);
                setFilter('all');
                setMessage('Message dismissed.');
              }, true)
            }
          />
        ) : (
          <section className="panel email-review-empty">
            <Mail size={28} />
            <h2>Select a message to review</h2>
            <p>
              Suggested application changes stay pending until you confirm them.
            </p>
          </section>
        )}
      </div>
    </>
  );
}
