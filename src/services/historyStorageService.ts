import { createCompressedAttachment } from '@/lib/imageCompression';
import {
  getClickUpTaskUrl,
  normalizeServiceStatus,
} from '@/services/reportFormatter';
import type {
  AttachmentCategory,
  HistoryQueryFilter,
  PhotoAttachment,
  QueuedClickUpPost,
  ReportHistoryRepository,
  ServiceReport,
} from '@/types';

function normalizeStoredReport(report: ServiceReport): ServiceReport {
  const normalizedStatus = normalizeServiceStatus(report.serviceStatus);
  if (normalizedStatus === report.serviceStatus) return report;
  return {
    ...report,
    serviceStatus: normalizedStatus,
  };
}

const DB_NAME = 'clickup-voice-report-db';
const DB_VERSION = 2;
const STORE_REPORTS = 'service_reports';
const STORE_DRAFTS = 'active_drafts';
const STORE_OFFLINE_QUEUE = 'offline_post_queue';
const ACTIVE_DRAFT_KEY = 'active';
const LEGACY_DRAFT_STORAGE_KEY = 'clickup_voice_report_active_draft_v1';

interface StoredDraftEnvelope {
  key: string;
  report: ServiceReport;
  savedAt: string;
}

const memoryFallbackStore = new Map<string, ServiceReport>();
const memoryDraftStore = new Map<string, StoredDraftEnvelope>();
const memoryQueueStore = new Map<string, QueuedClickUpPost>();

function isBrowserIndexedDBAvailable(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined'
  );
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowserIndexedDBAvailable()) {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_REPORTS)) {
        const store = db.createObjectStore(STORE_REPORTS, { keyPath: 'id' });
        store.createIndex('serviceDate', 'serviceDate', { unique: false });
        store.createIndex('clientName', 'clientName', { unique: false });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_OFFLINE_QUEUE)) {
        const queueStore = db.createObjectStore(STORE_OFFLINE_QUEUE, {
          keyPath: 'id',
        });
        queueStore.createIndex('queuedAt', 'queuedAt', { unique: false });
        queueStore.createIndex('taskId', 'taskId', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

function applyHistoryFilter(
  reports: ServiceReport[],
  filter?: HistoryQueryFilter
): ServiceReport[] {
  const sorted = [...reports].sort((a, b) => {
    const dateCompare = (b.serviceDate || '').localeCompare(a.serviceDate || '');
    if (dateCompare !== 0) return dateCompare;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  if (!filter) return sorted;

  const query = filter.searchQuery?.trim().toLowerCase();
  const clientFilter = filter.clientName?.trim().toLowerCase();
  const techFilter = filter.technicianName?.trim().toLowerCase();
  const dateFrom = filter.dateFrom?.trim();
  const dateTo = filter.dateTo?.trim();

  return sorted.filter((report) => {
    if (clientFilter && clientFilter !== 'all') {
      if (report.clientName.trim().toLowerCase() !== clientFilter) {
        return false;
      }
    }

    if (techFilter && techFilter !== 'all') {
      if (report.technicianName.trim().toLowerCase() !== techFilter) {
        return false;
      }
    }

    if (dateFrom && report.serviceDate && report.serviceDate < dateFrom) {
      return false;
    }

    if (dateTo && report.serviceDate && report.serviceDate > dateTo) {
      return false;
    }

    if (query) {
      const haystack = [
        report.taskTitle,
        report.taskDescription,
        report.taskId,
        report.taskCustomId,
        report.clientName,
        report.projectName,
        report.listName,
        report.siteLocation,
        report.technicianName,
        report.summaryNotesMarkdown,
        ...report.followUps.map((f) => `${f.title} ${f.assignee} ${f.notes}`),
        ...report.photos.map((p) => `${p.caption} ${p.label ?? ''} ${p.fileName}`),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

class IndexedDBReportRepository implements ReportHistoryRepository {
  async saveReport(report: ServiceReport): Promise<ServiceReport> {
    const now = new Date().toISOString();
    const resolvedTaskUrl = getClickUpTaskUrl(report) ?? undefined;
    const record: ServiceReport = {
      ...report,
      ...(resolvedTaskUrl ? { taskUrl: resolvedTaskUrl } : {}),
      createdAt: report.createdAt || now,
      updatedAt: report.updatedAt || now,
    };

    if (!isBrowserIndexedDBAvailable()) {
      memoryFallbackStore.set(record.id, record);
      return record;
    }

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_REPORTS, 'readwrite');
        tx.objectStore(STORE_REPORTS).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to write report to IndexedDB.'));
      });
      db.close();
      return record;
    } catch {
      memoryFallbackStore.set(record.id, record);
      return record;
    }
  }

  async getReportById(id: string): Promise<ServiceReport | null> {
    if (!isBrowserIndexedDBAvailable()) {
      const mem = memoryFallbackStore.get(id);
      return mem ? normalizeStoredReport(mem) : null;
    }

    try {
      const db = await openDatabase();
      const result = await new Promise<ServiceReport | null>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_REPORTS, 'readonly');
          const req = tx.objectStore(STORE_REPORTS).get(id);
          req.onsuccess = () =>
            resolve((req.result as ServiceReport | undefined) ?? null);
          req.onerror = () =>
            reject(req.error ?? new Error('Failed to read report.'));
        }
      );
      db.close();
      return result ? normalizeStoredReport(result) : null;
    } catch {
      const mem = memoryFallbackStore.get(id);
      return mem ? normalizeStoredReport(mem) : null;
    }
  }

  async listReports(filter?: HistoryQueryFilter): Promise<ServiceReport[]> {
    if (!isBrowserIndexedDBAvailable()) {
      return applyHistoryFilter(
        Array.from(memoryFallbackStore.values()).map(normalizeStoredReport),
        filter
      );
    }

    try {
      const db = await openDatabase();
      const all = await new Promise<ServiceReport[]>((resolve, reject) => {
        const tx = db.transaction(STORE_REPORTS, 'readonly');
        const req = tx.objectStore(STORE_REPORTS).getAll();
        req.onsuccess = () => resolve((req.result as ServiceReport[]) ?? []);
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to list reports.'));
      });
      db.close();
      return applyHistoryFilter(all.map(normalizeStoredReport), filter);
    } catch {
      return applyHistoryFilter(
        Array.from(memoryFallbackStore.values()).map(normalizeStoredReport),
        filter
      );
    }
  }

  async deleteReport(id: string): Promise<void> {
    memoryFallbackStore.delete(id);
    if (!isBrowserIndexedDBAvailable()) return;

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_REPORTS, 'readwrite');
        tx.objectStore(STORE_REPORTS).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error('Failed to delete report.'));
      });
      db.close();
    } catch {
      // Fallback already cleared
    }
  }

  async listClients(): Promise<string[]> {
    const reports = await this.listReports();
    const clientSet = new Set<string>();
    for (const r of reports) {
      const name = r.clientName.trim();
      if (name) clientSet.add(name);
    }
    return Array.from(clientSet).sort((a, b) => a.localeCompare(b));
  }

  async listTechnicians(): Promise<string[]> {
    const reports = await this.listReports();
    const techSet = new Set<string>();
    for (const r of reports) {
      const name = r.technicianName.trim();
      if (name) techSet.add(name);
    }
    return Array.from(techSet).sort((a, b) => a.localeCompare(b));
  }

  async exportAll(): Promise<ServiceReport[]> {
    return this.listReports();
  }
}

