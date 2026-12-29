import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  ClipboardCheck,
  Clock3,
  Mail,
  Plus,
  BriefcaseBusiness,
  Bookmark,
  History,
  FlaskConical,
} from 'lucide-react';
import {
  dashboardQueues,
  queueLabels,
  type ApplicationQueue,
} from '../domain/productivity';
import { localDate, type JobApplication } from '../domain/application';
import { useNavigation } from '../state/navigation';
import { useDashboardSnapshot } from './useWorkspaceSnapshot';
import { categoryLabels } from '../domain/email/models';
import { storageMessage } from './applicationContext';
import ExtensionSetup from './ExtensionSetup';

const icons = {
  awaiting: Clock3,
  interviews: CalendarClock,
  assessments: ClipboardCheck,
  'follow-ups': CalendarClock,
  saved: Bookmark,
  recent: History,
};
const details: Record<ApplicationQueue, string> = {
  awaiting: 'Applied, acknowledged or under review',
  interviews: 'Scheduled or date not yet recorded',
  assessments: 'Scheduled assessments and outstanding deadlines',
  'follow-ups': 'Due today or overdue',
  saved: 'Saved in the last 7 days',
  recent: 'Updated in the last 7 days',
};
function rowDetail(
  record: JobApplication,
  queue: ApplicationQueue,
  today: string,
) {
  if (queue === 'interviews')
    return record.interviewDate ?? 'Date not recorded';
  if (queue === 'assessments' || queue === 'follow-ups') {
    const date =
      queue === 'assessments' ? record.assessmentDeadline : record.followUpDate;
    if (!date) return 'Date not recorded';
    return date < today
      ? 'Overdue · ' + date
      : date === today
        ? 'Due today'
        : date;
  }
  if (queue === 'awaiting') return record.dateApplied ?? record.status;
  return localDate(
    new Date(queue === 'saved' ? record.createdAt : record.updatedAt),
  );
}
export default function Dashboard({ now }: { now: Date }) {
  const { snapshot, error } = useDashboardSnapshot();
  const { navigate, openApplications, openEmail } = useNavigation();
  const includeFictional = useNavigation(
    (state) => state.includeFictionalExamples,
  );
  const setIncludeFictional = useNavigation(
    (state) => state.setIncludeFictionalExamples,
  );
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [demoMessage, setDemoMessage] = useState('');
  const [demoError, setDemoError] = useState('');
  async function loadDemo() {
    setLoadingDemo(true);
    setDemoMessage('');
    setDemoError('');
    try {
      const { loadDemoWorkspace } = await import('./demoData');
      const result = await loadDemoWorkspace();
      setIncludeFictional(true);
      setDemoMessage(
        result.applications || result.emails
          ? `Added ${result.applications} fictional applications and ${result.emails} sample email suggestions.`
          : 'Fictional examples are already loaded.',
      );
    } catch (error) {
      setDemoError(storageMessage(error));
    } finally {
      setLoadingDemo(false);
    }
  }
  const today = localDate(now);
  const data = useMemo(
    () =>
      dashboardQueues(
        snapshot?.applications ?? [],
        snapshot?.emailUpdates ?? [],
        includeFictional,
        today,
      ),
    [snapshot, includeFictional, today],
  );
  const visibleRecords =
    snapshot?.applications.filter(
      (record) => !record.deletedAt && (includeFictional || !record.fictional),
    ) ?? [];
  return (
    <>
      <div className="tracker-heading">
        <div className="page-heading">
          <h1>Dashboard</h1>
          <p>
            {now.toLocaleDateString(undefined, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}{' '}
            · Your job search at a glance
          </p>
        </div>
        <div className="inline-actions">
          <button
            className="primary-button"
            onClick={() => openApplications({ action: 'new' })}
          >
            <Plus size={18} /> New application
          </button>
          <button
            className="secondary-button"
            onClick={() => openApplications({})}
          >
            View applications <ArrowRight size={16} />
          </button>
        </div>
      </div>
      <div className="dashboard-toolbar">
        <div className="inline-actions">
          <BriefcaseBusiness size={17} />
          <strong>
            {snapshot
              ? `${visibleRecords.length} tracked ${visibleRecords.length === 1 ? 'vacancy' : 'vacancies'}`
              : 'Loading applications…'}
          </strong>
          <button
            className="secondary-button"
            onClick={() => navigate('analytics')}
          >
            View analytics
          </button>
        </div>
        <label className="filter-check">
          <input
            type="checkbox"
            checked={includeFictional}
            onChange={(event) => setIncludeFictional(event.target.checked)}
          />{' '}
          Include fictional examples
        </label>
      </div>
      <section className="panel dashboard-demo" aria-labelledby="demo-heading">
        <div>
          <h2 id="demo-heading">Explore with fictional data</h2>
          <p>
            Load sample vacancies, timelines and recruitment messages into this
            browser. Your existing application records are preserved.
          </p>
        </div>
        <button
          className="secondary-button"
          disabled={loadingDemo}
          onClick={() => void loadDemo()}
        >
          <FlaskConical size={17} />{' '}
          {loadingDemo ? 'Loading examples…' : 'Load fictional workspace'}
        </button>
      </section>
      {demoMessage && (
        <p role="status" className="dashboard-demo-feedback">
          {demoMessage}
        </p>
      )}
      {demoError && (
        <p role="alert" className="error-message">
          {demoError}
        </p>
      )}
      <section
        className="panel dashboard-extension"
        aria-labelledby="dashboard-extension-heading"
      >
        <h2 id="dashboard-extension-heading">CareerLens browser extension</h2>
        <ExtensionSetup />
      </section>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {!snapshot && !error && <p role="status">Loading workspace…</p>}
      {snapshot && (
        <div className="dashboard-grid">
          {data.queues.slice(0, 1).map(({ queue, records }) => (
            <QueueCard
              key={queue}
              queue={queue}
              records={records}
              includeFictional={includeFictional}
              today={today}
            />
          ))}
          <section
            className="panel dashboard-card"
            aria-labelledby="dashboard-mail-heading"
          >
            <div className="dashboard-card-heading">
              <span className="feature-icon">
                <Mail size={20} />
              </span>
              <strong className="dashboard-count">{data.pending.length}</strong>
            </div>
            <h2 id="dashboard-mail-heading">New email update suggestions</h2>
            <p>Awaiting your confirmation</p>
            {data.pending.length ? (
              <ul className="dashboard-list">
                {data.pending.slice(0, 3).map((update) => (
                  <li key={update.id}>
                    <button
                      className="dashboard-row"
                      onClick={() => openEmail(update.id)}
                    >
                      <span>
                        <strong>{categoryLabels[update.category]}</strong>
                        <small>
                          {update.senderDomain ?? 'Sender unknown'}
                          {update.fictional ? ' · Fictional' : ''}
                        </small>
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dashboard-empty">No pending email suggestions.</p>
            )}
            <button
              className="secondary-button dashboard-action"
              onClick={() => navigate('email')}
            >
              Review email updates <ArrowRight size={15} />
            </button>
          </section>
          {data.queues.slice(1).map(({ queue, records }) => (
            <QueueCard
              key={queue}
              queue={queue}
              records={records}
              includeFictional={includeFictional}
              today={today}
            />
          ))}
        </div>
      )}
      <p className="keyboard-help">
        Keyboard shortcuts <kbd>Alt</kbd> + <kbd>N</kbd> new application ·{' '}
        <kbd>Alt</kbd> + <kbd>F</kbd> search applications · <kbd>Esc</kbd> close
        details
      </p>
    </>
  );
}
function QueueCard({
  queue,
  records,
  includeFictional,
  today,
}: {
  queue: ApplicationQueue;
  records: JobApplication[];
  includeFictional: boolean;
  today: string;
}) {
  const open = useNavigation((state) => state.openApplications);
  const Icon = icons[queue];
  return (
    <section
      className="panel dashboard-card"
      aria-labelledby={'queue-' + queue}
    >
      <div className="dashboard-card-heading">
        <span className="feature-icon">
          <Icon size={20} />
        </span>
        <strong className="dashboard-count">{records.length}</strong>
      </div>
      <h2 id={'queue-' + queue}>{queueLabels[queue]}</h2>
      <p>{details[queue]}</p>
      {records.length ? (
        <ul className="dashboard-list">
          {records.slice(0, 3).map((record) => (
            <li key={record.id}>
              <button
                className="dashboard-row"
                onClick={() => open({ id: record.id, includeFictional })}
              >
                <span>
                  <strong>{record.jobTitle}</strong>
                  <small>
                    {record.company}
                    {record.fictional ? ' · Fictional' : ''}
                  </small>
                </span>
                <span className="dashboard-row-date">
                  {rowDetail(record, queue, today)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dashboard-empty">Nothing to review here.</p>
      )}
      <button
        className="secondary-button dashboard-action"
        onClick={() => open({ queue, includeFictional })}
      >
        View{' '}
        {queue === 'recent'
          ? 'recent updates'
          : queue === 'saved'
            ? 'saved vacancies'
            : queue === 'follow-ups'
              ? 'follow-ups'
              : queue === 'awaiting'
                ? 'awaiting response'
                : queue}{' '}
        <ArrowRight size={15} />
      </button>
    </section>
  );
}
