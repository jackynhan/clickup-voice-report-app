import { getClickUpTaskUrl } from '@/services/reportFormatter';
import type {
  AttachmentCategory,
  HistoryQueryFilter,
  PhotoAttachment,
  ReportHistoryRepository,
  ServiceReport,
} from '@/types';

const DB_NAME = 'clickup-voice-report-db';
const DB_VERSION = 1;
const STORE_REPORTS = 'service_reports';
const DRAFT_STORAGE_KEY = 'clickup_voice_report_active_draft_v1';

const memoryFallbackStore = new Map<string, ServiceReport>();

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
        report.taskId,
        report.taskCustomId,
        report.clientName,
        report.projectName,
        report.listName,
        report.siteLocation,
        report.technicianName,
        report.summaryNotesMarkdown,
        report.quoteHandoffSummary,
        ...report.followUps.map((f) => `${f.title} ${f.assignee} ${f.notes}`),
        ...report.quoteItems.map(
          (q) => `${q.equipmentName} ${q.modelOrSku} ${q.engineeringNotes}`
        ),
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
      return memoryFallbackStore.get(id) ?? null;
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
      return result;
    } catch {
      return memoryFallbackStore.get(id) ?? null;
    }
  }

  async listReports(filter?: HistoryQueryFilter): Promise<ServiceReport[]> {
    if (!isBrowserIndexedDBAvailable()) {
      return applyHistoryFilter(
        Array.from(memoryFallbackStore.values()),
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
      return applyHistoryFilter(all, filter);
    } catch {
      return applyHistoryFilter(
        Array.from(memoryFallbackStore.values()),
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

export function saveDraftToSession(report: ServiceReport): void {
  if (typeof window === 'undefined') return;
  try {
    // Store lightweight draft without bloating localStorage quota if photos are large
    const approxSize = JSON.stringify(report).length;
    if (approxSize < 3_500_000) {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(report));
    }
  } catch {
    // Ignore storage quota errors on mobile browsers
  }
}

export function loadDraftFromSession(): ServiceReport | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ServiceReport;
  } catch {
    return null;
  }
}

export function clearDraftFromSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Compresses mobile camera photos or floor-plan/schematic uploads into a compact
 * JPEG data URL suitable for IndexedDB storage while keeping schematic labels readable.
 */
export async function compressAttachmentFile(
  file: File,
  category: AttachmentCategory
): Promise<PhotoAttachment> {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const maxDimension = category === 'onsite_photo' ? 1440 : 2048;
  const quality = category === 'onsite_photo' ? 0.76 : 0.86;

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return {
      id,
      category,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      dataUrl: rawDataUrl,
      caption: '',
      label:
        category === 'floor_plan'
          ? 'Floor Plan'
          : category === 'system_schematic'
            ? 'System Schematic'
            : undefined,
      createdAt: new Date().toISOString(),
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed.'));
      el.src = rawDataUrl;
    });

    let targetWidth = img.naturalWidth || img.width;
    let targetHeight = img.naturalHeight || img.height;

    if (targetWidth > maxDimension || targetHeight > maxDimension) {
      if (targetWidth >= targetHeight) {
        targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
        targetWidth = maxDimension;
      } else {
        targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
        targetHeight = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
    const estimatedBytes = Math.round((compressedDataUrl.length * 3) / 4);

    return {
      id,
      category,
      fileName: file.name,
      mimeType: 'image/jpeg',
      sizeBytes: estimatedBytes,
      width: targetWidth,
      height: targetHeight,
      dataUrl: compressedDataUrl,
      caption: '',
      label:
        category === 'floor_plan'
          ? 'Floor Plan'
          : category === 'system_schematic'
            ? 'System Schematic'
            : undefined,
      createdAt: new Date().toISOString(),
    };
  } catch {
    return {
      id,
      category,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      dataUrl: rawDataUrl,
      caption: '',
      label:
        category === 'floor_plan'
          ? 'Floor Plan'
          : category === 'system_schematic'
            ? 'System Schematic'
            : undefined,
      createdAt: new Date().toISOString(),
    };
  }
}
