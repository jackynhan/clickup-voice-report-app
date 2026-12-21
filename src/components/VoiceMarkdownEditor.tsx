'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  AlertTriangle,
  Bold,
  Check,
  CheckSquare,
  Edit3,
  Eye,
  Heading3,
  List,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useVoiceDictation } from '@/hooks/useVoiceDictation';
import { cn } from '@/lib/cn';
import type {
  ServiceStatus,
  SuggestedFollowUp,
  SuggestedQuoteItem,
  VoiceParseResponse,
} from '@/types';

interface VoiceMarkdownEditorProps {
  value: string;
  rawTranscript?: string;
  taskContext: {
    taskTitle: string;
    clientName: string;
    projectName: string;
    siteLocation: string;
    technicianName: string;
    serviceDate: string;
    startTime: string;
    endTime: string;
    serviceStatus: ServiceStatus;
  };
  onChange: (nextMarkdown: string) => void;
  onRawTranscriptUpdate?: (transcript: string) => void;
  onApplyParsedSuggestions: (payload: {
    followUps: SuggestedFollowUp[];
    quoteItems: SuggestedQuoteItem[];
    durationMinutes: number | null;
  }) => void;
}

const DEMO_CANTONESE_NOTE =
  '今日喺18樓Boardroom檢查咗Q-SYS DSP同HDMI Matrix，做咗大約一個半鐘。發現Teams會議遠端有明顯回音，係AEC reference routing錯咗同埋USB-C線有接觸不良導致間中黑畫面。已經重新調整Q-SYS AEC設定同測試正常。下次需要跟進檢查枱底走線同埋更新線路圖。另外建議報價更換一條3米主動式USB-C線同加裝一隻Shure MXA920天花收音咪做升級。';

function formatTimer(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function hasGeneratedSectionHeadings(text: string): boolean {
  return /^#{2,4}\s*\*?\*?(?:Service Report|Equipment Summary|Key Findings|Actions Taken|Follow-Up Action Items)/im.test(
    text
  );
}

/**
 * Strips previously generated Markdown headings and divider scaffolding
 * so re-structuring edited notes never duplicates headers or nests bullets.
 */
function extractCleanSourceNotes(text: string): string {
  if (!hasGeneratedSectionHeadings(text)) {
    return text.trim();
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^-{3,}$/.test(trimmed)) continue;
    if (
      /^#{1,4}\s*\*?\*?(?:service report|equipment summary|key findings(?:\s*&\s*troubleshooting)?|actions taken|follow-?up action items?|attachments reference)\*?\*?/i.test(
        trimmed
      )
    ) {
      continue;
    }
    const clean = trimmed
      .replace(/^(?:[-*+]|(?:\d+\.))\s+/, '')
      .replace(/^\*\*([^*]{1,48}):\*\*\s*/, '$1: ')
      .trim();
    if (clean) out.push(clean);
  }

  return out.join('\n').trim() || text.trim();
}

