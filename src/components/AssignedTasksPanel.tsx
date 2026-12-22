'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  CloudOff,
  ExternalLink,
  Filter,
  FolderKanban,
  Info,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  User,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import type {
  ClickUpTask,
  QueuedClickUpPost,
  TaskPriority,
} from '@/types';

export interface PostedTaskIndicator {
  postedAt: string;
  updatedStatus?: string;
}

interface AssignedTasksPanelProps {
  tasks: ClickUpTask[];
  source: 'clickup' | 'mock' | 'unconfigured';
  activeTechnicianName: string;
  configurationRequired: boolean;
  includeClosed: boolean;
  notice: string | null;
  loading: boolean;
  error: string | null;
  selectedTaskId: string | null;
  postedTasksById?: Record<string, PostedTaskIndicator>;
  queuedTasksById?: Record<string, QueuedClickUpPost>;
  sessionPostedTaskIds?: string[];
  onToggleIncludeClosed: (next: boolean) => void;
  onRefresh: () => void;
  onSelectTask: (task: ClickUpTask) => void;
  onStartBlankReport: () => void;
}

type FilterDimension = 'list' | 'status' | 'tag';
type TaskSortOrder = 'newest' | 'oldest' | 'due_date';

interface CategoryChip {
  value: string;
  label: string;
  count: number;
}

const ALL_CATEGORY = '__all__';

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

export function normalizeTaskStatus(status: string | null | undefined): string {
  return (status ?? '')
    .toLowerCase()
    .replace(/[_\-\s]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, '')
    .trim();
}

export function isCompletedOrBilledStatus(
  status: string | null | undefined
): boolean {
  const norm = normalizeTaskStatus(status);
  return norm === 'to bill' || norm === 'follow up required';
}

function parseTaskTimestamp(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw < 1e11 ? raw * 1000 : raw;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num < 1e11 ? num * 1000 : num;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

function getTaskActivityTimestamp(task: ClickUpTask): number | null {
  return (
    parseTaskTimestamp(task.dateUpdated) ??
    parseTaskTimestamp(task.dateCreated) ??
    parseTaskTimestamp(task.dueDate)
  );
}

function formatDueDate(iso: string | null): string {
  const ts = parseTaskTimestamp(iso);
  if (ts === null) return 'No due date';
  return new Date(ts).toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  });
}

