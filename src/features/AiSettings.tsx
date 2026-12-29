import { useEffect, useRef, useState } from 'react';
import type { FreeModel } from '../domain/jobs/openRouter';
import { summaryModeSchema } from '../domain/jobs/captureSchema';
import type { Preferences } from '../domain/preferences';
import { repository, storageMessage } from './applicationContext';
import { useAiSession } from './aiSession';
import { useWorkspacePreferences } from './useWorkspacePreferences';
import { processingError } from '../domain/jobs/jobExtractionService';

export default function AiSettings() {
  const { preferences: stored } = useWorkspacePreferences();
  const [pendingPreferences, setPendingPreferences] = useState<
    Partial<Preferences>
  >({});
  const preferences = { ...stored, ...pendingPreferences };
  const [saving, setSaving] = useState(false);
  const { apiKey, setApiKey } = useAiSession();
  const [keyDraft, setKeyDraft] = useState('');
  const [models, setModels] = useState<FreeModel[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    setPendingPreferences((previous) => {
      const remaining = { ...previous };
      for (const key of Object.keys(remaining) as (keyof Preferences)[]) {
        if (remaining[key] === stored[key]) delete remaining[key];
      }
      return remaining;
    });
  }, [stored]);
  async function update(patch: Partial<Preferences>) {
    setError('');
    setPendingPreferences((previous) => ({ ...previous, ...patch }));
    setSaving(true);
    try {
      await repository.updatePreferences(patch);
      setMessage('AI preferences saved.');
    } catch (error) {
      setPendingPreferences({});
      setError(storageMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function refreshModels() {
    if (!preferences.aiEnabled || busy) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { OpenRouterClient } = await import('../domain/jobs/openRouter');
      const available = await new OpenRouterClient(apiKey).listFreeModels(
        request.signal,
      );
      if (!request.signal.aborted) {
        setModels(available);
        setMessage(
          available.length +
            ' free text models verified. Pricing and availability will be checked again before each AI request.',
        );
      }
    } catch (error) {
      if (!request.signal.aborted) setError(processingError(error));
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="ai-settings">
      <p>
        Optional OpenRouter processing uses only the job advertisement you
        explicitly choose to send. Free-model availability and pricing are
        checked before every request. Your API key stays in memory for this
        browser session.
      </p>
      <label className="filter-check">
        <input
          type="checkbox"
          checked={preferences.aiEnabled}
          disabled={saving}
          onChange={(event) => {
            if (!event.target.checked) controller.current?.abort();
            void update({ aiEnabled: event.target.checked });
          }}
        />{' '}
        Enable AI processing
      </label>
      <div className="form-grid">
        <label className="workflow-label">
          OpenRouter API key
          <input
            type="password"
            autoComplete="off"
            value={keyDraft}
            onChange={(event) => setKeyDraft(event.target.value)}
            placeholder={
              apiKey ? 'Key configured for this session' : 'Enter your API key'
            }
          />
        </label>
        <div className="inline-actions">
          <button
            className="secondary-button"
            disabled={!keyDraft.trim()}
            onClick={() => {
              setApiKey(keyDraft);
              setKeyDraft('');
              setMessage('API key configured for this session.');
            }}
          >
            Use session key
          </button>
          <button
            className="secondary-button"
            disabled={!apiKey && !keyDraft}
            onClick={() => {
              setApiKey('');
              setKeyDraft('');
              setMessage('Session key cleared.');
            }}
          >
            Clear key
          </button>
        </div>
        <label className="workflow-label">
          Preferred free model
          <select
            value={preferences.openRouterModel}
            disabled={!preferences.aiEnabled || saving}
            onChange={(event) =>
              void update({ openRouterModel: event.target.value })
            }
          >
            <option value="openrouter/free">
              OpenRouter free router (default)
            </option>
            {preferences.openRouterModel !== 'openrouter/free' &&
              !models.some(
                (model) => model.id === preferences.openRouterModel,
              ) && (
                <option value={preferences.openRouterModel}>
                  {preferences.openRouterModel} (verify before use)
                </option>
              )}
            {models
              .filter((model) => model.id !== 'openrouter/free')
              .map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name ?? model.id} ({model.id})
                </option>
              ))}
          </select>
        </label>
        <div className="inline-actions">
          <button
            className="secondary-button"
            disabled={!preferences.aiEnabled || busy}
            onClick={() => void refreshModels()}
          >
            {busy ? 'Checking…' : 'Refresh free models'}
          </button>
          {busy && (
            <button
              className="secondary-button"
              onClick={() => controller.current?.abort()}
            >
              Cancel model check
            </button>
          )}
        </div>
        <label className="filter-check">
          <input
            type="checkbox"
            checked={preferences.aiExtraction}
            disabled={!preferences.aiEnabled || saving}
            onChange={(event) =>
              void update({ aiExtraction: event.target.checked })
            }
          />{' '}
          Use AI extraction by default
        </label>
        <label className="workflow-label">
          Default summarisation
          <select
            value={preferences.summaryMode}
            disabled={saving}
            onChange={(event) =>
              void update({
                summaryMode: summaryModeSchema.parse(event.target.value),
              })
            }
          >
            <option value="disabled">Disabled</option>
            <option value="local">Local extractive</option>
            <option value="ai" disabled={!preferences.aiEnabled || saving}>
              AI-assisted
            </option>
          </select>
        </label>
      </div>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </div>
  );
}
