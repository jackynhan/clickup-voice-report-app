'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ClickUpTask, ClickUpTasksResponse } from '@/types';

export interface UseAssignedClickUpTasksReturn {
  tasks: ClickUpTask[];
  source: 'clickup' | 'mock';
  notice: string | null;
  fetchedAt: string | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useAssignedClickUpTasks(): UseAssignedClickUpTasksReturn {
  const [tasks, setTasks] = useState<ClickUpTask[]>([]);
  const [source, setSource] = useState<'clickup' | 'mock'>('mock');
  const [notice, setNotice] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/clickup/assigned-tasks', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch tasks (HTTP ${response.status})`);
      }
      const data = (await response.json()) as ClickUpTasksResponse;
      setTasks(data.tasks ?? []);
      setSource(data.source ?? 'mock');
      setNotice(data.notice ?? null);
      setFetchedAt(data.fetchedAt ?? new Date().toISOString());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load assigned ClickUp tasks.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    tasks,
    source,
    notice,
    fetchedAt,
    loading,
    error,
    refresh,
  };
}