function capitalizeLabel(value: string): string {
  return value.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function getStatusBadgeStyle(status: string): {
  label: string;
  className: string;
} {
  const norm = normalizeTaskStatus(status);
  if (norm === 'to bill') {
    return {
      label: 'TO BILL',
      className: 'border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold',
    };
  }
  if (norm === 'follow up required') {
    return {
      label: 'FOLLOW UP REQUIRED',
      className: 'border border-amber-200 bg-amber-50 text-amber-900 font-bold',
    };
  }
  return {
    label: status,
    className: 'bg-blue-50 text-blue-800 font-medium capitalize',
  };
}

function getTaskCategoriesForDimension(
  task: ClickUpTask,
  dimension: FilterDimension
): string[] {
  if (dimension === 'list') {
    const folder = task.folderName?.trim();
    const list = task.listName?.trim();
    if (folder && list && folder.toLowerCase() !== list.toLowerCase()) {
      return [`${folder} / ${list}`];
    }
    const label = list || folder || task.project?.trim();
    return label ? [label] : [];
  }
  if (dimension === 'status') {
    const status = task.status?.trim();
    return status ? [status.toLowerCase()] : [];
  }
  // dimension === 'tag'
  const tags = (task.tags ?? []).map((t) => t.trim()).filter(Boolean);
  if (
    task.priority === 'urgent' &&
    !tags.some((t) => t.toLowerCase() === 'urgent')
  ) {
    tags.push('Urgent');
  }
  return tags;
}

export function AssignedTasksPanel({
  tasks,
  source,
  activeTechnicianName,
  configurationRequired,
  includeClosed,
  notice,
  loading,
  error,
  selectedTaskId,
  postedTasksById = {},
  queuedTasksById = {},
  sessionPostedTaskIds = [],
  onToggleIncludeClosed,
  onRefresh,
  onSelectTask,
  onStartBlankReport,
}: AssignedTasksPanelProps) {
  const [search, setSearch] = useState('');
  const [filterDimension, setFilterDimension] =
    useState<FilterDimension>('list');
  const [selectedCategory, setSelectedCategory] =
    useState<string>(ALL_CATEGORY);
  const [sortOrder, setSortOrder] = useState<TaskSortOrder>('newest');
  const [showCompletedOrBilled, setShowCompletedOrBilled] = useState(false);

  const sessionPostedSet = useMemo(
    () => new Set(sessionPostedTaskIds),
    [sessionPostedTaskIds]
  );

  // Exclude tasks already in TO BILL / FOLLOW UP REQUIRED or posted in this session unless toggled on
  const { visibleQueueTasks, hiddenCompletedCount } = useMemo(() => {
    let hiddenCount = 0;
    const active: ClickUpTask[] = [];

    for (const task of tasks) {
      const isHiddenByDefault =
        isCompletedOrBilledStatus(task.status) ||
        sessionPostedSet.has(task.id);
      if (isHiddenByDefault) {
        hiddenCount += 1;
        if (showCompletedOrBilled) {
          active.push(task);
        }
      } else {
        active.push(task);
      }
    }

    return {
      visibleQueueTasks: active,
      hiddenCompletedCount: hiddenCount,
    };
  }, [tasks, sessionPostedSet, showCompletedOrBilled]);

  // Build dynamic category chips for the active visible queue only
  const categoryChips = useMemo<CategoryChip[]>(() => {
    const counts = new Map<string, { label: string; count: number }>();

    for (const task of visibleQueueTasks) {
      const values = getTaskCategoriesForDimension(task, filterDimension);
      const uniquePerTask = new Set(values.map((v) => v.toLowerCase()));
      for (const rawVal of values) {
        const key = rawVal.toLowerCase();
        if (!uniquePerTask.has(key)) continue;
        uniquePerTask.delete(key);
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, {
            label:
              filterDimension === 'status' ? capitalizeLabel(rawVal) : rawVal,
            count: 1,
          });
        }
      }
    }

    return Array.from(counts.entries())
      .map(([value, meta]) => ({
        value,
        label: meta.label,
        count: meta.count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [visibleQueueTasks, filterDimension]);

  // Reset selected category if it no longer exists after user switch or refresh
  useEffect(() => {
    if (selectedCategory === ALL_CATEGORY) return;
    const stillExists = categoryChips.some((c) => c.value === selectedCategory);
    if (!stillExists) {
      setSelectedCategory(ALL_CATEGORY);
    }
  }, [categoryChips, selectedCategory]);

  // Reset filters when active user changes
  useEffect(() => {
    setSelectedCategory(ALL_CATEGORY);
  }, [activeTechnicianName]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();

    const matched = visibleQueueTasks.filter((task) => {
      if (selectedCategory !== ALL_CATEGORY) {
        const taskCats = getTaskCategoriesForDimension(
          task,
          filterDimension
        ).map((c) => c.toLowerCase());
        if (!taskCats.includes(selectedCategory)) {
          return false;
        }
      }

      if (!q) return true;

      const text = [
        task.name,
        task.customId,
        task.clientName,
        task.project,
        task.listName,
        task.folderName,
        task.spaceName,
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

    // Safe date sorting: tasks missing a valid timestamp always sort cleanly to the bottom
    return [...matched].sort((a, b) => {
      if (sortOrder === 'due_date') {
        const aDue = parseTaskTimestamp(a.dueDate);
        const bDue = parseTaskTimestamp(b.dueDate);
        if (aDue === null && bDue === null) {
          const aAct = getTaskActivityTimestamp(a) ?? 0;
          const bAct = getTaskActivityTimestamp(b) ?? 0;
          return bAct - aAct;
        }
        if (aDue === null) return 1;
        if (bDue === null) return -1;
        if (aDue !== bDue) return aDue - bDue;
        return a.name.localeCompare(b.name);
      }

      const aTime = getTaskActivityTimestamp(a);
      const bTime = getTaskActivityTimestamp(b);
      if (aTime === null && bTime === null) {
        return a.name.localeCompare(b.name);
      }
      if (aTime === null) return 1;
      if (bTime === null) return -1;
      return sortOrder === 'newest' ? bTime - aTime : aTime - bTime;
    });
  }, [visibleQueueTasks, search, filterDimension, selectedCategory, sortOrder]);

  const isFiltered =
    selectedCategory !== ALL_CATEGORY || search.trim().length > 0;

  const clearAllFilters = () => {
    setSelectedCategory(ALL_CATEGORY);
    setSearch('');
  };

  const sourceBadge =
    source === 'clickup'
      ? {
          label: 'Live ClickUp Sync',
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
    <section aria-labelledby="assigned-tasks-heading" className="space-y-3.5">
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
            Showing all tasks assigned to{' '}
            <span className="font-semibold text-slate-800">
              {activeTechnicianName}
            </span>{' '}
            (switch or manage users in the top-right menu).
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

      {/* Search + Dynamic Category Filter Bar */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="input-search-tasks"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${activeTechnicianName}'s tasks by title, client, list, tag, or ID...`}
            className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {tasks.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs space-y-2.5">
            {/* Dimension Tabs + Task Count + Clear Filter */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                <div
                  role="tablist"
                  aria-label="Category filter type"
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
                >
                  {(
                    [
                      { id: 'list', label: 'List' },
                      { id: 'status', label: 'Status' },
                      { id: 'tag', label: 'Tags / Type' },
                    ] as Array<{ id: FilterDimension; label: string }>
                  ).map((dim) => (
                    <button
                      key={dim.id}
                      id={`btn-filter-dim-${dim.id}`}
                      type="button"
                      role="tab"
                      aria-selected={filterDimension === dim.id}
                      onClick={() => {
                        setFilterDimension(dim.id);
                        setSelectedCategory(ALL_CATEGORY);
                      }}
                      className={cn(
                        'min-h-[30px] rounded-md px-2.5 text-xs font-semibold transition',
                        filterDimension === dim.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {dim.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-700">
                  <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="sr-only">Sort tasks by date</span>
                  <select
                    id="select-task-sort"
                    value={sortOrder}
                    onChange={(e) =>
                      setSortOrder(e.target.value as TaskSortOrder)
                    }
                    className="bg-transparent pr-1 text-xs font-semibold text-slate-800 focus:outline-none"
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                    <option value="due_date">Due Date</option>
                  </select>
                </label>

                <label className="inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                  <input
                    id="toggle-show-completed-billed"
                    type="checkbox"
                    checked={showCompletedOrBilled}
                    onChange={(e) =>
                      setShowCompletedOrBilled(e.target.checked)
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    Show Completed / Billed
                    {hiddenCompletedCount > 0
                      ? ` (${hiddenCompletedCount})`
                      : ''}
                  </span>
                </label>

                <label className="inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                  <input
                    id="toggle-include-closed"
                    type="checkbox"
                    checked={includeClosed}
                    onChange={(e) => onToggleIncludeClosed(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Include Closed</span>
                </label>
                <span className="font-medium tabular-nums text-slate-500">
                  Showing{' '}
                  <strong className="text-slate-900">
                    {filteredTasks.length}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-slate-900">
                    {visibleQueueTasks.length}
                  </strong>{' '}
                  {visibleQueueTasks.length === 1 ? 'task' : 'tasks'}
                </span>
                {isFiltered && (
                  <button
                    id="btn-clear-task-filters"
                    type="button"
                    onClick={clearAllFilters}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100"
                  >
                    <X className="h-3 w-3" />
                    Clear Filter
                  </button>
                )}
              </div>
            </div>

            {/* Horizontally Scrollable Category Pill Chips */}
            <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
              <button
                id="chip-category-all"
                type="button"
                onClick={() => setSelectedCategory(ALL_CATEGORY)}
                className={cn(
                  'inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition active:scale-[0.98]',
                  selectedCategory === ALL_CATEGORY
                    ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
                )}
              >
                <span>All</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                    selectedCategory === ALL_CATEGORY
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200/80 text-slate-700'
                  )}
                >
                  {visibleQueueTasks.length}
                </span>
              </button>

              {categoryChips.map((chip) => {
                const active = selectedCategory === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => setSelectedCategory(chip.value)}
                    className={cn(
                      'inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition active:scale-[0.98]',
                      active
                        ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
                    )}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                        active
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200/80 text-slate-700'
                      )}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Task list */}
      {loading && tasks.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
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
              ? `ClickUp User ID required for ${activeTechnicianName}`
              : isFiltered
                ? 'No tasks match your current filter'
                : hiddenCompletedCount > 0 && !showCompletedOrBilled
                  ? `All assigned tasks for ${activeTechnicianName} are completed or billed`
                  : `No open tasks assigned to ${activeTechnicianName}`}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {configurationRequired || source === 'unconfigured'
              ? 'Workspace-wide and unassigned tasks are intentionally hidden. Open the top-right user menu to set your ClickUp User ID, or tap Ad-Hoc Visit.'
              : isFiltered
                ? 'Clear the active category or search filter to view all active assigned tasks.'
                : hiddenCompletedCount > 0 && !showCompletedOrBilled
                  ? `${hiddenCompletedCount} ${hiddenCompletedCount === 1 ? 'task is' : 'tasks are'} hidden in TO BILL / FOLLOW UP REQUIRED. Toggle "Show Completed / Billed" above to inspect them.`
                  : 'Switch user in the top-right menu or tap Ad-Hoc Visit to create a report manually.'}
          </p>
          {isFiltered && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
            const isSelected = selectedTaskId === task.id;
            const priorityMeta = task.priority
              ? PRIORITY_STYLES[task.priority]
              : null;
            const postedMeta = postedTasksById[task.id];
            const queuedMeta = queuedTasksById[task.id];
            const statusMeta = getStatusBadgeStyle(task.status);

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
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 text-xs',
                        statusMeta.className
                      )}
                    >
                      {statusMeta.label}
                    </span>
                    {queuedMeta && (
                      <span
                        title={`Report queued offline on ${new Date(queuedMeta.queuedAt).toLocaleString()} (${queuedMeta.targetStatus})`}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold',
                          queuedMeta.status === 'failed'
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        )}
                      >
                        <CloudOff className="h-3 w-3" />
                        {queuedMeta.status === 'failed'
                          ? 'Sync Failed'
                          : 'Queued (Offline)'}
                      </span>
                    )}
                    {postedMeta && !queuedMeta && (
                      <span
                        title={`Report posted on ${new Date(postedMeta.postedAt).toLocaleString()}`}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Posted
                      </span>
                    )}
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
                    {task.tags.map((tag) => (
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
