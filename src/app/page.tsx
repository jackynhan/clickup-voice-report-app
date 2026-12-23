'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileEdit,
  History,
  Mic,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AssignedTasksPanel,
  isCompletedOrBilledStatus,
  type PostedTaskIndicator,
} from '@/components/AssignedTasksPanel';
import { FollowUpForm } from '@/components/FollowUpForm';
import { InputConfirmationCard } from '@/components/InputConfirmationCard';
import { OfflineStatusBanner } from '@/components/OfflineStatusBanner';
import { PhotoPreviewGrid } from '@/components/PhotoPreviewGrid';
import { QuoteReviewSection } from '@/components/QuoteReviewSection';
import { ReportPreviewCopyModal } from '@/components/ReportPreviewCopyModal';
import { ServiceHistoryView } from '@/components/ServiceHistoryView';
import { UserProfileDropdown } from '@/components/UserProfileDropdown';
import { VoiceMarkdownEditor } from '@/components/VoiceMarkdownEditor';
import { useAssignedClickUpTasks } from '@/hooks/useAssignedClickUpTasks';
import { useOfflinePostQueue } from '@/hooks/useOfflinePostQueue';
import { useServiceHistory } from '@/hooks/useServiceHistory';
import { cn } from '@/lib/cn';
import {
  clearActiveDraft,
  hasMeaningfulDraftContent,
  loadActiveDraft,
  saveActiveDraft,
} from '@/services/historyStorageService';
import {
  buildStructuredDraftMarkdown,
  calculateDurationMinutes,
  createEmptyReport,
  to24HourTime,
} from '@/services/reportFormatter';
import type {
  ClickUpTask,
  FollowUpItem,
  QueuedClickUpPost,
  QuoteItem,
  ServiceReport,
  StructuredReportDraft,
  UserProfile,
  VoiceParseResponse,
} from '@/types';

type ActiveTab = 'tasks' | 'editor' | 'history';

const DEFAULT_LANG = process.env.NEXT_PUBLIC_SPEECH_LANG || 'en-US';
const USERS_LIST_STORAGE_KEY = 'clickup_voice_report_users_v2';
const ACTIVE_USER_STORAGE_KEY = 'clickup_voice_report_active_user_v2';

const DEFAULT_PRIMARY_USER: UserProfile = {
  id: 'jacky',
  name: 'Jacky',
  clickupUserId: '89329348',
  email: 'jacky@intersystemcontrols.com',
  serverConfigured: true,
};

function readStoredUsers(): UserProfile[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USERS_LIST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const clean: UserProfile[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim().toLowerCase() : '';
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      let clickupUserId =
        typeof obj.clickupUserId === 'string' ? obj.clickupUserId.trim() : '';
      // Heal stale localStorage entries where Jacky had a blank ID or the Workspace Team ID (36838791)
      if (
        id === 'jacky' &&
        (!clickupUserId || clickupUserId === '36838791')
      ) {
        clickupUserId = DEFAULT_PRIMARY_USER.clickupUserId;
      }
      const rawEmail =
        typeof obj.email === 'string' && obj.email.trim()
          ? obj.email.trim().toLowerCase()
          : id === 'jacky'
            ? DEFAULT_PRIMARY_USER.email
            : undefined;
      const clickupApiToken =
        typeof obj.clickupApiToken === 'string' && obj.clickupApiToken.trim()
          ? obj.clickupApiToken.trim()
          : undefined;
      if (id && name) {
        clean.push({
          id,
          name,
          clickupUserId,
          ...(rawEmail ? { email: rawEmail } : {}),
          ...(clickupApiToken ? { clickupApiToken } : {}),
          serverConfigured: Boolean(obj.serverConfigured),
        });
      }
    }
    return clean.length > 0 ? clean : null;
  } catch {
    return null;
  }
}

function saveStoredUsers(users: UserProfile[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USERS_LIST_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors
  }
}

function saveStoredActiveUserId(userId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, userId);
  } catch {
    // Ignore storage errors
  }
}

function isAiGeneratedFollowUp(item: FollowUpItem): boolean {
  return item.source === 'ai' || item.id.startsWith('fu-ai-');
}

