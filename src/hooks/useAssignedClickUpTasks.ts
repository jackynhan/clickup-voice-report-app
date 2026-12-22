'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClickUpTask,
  ClickUpTasksResponse,
  PublicTechnicianOption,
} from '@/types';

const DEFAULT_FALLBACK_ROSTER: PublicTechnicianOption[] = [
  { key: 'jacky', name: 'Jacky', configured: false },
];

export interface UseAssignedClickUpTasksReturn {
  tasks: ClickUpTask[];
  source: 'clickup' | 'mock' | 'unconfigured';
  technicians: PublicTechnicianOption[];
  selectedTechnician: PublicTechnicianOption | null;
  defaultTechnicianKey: string;
  configurationRequired: boolean;
  notice: string | null;
  fetchedAt: string | null;
  loading: boolean;
  error: string | null;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  applyLocalTaskStatus: (taskId: string, nextStatus: string) => void;
}

export function useAssignedClickUpTasks(
  technicianKey: string,
  userIdOverride?: string,
  includeClosed = false,
  apiTokenOverride?: string
): UseAssignedClickUpTasksReturn {
  const [tasks, setTasks] = useState<ClickUpTask[]>([]);
  const [source, setSource] = useState<'clickup' | 'mock' | 'unconfigured'>(
    'mock'
  );
  const [technicians, setTechnicians] = useState<PublicTechnicianOption[]>(
    DEFAULT_FALLBACK_ROSTER
  );
  const [selectedTechnician, setSelectedTechnician] =
    useState<PublicTechnicianOption | null>(
      DEFAULT_FALLBACK_ROSTER[0] ?? null
    );
  const [defaultTechnicianKey, setDefaultTechnicianKey] = useState('jacky');
  const [configurationRequired, setConfigurationRequired] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const requestCounterRef = useRef(0);
  const recentStatusOverridesRef = useRef<
    Map<string, { status: string; updatedIso: string; expiresAt: number }>
  >(new Map());

  const applyLocalTaskStatus = useCallback(
    (taskId: string, nextStatus: string) => {
      const cleanStatus = nextStatus.trim();
      if (!taskId || !cleanStatus) return;
      const nowIso = new Date().toISOString();
      recentStatusOverridesRef.current.set(taskId, {
        status: cleanStatus,
        updatedIso: nowIso,
        expiresAt: Date.now() + 15000,
      });
      setTasks((prev) =>
        prev.map((task) =>
          task.id === taskId
            ? {
                ...task,
                status: cleanStatus,
                dateUpdated: nowIso,
              }
            : task
        )
      );
    },
    []
  );

  const refresh = useCallback(
    async (refreshOptions?: { silent?: boolean }) => {
      const requestId = ++requestCounterRef.current;
      const silent = Boolean(refreshOptions?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const params = new URLSearchParams();
        if (technicianKey.trim()) {
          params.set('technician', technicianKey.trim().toLowerCase());
        }
        if (userIdOverride?.trim()) {
          params.set('userId', userIdOverride.trim());
        }
        if (includeClosed) {
          params.set('includeClosed', 'true');
        }

        const headers: HeadersInit = {};
        const customToken = apiTokenOverride?.trim();
        if (customToken) {
          headers['X-ClickUp-Token'] = customToken;
        }

        const url = `/api/clickup/assigned-tasks${params.toString() ? `?${params.toString()}` : ''}`;
        const response = await fetch(url, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });

        if (!response.ok) {
          throw new Error(`Failed to fetch tasks (HTTP ${response.status})`);
        }

        const data = (await response.json()) as ClickUpTasksResponse;

        // Ignore stale responses if the technician switched mid-flight
        if (requestId !== requestCounterRef.current) return;

        const nowMs = Date.now();
        const mergedTasks = (data.tasks ?? []).map((task) => {
          const override = recentStatusOverridesRef.current.get(task.id);
          if (!override) return task;
          if (nowMs > override.expiresAt) {
            recentStatusOverridesRef.current.delete(task.id);
            return task;
          }
          if (
            task.status.trim().toLowerCase() ===
            override.status.trim().toLowerCase()
          ) {
            recentStatusOverridesRef.current.delete(task.id);
            return task;
          }
          return silent
            ? {
                ...task,
                status: override.status,
                dateUpdated: task.dateUpdated || override.updatedIso,
              }
            : task;
        });

        setTasks(mergedTasks);
        setSource(data.source ?? 'unconfigured');
        if (Array.isArray(data.technicians)) {
          setTechnicians(data.technicians);
        }
        setSelectedTechnician(data.selectedTechnician ?? null);
        if (data.defaultTechnicianKey) {
          setDefaultTechnicianKey(data.defaultTechnicianKey);
        }
        setConfigurationRequired(Boolean(data.configurationRequired));
        setNotice(data.notice ?? null);
        setFetchedAt(data.fetchedAt ?? new Date().toISOString());
      } catch (err) {
        if (requestId !== requestCounterRef.current) return;
        if (!silent) {
          setTasks([]);
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load assigned ClickUp tasks.'
          );
        }
      } finally {
        if (requestId === requestCounterRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [technicianKey, userIdOverride, includeClosed, apiTokenOverride]
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    tasks,
    source,
    technicians,
    selectedTechnician,
    defaultTechnicianKey,
    configurationRequired,
    notice,
    fetchedAt,
    loading,
    error,
    refresh,
    applyLocalTaskStatus,
  };
}
