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
  refresh: () => Promise<void>;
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

  const refresh = useCallback(async () => {
    const requestId = ++requestCounterRef.current;
    setLoading(true);
    setError(null);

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

      setTasks(data.tasks ?? []);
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
      setTasks([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load assigned ClickUp tasks.'
      );
    } finally {
      if (requestId === requestCounterRef.current) {
        setLoading(false);
      }
    }
  }, [technicianKey, userIdOverride, includeClosed, apiTokenOverride]);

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
  };
}