function isAiGeneratedQuoteItem(item: QuoteItem): boolean {
  return item.source === 'ai' || item.id.startsWith('qt-ai-');
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('tasks');
  const [users, setUsers] = useState<UserProfile[]>([DEFAULT_PRIMARY_USER]);
  const [activeUserId, setActiveUserId] = useState<string>(
    DEFAULT_PRIMARY_USER.id
  );
  const [includeClosedTasks, setIncludeClosedTasks] = useState(false);
  const [usersHydrated, setUsersHydrated] = useState(false);
  const [hadLocalUserList, setHadLocalUserList] = useState(false);

  const [report, setReport] = useState<ServiceReport>(() =>
    createEmptyReport(undefined, DEFAULT_PRIMARY_USER.name, DEFAULT_LANG)
  );
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [restoredDraftSavedAt, setRestoredDraftSavedAt] = useState<
    string | null
  >(null);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const [previewModalReport, setPreviewModalReport] =
    useState<ServiceReport | null>(null);
  const [modalAutoSave, setModalAutoSave] = useState(true);
  const [sessionPostedTaskIds, setSessionPostedTaskIds] = useState<string[]>(
    []
  );
  const [toast, setToast] = useState<string | null>(null);

  const activeUser = useMemo(() => {
    return (
      users.find((u) => u.id === activeUserId) ??
      users[0] ??
      DEFAULT_PRIMARY_USER
    );
  }, [users, activeUserId]);

  const tasksState = useAssignedClickUpTasks(
    activeUser.id,
    activeUser.clickupUserId,
    includeClosedTasks,
    activeUser.clickupApiToken
  );
  const historyState = useServiceHistory();

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  const getClickUpTokenForUser = useCallback(
    (userProfileId: string): string | undefined => {
      return users.find((u) => u.id === userProfileId)?.clickupApiToken;
    },
    [users]
  );

  const offlineQueue = useOfflinePostQueue({
    getClickUpTokenForUser,
    onItemSynced: async (syncedReport, queuedItem) => {
      await historyState.saveToHistory(syncedReport);
      if (queuedItem.taskId) {
        setSessionPostedTaskIds((prev) =>
          prev.includes(queuedItem.taskId)
            ? prev
            : [...prev, queuedItem.taskId]
        );
        if (syncedReport.clickUpStatusUpdatedTo) {
          tasksState.applyLocalTaskStatus(
            queuedItem.taskId,
            syncedReport.clickUpStatusUpdatedTo
          );
        }
        void tasksState.refresh({ silent: true });
      }
    },
    onSyncBatchComplete: ({ syncedCount, failedCount }) => {
      if (syncedCount > 0 && failedCount === 0) {
        showToast(
          `Synced ${syncedCount} queued ${syncedCount === 1 ? 'report' : 'reports'} to ClickUp`
        );
      } else if (syncedCount > 0 && failedCount > 0) {
        showToast(
          `Synced ${syncedCount}, ${failedCount} failed — tap Retry in queue`
        );
      } else if (failedCount > 0) {
        showToast(
          `${failedCount} queued ${failedCount === 1 ? 'report' : 'reports'} failed to sync — tap Retry`
        );
      }
    },
  });

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Hydrate persisted user list, active user ID, and active report draft (IndexedDB) on mount
  useEffect(() => {
    let cancelled = false;

    const storedUsers = readStoredUsers();
    let initialUsers = [DEFAULT_PRIMARY_USER];
    if (storedUsers && storedUsers.length > 0) {
      initialUsers = storedUsers;
      setHadLocalUserList(true);
      saveStoredUsers(storedUsers);
    } else {
      saveStoredUsers(initialUsers);
    }
    setUsers(initialUsers);

    let initialActiveId = initialUsers[0]?.id ?? DEFAULT_PRIMARY_USER.id;
    try {
      const savedActive = window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
      if (savedActive && initialUsers.some((u) => u.id === savedActive)) {
        initialActiveId = savedActive;
      }
    } catch {
      // Ignore storage errors
    }
    setActiveUserId(initialActiveId);
    setUsersHydrated(true);

    const activeName =
      initialUsers.find((u) => u.id === initialActiveId)?.name ??
      DEFAULT_PRIMARY_USER.name;

    void (async () => {
      const restored = await loadActiveDraft();
      if (cancelled) return;
      if (restored) {
        setReport({
          ...restored.report,
          technicianName: restored.report.technicianName || activeName,
        });
        setRestoredDraftSavedAt(restored.savedAt);
        setLastAutoSavedAt(restored.savedAt);
      } else {
        setReport((prev) => ({
          ...prev,
          technicianName: activeName,
        }));
      }
      setDraftHydrated(true);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Merge server-configured status from API without re-adding deleted users or hardcoded extras
  useEffect(() => {
    if (
      !usersHydrated ||
      tasksState.loading ||
      tasksState.technicians.length === 0
    ) {
      return;
    }

    setUsers((prev) => {
      if (
        !hadLocalUserList &&
        tasksState.technicians.some((t) => t.configured)
      ) {
        const prevMap = new Map(prev.map((u) => [u.id, u]));
        const seeded: UserProfile[] = tasksState.technicians.map((t) => {
          const prevUser = prevMap.get(t.key);
          const seededEmail =
            prevUser?.email ||
            (t.key === 'jacky' ? DEFAULT_PRIMARY_USER.email : undefined);
          return {
            id: t.key,
            name: t.name,
            clickupUserId:
              prevUser?.clickupUserId ||
              (t.key === 'jacky' ? DEFAULT_PRIMARY_USER.clickupUserId : ''),
            ...(seededEmail ? { email: seededEmail } : {}),
            ...(prevUser?.clickupApiToken
              ? { clickupApiToken: prevUser.clickupApiToken }
              : {}),
            serverConfigured: t.configured,
          };
        });
        saveStoredUsers(seeded);
        return seeded;
      }

      const serverMap = new Map(
        tasksState.technicians.map((t) => [t.key, t.configured])
      );
      let changed = false;
      const updated = prev.map((user) => {
        const srvCfg = serverMap.get(user.id) ?? false;
        if (Boolean(user.serverConfigured) !== srvCfg) {
          changed = true;
          return { ...user, serverConfigured: srvCfg };
        }
        return user;
      });
      return changed ? updated : prev;
    });
  }, [
    usersHydrated,
    hadLocalUserList,
    tasksState.loading,
    tasksState.technicians,
  ]);

  // Debounced (~800ms) auto-save of active in-progress draft to IndexedDB
  useEffect(() => {
    if (!draftHydrated) return;

    if (!hasMeaningfulDraftContent(report)) {
      return;
    }

    const timer = window.setTimeout(() => {
      void saveActiveDraft(report).then((savedAt) => {
        setLastAutoSavedAt(savedAt);
      });
    }, 800);

    return () => window.clearTimeout(timer);
  }, [report, draftHydrated]);

  const handleDiscardDraft = useCallback(async () => {
    await clearActiveDraft();
    setRestoredDraftSavedAt(null);
    setLastAutoSavedAt(null);
    setReport(
      createEmptyReport(
        undefined,
        activeUser.name,
        report.speechLang || DEFAULT_LANG
      )
    );
    showToast('Draft discarded');
  }, [activeUser.name, report.speechLang, showToast]);

  const handleSelectUser = useCallback(
    (nextUserId: string) => {
      if (nextUserId === activeUserId) return;
      const target = users.find((u) => u.id === nextUserId);
      if (!target) return;

      setActiveUserId(target.id);
      saveStoredActiveUserId(target.id);

      setReport((prev) => ({
        ...prev,
        technicianName: target.name,
        updatedAt: new Date().toISOString(),
      }));

      showToast(`Switched user to ${target.name}`);
    },
    [activeUserId, users, showToast]
  );

  const handleAddUser = useCallback(
    (payload: {
      name: string;
      clickupUserId: string;
      email?: string;
      clickupApiToken?: string;
    }) => {
      const slug = payload.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const baseId = slug || 'user';
      const uniqueId = users.some((u) => u.id === baseId)
        ? `${baseId}-${Date.now().toString(36).slice(-4)}`
        : baseId;

      const cleanEmail = payload.email?.trim().toLowerCase() || undefined;
      const cleanToken = payload.clickupApiToken?.trim() || undefined;
      const newUser: UserProfile = {
        id: uniqueId,
        name: payload.name,
        clickupUserId: payload.clickupUserId,
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(cleanToken ? { clickupApiToken: cleanToken } : {}),
        serverConfigured: false,
      };

      const nextUsers = [...users, newUser];
      setUsers(nextUsers);
      setHadLocalUserList(true);
      saveStoredUsers(nextUsers);

      setActiveUserId(newUser.id);
      saveStoredActiveUserId(newUser.id);

      setReport((prev) => ({
        ...prev,
        technicianName: newUser.name,
        updatedAt: new Date().toISOString(),
      }));

      showToast(
        `Added and switched to ${newUser.name} (ID: ${newUser.clickupUserId})`
      );
    },
    [users, showToast]
  );

  const handleEditUser = useCallback(
    (
      userId: string,
      payload: {
        name: string;
        clickupUserId: string;
        email?: string;
        clickupApiToken?: string;
      }
    ) => {
      const existing = users.find((u) => u.id === userId);
      const prevClickUpId = existing?.clickupUserId ?? '';
      const prevToken = existing?.clickupApiToken ?? '';
      const cleanEmail = payload.email?.trim().toLowerCase() || undefined;
      const cleanToken = payload.clickupApiToken?.trim() || undefined;

      const nextUsers = users.map((u) => {
        if (u.id !== userId) return u;
        const updatedUser: UserProfile = {
          id: u.id,
          name: payload.name,
          clickupUserId: payload.clickupUserId,
          serverConfigured: u.serverConfigured,
        };
        if (cleanEmail) {
          updatedUser.email = cleanEmail;
        }
        if (cleanToken) {
          updatedUser.clickupApiToken = cleanToken;
        }
        return updatedUser;
      });

      setUsers(nextUsers);
      setHadLocalUserList(true);
      saveStoredUsers(nextUsers);

      if (userId === activeUserId) {
        setReport((prev) => ({
          ...prev,
          technicianName: payload.name,
          updatedAt: new Date().toISOString(),
        }));
        if (
          prevClickUpId === payload.clickupUserId &&
          prevToken === (cleanToken ?? '')
        ) {
          void tasksState.refresh();
        }
      }

      showToast(`Updated ${payload.name} (ID: ${payload.clickupUserId})`);
    },
    [users, activeUserId, tasksState, showToast]
  );

  const handleDeleteUser = useCallback(
    (userId: string) => {
      if (userId === activeUserId || users.length <= 1) return;
      const removed = users.find((u) => u.id === userId);
      const nextUsers = users.filter((u) => u.id !== userId);
      setUsers(nextUsers);
      setHadLocalUserList(true);
      saveStoredUsers(nextUsers);

      if (removed) {
        showToast(`Removed ${removed.name}`);
      }
    },
    [users, activeUserId, showToast]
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

    const fresh = createEmptyReport(
      task,
      activeUser.name,
      report.speechLang || DEFAULT_LANG
    );
    setRestoredDraftSavedAt(null);
    setReport(fresh);
    setActiveTab('editor');
    showToast(
      `Loaded task for ${activeUser.name}: ${task.customId || task.name}`
    );
  };

  const handleStartBlankReport = () => {
    const fresh = createEmptyReport(
      undefined,
      activeUser.name,
      report.speechLang || DEFAULT_LANG
    );
    setRestoredDraftSavedAt(null);
    setLastAutoSavedAt(null);
    void clearActiveDraft();
    setReport(fresh);
    setActiveTab('editor');
    showToast(`Started ad-hoc report for ${activeUser.name}`);
  };

  /**
   * Idempotently auto-fills structured report fields, FollowUpForm, and QuoteReviewSection
   * from Gemini's parsed JSON while preserving ALL manually added items and ALL uploaded
   * photos, floor plans, schematics, and existing diagram links.
   */
  const handleAutoFillFromSummary = useCallback(
    (parsed: VoiceParseResponse) => {
      setReport((prev) => {
        const nextStructuredDraft: StructuredReportDraft = {
          findings: parsed.findings,
          actionsTaken: parsed.actionsTaken,
          testingAndHandover: parsed.testingAndHandover,
          equipmentSummary: parsed.equipmentSummary ?? [],
        };

        // Build clean body markdown from structured fields (follow-ups are rendered from report.followUps)
        const nextBodyMarkdown =
          buildStructuredDraftMarkdown(nextStructuredDraft);

        // Preserve manually added follow-ups and any diagram links already attached to previous AI follow-ups
        const manualFollowUps = prev.followUps.filter(
          (item) => !isAiGeneratedFollowUp(item)
        );
        const prevAiFollowUps = prev.followUps.filter(isAiGeneratedFollowUp);

        const nextAiFollowUps: FollowUpItem[] = parsed.followUpItems.map(
          (item, idx) => {
            const matchedPrev =
              prevAiFollowUps.find(
                (p) =>
                  p.title.trim().toLowerCase() ===
                  item.title.trim().toLowerCase()
              ) ?? prevAiFollowUps[idx];

            return {
              id: matchedPrev?.id ?? `fu-ai-${idx + 1}`,
              type: item.type ?? matchedPrev?.type ?? 'return_visit',
              title: item.title,
              completed: matchedPrev?.completed ?? false,
              assignee: item.assignee || matchedPrev?.assignee || '',
              dueDate: matchedPrev?.dueDate ?? '',
              priority: matchedPrev?.priority ?? 'medium',
              notes: item.notes,
              linkedAttachmentIds: matchedPrev?.linkedAttachmentIds ?? [],
              source: 'ai',
            };
          }
        );

        // Preserve manually added quote items; idempotently refresh AI-extracted quote items
        const manualQuoteItems = prev.quoteItems.filter(
          (item) => !isAiGeneratedQuoteItem(item)
        );
        const prevAiQuoteItems = prev.quoteItems.filter(isAiGeneratedQuoteItem);

        const nextAiQuoteItems: QuoteItem[] = parsed.quoteItems.map(
          (q, idx) => {
            const matchedPrev =
              prevAiQuoteItems.find(
                (p) =>
                  p.equipmentName.trim().toLowerCase() ===
                  q.item.trim().toLowerCase()
              ) ?? prevAiQuoteItems[idx];

            return {
              id: matchedPrev?.id ?? `qt-ai-${idx + 1}`,
              equipmentName: q.item,
              modelOrSku: matchedPrev?.modelOrSku ?? '',
              quantity: q.qty,
              unit: matchedPrev?.unit ?? 'pcs',
              proposalType: matchedPrev?.proposalType ?? 'upgrade',
              urgency: matchedPrev?.urgency ?? 'next_visit',
              engineeringNotes: q.notes,
              source: 'ai',
            };
          }
        );

        const nextFollowUps = [...manualFollowUps, ...nextAiFollowUps];
        const nextQuoteItems = [...manualQuoteItems, ...nextAiQuoteItems];
        const hasReturnVisitFollowUps = nextFollowUps.some(
          (f) => f.title.trim().length > 0 && f.type !== 'sales_upgrade'
        );

        const extractedStart24 = parsed.startTime
          ? to24HourTime(parsed.startTime)
          : '';
        const extractedEnd24 = parsed.endTime
          ? to24HourTime(parsed.endTime)
          : '';
        const nextStartTime = extractedStart24 || prev.startTime;
        const nextEndTime = extractedEnd24 || prev.endTime;

        const computedDuration =
          extractedStart24 && extractedEnd24
            ? calculateDurationMinutes(nextStartTime, nextEndTime)
            : null;
        const nextDuration =
          computedDuration !== null && computedDuration > 0
            ? computedDuration
            : parsed.suggestedDurationMinutes !== null
              ? parsed.suggestedDurationMinutes
              : prev.workDurationMinutes;

        return {
          ...prev,
          ...(parsed.serviceDate ? { serviceDate: parsed.serviceDate } : {}),
          ...(extractedStart24 ? { startTime: nextStartTime } : {}),
          ...(extractedEnd24 ? { endTime: nextEndTime } : {}),
          workDurationMinutes: nextDuration,
          structuredDraft: nextStructuredDraft,
          summaryNotesMarkdown: nextBodyMarkdown,
          ...(hasReturnVisitFollowUps && prev.serviceStatus === 'completed'
            ? { serviceStatus: 'follow_up_required' }
            : {}),
          followUps: nextFollowUps,
          quoteItems: nextQuoteItems,
          // Explicitly preserve prev.photos (on-site photos, floor plans, schematics) untouched!
          photos: prev.photos,
          updatedAt: new Date().toISOString(),
        };
      });

      const counts = [
        parsed.serviceDate ? parsed.serviceDate : '',
        parsed.startTime || parsed.endTime
          ? [parsed.startTime, parsed.endTime].filter(Boolean).join(' - ')
          : '',
        parsed.equipmentSummary && parsed.equipmentSummary.length > 0
          ? `${parsed.equipmentSummary.length} billable equip`
          : '',
        `${parsed.findings.length} findings`,
        `${parsed.actionsTaken.length} actions`,
        parsed.followUpItems.length > 0
          ? `${parsed.followUpItems.length} follow-up`
          : '',
        parsed.quoteItems.length > 0 ? `${parsed.quoteItems.length} quote` : '',
      ]
        .filter(Boolean)
        .join(', ');

      showToast(`Auto-filled report sections (${counts})`);
    },
    [showToast]
  );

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

  const technicalDiagrams = useMemo(
    () =>
      report.photos.filter(
        (p) => p.category === 'floor_plan' || p.category === 'system_schematic'
      ),
    [report.photos]
  );

  const historyTechnicianOptions = useMemo(() => {
    const set = new Set<string>();
    users.forEach((u) => set.add(u.name));
    historyState.technicians.forEach((name) => set.add(name));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [users, historyState.technicians]);

  const postedTasksById = useMemo<Record<string, PostedTaskIndicator>>(() => {
    const map: Record<string, PostedTaskIndicator> = {};
    for (const saved of historyState.reports) {
      if (!saved.taskId || !saved.postedToClickUpAt) continue;
      const existing = map[saved.taskId];
      if (
        !existing ||
        new Date(saved.postedToClickUpAt).getTime() >
          new Date(existing.postedAt).getTime()
      ) {
        map[saved.taskId] = {
          postedAt: saved.postedToClickUpAt,
          updatedStatus: saved.clickUpStatusUpdatedTo,
        };
      }
    }
    return map;
  }, [historyState.reports]);

  const activeVisibleTasksCount = useMemo(() => {
    const sessionSet = new Set(sessionPostedTaskIds);
    return tasksState.tasks.filter(
      (task) =>
        !isCompletedOrBilledStatus(task.status) && !sessionSet.has(task.id)
    ).length;
  }, [tasksState.tasks, sessionPostedTaskIds]);

  const hasDraftContent = Boolean(
    report.clientName.trim() ||
      report.taskTitle.trim() ||
      report.rawTranscript?.trim() ||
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
                P.S.R.D. Report Generator
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                Field Service Reporting · ClickUp Sync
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
                {activeVisibleTasksCount}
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
            <UserProfileDropdown
              users={users}
              activeUserId={activeUser.id}
              activeUserName={activeUser.name}
              onSelectUser={handleSelectUser}
              onAddUser={handleAddUser}
              onEditUser={handleEditUser}
              onDeleteUser={handleDeleteUser}
            />

            {activeTab === 'editor' && (
              <button
                id="btn-header-preview-copy"
                type="button"
                onClick={handleOpenEditorPreview}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98]"
              >
                <ClipboardCheck className="h-4 w-4" />
                <span className="hidden sm:inline">Preview &amp; Copy</span>
                <span className="sm:hidden">Copy</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-4xl px-4 pt-4">
        <OfflineStatusBanner
          isOnline={offlineQueue.isOnline}
          queuedItems={offlineQueue.queuedItems}
          syncing={offlineQueue.syncing}
          syncProgressLabel={offlineQueue.syncProgressLabel}
          onSyncAll={() => void offlineQueue.syncQueue()}
          onRetryItem={(id) => void offlineQueue.retryItem(id)}
          onRemoveItem={(id) => void offlineQueue.removeItem(id)}
        />

        {activeTab === 'tasks' && (
          <AssignedTasksPanel
            tasks={tasksState.tasks}
            source={tasksState.source}
            activeTechnicianName={activeUser.name}
            configurationRequired={tasksState.configurationRequired}
            includeClosed={includeClosedTasks}
            notice={tasksState.notice}
            loading={tasksState.loading}
            error={tasksState.error}
            selectedTaskId={report.taskId}
            postedTasksById={postedTasksById}
            queuedTasksById={offlineQueue.queuedTasksById}
            sessionPostedTaskIds={sessionPostedTaskIds}
            onToggleIncludeClosed={setIncludeClosedTasks}
            onRefresh={() => void tasksState.refresh()}
            onSelectTask={handleSelectTask}
            onStartBlankReport={handleStartBlankReport}
          />
        )}

        {activeTab === 'editor' && (
          <div className="space-y-4">
            {restoredDraftSavedAt ? (
              <div
                id="banner-draft-restored"
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs text-blue-950"
              >
                <div className="flex items-center gap-2 font-medium">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                  <span>
                    Draft restored (saved at{' '}
                    {new Date(restoredDraftSavedAt).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                    )
                  </span>
                </div>
                <button
                  id="btn-discard-draft"
                  type="button"
                  onClick={() => void handleDiscardDraft()}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Discard Draft</span>
                </button>
              </div>
            ) : lastAutoSavedAt && hasDraftContent ? (
              <div className="flex items-center justify-end gap-1.5 text-[11px] text-slate-500">
                <Clock className="h-3 w-3 text-slate-400" />
                <span>
                  Draft auto-saved at{' '}
                  {new Date(lastAutoSavedAt).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ) : null}

            <InputConfirmationCard report={report} onChange={updateReport} />

            <VoiceMarkdownEditor
              key={report.id}
              rawTranscript={report.rawTranscript || ''}
              summaryNotesMarkdown={report.summaryNotesMarkdown}
              structuredDraft={report.structuredDraft}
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
              onRawTranscriptChange={(rawTranscript) =>
                updateReport({ rawTranscript })
              }
              onMarkdownChange={(summaryNotesMarkdown) =>
                updateReport({ summaryNotesMarkdown })
              }
              onStructuredDraftChange={(
                structuredDraft,
                summaryNotesMarkdown
              ) => updateReport({ structuredDraft, summaryNotesMarkdown })}
              onAutoFillFromSummary={handleAutoFillFromSummary}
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
                    Finish, Copy &amp; Export Service Report
                  </p>
                  <p className="text-xs text-slate-500">
                    Generates a clean client-ready report &amp; PDF for ClickUp Activity, Teams, or Email and saves locally to Service History.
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
                    <span>Preview, Copy &amp; Export</span>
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
                {activeVisibleTasksCount}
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
        clickupApiToken={activeUser.clickupApiToken}
        senderEmail={activeUser.email}
        activeUserId={activeUser.id}
        activeClickUpUserId={activeUser.clickupUserId}
        isOnline={offlineQueue.isOnline}
        autoSaveOnCopy={modalAutoSave}
        onClose={() => setPreviewModalReport(null)}
        onSaveReport={handleSaveCurrentReport}
        onEmailSent={(summary) => showToast(summary)}
        onSalesTaskCreated={async (updatedReport) => {
          const saved = await historyState.saveToHistory(updatedReport);
          setPreviewModalReport(saved);
          if (saved.id === report.id) {
            setReport(saved);
          }
          showToast(
            `Created task in "${saved.salesTaskCreated?.listName || 'sale V2'}"`
          );
        }}
        onQueuedOffline={async (queuedItem: QueuedClickUpPost) => {
          await offlineQueue.enqueuePost(queuedItem);
          await historyState.saveToHistory(queuedItem.reportSnapshot);
          if (queuedItem.reportId === report.id) {
            await clearActiveDraft();
            setRestoredDraftSavedAt(null);
            setLastAutoSavedAt(null);
            setReport(
              createEmptyReport(
                undefined,
                activeUser.name,
                report.speechLang || DEFAULT_LANG
              )
            );
          }
          showToast(
            `Queued (Offline): ${queuedItem.taskTitle} — will sync automatically when back online`
          );
        }}
        onPostedToClickUp={async (updatedReport, meta) => {
          const saved = await historyState.saveToHistory(updatedReport);
          setPreviewModalReport(saved);

          if (saved.taskId) {
            const postedTaskId = saved.taskId;
            setSessionPostedTaskIds((prev) =>
              prev.includes(postedTaskId) ? prev : [...prev, postedTaskId]
            );
            if (saved.clickUpStatusUpdatedTo) {
              tasksState.applyLocalTaskStatus(
                postedTaskId,
                saved.clickUpStatusUpdatedTo
              );
            }
            void tasksState.refresh({ silent: true });
          }

          if (saved.id === report.id) {
            if (meta.hasAttachmentFailures) {
              // Partial failure: keep editor fields & attachments intact so failed uploads can be retried
              setReport(saved);
            } else {
              // Full success: clear/reset the Report Editor while preserving user profile, token, and Service History
              await clearActiveDraft();
              setRestoredDraftSavedAt(null);
              setLastAutoSavedAt(null);
              setReport(
                createEmptyReport(
                  undefined,
                  activeUser.name,
                  report.speechLang || DEFAULT_LANG
                )
              );
            }
          }

          if (saved.clickUpStatusUpdatedTo) {
            showToast(
              meta.hasAttachmentFailures
                ? `Posted to ClickUp (${saved.clickUpStatusUpdatedTo.toUpperCase()}) — retry failed photos`
                : `Posted to ClickUp & status updated to ${saved.clickUpStatusUpdatedTo.toUpperCase()}`
            );
          } else {
            showToast('Posted to ClickUp Task Activity');
          }
        }}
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
