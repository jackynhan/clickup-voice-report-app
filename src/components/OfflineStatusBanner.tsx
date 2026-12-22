'use client';

import {
  AlertCircle,
  CloudOff,
  Loader2,
  Paperclip,
  RefreshCw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type { QueuedClickUpPost } from '@/types';

interface OfflineStatusBannerProps {
  isOnline: boolean;
  queuedItems: QueuedClickUpPost[];
  syncing: boolean;
  syncProgressLabel: string;
  onSyncAll: () => void;
  onRetryItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
}

function formatQueuedTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function OfflineStatusBanner({
  isOnline,
  queuedItems,
  syncing,
  syncProgressLabel,
  onSyncAll,
  onRetryItem,
  onRemoveItem,
}: OfflineStatusBannerProps) {
  if (isOnline && queuedItems.length === 0) {
    return null;
  }

  const failedCount = queuedItems.filter(
    (item) => item.status === 'failed'
  ).length;

  return (
    <div className="mb-4 space-y-2">
      {/* Subtle Offline Connectivity Banner */}
      {!isOnline && (
        <div
          id="banner-offline-mode"
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900"
        >
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
            <span>Offline mode — drafts and photos are saved locally.</span>
          </div>
          {queuedItems.length > 0 && (
            <span className="shrink-0 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
              {queuedItems.length} queued
            </span>
          )}
        </div>
      )}

      {/* Offline Post Queue Indicator & Sync Controls */}
      {queuedItems.length > 0 && (
        <div
          id="banner-offline-queue"
          className={cn(
            'rounded-2xl border p-3.5 shadow-xs space-y-2.5',
            failedCount > 0
              ? 'border-red-200 bg-red-50/70'
              : 'border-blue-200 bg-blue-50/70'
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CloudOff
                className={cn(
                  'h-4 w-4 shrink-0',
                  failedCount > 0 ? 'text-red-600' : 'text-blue-700'
                )}
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">
                  {syncing
                    ? syncProgressLabel || 'Syncing queued reports...'
                    : `${queuedItems.length} ${queuedItems.length === 1 ? 'report' : 'reports'} in Offline Queue${failedCount > 0 ? ` (${failedCount} failed)` : ''}`}
                </p>
                {!syncing && (
                  <p className="text-[11px] text-slate-600">
                    {isOnline
                      ? 'Ready to sync to ClickUp Task Activity.'
                      : 'Will sync automatically once back online.'}
                  </p>
                )}
              </div>
            </div>

            {isOnline && (
              <button
                id="btn-sync-queued-reports"
                type="button"
                onClick={onSyncAll}
                disabled={syncing}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {syncing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Syncing...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Sync Queued Reports</span>
                  </>
                )}
              </button>
            )}
          </div>

          <ul className="space-y-1.5">
            {queuedItems.map((item) => {
              const isFailed = item.status === 'failed';
              const isItemSyncing = item.status === 'syncing';
              const queuedTime = formatQueuedTime(item.queuedAt);

              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-slate-900">
                        {item.taskTitle || item.clientName || item.taskId}
                      </span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {item.targetStatus}
                      </span>
                      {item.attachments.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-500">
                          <Paperclip className="h-2.5 w-2.5" />
                          {item.attachments.length}
                        </span>
                      )}
                      {queuedTime && (
                        <span className="text-[10px] text-slate-400">
                          Queued {queuedTime}
                        </span>
                      )}
                    </div>

                    {isFailed && item.lastError && (
                      <p className="flex items-start gap-1 text-[11px] font-medium text-red-700">
                        <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{item.lastError}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isItemSyncing ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Syncing
                      </span>
                    ) : isOnline ? (
                      <button
                        type="button"
                        onClick={() => onRetryItem(item.id)}
                        disabled={syncing}
                        className={cn(
                          'inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition disabled:opacity-50',
                          isFailed
                            ? 'bg-red-600 text-white hover:bg-red-700'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{isFailed ? 'Retry' : 'Sync'}</span>
                      </button>
                    ) : (
                      <span className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
                        Queued (Offline)
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      disabled={isItemSyncing}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      aria-label={`Remove queued report ${item.taskTitle}`}
                      title="Remove from queue"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
