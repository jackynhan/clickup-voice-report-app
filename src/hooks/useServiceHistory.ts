'use client';

import { useCallback, useEffect, useState } from 'react';
import { historyStorageService } from '@/services/historyStorageService';
import type { HistoryQueryFilter, ServiceReport } from '@/types';

export interface UseServiceHistoryReturn {
  reports: ServiceReport[];
  totalCount: number;
  clients: string[];
  technicians: string[];
  filter: HistoryQueryFilter;
  setFilter: (next: HistoryQueryFilter) => void;
  resetFilter: () => void;
  loading: boolean;
  error: string | null;
  saveToHistory: (report: ServiceReport) => Promise<ServiceReport>;
  deleteFromHistory: (id: string) => Promise<void>;
  refreshHistory: () => Promise<void>;
}

const EMPTY_FILTER: HistoryQueryFilter = {
  searchQuery: '',
  clientName: 'all',
  technicianName: 'all',
  dateFrom: '',
  dateTo: '',
};

export function useServiceHistory(): UseServiceHistoryReturn {
  const [reports, setReports] = useState<ServiceReport[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [clients, setClients] = useState<string[]>([]);
  const [technicians, setTechnicians] = useState<string[]>([]);
  const [filter, setFilter] = useState<HistoryQueryFilter>(EMPTY_FILTER);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (activeFilter: HistoryQueryFilter) => {
    setLoading(true);
    setError(null);
    try {
      const [filtered, all, clientList, techList] = await Promise.all([
        historyStorageService.listReports(activeFilter),
        historyStorageService.listReports(),
        historyStorageService.listClients(),
        historyStorageService.listTechnicians(),
      ]);
      setReports(filtered);
      setTotalCount(all.length);
      setClients(clientList);
      setTechnicians(techList);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load service history from IndexedDB.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(filter);
  }, [filter, loadData]);

  const saveToHistory = useCallback(
    async (report: ServiceReport): Promise<ServiceReport> => {
      const saved = await historyStorageService.saveReport(report);
      await loadData(filter);
      return saved;
    },
    [filter, loadData]
  );

  const deleteFromHistory = useCallback(
    async (id: string): Promise<void> => {
      await historyStorageService.deleteReport(id);
      await loadData(filter);
    },
    [filter, loadData]
  );

  const refreshHistory = useCallback(async () => {
    await loadData(filter);
  }, [filter, loadData]);

  const resetFilter = useCallback(() => {
    setFilter(EMPTY_FILTER);
  }, []);

  return {
    reports,
    totalCount,
    clients,
    technicians,
    filter,
    setFilter,
    resetFilter,
    loading,
    error,
    saveToHistory,
    deleteFromHistory,
    refreshHistory,
  };
}
