'use client';

import { useCallback, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  AlertTriangle,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  FileText,
  Heading3,
  LayoutList,
  List,
  Loader2,
  Mic,
  MicOff,
  Package,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useVoiceDictation } from '@/hooks/useVoiceDictation';
import { cn } from '@/lib/cn';
import { buildStructuredDraftMarkdown } from '@/services/reportFormatter';
import type {
  StructuredReportDraft,
  VoiceParseResponse,
} from '@/types';

interface VoiceMarkdownEditorProps {
  rawTranscript: string;
  summaryNotesMarkdown: string;
  structuredDraft?: StructuredReportDraft;
  clientName: string;
  taskDescription: string;
  onTaskDescriptionChange: (taskDescription: string) => void;
  onRawTranscriptChange: (transcript: string) => void;
  onMarkdownChange: (nextMarkdown: string) => void;
  onStructuredDraftChange: (
    nextDraft: StructuredReportDraft,
    nextMarkdown: string
  ) => void;
  onAutoFillFromSummary: (parsed: VoiceParseResponse) => void;
}

const SAMPLE_WHOLE_STORY =
  'On December 21, 2026 from 2:00 PM to 3:30 PM, arrived at the 18th Floor Boardroom where the client reported noticeable far-end echo during Microsoft Teams meetings and intermittent 2-second black screens when connecting laptops via the table USB-C cable. Inspected the Q-SYS DSP configuration and HDMI matrix, finding that the Q-SYS AEC reference routing was misconfigured and the under-table USB-C connector was loose, causing intermittent signal drops. Reconfigured the Q-SYS AEC reference routing, used two Cat6 patch cables to replace damaged rack jumpers, re-seated and strain-relieved the under-table USB-C connection, and ran two test Microsoft Teams calls with client IT confirming echo was eliminated and video remained stable. Completed operational handover with the client. For follow-up, ask Daniel to schedule a return visit to re-pull the under-table cabling and update the system schematic. Also recommend quoting 1 replacement 3m active USB-C cable and 1 Shure MXA920 ceiling array microphone upgrade.';

const MAX_CLIENT_PARSE_CACHE = 20;
const MAX_TASK_DESCRIPTION_CONTEXT_CHARS = 1500;
const clientParseCache = new Map<string, VoiceParseResponse>();

function normalizeTaskDescriptionContext(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.length > MAX_TASK_DESCRIPTION_CONTEXT_CHARS
    ? trimmed.slice(0, MAX_TASK_DESCRIPTION_CONTEXT_CHARS).trim()
    : trimmed;
}

/**
 * Deterministic 64-bit dual-FNV-1a hash of the normalized transcript + clientName + taskDescription
 * so unchanged inputs reuse cached AI summaries while description edits trigger a fresh summary.
 */
function hashTranscriptKey(
  transcript: string,
  clientName: string,
  taskDescription: string
): string {
  const cappedDesc = normalizeTaskDescriptionContext(taskDescription);
  const input = `${clientName.trim().toLowerCase()}\u0000${cappedDesc}\u0000${transcript.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}:${input.length}`;
}

function storeCachedParseResult(key: string, value: VoiceParseResponse): void {
  if (clientParseCache.size >= MAX_CLIENT_PARSE_CACHE) {
    const oldestKey = clientParseCache.keys().next().value;
    if (oldestKey !== undefined) {
      clientParseCache.delete(oldestKey);
    }
  }
  clientParseCache.set(key, value);
}

