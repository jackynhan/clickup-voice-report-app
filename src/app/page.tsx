'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileEdit,
  History,
  Mic,
  Save,
  Sparkles,
} from 'lucide-react';
import { AssignedTasksPanel } from '@/components/AssignedTasksPanel';
import { FollowUpForm } from '@/components/FollowUpForm';
import { InputConfirmationCard } from '@/components/InputConfirmationCard';
import { PhotoPreviewGrid } from '@/components/PhotoPreviewGrid';
import { QuoteReviewSection } from '@/components/QuoteReviewSection';
import { ReportPreviewCopyModal } from '@/components/ReportPreviewCopyModal';
import { ServiceHistoryView } from '@/components/ServiceHistoryView';
import { UserProfileDropdown } from '@/components/UserProfileDropdown';
import { VoiceMarkdownEditor } from '@/components/VoiceMarkdownEditor';
import { useAssignedClickUpTasks } from '@/hooks/useAssignedClickUpTasks';
import { useServiceHistory } from '@/hooks/useServiceHistory';
import { cn } from '@/lib/cn';
import {
  loadDraftFromSession,
  saveDraftToSession,
} from '@/services/historyStorageService';
import { createEmptyReport } from '@/services/reportFormatter';
import type {
  ClickUpTask,
  FollowUpItem,
  LocalTechnicianOverride,
  QuoteItem,
  ServiceReport,
  SuggestedFollowUp,
  SuggestedQuoteItem,
} from '@/types';

type ActiveTab = 'tasks' | 'editor' | 'history';

const DEFAULT_LANG = process.env.NEXT_PUBLIC_SPEECH_LANG || 'zh-HK';
const TECH_PREF_STORAGE_KEY = 'clickup_voice_report_selected_tech_v1';
const USER_PROFILES_STORAGE_KEY = 'clickup_voice_report_user_profiles_v1';

