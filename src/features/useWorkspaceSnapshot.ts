import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import type { Snapshot } from '../persistence/applicationRepository';
import { repository, storageMessage } from './applicationContext';

export function useWorkspaceSnapshot() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  useEffect(() => {
    const subscription = liveQuery(() => repository.snapshot()).subscribe({
      next: (value) => {
        setSnapshot(value);
        setError('');
      },
      error: (error) => setError(storageMessage(error)),
    });
    return () => subscription.unsubscribe();
  }, []);
  return { snapshot, error };
}