export function VoiceMarkdownEditor({
  value,
  rawTranscript = '',
  taskContext,
  onChange,
  onRawTranscriptUpdate,
  onApplyParsedSuggestions,
}: VoiceMarkdownEditorProps) {
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [lastParseResult, setLastParseResult] =
    useState<VoiceParseResponse | null>(null);
  const [suggestionsApplied, setSuggestionsApplied] = useState(false);
  const [lastStructuredOutput, setLastStructuredOutput] = useState<string>('');
  const [rawNotesSnapshot, setRawNotesSnapshot] = useState<string>(rawTranscript);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const rawNotesRef = useRef(rawNotesSnapshot);
  rawNotesRef.current = rawNotesSnapshot;

  // Keep raw snapshot synced when switching between reports
  useEffect(() => {
    setRawNotesSnapshot(rawTranscript);
    if (!value.trim()) {
      setLastStructuredOutput('');
      setLastParseResult(null);
    }
  }, [rawTranscript, value]);

  const handleFinalSegment = useCallback(
    (segment: string) => {
      const current = valueRef.current;
      const separator = current.trim().length > 0 ? '\n' : '';
      const nextValue = `${current}${separator}${segment}`;
      onChange(nextValue);

      // Preserve clean raw transcript separately so Structure stays idempotent
      const currentRaw = rawNotesRef.current;
      const rawSep = currentRaw.trim().length > 0 ? '\n' : '';
      const nextRaw = `${currentRaw}${rawSep}${segment}`;
      setRawNotesSnapshot(nextRaw);
      onRawTranscriptUpdate?.(nextRaw);
    },
    [onChange, onRawTranscriptUpdate]
  );

  // Silently defaults to zh-HK (or NEXT_PUBLIC_SPEECH_LANG) for seamless mixed Cantonese/English dictation
  const dictation = useVoiceDictation({
    onFinalTranscript: handleFinalSegment,
  });

  const handleManualTextChange = (nextText: string) => {
    onChange(nextText);
    if (!hasGeneratedSectionHeadings(nextText)) {
      setRawNotesSnapshot(nextText);
      onRawTranscriptUpdate?.(nextText);
    }
  };

  const insertMarkdownSnippet = (
    before: string,
    after = '',
    placeholder = ''
  ) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${value ? '\n' : ''}${before}${placeholder}${after}`);
      return;
    }

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || placeholder;
    const next =
      value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + before.length + selected.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const isAlreadyStructuredUnchanged = Boolean(
    lastStructuredOutput.trim() &&
      value.trim() === lastStructuredOutput.trim()
  );

  const handleStructureWithAI = async () => {
    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setParseError(
        'Dictate or type your service notes first before structuring.'
      );
      return;
    }

    // Prevent redundant re-structuring when nothing has changed since the last pass
    if (isAlreadyStructuredUnchanged) {
      return;
    }

    if (dictation.isListening) {
      dictation.stopListening();
    }

    // Snapshot raw notes before the first structure pass, or strip generated headers if re-structuring edits
    let cleanSourceToSend = trimmedValue;
    if (!hasGeneratedSectionHeadings(trimmedValue)) {
      setRawNotesSnapshot(trimmedValue);
      onRawTranscriptUpdate?.(trimmedValue);
      cleanSourceToSend = trimmedValue;
    } else {
      cleanSourceToSend = extractCleanSourceNotes(trimmedValue);
    }

    setParsing(true);
    setParseError(null);
    setSuggestionsApplied(false);

    try {
      const response = await fetch('/api/voice/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: cleanSourceToSend,
          taskContext,
        }),
      });

      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || `HTTP ${response.status}`);
      }

      const data = (await response.json()) as VoiceParseResponse;
      onChange(data.formattedMarkdown);
      setLastStructuredOutput(data.formattedMarkdown);
      setLastParseResult(data);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Failed to parse voice notes.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleRestoreRawNotes = () => {
    if (!rawNotesSnapshot.trim()) return;
    onChange(rawNotesSnapshot);
    setLastStructuredOutput('');
    setParseError(null);
  };

  const handleApplySuggestions = () => {
    if (!lastParseResult) return;
    onApplyParsedSuggestions({
      followUps: lastParseResult.suggestedFollowUps,
      quoteItems: lastParseResult.suggestedQuoteItems,
      durationMinutes: lastParseResult.suggestedDurationMinutes,
    });
    setSuggestionsApplied(true);
  };

  const hasExtractableSuggestions =
    lastParseResult &&
    (lastParseResult.suggestedFollowUps.length > 0 ||
      lastParseResult.suggestedQuoteItems.length > 0 ||
      lastParseResult.suggestedDurationMinutes !== null);

  const canRestoreRaw = Boolean(
    rawNotesSnapshot.trim() &&
      value.trim() !== rawNotesSnapshot.trim() &&
      hasGeneratedSectionHeadings(value)
  );

  return (
    <section
      aria-labelledby="voice-editor-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2
            id="voice-editor-heading"
            className="text-base font-bold text-slate-900"
          >
            2. Voice Dictation & Service Notes
          </h2>
          <p className="text-xs text-slate-500">
            Speak or type naturally in Cantonese, Chinese, or English — AI auto-detects language and formats cleanly.
          </p>
        </div>

        {/* Edit / Preview toggle */}
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            id="btn-editor-mode-edit"
            type="button"
            onClick={() => setMode('edit')}
            className={cn(
              'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition',
              mode === 'edit'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
          <button
            id="btn-editor-mode-preview"
            type="button"
            onClick={() => setMode('preview')}
            className={cn(
              'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition',
              mode === 'preview'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Eye className="h-3.5 w-3.5" />
            Preview
          </button>
        </div>
      </div>

      {/* Voice Control Deck (no manual language switcher — auto-detected) */}
      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-1 items-center gap-2.5">
            <button
              id="btn-voice-dictate"
              type="button"
              onClick={dictation.toggleListening}
              disabled={!dictation.isSupported}
              className={cn(
                'inline-flex min-h-[50px] flex-1 items-center justify-center gap-2.5 rounded-xl px-5 text-sm font-bold shadow-xs transition active:scale-[0.98] sm:flex-none disabled:cursor-not-allowed disabled:opacity-50',
                dictation.isListening
                  ? 'mic-recording-pulse bg-red-600 text-white hover:bg-red-700'
                  : 'bg-blue-700 text-white hover:bg-blue-800'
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
              id="btn-ai-structure"
              type="button"
              onClick={handleStructureWithAI}
              disabled={parsing || !value.trim() || isAlreadyStructuredUnchanged}
              title={
                isAlreadyStructuredUnchanged
                  ? 'Notes are already structured. Edit or dictate more notes to re-run.'
                  : 'Format notes into the strict Service Report template'
              }
              className={cn(
                'inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl border px-4 text-sm font-semibold shadow-xs transition active:scale-[0.98] disabled:cursor-not-allowed',
                isAlreadyStructuredUnchanged
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 opacity-90'
                  : 'border-blue-200 bg-white text-blue-800 hover:bg-blue-50 disabled:opacity-50'
              )}
            >
              {parsing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isAlreadyStructuredUnchanged ? (
                <Check className="h-4 w-4 text-emerald-700" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                {parsing
                  ? 'Structuring...'
                  : isAlreadyStructuredUnchanged
                    ? 'Structured'
                    : 'Structure'}
              </span>
            </button>
          </div>

          {canRestoreRaw && (
            <button
              id="btn-restore-raw-notes"
              type="button"
              onClick={handleRestoreRawNotes}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:text-slate-900"
              title="Restore your original unformatted voice notes"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restore Raw</span>
            </button>
          )}
        </div>

        {/* Live interim transcript indicator */}
        {dictation.isListening && (
          <div className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-slate-700">
            <span className="font-semibold text-red-600">Listening: </span>
            <span>
              {dictation.interimTranscript ||
                'Speak naturally in Cantonese or English...'}
            </span>
          </div>
        )}

        {!dictation.isSupported && (
          <p className="mt-2.5 text-xs text-slate-600">
            Browser Web Speech API is unavailable on this browser (works best in Chrome / Edge / iOS Safari). Type or paste notes below and tap{' '}
            <strong>Structure</strong>.
          </p>
        )}

        {dictation.error && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{dictation.error}</span>
          </div>
        )}

        {parseError && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}
      </div>

      {/* Parsed suggestions banner */}
      {lastParseResult && (
        <div
          className={cn(
            'mt-3 rounded-xl border p-3 text-xs',
            lastParseResult.provider === 'heuristic'
              ? 'border-amber-200 bg-amber-50/80 text-amber-950'
              : 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold">
                Notes structured via{' '}
                {lastParseResult.provider === 'heuristic'
                  ? 'Local Parser'
                  : `${lastParseResult.provider.toUpperCase()}${lastParseResult.modelUsed ? ` (${lastParseResult.modelUsed})` : ''}`}
              </span>
              {lastParseResult.notice && (
                <p className="mt-0.5 text-[11px] opacity-90">
                  {lastParseResult.notice}
                </p>
              )}
            </div>

            {hasExtractableSuggestions && (
              <button
                id="btn-apply-parsed-suggestions"
                type="button"
                onClick={handleApplySuggestions}
                disabled={suggestionsApplied}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:bg-emerald-600/70"
              >
                {suggestionsApplied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Applied to Form
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3.5 w-3.5" />
                    Apply{' '}
                    {[
                      lastParseResult.suggestedDurationMinutes
                        ? `${lastParseResult.suggestedDurationMinutes}m`
                        : '',
                      lastParseResult.suggestedFollowUps.length
                        ? `${lastParseResult.suggestedFollowUps.length} Follow-Up`
                        : '',
                      lastParseResult.suggestedQuoteItems.length
                        ? `${lastParseResult.suggestedQuoteItems.length} Quote Item`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Markdown Toolbar + Editor / Preview */}
      {mode === 'edit' ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border border-b-0 border-slate-300 bg-slate-50 px-2 py-1.5">
            <div className="flex flex-wrap items-center gap-1">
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

            {!value.trim() && (
              <button
                id="btn-insert-demo-note"
                type="button"
                onClick={() => handleManualTextChange(DEMO_CANTONESE_NOTE)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-blue-300 hover:text-blue-700"
              >
                Sample Note
              </button>
            )}
          </div>

          <textarea
            ref={textareaRef}
            id="field-service-notes"
            rows={7}
            value={value}
            onChange={(e) => handleManualTextChange(e.target.value)}
            placeholder="Tap 'Start Dictation' to speak naturally (Cantonese / Chinese / English), or type your site findings, actions taken, and handover notes here..."
            className="w-full rounded-b-xl border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
      ) : (
        <div className="report-markdown mt-3 min-h-[180px] rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          {value.trim() ? (
            <ReactMarkdown>{value}</ReactMarkdown>
          ) : (
            <p className="text-sm italic text-slate-400">
              No service notes to preview yet.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
