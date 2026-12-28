import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import {
  defaultPreferences,
  repository,
  storageMessage,
} from './applicationContext';

export function useWorkspacePreferences() {
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [error, setError] = useState('');
  useEffect(() => {
    const subscription = liveQuery(() => repository.preferences()).subscribe({
      next: (value) => {
        setPreferences(value);
        setError('');
      },
      error: (error) => setError(storageMessage(error)),
    });
    return () => subscription.unsubscribe();
  }, []);
  return { preferences, error };
}