export const historyStorageService: ReportHistoryRepository =
  new IndexedDBReportRepository();

/**
 * Returns true if the draft contains any real technician input or linked task
 * worth persisting and restoring across reloads.
 */
export function hasMeaningfulDraftContent(
  report: ServiceReport | null | undefined
): boolean {
  if (!report) return false;
  return Boolean(
    report.taskId ||
      report.taskTitle.trim() ||
      report.clientName.trim() ||
      report.siteLocation.trim() ||
      report.rawTranscript?.trim() ||
      report.summaryNotesMarkdown.trim() ||
      report.structuredDraft?.equipmentSummary?.some((e) => e.trim()) ||
      report.structuredDraft?.findings.some((f) => f.trim()) ||
      report.structuredDraft?.actionsTaken.some((a) => a.trim()) ||
      report.structuredDraft?.testingAndHandover.trim() ||
      report.photos.length > 0 ||
      report.followUps.some((f) => f.title.trim() || f.notes.trim())
  );
}

/**
 * Persists the active in-progress report draft (including compressed photos)
 * to IndexedDB so it survives page reloads and offline sessions.
 */
export async function saveActiveDraft(report: ServiceReport): Promise<string> {
  const savedAt = report.updatedAt || new Date().toISOString();
  const resolvedTaskUrl = getClickUpTaskUrl(report) ?? undefined;
  const envelope: StoredDraftEnvelope = {
    key: ACTIVE_DRAFT_KEY,
    report: {
      ...report,
      ...(resolvedTaskUrl ? { taskUrl: resolvedTaskUrl } : {}),
      updatedAt: savedAt,
    },
    savedAt,
  };

  memoryDraftStore.set(ACTIVE_DRAFT_KEY, envelope);

  if (!isBrowserIndexedDBAvailable()) {
    saveDraftToSession(envelope.report);
    return savedAt;
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).put(envelope);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to persist active draft.'));
    });
    db.close();
  } catch {
    saveDraftToSession(envelope.report);
  }

  return savedAt;
}

