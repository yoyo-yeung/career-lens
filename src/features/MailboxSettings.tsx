import { useState } from 'react';
import {
  cancelMailboxSync,
  connectMailbox,
  disconnectMailbox,
  removeMailboxData,
  syncMailbox,
  updateMailboxPreferences,
  useMailbox,
} from './mailboxContext';
import { outlookRedirectUri } from '../domain/email/providers/outlook';

export default function MailboxSettings() {
  const { preferences, status, syncing, result, message } = useMailbox();
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const locked =
    syncing ||
    status === 'connecting' ||
    status === 'disconnecting' ||
    status === 'connected' ||
    status === 'reauthorisation-required';
  const gmail = preferences.provider === 'gmail';
  return (
    <div className="ai-settings">
      <h2>Email integration</h2>
      <p>
        <a href="./privacy.html" target="_blank" rel="noreferrer">
          Privacy policy
        </a>{' '}
        ·{' '}
        <a
          href="https://account.live.com/consent/Manage"
          target="_blank"
          rel="noreferrer"
        >
          Microsoft personal account consent
        </a>
      </p>
      <p>
        Connect your own OAuth application to read recruitment messages.
        Processing and matching take place in this browser. Suggestions always
        require review; manual import and fictional samples remain available.
      </p>
      <p>
        Gmail requests <code>gmail.readonly</code>; Outlook requests delegated{' '}
        <code>Mail.Read</code>. Both permissions permit reading the mailbox.
        Search, label and folder settings only filter the messages requested.
        Access tokens are held in memory for this session.
      </p>
      <div className="form-grid">
        <label className="workflow-label">
          Email provider
          <select
            value={preferences.provider}
            disabled={locked}
            onChange={(e) => {
              updateMailboxPreferences({
                provider: e.target.value === 'gmail' ? 'gmail' : 'outlook',
              });
              setConfirmRemoval(false);
            }}
          >
            <option value="gmail">Gmail</option>
            <option value="outlook">Outlook</option>
          </select>
        </label>
        <label className="workflow-label">
          {gmail
            ? 'Google OAuth client ID'
            : 'Microsoft application (client) ID'}
          <input
            autoComplete="off"
            value={
              gmail ? preferences.gmailClientId : preferences.outlookClientId
            }
            disabled={locked}
            onChange={(e) =>
              updateMailboxPreferences(
                gmail
                  ? { gmailClientId: e.target.value }
                  : { outlookClientId: e.target.value },
              )
            }
          />
        </label>
      </div>
      <p>
        {gmail
          ? 'Authorised JavaScript origin: ' + window.location.origin
          : 'Register this SPA redirect URI: ' + outlookRedirectUri()}
      </p>
      <p>
        Connection state: <strong>{status.replaceAll('-', ' ')}</strong>.{' '}
        {status === 'disconnected' &&
          'Connect again after refreshing or reopening the page.'}
      </p>
      <div className="workflow-actions">
        <button
          className="primary-button"
          disabled={
            syncing ||
            status === 'connecting' ||
            status === 'disconnecting' ||
            status === 'connected' ||
            !(
              gmail ? preferences.gmailClientId : preferences.outlookClientId
            ).trim()
          }
          onClick={() => void connectMailbox()}
        >
          {status === 'reauthorisation-required' ? 'Reauthorise' : 'Connect'}
        </button>
        <button
          className="secondary-button"
          disabled={
            syncing ||
            ['connecting', 'disconnecting', 'disconnected'].includes(status)
          }
          onClick={() => void disconnectMailbox()}
        >
          Disconnect
        </button>
        <button
          className="primary-button"
          disabled={syncing || status !== 'connected'}
          onClick={() => void syncMailbox()}
        >
          Sync now
        </button>
        {syncing && (
          <button className="secondary-button" onClick={cancelMailboxSync}>
            Cancel sync
          </button>
        )}
      </div>
      <h3>Synchronisation preferences</h3>
      <div className="form-grid">
        <label className="workflow-label">
          Date range
          <select
            disabled={syncing}
            value={preferences.days}
            onChange={(e) =>
              updateMailboxPreferences({ days: Number(e.target.value) })
            }
          >
            {[7, 14, 30, 60, 90, 180, 365].map((days) => (
              <option key={days} value={days}>
                {days} days
              </option>
            ))}
          </select>
        </label>
        <label className="workflow-label">
          Foreground sync
          <select
            disabled={syncing}
            value={preferences.intervalMinutes}
            onChange={(e) =>
              updateMailboxPreferences({
                intervalMinutes: Number(e.target.value),
              })
            }
          >
            <option value={0}>Manual only</option>
            {[5, 15, 30, 60, 120].map((n) => (
              <option key={n} value={n}>
                Every {n} minutes
              </option>
            ))}
          </select>
        </label>
        {gmail ? (
          <>
            <label className="workflow-label">
              Gmail search query
              <input
                disabled={syncing}
                value={preferences.gmailQuery}
                onChange={(e) =>
                  updateMailboxPreferences({ gmailQuery: e.target.value })
                }
              />
            </label>
            <label className="workflow-label">
              Gmail label IDs (comma-separated, optional)
              <input
                disabled={syncing}
                value={preferences.gmailLabels}
                onChange={(e) =>
                  updateMailboxPreferences({ gmailLabels: e.target.value })
                }
                placeholder="INBOX"
              />
            </label>
          </>
        ) : (
          <>
            <label className="workflow-label">
              Outlook folder ID or well-known name
              <input
                disabled={syncing}
                value={preferences.outlookFolder}
                onChange={(e) =>
                  updateMailboxPreferences({ outlookFolder: e.target.value })
                }
              />
            </label>
            <label className="workflow-label">
              Recruitment keywords (comma-separated)
              <input
                disabled={syncing}
                value={preferences.outlookKeywords}
                onChange={(e) =>
                  updateMailboxPreferences({ outlookKeywords: e.target.value })
                }
              />
            </label>
          </>
        )}
      </div>
      <label className="filter-check">
        <input
          type="checkbox"
          checked={preferences.syncOnOpen}
          onChange={(e) =>
            updateMailboxPreferences({ syncOnOpen: e.target.checked })
          }
        />{' '}
        Sync when an authorised session opens or reconnects
      </label>
      <p>
        Sync runs while CareerLens is open and visible. Reauthorise after a page
        reload or expired consent. Outlook first tries silent renewal in the
        current session.
      </p>
      <p>
        Last successful sync:{' '}
        {result ? new Date(result.at).toLocaleString() : 'None recorded'}
      </p>
      {result && (
        <p>
          {result.imported} new suggestions · {result.duplicates} duplicates ·{' '}
          {result.unrelated} unrelated messages skipped
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <h3>Local mailbox data</h3>
      <p>
        Disconnecting stops access. To revoke Microsoft consent, use your
        Microsoft account or organisation’s app permissions page. Gmail attempts
        revocation when disconnected. You can remove locally stored mailbox
        suggestions and sync references, retaining confirmed application
        history.
      </p>
      <div className="workflow-actions">
        <a
          href={
            gmail
              ? 'https://myaccount.google.com/permissions'
              : 'https://myapplications.microsoft.com/'
          }
          target="_blank"
          rel="noreferrer"
        >
          Manage provider permissions
        </a>
        <button
          className="secondary-button"
          disabled={syncing || ['connecting', 'disconnecting'].includes(status)}
          onClick={() => setConfirmRemoval(true)}
        >
          Remove {gmail ? 'Gmail' : 'Outlook'} local data
        </button>
        {confirmRemoval && (
          <>
            <button
              className="secondary-button"
              onClick={() => setConfirmRemoval(false)}
            >
              Cancel removal
            </button>
            <button
              className="primary-button"
              onClick={() => {
                setConfirmRemoval(false);
                void removeMailboxData(preferences.provider);
              }}
            >
              Confirm removal
            </button>
          </>
        )}
      </div>
    </div>
  );
}