function formatTimer(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function VoiceMarkdownEditor({
  rawTranscript,
  summaryNotesMarkdown,
  structuredDraft,
  clientName,
  taskDescription,
  onTaskDescriptionChange,
  onRawTranscriptChange,
  onMarkdownChange,
  onStructuredDraftChange,
  onAutoFillFromSummary,
}: VoiceMarkdownEditorProps) {
  const [viewMode, setViewMode] = useState<'fields' | 'markdown' | 'preview'>(
    'fields'
  );
  const [showTaskDescription, setShowTaskDescription] = useState<boolean>(
    () => taskDescription.trim().length > 0
  );
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [lastParseResult, setLastParseResult] =
    useState<VoiceParseResponse | null>(null);
  const [lastSummarizedHash, setLastSummarizedHash] = useState<string>('');
  const [newEquipmentInput, setNewEquipmentInput] = useState<string>('');

  const markdownRef = useRef<HTMLTextAreaElement | null>(null);
  const rawTranscriptRef = useRef(rawTranscript);
  rawTranscriptRef.current = rawTranscript;

  const handleFinalSegment = useCallback(
    (segment: string) => {
      const current = rawTranscriptRef.current;
      const separator = current.trim().length > 0 ? '\n' : '';
      onRawTranscriptChange(`${current}${separator}${segment}`);
    },
    [onRawTranscriptChange]
  );

  // Silently uses the configured or default English speech recognition locale
  const dictation = useVoiceDictation({
    onFinalTranscript: handleFinalSegment,
  });

  const handleSummarizeAndFill = async () => {
    const story = rawTranscript.trim();
    if (!story) {
      setParseError(
        'Record or type your visit story above first before clicking Summarize & Fill Report.'
      );
      return;
    }

    if (dictation.isListening) {
      dictation.stopListening();
    }

    setParseError(null);

    const trimmedClientName = clientName.trim();
    const cappedTaskDescription =
      normalizeTaskDescriptionContext(taskDescription);
    const transcriptHash = hashTranscriptKey(
      story,
      trimmedClientName,
      cappedTaskDescription
    );
    const cached = clientParseCache.get(transcriptHash);
    if (cached) {
      setLastParseResult({
        ...cached,
        notice: cached.notice || 'Reused cached summary (transcript unchanged).',
      });
      setLastSummarizedHash(transcriptHash);
      onAutoFillFromSummary(cached);
      setViewMode('fields');
      return;
    }

    setParsing(true);

    try {
      const response = await fetch('/api/voice/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: story,
          ...(trimmedClientName ? { clientName: trimmedClientName } : {}),
          ...(cappedTaskDescription
            ? { taskDescription: cappedTaskDescription }
            : {}),
        }),
      });

      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || `HTTP ${response.status}`);
      }

      const data = (await response.json()) as VoiceParseResponse;
      if (data.provider !== 'heuristic') {
        storeCachedParseResult(transcriptHash, data);
      }
      setLastParseResult(data);
      setLastSummarizedHash(transcriptHash);
      onAutoFillFromSummary(data);
      setViewMode('fields');
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'Failed to summarize visit story.'
      );
    } finally {
      setParsing(false);
    }
  };

  const currentDraft: StructuredReportDraft = structuredDraft ?? {
    findings: [],
    actionsTaken: [],
    testingAndHandover: '',
    equipmentSummary: [],
  };

  const updateDraftField = (patch: Partial<StructuredReportDraft>) => {
    const nextDraft: StructuredReportDraft = {
      ...currentDraft,
      ...patch,
    };
    const nextMarkdown = buildStructuredDraftMarkdown(nextDraft);
    onStructuredDraftChange(nextDraft, nextMarkdown);
  };

  const equipmentItems = currentDraft.equipmentSummary ?? [];

  const handleAddEquipmentItem = () => {
    const trimmed = newEquipmentInput.replace(/^\s*[-*•]\s*/, '').trim();
    if (!trimmed) return;
    updateDraftField({
      equipmentSummary: [...equipmentItems, trimmed],
    });
    setNewEquipmentInput('');
  };

  const handleUpdateEquipmentItem = (index: number, value: string) => {
    const cleaned = value.replace(/^\s*[-*•]\s*/, '');
    updateDraftField({
      equipmentSummary: equipmentItems.map((item, i) =>
        i === index ? cleaned : item
      ),
    });
  };

  const handleDeleteEquipmentItem = (index: number) => {
    updateDraftField({
      equipmentSummary: equipmentItems.filter((_, i) => i !== index),
    });
  };

  const insertMarkdownSnippet = (
    before: string,
    after = '',
    placeholder = ''
  ) => {
    const el = markdownRef.current;
    if (!el) {
      onMarkdownChange(
        `${summaryNotesMarkdown}${summaryNotesMarkdown ? '\n' : ''}${before}${placeholder}${after}`
      );
      return;
    }

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = summaryNotesMarkdown.slice(start, end) || placeholder;
    const next =
      summaryNotesMarkdown.slice(0, start) +
      before +
      selected +
      after +
      summaryNotesMarkdown.slice(end);
    onMarkdownChange(next);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + before.length + selected.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const isUpToDate = Boolean(
    lastSummarizedHash &&
      rawTranscript.trim() &&
      hashTranscriptKey(rawTranscript, clientName, taskDescription) ===
        lastSummarizedHash
  );

  const hasStructuredContent = Boolean(
    summaryNotesMarkdown.trim() ||
      equipmentItems.some((item) => item.trim()) ||
      currentDraft.findings.length > 0 ||
      currentDraft.actionsTaken.length > 0 ||
      currentDraft.testingAndHandover.trim()
  );

  const trimmedDescriptionLength = taskDescription.trim().length;

  return (
    <section
      aria-labelledby="voice-editor-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="border-b border-slate-100 pb-3">
        <h2
          id="voice-editor-heading"
          className="text-base font-bold text-slate-900"
        >
          2. Tell the Whole Story &amp; Auto-Fill Report
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Dictate or type your entire visit naturally. Gemini summarizes your story into clean English and auto-fills all sections below without touching uploaded photos or diagrams.
        </p>
      </div>

      {/* ClickUp Task Description (Background Context for Technician & AI) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70">
        <button
          id="btn-toggle-task-description"
          type="button"
          onClick={() => setShowTaskDescription((prev) => !prev)}
          aria-expanded={showTaskDescription}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
        >
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-3.5 w-3.5 shrink-0 text-blue-700" />
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
              Task Description
            </span>
            {trimmedDescriptionLength > 0 ? (
              <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                AI Context
              </span>
            ) : (
              <span className="text-[11px] font-normal text-slate-400">
                (Optional background notes)
              </span>
            )}
          </div>
          {showTaskDescription ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>

        {showTaskDescription && (
          <div className="border-t border-slate-200/80 px-3.5 pb-3 pt-2.5 space-y-1.5">
            <textarea
              id="field-task-description"
              rows={3}
              value={taskDescription}
              onChange={(e) => onTaskDescriptionChange(e.target.value)}
              placeholder="ClickUp task description (original client complaint, scheduled scope, or site/device notes)..."
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Used only as background context when summarizing; reported work comes from your voice story.
              </span>
              {trimmedDescriptionLength > MAX_TASK_DESCRIPTION_CONTEXT_CHARS && (
                <span className="font-medium text-amber-700">
                  First {MAX_TASK_DESCRIPTION_CONTEXT_CHARS.toLocaleString()} chars sent to AI
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PART A: Raw Story Input (Strictly Separate from Structured Output) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <button
              id="btn-voice-dictate"
              type="button"
              onClick={dictation.toggleListening}
              disabled={!dictation.isSupported}
              className={cn(
                'inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-xs transition active:scale-[0.98] sm:flex-none disabled:cursor-not-allowed disabled:opacity-50',
                dictation.isListening
                  ? 'mic-recording-pulse bg-red-600 text-white hover:bg-red-700'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              )}
            >
              {dictation.isListening ? (
                <>
                  <MicOff className="h-5 w-5" />
                  <span>Stop ({formatTimer(dictation.elapsedSeconds)})</span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5" />
                  <span>Start Dictation</span>
                </>
              )}
            </button>

            <button
              id="btn-ai-summarize-fill"
              type="button"
              onClick={handleSummarizeAndFill}
              disabled={parsing || !rawTranscript.trim()}
              className={cn(
                'inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-xs transition active:scale-[0.98] sm:flex-none disabled:cursor-not-allowed disabled:opacity-50',
                isUpToDate
                  ? 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  : 'bg-blue-700 text-white hover:bg-blue-800'
              )}
            >
              {parsing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isUpToDate ? (
                <Check className="h-4 w-4 text-emerald-700" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                {parsing
                  ? 'Summarizing...'
                  : isUpToDate
                    ? 'Re-Summarize & Fill'
                    : 'Summarize & Fill Report'}
              </span>
            </button>
          </div>

          {!rawTranscript.trim() && (
            <button
              id="btn-insert-demo-story"
              type="button"
              onClick={() => onRawTranscriptChange(SAMPLE_WHOLE_STORY)}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:border-blue-300 hover:text-blue-700"
            >
              Sample Story
            </button>
          )}
        </div>

        {dictation.isListening && (
          <div className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-slate-700">
            <span className="font-semibold text-red-600">Listening: </span>
            <span>
              {dictation.interimTranscript ||
                'Describe your full site visit naturally...'}
            </span>
          </div>
        )}

        <div>
          <label
            htmlFor="field-raw-story"
            className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500"
          >
            Raw Visit Story (Preserved Separately — Safe to Re-Summarize)
          </label>
          <textarea
            id="field-raw-story"
            rows={5}
            value={rawTranscript}
            onChange={(e) => onRawTranscriptChange(e.target.value)}
            placeholder="Record or type the whole visit: arrival status, findings, actions taken to resolve the issue, testing/handover, and any follow-up actions or upgrade recommendations."
            className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {!dictation.isSupported && (
          <p className="text-xs text-slate-500">
            Browser Web Speech API is unavailable on this browser. Type or paste your full visit story above and tap{' '}
            <strong>Summarize &amp; Fill Report</strong>.
          </p>
        )}

        {dictation.error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{dictation.error}</span>
          </div>
        )}

        {parseError && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {lastParseResult && (
          <div
            className={cn(
              'rounded-xl border px-3.5 py-2.5 text-xs',
              lastParseResult.provider === 'heuristic'
                ? 'border-amber-200 bg-amber-50/90 text-amber-950'
                : 'border-emerald-200 bg-emerald-50/90 text-emerald-950'
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Auto-filled via{' '}
                {lastParseResult.provider === 'heuristic'
                  ? 'Local Fallback Parser'
                  : `${lastParseResult.provider.toUpperCase()}${lastParseResult.modelUsed ? ` (${lastParseResult.modelUsed})` : ''}`}
              </span>
              <span className="font-medium opacity-90">
                {[
                  lastParseResult.serviceDate || '',
                  lastParseResult.startTime || lastParseResult.endTime
                    ? [lastParseResult.startTime, lastParseResult.endTime]
                        .filter(Boolean)
                        .join(' - ')
                    : '',
                  lastParseResult.equipmentSummary &&
                  lastParseResult.equipmentSummary.length > 0
                    ? `${lastParseResult.equipmentSummary.length} Billable Equip`
                    : '',
                  `${lastParseResult.findings.length} Findings`,
                  `${lastParseResult.actionsTaken.length} Actions`,
                  lastParseResult.followUpItems.length
                    ? `${lastParseResult.followUpItems.length} Follow-Up`
                    : '',
                  lastParseResult.suggestedDurationMinutes
                    ? `${lastParseResult.suggestedDurationMinutes}m`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            {lastParseResult.notice && (
              <p className="mt-1 text-[11px] opacity-90">
                {lastParseResult.notice}
              </p>
            )}
          </div>
        )}
      </div>

      {/* PART B: Auto-Filled Structured Service Report Sections (Editable + Preview) */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Structured Report Sections (Editable)
            </h3>
            <p className="text-[11px] text-slate-500">
              Review or tweak any auto-filled section before copying or posting to ClickUp.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              id="btn-notes-mode-fields"
              type="button"
              onClick={() => setViewMode('fields')}
              className={cn(
                'inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition',
                viewMode === 'fields'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <LayoutList className="h-3.5 w-3.5" />
              Fields
            </button>
            <button
              id="btn-notes-mode-markdown"
              type="button"
              onClick={() => setViewMode('markdown')}
              className={cn(
                'inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition',
                viewMode === 'markdown'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Edit3 className="h-3.5 w-3.5" />
              Markdown
            </button>
            <button
              id="btn-notes-mode-preview"
              type="button"
              onClick={() => setViewMode('preview')}
              className={cn(
                'inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition',
                viewMode === 'preview'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview
            </button>
          </div>
        </div>

        {viewMode === 'fields' && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3.5">
            {/* Editable Equipment Summary (Billable / Consumed Parts Only) */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <label
                    htmlFor="field-add-equipment-item"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700"
                  >
                    <Package className="h-3.5 w-3.5 text-blue-700" />
                    <span>Equipment Summary</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      {equipmentItems.filter((i) => i.trim()).length}
                    </span>
                  </label>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Only list billable parts/equipment supplied or consumed during this visit (leave blank if none).
                  </p>
                </div>
              </div>

              {equipmentItems.length > 0 && (
                <div className="space-y-2">
                  {equipmentItems.map((item, idx) => (
                    <div
                      key={`equip-row-${idx}`}
                      className="flex items-center gap-2"
                    >
                      <input
                        id={`field-equipment-item-${idx}`}
                        type="text"
                        value={item}
                        onChange={(e) =>
                          handleUpdateEquipmentItem(idx, e.target.value)
                        }
                        placeholder="e.g., Cat6 Patch Cable (Qty: 2) — Installed to replace damaged rack jumper."
                        className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteEquipmentItem(idx)}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        aria-label={`Remove equipment item ${idx + 1}`}
                        title="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  id="field-add-equipment-item"
                  type="text"
                  value={newEquipmentInput}
                  onChange={(e) => setNewEquipmentInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEquipmentItem();
                    }
                  }}
                  placeholder="Add billable part (e.g., Cat6 Patch Cable (Qty: 2) — Replaced damaged jumper)"
                  className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-slate-50/70 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  id="btn-add-equipment-item"
                  type="button"
                  onClick={handleAddEquipmentItem}
                  disabled={!newEquipmentInput.trim()}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Item</span>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="field-structured-findings"
                className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Key Findings &amp; Troubleshooting (one per line)
              </label>
              <textarea
                id="field-structured-findings"
                rows={4}
                value={currentDraft.findings.join('\n')}
                onChange={(e) =>
                  updateDraftField({
                    findings: e.target.value
                      .split('\n')
                      .map((l) => l.replace(/^\s*[-*•]\s*/, '')),
                  })
                }
                placeholder="Arrival/site condition, diagnostic steps, client-reported symptoms, identified root causes..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="field-structured-actions"
                className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Actions Taken (one per line — e.g., DSP / Audio: ...)
              </label>
              <textarea
                id="field-structured-actions"
                rows={3}
                value={currentDraft.actionsTaken.join('\n')}
                onChange={(e) =>
                  updateDraftField({
                    actionsTaken: e.target.value
                      .split('\n')
                      .map((l) => l.replace(/^\s*[-*•]\s*/, '')),
                  })
                }
                placeholder="Physical mounting, replacements, wiring, DSP/control settings changed..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="field-structured-handover"
                className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Testing, Verification &amp; Client Handover
              </label>
              <textarea
                id="field-structured-handover"
                rows={2}
                value={currentDraft.testingAndHandover}
                onChange={(e) =>
                  updateDraftField({ testingAndHandover: e.target.value })
                }
                placeholder="Functional verification, communication tests, client walkthrough & operational sign-off..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>
        )}

        {viewMode === 'markdown' && (
          <div>
            <div className="flex flex-wrap items-center gap-1 rounded-t-xl border border-b-0 border-slate-300 bg-slate-50 px-2 py-1.5">
              <button
                type="button"
                onClick={() =>
                  insertMarkdownSnippet('### **', '**\n', 'Section Heading')
                }
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:shadow-xs"
                title="Insert section heading"
                aria-label="Insert section heading"
              >
                <Heading3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => insertMarkdownSnippet('**', '**', 'bold text')}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:shadow-xs"
                title="Bold"
                aria-label="Bold text"
              >
                <Bold className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => insertMarkdownSnippet('* ', '', 'Bullet point')}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:shadow-xs"
                title="Bullet list"
                aria-label="Insert bullet list item"
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  insertMarkdownSnippet(
                    '* **Category/Hardware:** ',
                    '',
                    'Action details'
                  )
                }
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:shadow-xs"
                title="Action item"
                aria-label="Insert categorized action item"
              >
                <CheckSquare className="h-4 w-4" />
              </button>
            </div>

            <textarea
              ref={markdownRef}
              id="field-service-notes"
              rows={8}
              value={summaryNotesMarkdown}
              onChange={(e) => onMarkdownChange(e.target.value)}
              placeholder="Structured Markdown will appear here after you tap 'Summarize & Fill Report'..."
              className="w-full rounded-b-xl border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        )}

        {viewMode === 'preview' && (
          <div className="report-markdown min-h-[160px] rounded-xl border border-slate-200 bg-slate-50/50 p-4">
            {hasStructuredContent ? (
              <ReactMarkdown>
                {summaryNotesMarkdown ||
                  buildStructuredDraftMarkdown(currentDraft)}
              </ReactMarkdown>
            ) : (
              <p className="text-sm italic text-slate-400">
                Tap &ldquo;Summarize &amp; Fill Report&rdquo; above to generate your structured service report preview.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
