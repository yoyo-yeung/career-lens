import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { repository, storageMessage } from './features/applicationContext';
import { useWorkspacePreferences } from './features/useWorkspacePreferences';
import { backupReminderDue } from './domain/preferences';
import Dashboard from './features/Dashboard';
import ExtensionSetup from './features/ExtensionSetup';
import {
  BarChart3,
  BriefcaseBusiness,
  Database,
  LayoutDashboard,
  Mail,
  Settings,
  ShieldCheck,
  Target,
  Moon,
  Puzzle,
  Sun,
} from 'lucide-react';
import { useNavigation } from './state/navigation';

const Applications = lazy(() => import('./features/Applications'));
const EmailUpdates = lazy(() => import('./features/EmailUpdates'));
const DataManagement = lazy(() => import('./features/DataManagement'));
const AiSettings = lazy(() => import('./features/AiSettings'));
const Analytics = lazy(() => import('./features/Analytics'));

const sections = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'applications', label: 'Applications', icon: BriefcaseBusiness },
  { id: 'email', label: 'Email updates', icon: Mail },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const;

class SectionBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <section className="panel" role="alert">
          <h2>Unable to open this section</h2>
          <p>Reload CareerLens to try again.</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => window.location.reload()}
          >
            Reload CareerLens
          </button>
        </section>
      );
    return this.props.children;
  }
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
          <Puzzle size={23} aria-hidden="true" />
        </div>
        <h2>Browser extension</h2>
        <ExtensionSetup expanded />
      </section>
      <section className="panel">
        <div className="feature-icon">
          <ShieldCheck size={23} aria-hidden="true" />
        </div>
        <h2>Optional integrations</h2>
        <AiSettings />
      </section>
      <section className="panel">
        <h2>Privacy</h2>
        <p>
          CareerLens stores your workspace in this browser.{' '}
          <a href="./privacy.html" target="_blank" rel="noreferrer">
            Read the privacy policy.
          </a>
        </p>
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
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat ||
        document.querySelector('dialog[open]')
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.matches('input, textarea, select') ||
          event.target.isContentEditable)
      )
        return;
      const key =
        event.code === 'KeyN'
          ? 'n'
          : event.code === 'KeyF'
            ? 'f'
            : event.key.toLowerCase();
      if (key !== 'n' && key !== 'f') return;
      event.preventDefault();
      useNavigation
        .getState()
        .openApplications({ action: key === 'n' ? 'new' : 'search' });
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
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
        <SectionBoundary key={section}>
          <Suspense
            fallback={
              <div className="page-heading">
                <h1>{sections.find((item) => item.id === section)?.label}</h1>
                <p role="status">Loading workspace…</p>
              </div>
            }
          >
            {section === 'dashboard' ? (
              <Dashboard now={now} />
            ) : section === 'applications' ? (
              <Applications />
            ) : section === 'email' ? (
              <EmailUpdates />
            ) : section === 'settings' ? (
              <SettingsPage />
            ) : (
              <Analytics />
            )}
          </Suspense>
        </SectionBoundary>
      </main>
    </div>
  );
}