function readStoredProfileOverrides(): Record<string, LocalTechnicianOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(USER_PROFILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, LocalTechnicianOverride> = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const entry = value as { name?: unknown; clickupUserId?: unknown };
        const name = typeof entry.name === 'string' ? entry.name.trim() : '';
        const clickupUserId =
          typeof entry.clickupUserId === 'string'
            ? entry.clickupUserId.trim()
            : '';
        if (name || clickupUserId) {
          clean[key.toLowerCase()] = { name, clickupUserId };
        }
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('tasks');
  const [selectedTechnicianKey, setSelectedTechnicianKey] =
    useState<string>('jacky');
  const [profileOverrides, setProfileOverrides] = useState<
    Record<string, LocalTechnicianOverride>
  >({});
  const [report, setReport] = useState<ServiceReport>(() =>
    createEmptyReport(undefined, 'Jacky', DEFAULT_LANG)
  );
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [previewModalReport, setPreviewModalReport] =
    useState<ServiceReport | null>(null);
  const [modalAutoSave, setModalAutoSave] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const activeUserIdOverride =
    profileOverrides[selectedTechnicianKey]?.clickupUserId || '';

  const tasksState = useAssignedClickUpTasks(
    selectedTechnicianKey,
    activeUserIdOverride
  );
  const historyState = useServiceHistory();

  const activeTechnicianName = useMemo(() => {
    const overrideName = profileOverrides[selectedTechnicianKey]?.name?.trim();
    if (overrideName) return overrideName;
    return (
      tasksState.selectedTechnician?.name ||
      tasksState.technicians.find((t) => t.key === selectedTechnicianKey)
        ?.name ||
      'Jacky'
    );
  }, [
    profileOverrides,
    selectedTechnicianKey,
    tasksState.selectedTechnician,
    tasksState.technicians,
  ]);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Restore saved technician preference, local profile overrides, and active draft on mount
  useEffect(() => {
    const storedOverrides = readStoredProfileOverrides();
    setProfileOverrides(storedOverrides);

    let preferredTechKey = 'jacky';
    try {
      const savedTech = window.localStorage.getItem(TECH_PREF_STORAGE_KEY);
      if (savedTech && savedTech.trim()) {
        preferredTechKey = savedTech.trim().toLowerCase();
        setSelectedTechnicianKey(preferredTechKey);
      }
    } catch {
      // Ignore storage access errors
    }

    const fallbackName =
      storedOverrides[preferredTechKey]?.name ||
      preferredTechKey.charAt(0).toUpperCase() + preferredTechKey.slice(1);

    const existing = loadDraftFromSession();
    if (existing) {
      setReport({
        ...existing,
        technicianName: existing.technicianName || fallbackName,
      });
    } else {
      setReport((prev) => ({
        ...prev,
        technicianName: fallbackName,
      }));
    }
    setDraftHydrated(true);
  }, []);

  // Persist active working draft
  useEffect(() => {
    if (!draftHydrated) return;
    saveDraftToSession(report);
  }, [report, draftHydrated]);

  // If the stored technician key is no longer in the server roster, fall back to server default
  useEffect(() => {
    if (tasksState.loading || tasksState.technicians.length === 0) return;
    const exists = tasksState.technicians.some(
      (t) => t.key === selectedTechnicianKey
    );
    if (!exists && tasksState.defaultTechnicianKey) {
      setSelectedTechnicianKey(tasksState.defaultTechnicianKey);
    }
  }, [
    tasksState.loading,
    tasksState.technicians,
    tasksState.defaultTechnicianKey,
    selectedTechnicianKey,
  ]);

  const persistProfileOverrides = useCallback(
    (next: Record<string, LocalTechnicianOverride>) => {
      setProfileOverrides(next);
      try {
        window.localStorage.setItem(
          USER_PROFILES_STORAGE_KEY,
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    []
  );

  const handleSelectTechnician = useCallback(
    (nextKey: string) => {
      const normalized = nextKey.trim().toLowerCase();
      if (!normalized || normalized === selectedTechnicianKey) return;

      setSelectedTechnicianKey(normalized);
      try {
        window.localStorage.setItem(TECH_PREF_STORAGE_KEY, normalized);
      } catch {
        // Ignore storage errors
      }

      const overrideName = profileOverrides[normalized]?.name?.trim();
      const matched = tasksState.technicians.find((t) => t.key === normalized);
      const nextDisplayName =
        overrideName ||
        matched?.name ||
        normalized.charAt(0).toUpperCase() + normalized.slice(1);

      // Auto-fill Prepared By with the newly selected technician
      setReport((prev) => ({
        ...prev,
        technicianName: nextDisplayName,
        updatedAt: new Date().toISOString(),
      }));

      showToast(`Switched user to ${nextDisplayName}`);
    },
    [
      selectedTechnicianKey,
      profileOverrides,
      tasksState.technicians,
      showToast,
    ]
  );

  const handleSaveUserProfile = useCallback(
    (techKey: string, override: LocalTechnicianOverride) => {
      const normalized = techKey.trim().toLowerCase();
      const trimmedName = override.name.trim();
      const trimmedUserId = override.clickupUserId.trim();
      const prevUserId = profileOverrides[normalized]?.clickupUserId || '';

      const nextOverrides = {
        ...profileOverrides,
        [normalized]: {
          name: trimmedName,
          clickupUserId: trimmedUserId,
        },
      };
      persistProfileOverrides(nextOverrides);

      // Keep active user context synced and refresh ClickUp tasks immediately
      if (normalized === selectedTechnicianKey) {
        setReport((prev) => ({
          ...prev,
          technicianName: trimmedName,
          updatedAt: new Date().toISOString(),
        }));
        if (prevUserId === trimmedUserId) {
          void tasksState.refresh();
        }
      }

      showToast(`Saved profile for ${trimmedName} (ID: ${trimmedUserId})`);
    },
    [
      profileOverrides,
      persistProfileOverrides,
      selectedTechnicianKey,
      tasksState,
      showToast,
    ]
  );

  const handleResetUserProfile = useCallback(
    (techKey: string) => {
      const normalized = techKey.trim().toLowerCase();
      const nextOverrides = { ...profileOverrides };
      delete nextOverrides[normalized];
      persistProfileOverrides(nextOverrides);

      if (normalized === selectedTechnicianKey) {
        const defaultName =
          tasksState.technicians.find((t) => t.key === normalized)?.name ||
          normalized.charAt(0).toUpperCase() + normalized.slice(1);
        setReport((prev) => ({
          ...prev,
          technicianName: defaultName,
          updatedAt: new Date().toISOString(),
        }));
      }

      showToast('Reset user profile to server defaults');
    },
    [
      profileOverrides,
      persistProfileOverrides,
      selectedTechnicianKey,
      tasksState.technicians,
      showToast,
    ]
  );

  const updateReport = useCallback((patch: Partial<ServiceReport>) => {
    setReport((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const handleSelectTask = (task: ClickUpTask) => {
    if (report.taskId === task.id) {
      setActiveTab('editor');
      return;
    }

    // Always auto-fill Prepared By with the selected technician's name
    const fresh = createEmptyReport(
      task,
      activeTechnicianName,
      report.speechLang || DEFAULT_LANG
    );
    setReport(fresh);
    setActiveTab('editor');
    showToast(
      `Loaded task for ${activeTechnicianName}: ${task.customId || task.name}`
    );
  };

  const handleStartBlankReport = () => {
    const fresh = createEmptyReport(
      undefined,
      activeTechnicianName,
      report.speechLang || DEFAULT_LANG
    );
    setReport(fresh);
    setActiveTab('editor');
    showToast(`Started ad-hoc report for ${activeTechnicianName}`);
  };

  const handleApplyParsedSuggestions = (payload: {
    followUps: SuggestedFollowUp[];
    quoteItems: SuggestedQuoteItem[];
    durationMinutes: number | null;
  }) => {
    const newFollowUps: FollowUpItem[] = payload.followUps.map((f, idx) => ({
      id: `fu-ai-${Date.now()}-${idx}`,
      title: f.title,
      completed: false,
      assignee: f.assignee || report.technicianName || activeTechnicianName,
      dueDate: '',
      priority: f.priority || 'medium',
      notes: f.notes || '',
      linkedAttachmentIds: [],
    }));

    const newQuoteItems: QuoteItem[] = payload.quoteItems.map((q, idx) => ({
      id: `qt-ai-${Date.now()}-${idx}`,
      equipmentName: q.equipmentName,
      modelOrSku: q.modelOrSku || '',
      quantity: q.quantity || 1,
      unit: q.unit || 'pcs',
      proposalType: q.proposalType || 'replacement',
      urgency: q.urgency || 'next_visit',
      engineeringNotes: q.engineeringNotes || '',
    }));

    setReport((prev) => ({
      ...prev,
      ...(payload.durationMinutes !== null
        ? { workDurationMinutes: payload.durationMinutes }
        : {}),
      followUps: [...prev.followUps, ...newFollowUps],
      quoteItems: [...prev.quoteItems, ...newQuoteItems],
      updatedAt: new Date().toISOString(),
    }));

    showToast('Applied parsed follow-ups, quote items, and work time');
  };

  const handleSaveCurrentReport = async (target: ServiceReport) => {
    const saved = await historyState.saveToHistory(target);
    if (saved.id === report.id) {
      setReport(saved);
    }
    showToast('Report saved to Service History');
  };

  const handleReopenFromHistory = (saved: ServiceReport) => {
    setReport(saved);
    setActiveTab('editor');
    showToast(`Reopened: ${saved.taskTitle || saved.clientName || 'Report'}`);
  };

  const handleOpenEditorPreview = () => {
    setModalAutoSave(true);
    setPreviewModalReport(report);
  };

  const handleOpenHistoryPreview = (saved: ServiceReport) => {
    setModalAutoSave(false);
    setPreviewModalReport(saved);
  };

  const technicalDiagrams = useMemo(
    () =>
      report.photos.filter(
        (p) => p.category === 'floor_plan' || p.category === 'system_schematic'
      ),
    [report.photos]
  );

  // Merge roster names (with local overrides) and historical report authors for History filter
  const historyTechnicianOptions = useMemo(() => {
    const set = new Set<string>();
    tasksState.technicians.forEach((t) => {
      const overrideName = profileOverrides[t.key]?.name?.trim();
      set.add(overrideName || t.name);
    });
    historyState.technicians.forEach((name) => set.add(name));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasksState.technicians, profileOverrides, historyState.technicians]);

  const hasDraftContent = Boolean(
    report.taskTitle.trim() ||
      report.summaryNotesMarkdown.trim() ||
      report.photos.length > 0
  );

  return (
    <div className="min-h-screen bg-[#f5f6f8] pb-24 md:pb-12">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-2.5 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white shadow-xs">
              <Mic className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                ClickUp Voice Service Report
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                AV Field Reporting · Read-Only ClickUp
              </p>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center rounded-xl border border-slate-200 bg-slate-100 p-1 md:flex"
          >
            <button
              id="nav-desktop-tasks"
              type="button"
              onClick={() => setActiveTab('tasks')}
              className={cn(
                'inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition',
                activeTab === 'tasks'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <ClipboardList className="h-4 w-4" />
              <span>Assigned Tasks</span>
              <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                {tasksState.tasks.length}
              </span>
            </button>

            <button
              id="nav-desktop-editor"
              type="button"
              onClick={() => setActiveTab('editor')}
              className={cn(
                'inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition',
                activeTab === 'editor'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <FileEdit className="h-4 w-4" />
              <span>Report Editor</span>
              {hasDraftContent && (
                <span
                  className="h-2 w-2 rounded-full bg-blue-600"
                  aria-label="Draft active"
                />
              )}
            </button>

            <button
              id="nav-desktop-history"
              type="button"
              onClick={() => setActiveTab('history')}
              className={cn(
                'inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition',
                activeTab === 'history'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <History className="h-4 w-4" />
              <span>Service History</span>
              <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                {historyState.totalCount}
              </span>
            </button>
          </nav>

          {/* Header Right Controls: Editable User Profile Dropdown + Editor Copy CTA */}
          <div className="flex shrink-0 items-center gap-2">
            {tasksState.technicians.length > 0 && (
              <UserProfileDropdown
                technicians={tasksState.technicians}
                selectedTechnicianKey={selectedTechnicianKey}
                activeTechnicianName={activeTechnicianName}
                profileOverrides={profileOverrides}
                onSelectTechnician={handleSelectTechnician}
                onSaveProfile={handleSaveUserProfile}
                onResetProfile={handleResetUserProfile}
              />
            )}

            {activeTab === 'editor' && (
              <button
                id="btn-header-preview-copy"
                type="button"
                onClick={handleOpenEditorPreview}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98]"
              >
                <ClipboardCheck className="h-4 w-4" />
                <span className="hidden sm:inline">Preview & Copy</span>
                <span className="sm:hidden">Copy</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-4xl px-4 pt-4">
        {activeTab === 'tasks' && (
          <AssignedTasksPanel
            tasks={tasksState.tasks}
            source={tasksState.source}
            activeTechnicianName={activeTechnicianName}
            configurationRequired={tasksState.configurationRequired}
            notice={tasksState.notice}
            loading={tasksState.loading}
            error={tasksState.error}
            selectedTaskId={report.taskId}
            onRefresh={() => void tasksState.refresh()}
            onSelectTask={handleSelectTask}
            onStartBlankReport={handleStartBlankReport}
          />
        )}

        {activeTab === 'editor' && (
          <div className="space-y-4">
            <InputConfirmationCard report={report} onChange={updateReport} />

            <VoiceMarkdownEditor
              value={report.summaryNotesMarkdown}
              speechLang={report.speechLang}
              taskContext={{
                taskTitle: report.taskTitle,
                clientName: report.clientName,
                projectName: report.projectName,
                siteLocation: report.siteLocation,
                technicianName: report.technicianName,
                serviceDate: report.serviceDate,
                startTime: report.startTime,
                endTime: report.endTime,
                serviceStatus: report.serviceStatus,
              }}
              onChange={(summaryNotesMarkdown) =>
                updateReport({ summaryNotesMarkdown })
              }
              onSpeechLangChange={(speechLang) => updateReport({ speechLang })}
              onRawTranscriptUpdate={(rawTranscript) =>
                updateReport({ rawTranscript })
              }
              onApplyParsedSuggestions={handleApplyParsedSuggestions}
            />

            <PhotoPreviewGrid
              photos={report.photos}
              onChange={(photos) => updateReport({ photos })}
            />

            <FollowUpForm
              items={report.followUps}
              diagrams={technicalDiagrams}
              onChange={(followUps) => updateReport({ followUps })}
            />

            <QuoteReviewSection
              items={report.quoteItems}
              handoffSummary={report.quoteHandoffSummary}
              onItemsChange={(quoteItems) => updateReport({ quoteItems })}
              onSummaryChange={(quoteHandoffSummary) =>
                updateReport({ quoteHandoffSummary })
              }
            />

            {/* Bottom Editor Action Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Finish & Copy Service Report
                  </p>
                  <p className="text-xs text-slate-500">
                    Generates strict Markdown & Plain Text for ClickUp, Teams, or Email and saves locally to Service History.
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    id="btn-editor-save-draft"
                    type="button"
                    onClick={() => void handleSaveCurrentReport(report)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 active:scale-[0.98]"
                  >
                    <Save className="h-4 w-4" />
                    <span>Save to History</span>
                  </button>

                  <button
                    id="btn-editor-generate-copy"
                    type="button"
                    onClick={handleOpenEditorPreview}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98]"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Preview & Copy Report</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <ServiceHistoryView
            reports={historyState.reports}
            totalCount={historyState.totalCount}
            clients={historyState.clients}
            technicians={historyTechnicianOptions}
            filter={historyState.filter}
            loading={historyState.loading}
            onFilterChange={historyState.setFilter}
            onResetFilter={historyState.resetFilter}
            onReopenReport={handleReopenFromHistory}
            onPreviewCopyReport={handleOpenHistoryPreview}
            onDeleteReport={historyState.deleteFromHistory}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-3">
          <button
            id="nav-mobile-tasks"
            type="button"
            onClick={() => setActiveTab('tasks')}
            className={cn(
              'flex min-h-[60px] flex-col items-center justify-center gap-1 px-2 text-[11px] font-semibold transition',
              activeTab === 'tasks' ? 'text-blue-700' : 'text-slate-500'
            )}
          >
            <div className="relative">
              <ClipboardList className="h-5 w-5" />
              <span className="absolute -right-2.5 -top-1.5 rounded-full bg-slate-900 px-1.5 text-[9px] font-bold text-white">
                {tasksState.tasks.length}
              </span>
            </div>
            <span>Tasks</span>
          </button>

          <button
            id="nav-mobile-editor"
            type="button"
            onClick={() => setActiveTab('editor')}
            className={cn(
              'flex min-h-[60px] flex-col items-center justify-center gap-1 px-2 text-[11px] font-semibold transition',
              activeTab === 'editor' ? 'text-blue-700' : 'text-slate-500'
            )}
          >
            <div className="relative">
              <FileEdit className="h-5 w-5" />
              {hasDraftContent && (
                <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-blue-600" />
              )}
            </div>
            <span>Report Editor</span>
          </button>

          <button
            id="nav-mobile-history"
            type="button"
            onClick={() => setActiveTab('history')}
            className={cn(
              'flex min-h-[60px] flex-col items-center justify-center gap-1 px-2 text-[11px] font-semibold transition',
              activeTab === 'history' ? 'text-blue-700' : 'text-slate-500'
            )}
          >
            <div className="relative">
              <History className="h-5 w-5" />
              {historyState.totalCount > 0 && (
                <span className="absolute -right-2.5 -top-1.5 rounded-full bg-emerald-600 px-1.5 text-[9px] font-bold text-white">
                  {historyState.totalCount}
                </span>
              )}
            </div>
            <span>History</span>
          </button>
        </div>
      </nav>

      {/* Report Preview & Copy Modal */}
      <ReportPreviewCopyModal
        open={Boolean(previewModalReport)}
        report={previewModalReport}
        autoSaveOnCopy={modalAutoSave}
        onClose={() => setPreviewModalReport(null)}
        onSaveReport={handleSaveCurrentReport}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg md:bottom-6"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
