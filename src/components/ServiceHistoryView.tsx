'use client';

import { useState } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  Camera,
  CheckSquare,
  Clock,
  Copy,
  ExternalLink,
  FolderOpen,
  History,
  Map,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDuration, getClickUpTaskUrl } from '@/services/reportFormatter';
import type { HistoryQueryFilter, ServiceReport, ServiceStatus } from '@/types';

interface ServiceHistoryViewProps {
  reports: ServiceReport[];
  totalCount: number;
  clients: string[];
  technicians: string[];
  filter: HistoryQueryFilter;
  loading: boolean;
  onFilterChange: (next: HistoryQueryFilter) => void;
  onResetFilter: () => void;
  onReopenReport: (report: ServiceReport) => void;
  onPreviewCopyReport: (report: ServiceReport) => void;
  onDeleteReport: (id: string) => Promise<void>;
}

const STATUS_BADGE: Record<ServiceStatus, { label: string; className: string }> = {
  completed: {
    label: 'Completed',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  follow_up_required: {
    label: 'Follow-Up',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  pending_parts: {
    label: 'Pending Parts',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  monitoring: {
    label: 'Monitoring',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
};

export function ServiceHistoryView({
  reports,
  totalCount,
  clients,
  technicians,
  filter,
  loading,
  onFilterChange,
  onResetFilter,
  onReopenReport,
  onPreviewCopyReport,
  onDeleteReport,
}: ServiceHistoryViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const hasActiveFilter = Boolean(
    filter.searchQuery?.trim() ||
      (filter.clientName && filter.clientName !== 'all') ||
      (filter.technicianName && filter.technicianName !== 'all') ||
      filter.dateFrom ||
      filter.dateTo
  );

  return (
    <section aria-labelledby="history-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="history-heading"
            className="text-lg font-bold tracking-tight text-slate-900"
          >
            Service History Archive
          </h2>
          <p className="text-sm text-slate-600">
            Stored locally on this device via IndexedDB ({totalCount} saved{' '}
            {totalCount === 1 ? 'report' : 'reports'}). Filter by date, technician, or client anytime.
          </p>
        </div>

        {hasActiveFilter && (
          <button
            id="btn-reset-history-filters"
            type="button"
            onClick={onResetFilter}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="input-history-search"
            type="search"
            value={filter.searchQuery ?? ''}
            onChange={(e) =>
              onFilterChange({ ...filter, searchQuery: e.target.value })
            }
            placeholder="Search notes, client, technician, ClickUp ref, parts..."
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="filter-history-technician"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Prepared By (Person)
            </label>
            <select
              id="filter-history-technician"
              value={filter.technicianName || 'all'}
              onChange={(e) =>
                onFilterChange({ ...filter, technicianName: e.target.value })
              }
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Technicians</option>
              {technicians.map((tech) => (
                <option key={tech} value={tech}>
                  {tech}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-history-client"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Client
            </label>
            <select
              id="filter-history-client"
              value={filter.clientName || 'all'}
              onChange={(e) =>
                onFilterChange({ ...filter, clientName: e.target.value })
              }
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Clients ({clients.length})</option>
              {clients.map((client) => (
                <option key={client} value={client}>
                  {client}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-history-from"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Date From
            </label>
            <input
              id="filter-history-from"
              type="date"
              value={filter.dateFrom ?? ''}
              onChange={(e) =>
                onFilterChange({ ...filter, dateFrom: e.target.value })
              }
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="filter-history-to"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Date To
            </label>
            <input
              id="filter-history-to"
              type="date"
              value={filter.dateTo ?? ''}
              onChange={(e) =>
                onFilterChange({ ...filter, dateTo: e.target.value })
              }
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Results List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
            />
          ))}
        </div>
      ) : reports.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <History className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2.5 text-sm font-semibold text-slate-700">
            {totalCount === 0
              ? 'No saved service reports yet'
              : 'No reports match your current filters'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totalCount === 0
              ? 'Complete a report in the Report Editor and copy or save it to build your searchable service archive.'
              : 'Try clearing the date range or client filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const onsiteCount = report.photos.filter(
              (p) => p.category === 'onsite_photo'
            ).length;
            const diagramCount = report.photos.filter(
              (p) =>
                p.category === 'floor_plan' || p.category === 'system_schematic'
            ).length;
            const badge = STATUS_BADGE[report.serviceStatus];
            const isDeleting = confirmDeleteId === report.id;
            const clickUpUrl = getClickUpTaskUrl(report);

            return (
              <article
                key={report.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {report.taskCustomId && (
                      <span className="font-mono-code rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {report.taskCustomId}
                      </span>
                    )}
                    <span
                      className={cn(
                        'rounded-md border px-2 py-0.5 text-xs font-semibold',
                        badge.className
                      )}
                    >
                      {badge.label}
                    </span>
                    {report.postedToClickUpAt && (
                      <span
                        title={`Posted to ClickUp Task Activity on ${new Date(report.postedToClickUpAt).toLocaleString()}${report.clickUpStatusUpdatedTo ? ` · Status: ${report.clickUpStatusUpdatedTo.toUpperCase()}` : ''}${report.uploadedClickUpAttachmentIds?.length ? ` · ${report.uploadedClickUpAttachmentIds.length} attachments uploaded` : ''}`}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"
                      >
                        <CheckSquare className="h-3 w-3" />
                        Posted to ClickUp
                        {report.clickUpStatusUpdatedTo
                          ? ` · ${report.clickUpStatusUpdatedTo.toUpperCase()}`
                          : ''}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs tabular-nums text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {report.serviceDate || 'No date'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <Clock className="h-3.5 w-3.5 text-blue-600" />
                      {formatDuration(report.workDurationMinutes)}
                    </span>
                  </div>
                </div>

                <h3 className="mt-2 text-base font-semibold text-slate-900">
                  {report.taskTitle || 'Untitled Service Visit'}
                </h3>

                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                    <Building2 className="h-3.5 w-3.5 text-slate-400" />
                    {report.clientName || 'No client'}
                  </span>
                  {report.projectName && (
                    <span>
                      {report.projectName}
                      {report.listName ? ` · ${report.listName}` : ''}
                    </span>
                  )}
                  {report.technicianName && (
                    <span>Tech: {report.technicianName}</span>
                  )}
                </div>

                {report.summaryNotesMarkdown.trim() && (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">
                    {report.summaryNotesMarkdown
                      .replace(/[#*_`>-]/g, '')
                      .trim()}
                  </p>
                )}

                {/* Attachment & section summary pills */}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1">
                    <Camera className="h-3 w-3 text-blue-600" />
                    {onsiteCount} Photos
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-amber-900">
                    <Map className="h-3 w-3 text-amber-700" />
                    {diagramCount} Plans/Schematics
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1">
                    <CheckSquare className="h-3 w-3 text-slate-600" />
                    {report.followUps.length} Follow-Ups
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1">
                    <Briefcase className="h-3 w-3 text-amber-700" />
                    {report.quoteItems.length} Quote Items
                  </span>
                </div>

                {/* Actions */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPreviewCopyReport(report)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-bold text-white transition hover:bg-blue-800 active:scale-[0.98]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Re-Copy Report
                    </button>

                    <button
                      type="button"
                      onClick={() => onReopenReport(report)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 active:scale-[0.98]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Reopen in Editor
                    </button>

                    {clickUpUrl && (
                      <a
                        href={clickUpUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 active:scale-[0.98]"
                        title="Open linked ClickUp task in a new tab"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in ClickUp
                      </a>
                    )}
                  </div>

                  {isDeleting ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteReport(report.id);
                          setConfirmDeleteId(null);
                        }}
                        className="inline-flex min-h-[40px] items-center rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(report.id)}
                      className="inline-flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-slate-200 text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                      aria-label="Delete saved report"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
