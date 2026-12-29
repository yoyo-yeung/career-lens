import { create } from 'zustand';
import {
  GmailProvider,
  loadGoogleOAuth,
} from '../domain/email/providers/gmail';
import { OutlookProvider } from '../domain/email/providers/outlook';
import {
  syncPreferencesSchema,
  type EmailProvider,
  type SyncPreferences,
  type ConnectionStatus,
  type MailboxProvider,
} from '../domain/email/providers/types';
import {
  BrowserCheckpoints,
  MailboxSyncService,
  checkpointKey,
  type SyncResult,
  syncResultSchema,
} from '../domain/email/providers/sync';
import { emailService, repository } from './applicationContext';

const prefsKey = 'careerlens:mailbox-preferences:v1';
const historyKey = 'careerlens:mailbox-last-sync:v1';
function loadPreferences() {
  try {
    return syncPreferencesSchema.parse(
      JSON.parse(localStorage.getItem(prefsKey) ?? '{}'),
    );
  } catch {
    return syncPreferencesSchema.parse({});
  }
}
const checkpoints = new BrowserCheckpoints();
const syncService = new MailboxSyncService(emailService, checkpoints);
let provider: EmailProvider | undefined;
let nextSyncAt = 0;
let googleReady = false;
type State = {
  preferences: SyncPreferences;
  status: ConnectionStatus;
  syncing: boolean;
  revision: number;
  result: SyncResult | undefined;
  message: string;
};
function previousResult(id: MailboxProvider): SyncResult | undefined {
  try {
    const raw = localStorage.getItem(historyKey + ':' + id);
    return raw ? syncResultSchema.parse(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}
export const useMailbox = create<State>(() => ({
  preferences: loadPreferences(),
  status: 'disconnected',
  syncing: false,
  revision: 0,
  result: previousResult(loadPreferences().provider),
  message: '',
}));
const set = useMailbox.setState;
const get = useMailbox.getState;
export function updateMailboxPreferences(changes: Partial<SyncPreferences>) {
  try {
    const preferences = syncPreferencesSchema.parse({
      ...get().preferences,
      ...changes,
    });
    localStorage.setItem(prefsKey, JSON.stringify(preferences));
    set({
      preferences,
      message: '',
      ...(changes.provider
        ? { result: previousResult(preferences.provider) }
        : {}),
    });
  } catch {
    set({
      message:
        'Unable to save mailbox preferences. Check browser storage and settings.',
    });
  }
}
export async function connectMailbox() {
  if (get().syncing || ['connecting', 'disconnecting'].includes(get().status))
    return;
  const preferences = get().preferences;
  const old = provider;
  set({ status: 'connecting', message: '' });
  if (preferences.provider === 'gmail' && !googleReady) {
    try {
      await loadGoogleOAuth();
      googleReady = true;
      set({
        status: 'disconnected',
        message:
          'Google authorisation is ready. Click Connect to open the consent popup.',
      });
    } catch {
      set({
        status: 'error',
        message:
          'Unable to load Google authorisation. Check your connection and try again.',
      });
    }
    return;
  }
  try {
    if (old && (old.id !== preferences.provider || old.id === 'outlook'))
      await old.disconnect();
    provider =
      preferences.provider === 'gmail'
        ? new GmailProvider()
        : new OutlookProvider();
    await provider.connect(
      preferences.provider === 'gmail'
        ? preferences.gmailClientId
        : preferences.outlookClientId,
    );
    nextSyncAt = Date.now() + preferences.intervalMinutes * 60000;
    set({
      status: provider.status,
      result: checkpoints.get(checkpointKey(provider, preferences))?.result,
      message: 'Connected. Suggested updates require your review.',
    });
    if (preferences.syncOnOpen) await syncMailbox();
  } catch (error) {
    set({
      status: provider?.status ?? 'error',
      message: error instanceof Error ? error.message : 'Connection failed.',
    });
  }
}
export async function syncMailbox() {
  if (!provider || get().syncing || get().status === 'connecting') return;
  const preferences = get().preferences;
  const active = provider;
  if (active.id !== preferences.provider || provider.status !== 'connected') {
    set({
      status: provider.status,
      message: 'Connect or reauthorise the selected provider first.',
    });
    return;
  }
  set({ syncing: true, message: 'Syncing recruitment messages…' });
  try {
    const result = await syncService.sync(active, preferences);
    localStorage.setItem(
      historyKey + ':' + preferences.provider,
      JSON.stringify(result),
    );
    set({
      result,
      message: 'Sync complete. Review suggestions in Email updates.',
    });
  } catch (error) {
    set({
      message:
        error instanceof DOMException && error.name === 'AbortError'
          ? 'Sync cancelled. Completed suggestions are retained; the next sync resumes safely.'
          : error instanceof Error && error.name !== 'ZodError'
            ? error.message
            : 'Sync failed. The provider returned an invalid response or browser storage is unavailable.',
    });
  } finally {
    nextSyncAt = Date.now() + preferences.intervalMinutes * 60000;
    set((state) => ({
      syncing: false,
      status: active.status,
      revision: state.revision + 1,
    }));
  }
}
export function cancelMailboxSync() {
  syncService.cancel();
}
export async function disconnectMailbox() {
  if (get().syncing || ['connecting', 'disconnecting'].includes(get().status))
    return;
  const active = provider;
  provider = undefined;
  set({ status: 'disconnecting' });
  try {
    await active?.disconnect();
    set({ message: 'Mailbox disconnected.' });
  } catch (error) {
    set({
      message:
        error instanceof Error
          ? error.message
          : 'Disconnected locally. Revoke consent in your provider account.',
    });
  } finally {
    provider = undefined;
    set({ status: 'disconnected' });
  }
}
export async function removeMailboxData(id: MailboxProvider) {
  if (get().syncing || ['connecting', 'disconnecting'].includes(get().status))
    return;
  try {
    if (provider) await disconnectMailbox();
    set({ status: 'disconnecting' });
    const count = await repository.removeMailboxData(id);
    checkpoints.clear(id);
    localStorage.removeItem(historyKey + ':' + id);
    set((state) => ({
      revision: state.revision + 1,
      result: undefined,
      message: `Removed ${count} mailbox review records and sync references. Confirmed application history is retained.`,
    }));
  } catch {
    set({ message: 'Unable to remove all local mailbox data. Try again.' });
  } finally {
    set({ status: 'disconnected' });
  }
}
export function foregroundMailboxTick() {
  if (!provider) return;
  const { preferences, syncing, status } = get();
  if (status !== 'connecting' && status !== provider.status)
    set({ status: provider.status });
  if (
    document.visibilityState === 'visible' &&
    !syncing &&
    provider.status === 'connected' &&
    preferences.intervalMinutes > 0 &&
    Date.now() >= nextSyncAt
  )
    void syncMailbox();
}
