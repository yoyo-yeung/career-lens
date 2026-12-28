import { useState } from 'react';
import {
  backupSchema,
  csvTemplate,
  exportActivitiesCsv,
  exportCsv,
  parseBackup,
  parseCsvDocument,
  type Backup,
  type CsvDocument,
} from '../domain/portability';
import type { Snapshot } from '../persistence/applicationRepository';
import { repository, service, storageMessage } from './applicationContext';
import { download } from './download';
import CsvImportWizard from './CsvImportWizard';
import BackupRestore from './BackupRestore';
import { useWorkspacePreferences } from './useWorkspacePreferences';
import type { Preferences } from '../domain/preferences';

type Workflow =
  | { type: 'csv'; filename: string; document: CsvDocument; snapshot: Snapshot }
  | { type: 'backup'; filename: string; backup: Backup; snapshot: Snapshot };

export default function DataManagement() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [workflow, setWorkflow] = useState<Workflow>();
  const { preferences, error: preferencesError } = useWorkspacePreferences();
  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setMessage(await action());
    } catch (error) {
      setError(storageMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function selectFile(file: File, csv: boolean) {
    const text = await file.text();
    if (csv) {
      const document = parseCsvDocument(text);
      setWorkflow({
        type: 'csv',
        filename: file.name,
        document,
        snapshot: await repository.snapshot(),
      });
    } else {
      const backup = parseBackup(text);
      setWorkflow({
        type: 'backup',
        filename: file.name,
        backup,
        snapshot: await repository.snapshot(),
      });
    }
    return 'File loaded for review.';
  }
  function completed(message: string) {
    setWorkflow(undefined);
    setError('');
    setMessage(message);
  }
  return (
    <>
      <p>
        Move your records between browsers or keep a copy of your workspace.
        Local browser data may be lost if site storage is cleared. Download JSON
        backups regularly and store them somewhere safe.
      </p>
      <div className="data-management-grid">
        <section className="data-management-card">
          <h3>CSV files</h3>
          <p>
            Import applications from a spreadsheet, export all active and
            deleted records, or download activity history separately.
          </p>
          <div className="data-actions">
            <label className="secondary-button file-action">
              Import CSV
              <input
                aria-label="Import CSV"
                type="file"
                accept=".csv,text/csv"
                disabled={busy || Boolean(workflow)}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void run(() => selectFile(file, true));
                }}
              />
            </label>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  download(
                    'careerlens-applications.csv',
                    exportCsv(await repository.list()),
                    'text/csv;charset=utf-8',
                  );
                  return 'All applications exported.';
                })
              }
            >
              Export CSV
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  download(
                    'careerlens-template.csv',
                    csvTemplate(),
                    'text/csv;charset=utf-8',
                  );
                  return 'Blank CSV template downloaded.';
                })
              }
            >
              Download CSV template
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  download(
                    'careerlens-activity-history.csv',
                    exportActivitiesCsv(
                      (await repository.snapshot()).activities,
                    ),
                    'text/csv;charset=utf-8',
                  );
                  return 'Activity history exported.';
                })
              }
            >
              Export activity history
            </button>
          </div>
        </section>
        <section className="data-management-card">
          <h3>JSON backups</h3>
          <p>
            Complete, versioned backups include application history, preferences
            and permitted matching metadata.
          </p>
          <p className="backup-date">
            <strong>Last backup date</strong>
            <br />
            {preferences.lastBackupAt
              ? new Date(preferences.lastBackupAt).toLocaleString()
              : 'No backup created yet'}
          </p>
          <div className="data-actions">
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const snapshot = await repository.snapshot();
                  const lastBackupAt = new Date().toISOString();
                  const backup = backupSchema.parse({
                    version: 2,
                    ...snapshot,
                    preferences: { ...snapshot.preferences, lastBackupAt },
                  });
                  download(
                    'careerlens-backup.json',
                    JSON.stringify(backup, null, 2),
                    'application/json;charset=utf-8',
                  );
                  await repository.updatePreferences({ lastBackupAt });
                  return 'JSON backup created and download started.';
                })
              }
            >
              Download JSON backup
            </button>
            <label className="secondary-button file-action">
              Restore JSON backup
              <input
                aria-label="Restore JSON backup"
                type="file"
                accept=".json,application/json"
                disabled={busy || Boolean(workflow)}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void run(() => selectFile(file, false));
                }}
              />
            </label>
          </div>
          <label className="workflow-label">
            Backup reminders
            <select
              disabled={busy || Boolean(workflow)}
              value={preferences.backupReminderDays}
              onChange={(event) => {
                const backupReminderDays = Number(
                  event.target.value,
                ) as Preferences['backupReminderDays'];
                void run(async () => {
                  await repository.updatePreferences({
                    backupReminderDays,
                    reminderStartedAt: new Date().toISOString(),
                  });
                  return 'Backup reminder preference saved.';
                });
              }}
            >
              <option value={0}>Off</option>
              <option value={7}>Every week</option>
              <option value={30}>Every month (30 days)</option>
              <option value={90}>Every 90 days</option>
            </select>
          </label>
        </section>
      </div>
      {workflow?.type === 'csv' && (
        <CsvImportWizard
          document={workflow.document}
          existing={workflow.snapshot.applications}
          filename={workflow.filename}
          onClose={() => setWorkflow(undefined)}
          onSuccess={completed}
        />
      )}
      {workflow?.type === 'backup' && (
        <BackupRestore
          backup={workflow.backup}
          current={workflow.snapshot}
          filename={workflow.filename}
          onClose={() => setWorkflow(undefined)}
          onSuccess={completed}
        />
      )}
      <div className="data-actions">
        <button
          disabled={busy || Boolean(workflow)}
          onClick={() =>
            void run(
              async () =>
                (await service.loadDemo()) +
                ' fictional demo applications added.',
            )
          }
        >
          Load fictional demo data
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {(error || preferencesError) && (
        <p role="alert" className="error-message">
          {error || preferencesError}
        </p>
      )}
    </>
  );
}
