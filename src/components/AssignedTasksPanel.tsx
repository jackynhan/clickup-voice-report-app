'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FolderKanban,
  Info,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  User,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type {
  ClickUpTask,
  PublicTechnicianOption,
  TaskPriority,
} from '@/types';

interface AssignedTasksPanelProps {
  tasks: ClickUpTask[];
  source: 'clickup' | 'mock' | 'unconfigured';
  technicians: PublicTechnicianOption[];
  selectedTechnicianKey: string;
  selectedTechnician: PublicTechnicianOption | null;
  configurationRequired: boolean;
  notice: string | null;
  loading: boolean;
  error: string | null;
  selectedTaskId: string | null;
  onSelectTechnician: (techKey: string) => void;
  onRefresh: () => void;
  onSelectTask: (task: ClickUpTask) => void;
  onStartBlankReport: () => void;
}

const PRIORITY_STYLES: Record<TaskPriority, { label: string; className: string }> = {
  urgent: {
    label: 'Urgent',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  high: {
    label: 'High',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  normal: {
    label: 'Normal',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  low: {
    label: 'Low',
    className: 'bg-slate-50 text-slate-500 border-slate-200',
  },
};

function formatDueDate(iso: string | null): string {
  if (!iso) return 'No due date';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'No due date';
  return date.toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  });
}

export function AssignedTasksPanel({
  tasks,
  source,
  technicians,
  selectedTechnicianKey,
  selectedTechnician,
  configurationRequired,
  notice,
  loading,
  error,
  selectedTaskId,
  onSelectTechnician,
  onRefresh,
  onSelectTask,
  onStartBlankReport,
}: AssignedTasksPanelProps) {
  const [search, setSearch] = useState('');

  const activeName =
    selectedTechnician?.name ||
    technicians.find((t) => t.key === selectedTechnicianKey)?.name ||
    'Technician';

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((task) => {
      const text = [
        task.name,
        task.customId,
        task.clientName,
        task.project,
        task.listName,
        task.siteLocation,
        task.status,
        ...task.assignees,
        ...task.tags,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [tasks, search]);

  const sourceBadge =
    source === 'clickup'
      ? {
          label: 'Read-Only Live',
          className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
        }
      : source === 'unconfigured'
        ? {
            label: 'Mapping Required',
            className: 'border-red-200 bg-red-50 text-red-700',
          }
        : {
            label: 'Scoped Demo',
            className: 'border-amber-200 bg-amber-50 text-amber-800',
          };

  return (
    <section aria-labelledby="assigned-tasks-heading" className="space-y-4">
      {/* Header row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="assigned-tasks-heading"
              className="text-lg font-bold tracking-tight text-slate-900"
            >
              Assigned ClickUp Tasks
            </h2>
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
                sourceBadge.className
              )}
            >
              {sourceBadge.label}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-slate-600">
            Strictly scoped to one technician at a time (read-only; never shows unassigned or other technicians&apos; tasks).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            id="btn-refresh-tasks"
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60"
          >
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            <span>Refresh</span>
          </button>

          <button
            id="btn-blank-report"
            type="button"
            onClick={onStartBlankReport}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-sm font-medium text-white shadow-xs transition hover:bg-slate-800 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" />
            <span>Ad-Hoc Visit</span>
          </button>
        </div>
      </div>

      {/* Technician Selector Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-blue-700" />
            <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Active Technician
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <Lock className="h-3 w-3 text-slate-400" />
            Scoped to {activeName} · Auto-fills Prepared By
          </span>
        </div>

        {technicians.length > 0 ? (
          <div
            role="radiogroup"
            aria-label="Select technician"
            className="mt-2.5 flex flex-wrap gap-2"
          >
            {technicians.map((tech) => {
              const active = tech.key === selectedTechnicianKey;
              return (
                <button
                  key={tech.key}
                  id={`btn-tech-${tech.key}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectTechnician(tech.key)}
                  className={cn(
                    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition active:scale-[0.98]',
                    active
                      ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-white'
                  )}
                >
                  <User
                    className={cn(
                      'h-4 w-4',
                      active ? 'text-blue-100' : 'text-slate-400'
                    )}
                  />
                  <span>{tech.name}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-xs text-red-700">
            No technicians found in server configuration.
          </p>
        )}
      </div>

      {/* Mode / Configuration / API notice */}
      {notice && (
        <div
          className={cn(
            'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
            configurationRequired || source === 'unconfigured'
              ? 'border-red-200 bg-red-50/90 text-red-900'
              : 'border-amber-200 bg-amber-50/90 text-amber-900'
          )}
        >
          {configurationRequired || source === 'unconfigured' ? (
            <Settings2 className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          )}
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          id="input-search-tasks"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${activeName}'s tasks by title, client, site, or ID...`}
          className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      {/* Task list */}
      {loading && tasks.length === 0 ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
            >
              <div className="h-4 w-28 rounded bg-slate-200" />
              <div className="mt-3 h-5 w-3/4 rounded bg-slate-200" />
              <div className="mt-4 flex gap-3">
                <div className="h-4 w-32 rounded bg-slate-100" />
                <div className="h-4 w-24 rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {configurationRequired || source === 'unconfigured'
              ? `ClickUp mapping required for ${activeName}`
              : search.trim()
                ? `No matching tasks for "${search.trim()}"`
                : `No open tasks assigned to ${activeName}`}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {configurationRequired || source === 'unconfigured'
              ? 'Workspace-wide and unassigned tasks are intentionally hidden. Configure CLICKUP_TECHNICIAN_MAP_JSON on the server, or start an Ad-Hoc Visit report.'
              : search.trim()
                ? 'Try clearing your search filter or start a blank ad-hoc service report.'
                : 'Switch technician above or tap Ad-Hoc Visit to create a report manually.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
            const isSelected = selectedTaskId === task.id;
            const priorityMeta = task.priority
              ? PRIORITY_STYLES[task.priority]
              : null;

            return (
              <article
                key={task.id}
                className={cn(
                  'rounded-2xl border bg-white p-4 shadow-xs transition',
                  isSelected
                    ? 'border-blue-600 ring-2 ring-blue-600/15'
                    : 'border-slate-200 hover:border-slate-300'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.customId && (
                      <span className="font-mono-code rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {task.customId}
                      </span>
                    )}
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium capitalize text-blue-800">
                      {task.status}
                    </span>
                    {priorityMeta && (
                      <span
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-xs font-medium',
                          priorityMeta.className
                        )}
                      >
                        {priorityMeta.label}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{formatDueDate(task.dueDate)}</span>
                  </div>
                </div>

                <h3 className="mt-2.5 text-base font-semibold leading-snug text-slate-900">
                  {task.name}
                </h3>

                {task.description && (
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                    {task.description}
                  </p>
                )}

                <div className="mt-3 grid grid-cols-1 gap-1.5 text-xs text-slate-600 sm:grid-cols-2">
                  <div className="flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate font-medium text-slate-800">
                      {task.clientName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">
                      {task.project} · {task.listName}
                    </span>
                  </div>
                  {task.siteLocation && (
                    <div className="flex items-center gap-1.5 sm:col-span-2">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{task.siteLocation}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.assignees.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-600">
                        <User className="h-3 w-3 text-slate-400" />
                        {task.assignees.join(', ')}
                      </span>
                    )}
                    {task.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {task.url && !task.isMock && (
                      <a
                        href={task.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 px-2.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
                        title="Open in ClickUp"
                        aria-label={`Open ${task.name} in ClickUp`}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                    <button
                      id={`btn-select-task-${task.id}`}
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className={cn(
                        'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.98]',
                        isSelected
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-blue-700 text-white hover:bg-blue-800'
                      )}
                    >
                      {isSelected ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Continue Report</span>
                        </>
                      ) : (
                        <>
                          <span>Start Report</span>
                          <ChevronRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
