import EmailUpdates from './features/EmailUpdates';
import MailboxSettings from './features/MailboxSettings';
import { foregroundMailboxTick } from './features/mailboxContext';
import AiSettings from './features/AiSettings';
import { useEffect, useState } from 'react';
import { repository, storageMessage } from './features/applicationContext';
import { useWorkspacePreferences } from './features/useWorkspacePreferences';
import { backupReminderDue } from './domain/preferences';
import Applications from './features/Applications';
import DataManagement from './features/DataManagement';
import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  Database,
  LayoutDashboard,
  Mail,
  Settings,
  ShieldCheck,
  Target,
  Moon,
  Sun,
} from 'lucide-react';
import { useNavigation, type Section } from './state/navigation';

const sections = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'applications', label: 'Applications', icon: BriefcaseBusiness },
  { id: 'email', label: 'Email updates', icon: Mail },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const;

const sectionDetails = {
  analytics: {
    title: 'Analytics',
    description: 'Understand your application activity and progress over time.',
    empty:
      'Analytics will become available once application tracking is implemented.',
    icon: BarChart3,
  },
} as const;

function Dashboard({ navigate }: { navigate: (section: Section) => void }) {
  return (
    <>
      <div className="page-heading">
        <p className="eyebrow">Your workspace</p>
        <h1>Dashboard</h1>
        <p>Bring clarity to your job search, one application at a time.</p>
      </div>
      <section className="welcome-card" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <div className="feature-icon">
            <Target size={23} aria-hidden="true" />
          </div>
          <h2 id="welcome-title">A clearer view of your next move.</h2>
          <p>
            Manage your opportunities, track application progress and stay on
            top of follow-ups.
          </p>
          <button
            className="primary-button"
            onClick={() => navigate('applications')}
          >
            View applications <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="orbit orbit-outer" />
          <div className="orbit orbit-inner" />
          <Target size={128} strokeWidth={0.85} />
          <span className="orbit-dot" />
        </div>
      </section>
      <h2 className="section-title">Your workspace tools</h2>
      <div className="tool-grid">
        {sections
          .filter((item) => item.id !== 'dashboard' && item.id !== 'settings')
          .map(({ id, label, icon: Icon }) => (
            <button key={id} className="tool-card" onClick={() => navigate(id)}>
              <span className="tool-icon">
                <Icon size={22} aria-hidden="true" />
              </span>
              <span className="tool-name">{label}</span>
              <ArrowRight className="tool-arrow" size={18} aria-hidden="true" />
            </button>
          ))}
      </div>
      <section className="privacy-card">
        <ShieldCheck size={25} aria-hidden="true" />
        <div>
          <h2>Built for local-first use</h2>
          <p>
            The app runs in your browser and stores your applications locally.
          </p>
        </div>
      </section>
    </>
  );
}

function SettingsPage() {
  return (
    <>
      <div className="page-heading">
        <h1>Settings</h1>
        <p>
          Manage your data and optional integrations as CareerLens develops.
        </p>
      </div>
      <section className="panel">
        <div className="feature-icon">
          <Database size={23} aria-hidden="true" />
        </div>
        <h2>Data management</h2>
        <DataManagement />
      </section>
      <section className="panel">
        <div className="feature-icon">
          <ShieldCheck size={23} aria-hidden="true" />
        </div>
        <h2>Optional integrations</h2>
        <AiSettings />
      </section>
      <section className="panel">
        <MailboxSettings />
      </section>
    </>
  );
}

export default function App() {
  const { section, navigate } = useNavigation();
  const { preferences, error: preferenceError } = useWorkspacePreferences();
  const [workspaceError, setWorkspaceError] = useState('');
  const [now, setNow] = useState(() => new Date());
  const dark = preferences.theme === 'dark';
  useEffect(() => {
    repository
      .initialisePreferences()
      .catch((error) => setWorkspaceError(storageMessage(error)));
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    const mailboxTimer = window.setInterval(foregroundMailboxTick, 15_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(mailboxTimer);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
  }, [preferences.theme]);
  async function toggleTheme() {
    try {
      await repository.updatePreferences({ theme: dark ? 'light' : 'dark' });
      setWorkspaceError('');
    } catch (error) {
      setWorkspaceError(storageMessage(error));
    }
  }

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar">
        <a
          className="brand"
          href="#main-content"
          onClick={() => navigate('dashboard')}
        >
          <span className="brand-icon">
            <Target size={25} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <span>
            Career<span className="brand-accent">Lens</span>
          </span>
        </a>
        <nav aria-label="Main navigation" className="main-nav">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className="nav-item"
              aria-current={section === id ? 'page' : undefined}
              onClick={() => navigate(id)}
            >
              <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <button
          className="nav-item theme-button"
          onClick={() => void toggleTheme()}
        >
          {dark ? <Sun size={19} /> : <Moon size={19} />}{' '}
          {dark ? 'Light theme' : 'Dark theme'}
        </button>
        <div className="sidebar-footer">
          <ShieldCheck size={17} aria-hidden="true" /> Local-first workspace
        </div>
      </aside>
      <main id="main-content" className="main-content" tabIndex={-1}>
        {(workspaceError || preferenceError) && (
          <p role="alert" className="error-message">
            {workspaceError || preferenceError}
          </p>
        )}
        {backupReminderDue(preferences, now) && section !== 'settings' && (
          <div className="backup-reminder">
            <Database size={18} />
            <span>Your workspace is due for a JSON backup.</span>
            <button
              className="secondary-button"
              onClick={() => navigate('settings')}
            >
              Back up now
            </button>
          </div>
        )}
        {section === 'dashboard' ? (
          <Dashboard navigate={navigate} />
        ) : section === 'applications' ? (
          <Applications />
        ) : section === 'email' ? (
          <EmailUpdates />
        ) : section === 'settings' ? (
          <SettingsPage />
        ) : (
          <SectionPlaceholder section={section} />
        )}
      </main>
    </div>
  );
}

function SectionPlaceholder({
  section,
}: {
  section: keyof typeof sectionDetails;
}) {
  const { title, description, empty, icon: Icon } = sectionDetails[section];
  return (
    <>
      <div className="page-heading">
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <section className="panel empty-panel">
        <div className="feature-icon">
          <Icon size={23} aria-hidden="true" />
        </div>
        <h2>Coming soon</h2>
        <p>{empty}</p>
      </section>
    </>
  );
}
