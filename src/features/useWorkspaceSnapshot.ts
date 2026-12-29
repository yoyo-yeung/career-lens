import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { repository, storageMessage } from './applicationContext';

const readWorkspace = () => repository.snapshot();
const readDashboard = () => repository.dashboardSnapshot();

function useSnapshot<T>(read: () => Promise<T>) {
  const [snapshot, setSnapshot] = useState<T>();
  const [error, setError] = useState('');
  useEffect(() => {
    const subscription = liveQuery(read).subscribe({
      next: (value) => {
        setSnapshot(value);
        setError('');
      },
      error: (error) => setError(storageMessage(error)),
    });
    return () => subscription.unsubscribe();
  }, [read]);
  return { snapshot, error };
}

export function useWorkspaceSnapshot() {
  return useSnapshot(readWorkspace);
}

export function useDashboardSnapshot() {
  return useSnapshot(readDashboard);
}
