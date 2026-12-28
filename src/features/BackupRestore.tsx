import { useState } from 'react';
import type { Backup } from '../domain/portability';
import type {
  Snapshot,
  RestoreMode,
} from '../persistence/applicationRepository';
import { repository, storageMessage } from './applicationContext';

export default function BackupRestore({
  backup,
  current,
  filename,
  onClose,
  onSuccess,
}: {
  backup: Backup;
  current: Snapshot;
  filename: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [snapshot, setSnapshot] = useState(current);
  const [mode, setMode] = useState<RestoreMode>('merge');
  const [confirmation, setConfirmation] = useState('');
  const [usePreferences, setUsePreferences] = useState(
    current.applications.length === 0,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const existing = new Map(
    snapshot.applications.map((record) => [record.id, record]),
  );
  const conflicts = backup.applications.filter((record) => {
    const previous = existing.get(record.id);
    return previous && JSON.stringify(previous) !== JSON.stringify(record);
  });
  const added = backup.applications.filter(
    (record) => !existing.has(record.id),
  ).length;
  async function restore() {
    if (busy || (mode === 'replace' && confirmation !== 'REPLACE')) return;
    setBusy(true);
    setError('');
    try {
      const result = await repository.restoreBackup(
        backup,
        mode,
        usePreferences,
        snapshot,
      );
      onSuccess(
        `Restored ${result.added} applications, ${result.activitiesAdded} activity records, ${result.matchesAdded} email matching records and ${result.emailUpdatesAdded} email review records. ${result.skipped} existing applications retained (${result.conflicts} differing records skipped).`,
      );
    } catch (error) {
      setError(storageMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      setSnapshot(await repository.snapshot());
      setConfirmation('');
    } catch (error) {
      setError(storageMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="portability-workflow" aria-labelledby="restore-heading">
      <div className="workflow-heading">
        <div>
          <h3 id="restore-heading">Review JSON backup</h3>
          <p className="file-name">
            {filename} · version {backup.version}
          </p>
        </div>
        <button className="secondary-button" disabled={busy} onClick={onClose}>
          Cancel restore
        </button>
      </div>
      <div className="review-summary">
        <span>{backup.applications.length} applications</span>
        <span>{backup.activities.length} activities</span>
        <span>
          {backup.version === 2 ? backup.emailMatches.length : 0} email matches
        </span>
        <span>
          {backup.version === 2 ? (backup.emailUpdates?.length ?? 0) : 0} email
          reviews
        </span>
      </div>
      <p>
        Backup validated successfully. Includes{' '}
        {backup.applications.filter((record) => record.deletedAt).length}{' '}
        deleted applications.
      </p>
      <fieldset className="restore-options">
        <legend>Restoration mode</legend>
        <label>
          <input
            type="radio"
            name="restore-mode"
            checked={mode === 'merge'}
            onChange={() => {
              setMode('merge');
              setConfirmation('');
            }}
          />{' '}
          <strong>Merge</strong>
          <span>
            Add {added} applications. Preserve existing records with matching
            IDs and add missing history for identical records.
          </span>
        </label>
        <label>
          <input
            type="radio"
            name="restore-mode"
            checked={mode === 'replace'}
            onChange={() => {
              setMode('replace');
              setConfirmation('');
            }}
          />{' '}
          <strong>Replace</strong>
          <span>
            Replace all {snapshot.applications.length} existing applications,
            activity history, email reviews and matching records with this
            backup.
          </span>
        </label>
      </fieldset>
      {mode === 'merge' && (
        <>
          {conflicts.length > 0 && (
            <details className="record-preview">
              <summary>
                {conflicts.length} existing records differ and will be retained
              </summary>
              <ul>
                {conflicts.map((record) => (
                  <li key={record.id}>
                    {record.company} · {record.jobTitle} · {record.id}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {backup.version === 2 && (
            <label className="filter-check">
              <input
                type="checkbox"
                checked={usePreferences}
                onChange={(event) => setUsePreferences(event.target.checked)}
              />{' '}
              Also restore theme, backup reminders, AI preferences and last
              backup date
            </label>
          )}
        </>
      )}
      {mode === 'replace' && (
        <div className="replace-confirmation">
          <h4>Confirm replacement</h4>
          <p>
            This permanently removes current records and history before
            restoring the validated backup in one transaction. Create a current
            backup first if you need it.
          </p>
          {backup.version === 2 ? (
            <p>Workspace preferences will also be replaced.</p>
          ) : (
            <p>
              This version has no preferences, so current preferences will be
              retained.
            </p>
          )}
          <label className="workflow-label">
            Type REPLACE to confirm
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
            />
          </label>
        </div>
      )}
      <div className="workflow-actions">
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() => void refresh()}
        >
          Refresh restore preview
        </button>
        <button
          className={mode === 'replace' ? 'danger-button' : 'primary-button'}
          disabled={busy || (mode === 'replace' && confirmation !== 'REPLACE')}
          onClick={() => void restore()}
        >
          {busy
            ? 'Restoring…'
            : mode === 'replace'
              ? 'Confirm replace restore'
              : 'Confirm merge restore'}
        </button>
      </div>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </section>
  );
}