/**
 * Loads the active in-progress draft from IndexedDB (migrating any legacy
 * localStorage draft automatically if IndexedDB has none).
 */
export async function loadActiveDraft(): Promise<{
  report: ServiceReport;
  savedAt: string;
} | null> {
  if (isBrowserIndexedDBAvailable()) {
    try {
      const db = await openDatabase();
      const envelope = await new Promise<StoredDraftEnvelope | null>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_DRAFTS, 'readonly');
          const req = tx.objectStore(STORE_DRAFTS).get(ACTIVE_DRAFT_KEY);
          req.onsuccess = () =>
            resolve((req.result as StoredDraftEnvelope | undefined) ?? null);
          req.onerror = () =>
            reject(req.error ?? new Error('Failed to read active draft.'));
        }
      );
      db.close();

      if (envelope?.report && hasMeaningfulDraftContent(envelope.report)) {
        return {
          report: normalizeStoredReport(envelope.report),
          savedAt: envelope.savedAt || envelope.report.updatedAt,
        };
      }
    } catch {
      // Fall through to legacy localStorage / memory fallback
    }
  }

  const mem = memoryDraftStore.get(ACTIVE_DRAFT_KEY);
  if (mem?.report && hasMeaningfulDraftContent(mem.report)) {
    return {
      report: normalizeStoredReport(mem.report),
      savedAt: mem.savedAt,
    };
  }

  const legacy = loadDraftFromSession();
  if (legacy && hasMeaningfulDraftContent(legacy)) {
    return {
      report: normalizeStoredReport(legacy),
      savedAt: legacy.updatedAt,
    };
  }

  return null;
}

/**
 * Clears the persisted active draft from both IndexedDB and legacy localStorage.
 */
export async function clearActiveDraft(): Promise<void> {
  memoryDraftStore.delete(ACTIVE_DRAFT_KEY);
  clearDraftFromSession();

  if (!isBrowserIndexedDBAvailable()) return;

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).delete(ACTIVE_DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to clear active draft.'));
    });
    db.close();
  } catch {
    // Already cleared in memory and localStorage
  }
}

export function saveDraftToSession(report: ServiceReport): void {
  if (typeof window === 'undefined') return;
  try {
    const approxSize = JSON.stringify(report).length;
    if (approxSize < 3_500_000) {
      window.localStorage.setItem(
        LEGACY_DRAFT_STORAGE_KEY,
        JSON.stringify(report)
      );
    }
  } catch {
    // Ignore storage quota errors on mobile browsers
  }
}

export function loadDraftFromSession(): ServiceReport | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LEGACY_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ServiceReport;
  } catch {
    return null;
  }
}

export function clearDraftFromSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

// ============================================================================
// Offline Post Queue (IndexedDB Store)
// ============================================================================

export async function enqueueOfflinePost(
  item: QueuedClickUpPost
): Promise<QueuedClickUpPost> {
  memoryQueueStore.set(item.id, item);

  if (!isBrowserIndexedDBAvailable()) {
    return item;
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readwrite');
      tx.objectStore(STORE_OFFLINE_QUEUE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to save item to offline queue.'));
    });
    db.close();
  } catch {
    // Kept in memoryQueueStore fallback
  }

  return item;
}

export async function updateOfflineQueueItem(
  item: QueuedClickUpPost
): Promise<QueuedClickUpPost> {
  return enqueueOfflinePost(item);
}

export async function listOfflineQueue(): Promise<QueuedClickUpPost[]> {
  if (!isBrowserIndexedDBAvailable()) {
    return Array.from(memoryQueueStore.values()).sort((a, b) =>
      a.queuedAt.localeCompare(b.queuedAt)
    );
  }

  try {
    const db = await openDatabase();
    const items = await new Promise<QueuedClickUpPost[]>((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_OFFLINE_QUEUE).getAll();
      req.onsuccess = () =>
        resolve((req.result as QueuedClickUpPost[]) ?? []);
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to read offline queue.'));
    });
    db.close();
    return items.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  } catch {
    return Array.from(memoryQueueStore.values()).sort((a, b) =>
      a.queuedAt.localeCompare(b.queuedAt)
    );
  }
}

export async function removeOfflineQueueItem(id: string): Promise<void> {
  memoryQueueStore.delete(id);
  if (!isBrowserIndexedDBAvailable()) return;

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readwrite');
      tx.objectStore(STORE_OFFLINE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(
          tx.error ?? new Error('Failed to remove item from offline queue.')
        );
    });
    db.close();
  } catch {
    // Already deleted from memory fallback
  }
}

/**
 * Delegates to the shared client-side canvas image compression helper.
 */
export async function compressAttachmentFile(
  file: File,
  category: AttachmentCategory
): Promise<PhotoAttachment> {
  return createCompressedAttachment(file, category);
}
