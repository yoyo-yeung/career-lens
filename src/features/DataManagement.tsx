import { useState } from 'react';
import { backupSchema, exportCsv, parseCsv } from '../domain/portability';
import { repository, service, storageMessage } from './applicationContext';
import { duplicates } from '../domain/application';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DataManagement() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<string>) {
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
  async function importFile(file: File, csv: boolean) {
    const text = await file.text();
    const data = csv ? parseCsv(text) : backupSchema.parse(JSON.parse(text));
    if (csv) {
      const existing = await repository.list();
      data.applications = data.applications.filter((record) => {
        if (duplicates(record, existing).length) return false;
        existing.push(record);
        return true;
      });
    }
    const added = await repository.importRecords(
      data.applications,
      data.activities,
    );
    return (
      added +
      ' applications imported. Existing records and duplicate CSV entries were skipped.'
    );
  }
  return (
    <>
      <p>
        Export your applications or download a complete JSON backup including
        activity history. Imports add records while preserving existing data.
      </p>
      <div className="data-actions">
        <label className="secondary-button file-action">
          Import CSV
          <input
            aria-label="Import CSV"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void run(() => importFile(file, true));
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
                'text/csv',
              );
              return 'CSV exported.';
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
                'careerlens-backup.json',
                JSON.stringify(
                  { version: 1, ...(await repository.snapshot()) },
                  null,
                  2,
                ),
                'application/json',
              );
              return 'Backup downloaded.';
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
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void run(() => importFile(file, false));
            }}
          />
        </label>
        <button
          disabled={busy}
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
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </>
  );
}
