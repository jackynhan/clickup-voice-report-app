'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  ExternalLink,
  Loader2,
  Mail,
  Paperclip,
  Pencil,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  buildMailtoFallbackUrl,
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_SENDER_EMAIL,
  EMAIL_RECIPIENTS_STORAGE_KEY,
  formatRecipientsConfirmation,
  isValidEmailAddress,
  normalizeEmail,
  parseAndValidateEmailList,
} from '@/lib/emailUtils';
import { isPdfAttachment } from '@/lib/imageCompression';
import { dataUrlToBlob } from '@/services/clickupSubmitService';
import { generateClientReadyServiceReportPdf } from '@/services/pdfReportGenerator';
import type { ClientReadyReportData } from '@/services/reportFormatter';
import type { ServiceReport } from '@/types';

interface StoredEmailPresets {
  savedPresets: string[];
}

interface EmailReportPanelProps {
  report: ServiceReport;
  clientReport: ClientReadyReportData;
  defaultSenderEmail?: string;
  onEmailSent?: (summaryMessage: string) => void;
}

function readStoredPresets(): string[] {
  if (typeof window === 'undefined') return [DEFAULT_ADMIN_EMAIL];
  try {
    const raw = window.localStorage.getItem(EMAIL_RECIPIENTS_STORAGE_KEY);
    if (!raw) return [DEFAULT_ADMIN_EMAIL];
    const parsed = JSON.parse(raw) as Partial<StoredEmailPresets> | string[];
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.savedPresets)
        ? parsed.savedPresets
        : [];
    const { valid } = parseAndValidateEmailList([DEFAULT_ADMIN_EMAIL, ...list]);
    return valid.length > 0 ? valid : [DEFAULT_ADMIN_EMAIL];
  } catch {
    return [DEFAULT_ADMIN_EMAIL];
  }
}

function writeStoredPresets(presets: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredEmailPresets = { savedPresets: presets };
    window.localStorage.setItem(
      EMAIL_RECIPIENTS_STORAGE_KEY,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore localStorage quota errors
  }
}

function buildDefaultSubject(clientReport: ClientReadyReportData): string {
  const projectPart =
    clientReport.clientProject && clientReport.clientProject !== 'N/A'
      ? clientReport.clientProject
      : 'Field Visit';
  const datePart =
    clientReport.date && clientReport.date !== 'N/A'
      ? ` (${clientReport.date})`
      : '';
  return `Service Report - ${projectPart}${datePart}`;
}

export function EmailReportPanel({
  report,
  clientReport,
  defaultSenderEmail,
  onEmailSent,
}: EmailReportPanelProps) {
  const initialFrom =
    defaultSenderEmail && isValidEmailAddress(defaultSenderEmail)
      ? normalizeEmail(defaultSenderEmail)
      : DEFAULT_SENDER_EMAIL;

  const [fromEmail, setFromEmail] = useState<string>(initialFrom);
  const [toRecipients, setToRecipients] = useState<string[]>([
    DEFAULT_ADMIN_EMAIL,
  ]);
  const [ccRecipients, setCcRecipients] = useState<string[]>([]);
  const [savedPresets, setSavedPresets] = useState<string[]>([
    DEFAULT_ADMIN_EMAIL,
  ]);

  const [newToInput, setNewToInput] = useState('');
  const [newCcInput, setNewCcInput] = useState('');
  const [subject, setSubject] = useState(() =>
    buildDefaultSubject(clientReport)
  );

  const [editingChip, setEditingChip] = useState<{
    list: 'to' | 'cc';
    index: number;
    draft: string;
  } | null>(null);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendingPhase, setSendingPhase] = useState('');
  const [sentSummary, setSentSummary] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverUnconfigured, setServerUnconfigured] = useState(false);

  // Hydrate saved recipient presets from localStorage on mount
  useEffect(() => {
    setSavedPresets(readStoredPresets());
  }, []);

  // Sync sender email if active user profile changes
  useEffect(() => {
    const nextFrom =
      defaultSenderEmail && isValidEmailAddress(defaultSenderEmail)
        ? normalizeEmail(defaultSenderEmail)
        : DEFAULT_SENDER_EMAIL;
    setFromEmail(nextFrom);
  }, [defaultSenderEmail]);

  // Keep default subject synced when switching reports
  useEffect(() => {
    setSubject(buildDefaultSubject(clientReport));
  }, [report.id, clientReport]);

  const persistPresets = (emailsToRemember: string[]) => {
    const { valid } = parseAndValidateEmailList([
      DEFAULT_ADMIN_EMAIL,
      ...savedPresets,
      ...emailsToRemember,
    ]);
    setSavedPresets(valid);
    writeStoredPresets(valid);
  };

  const handleRemovePreset = (email: string) => {
    if (email === DEFAULT_ADMIN_EMAIL) return;
    const next = savedPresets.filter((item) => item !== email);
    setSavedPresets(next);
    writeStoredPresets(next);
  };

  const addEmailsToList = (target: 'to' | 'cc', rawValue: string): boolean => {
    const trimmed = rawValue.trim();
    if (!trimmed) return false;

    const { valid, invalid } = parseAndValidateEmailList(trimmed);
    if (invalid.length > 0) {
      setValidationError(
        `Invalid ${target === 'to' ? 'To' : 'CC'} email address: ${invalid.join(', ')}`
      );
      return false;
    }
    if (valid.length === 0) return false;

    setValidationError(null);
    setServerError(null);

    if (target === 'to') {
      const mergedTo = Array.from(new Set([...toRecipients, ...valid]));
      setToRecipients(mergedTo);
      // Remove any added To addresses from CC so nobody gets duplicated
      const toSet = new Set(mergedTo);
      setCcRecipients((prev) => prev.filter((addr) => !toSet.has(addr)));
      setNewToInput('');
    } else {
      const toSet = new Set(toRecipients);
      const filteredForCc = valid.filter((addr) => !toSet.has(addr));
      if (filteredForCc.length === 0) {
        setValidationError('That email address is already in the To list.');
        return false;
      }
      setCcRecipients((prev) =>
        Array.from(new Set([...prev, ...filteredForCc]))
      );
      setNewCcInput('');
    }

    persistPresets(valid);
    return true;
  };

  const handleRemoveRecipient = (target: 'to' | 'cc', index: number) => {
    setValidationError(null);
    if (target === 'to') {
      if (toRecipients.length <= 1) {
        setValidationError(
          'At least one valid To recipient must remain. Edit it inline or add another recipient first.'
        );
        return;
      }
      setToRecipients((prev) => prev.filter((_, idx) => idx !== index));
    } else {
      setCcRecipients((prev) => prev.filter((_, idx) => idx !== index));
    }
    if (editingChip?.list === target && editingChip.index === index) {
      setEditingChip(null);
    }
  };

  const handleCommitInlineEdit = () => {
    if (!editingChip) return;
    const normalized = normalizeEmail(editingChip.draft);
    if (!isValidEmailAddress(normalized)) {
      setValidationError(
        `Invalid email address: ${editingChip.draft.trim() || '(empty)'}`
      );
      return;
    }

    setValidationError(null);
    setServerError(null);

    if (editingChip.list === 'to') {
      const nextTo = toRecipients.map((addr, idx) =>
        idx === editingChip.index ? normalized : addr
      );
      const dedupedTo = Array.from(new Set(nextTo));
      setToRecipients(dedupedTo);
      const toSet = new Set(dedupedTo);
      setCcRecipients((prev) => prev.filter((addr) => !toSet.has(addr)));
    } else {
      if (toRecipients.includes(normalized)) {
        setValidationError('That email address is already in the To list.');
        return;
      }
      const nextCc = ccRecipients.map((addr, idx) =>
        idx === editingChip.index ? normalized : addr
      );
      setCcRecipients(Array.from(new Set(nextCc)));
    }

    persistPresets([normalized]);
    setEditingChip(null);
  };

  const quickAddPresets = useMemo(() => {
    const activeSet = new Set([...toRecipients, ...ccRecipients]);
    return savedPresets.filter((email) => !activeSet.has(email));
  }, [savedPresets, toRecipients, ccRecipients]);

  const mailtoUrl = useMemo(() => {
    return buildMailtoFallbackUrl({
      to: toRecipients.length > 0 ? toRecipients : [DEFAULT_ADMIN_EMAIL],
      cc: ccRecipients,
      subject: subject.trim() || buildDefaultSubject(clientReport),
      body: clientReport.plainText,
    });
  }, [toRecipients, ccRecipients, subject, clientReport]);

  const handleSendEmail = async () => {
    if (sending) return;

    setValidationError(null);
    setServerError(null);
    setSentSummary(null);

    // Commit any active inline edit first
    if (editingChip) {
      const normalizedEdit = normalizeEmail(editingChip.draft);
      if (!isValidEmailAddress(normalizedEdit)) {
        setValidationError(
          `Please finish or fix the edited email address: ${editingChip.draft.trim() || '(empty)'}`
        );
        return;
      }
    }

    // Validate From address
    const normalizedFrom = normalizeEmail(fromEmail);
    if (!isValidEmailAddress(normalizedFrom)) {
      setValidationError(
        'Please enter a valid From email address (e.g., jacky@intersystemcontrols.com).'
      );
      return;
    }

    // Include any uncommitted valid emails still typed in the To / CC inputs
    const pendingTo = parseAndValidateEmailList(newToInput);
    if (pendingTo.invalid.length > 0) {
      setValidationError(
        `Invalid To email address: ${pendingTo.invalid.join(', ')}`
      );
      return;
    }
    const pendingCc = parseAndValidateEmailList(newCcInput);
    if (pendingCc.invalid.length > 0) {
      setValidationError(
        `Invalid CC email address: ${pendingCc.invalid.join(', ')}`
      );
      return;
    }

    const effectiveTo = Array.from(
      new Set([...toRecipients, ...pendingTo.valid])
    );
    const toCheck = parseAndValidateEmailList(effectiveTo);
    if (toCheck.invalid.length > 0 || toCheck.valid.length === 0) {
      setValidationError(
        'At least one valid To recipient email address is required.'
      );
      return;
    }

    const toSet = new Set(toCheck.valid);
    const effectiveCc = Array.from(
      new Set([...ccRecipients, ...pendingCc.valid])
    ).filter((addr) => !toSet.has(addr));
    const ccCheck = parseAndValidateEmailList(effectiveCc);
    if (ccCheck.invalid.length > 0) {
      setValidationError(
        `Invalid CC email address: ${ccCheck.invalid.join(', ')}`
      );
      return;
    }

    // Sync any newly committed addresses into state & presets
    if (pendingTo.valid.length > 0) {
      setToRecipients(toCheck.valid);
      setNewToInput('');
    }
    if (pendingCc.valid.length > 0) {
      setCcRecipients(ccCheck.valid);
      setNewCcInput('');
    }
    persistPresets([...toCheck.valid, ...ccCheck.valid]);

    setSending(true);
    setSendingPhase('Generating branded PDF...');

    try {
      const { blob, filename } =
        await generateClientReadyServiceReportPdf(report);

      setSendingPhase('Sending email...');
      const formData = new FormData();
      formData.append('to', JSON.stringify(toCheck.valid));
      if (ccCheck.valid.length > 0) {
        formData.append('cc', JSON.stringify(ccCheck.valid));
      }
      formData.append('from', normalizedFrom);
      formData.append('replyTo', normalizedFrom);
      formData.append(
        'subject',
        subject.trim() || buildDefaultSubject(clientReport)
      );

      // Attach PDF floor plans/schematics alongside the report PDF if total payload fits under Vercel's ~4.5 MB limit
      const pdfDiagrams = report.photos.filter((p) => isPdfAttachment(p));
      const MAX_COMBINED_EMAIL_BYTES = 3_800_000;
      let runningBytes = blob.size;
      const skippedPdfRefs: string[] = [];

      for (const pdfAtt of pdfDiagrams) {
        try {
          const pdfBlob = dataUrlToBlob(pdfAtt.dataUrl);
          if (runningBytes + pdfBlob.size <= MAX_COMBINED_EMAIL_BYTES) {
            formData.append('extraPdfFiles', pdfBlob, pdfAtt.fileName);
            runningBytes += pdfBlob.size;
          } else {
            skippedPdfRefs.push(
              `${pdfAtt.label || pdfAtt.fileName} (${pdfAtt.fileName})`
            );
          }
        } catch {
          skippedPdfRefs.push(
            `${pdfAtt.label || pdfAtt.fileName} (${pdfAtt.fileName})`
          );
        }
      }

      const emailBody =
        skippedPdfRefs.length > 0
          ? `${clientReport.plainText}\n\nADDITIONAL PDF REFERENCE FILES (UPLOADED TO CLICKUP):\n${skippedPdfRefs.map((ref) => `- ${ref}`).join('\n')}`
          : clientReport.plainText;

      formData.append('body', emailBody);
      formData.append('filename', filename);
      formData.append('pdfFile', blob, filename);

      const response = await fetch('/api/email/send-report', {
        method: 'POST',
        body: formData,
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        code?: string;
        messageId?: string;
        recipients?: { to: string[]; cc: string[] };
        error?: string;
      };

      if (!response.ok || !data.success) {
        if (data.code === 'EMAIL_NOT_CONFIGURED' || response.status === 503) {
          setServerUnconfigured(true);
        }
        throw new Error(
          data.error || `Email delivery failed (HTTP ${response.status}).`
        );
      }

      setServerUnconfigured(false);
      const sentTo = data.recipients?.to ?? toCheck.valid;
      const sentCc = data.recipients?.cc ?? ccCheck.valid;
      const summary = `Report emailed to ${formatRecipientsConfirmation(sentTo, sentCc)}`;
      setSentSummary(summary);
      onEmailSent?.(summary);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Failed to send report email.'
      );
    } finally {
      setSending(false);
      setSendingPhase('');
    }
  };

  const attachedPdfDiagramCount = report.photos.filter((p) =>
    isPdfAttachment(p)
  ).length;

  return (
    <div
      id="panel-email-to-admin"
      className="rounded-xl border border-blue-200 bg-white p-3.5 shadow-xs space-y-3"
    >
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
            <Mail className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900">
              Email Report to Admin
            </p>
            <p className="text-[11px] text-slate-500">
              Sends plain-text summary + Intersystem Controls PDF attachment
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
          <Paperclip className="h-3 w-3 text-blue-700" />
          {attachedPdfDiagramCount > 0
            ? `Report PDF + ${attachedPdfDiagramCount} Diagram PDF${attachedPdfDiagramCount > 1 ? 's' : ''}`
            : 'PDF Auto-Attached'}
        </span>
      </div>

      {/* Confirmation Banner */}
      {sentSummary && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{sentSummary}</span>
        </div>
      )}

      {/* Validation Error */}
      {validationError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{validationError}</span>
        </div>
      )}

      {/* Server Error + mailto fallback hint */}
      {serverError && (
        <div
          role="alert"
          className={cn(
            'rounded-xl border px-3 py-2.5 text-xs space-y-2',
            serverUnconfigured
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-red-200 bg-red-50 text-red-800'
          )}
        >
          <div className="flex items-start gap-2 font-medium">
            <AlertCircle
              className={cn(
                'mt-0.5 h-4 w-4 shrink-0',
                serverUnconfigured ? 'text-amber-600' : 'text-red-600'
              )}
            />
            <span>{serverError}</span>
          </div>
          {serverUnconfigured && (
            <div className="pl-6">
              <a
                href={mailtoUrl}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open in Email App ({toRecipients.length} To{ccRecipients.length > 0 ? `, ${ccRecipients.length} CC` : ''})</span>
              </a>
            </div>
          )}
        </div>
      )}

      {/* From Field */}
      <div>
        <label
          htmlFor="input-email-from"
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
        >
          From
        </label>
        <input
          id="input-email-from"
          type="email"
          value={fromEmail}
          onChange={(e) => {
            setFromEmail(e.target.value);
            if (validationError) setValidationError(null);
          }}
          placeholder={DEFAULT_SENDER_EMAIL}
          className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      {/* To Recipients Editor */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="input-email-add-to"
            className="text-[11px] font-semibold uppercase tracking-wide text-slate-500"
          >
            To Recipients ({toRecipients.length})
          </label>
          <span className="text-[10px] text-slate-400">
            Tap pencil to edit inline
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {toRecipients.map((email, idx) => {
            const isEditing =
              editingChip?.list === 'to' && editingChip.index === idx;
            return isEditing ? (
              <div
                key={`to-edit-${idx}`}
                className="flex w-full items-center gap-1 rounded-xl border border-blue-400 bg-blue-50/60 p-1 sm:w-auto"
              >
                <input
                  type="email"
                  autoFocus
                  value={editingChip.draft}
                  onChange={(e) =>
                    setEditingChip({ ...editingChip, draft: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCommitInlineEdit();
                    } else if (e.key === 'Escape') {
                      setEditingChip(null);
                      setValidationError(null);
                    }
                  }}
                  aria-label="Edit To recipient email"
                  className="min-h-[34px] flex-1 rounded-lg border border-blue-200 bg-white px-2.5 text-xs text-slate-900 focus:outline-none sm:w-60"
                />
                <button
                  type="button"
                  onClick={handleCommitInlineEdit}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                  aria-label="Save edited email"
                  title="Save"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingChip(null);
                    setValidationError(null);
                  }}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200"
                  aria-label="Cancel edit"
                  title="Cancel"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <span
                key={`to-${email}`}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-blue-200 bg-blue-50 py-1 pl-2.5 pr-1 text-xs font-semibold text-blue-950"
              >
                <span className="truncate">{email}</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingChip({ list: 'to', index: idx, draft: email })
                  }
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-blue-600 transition hover:bg-blue-100 hover:text-blue-900"
                  aria-label={`Edit ${email}`}
                  title="Edit recipient"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveRecipient('to', idx)}
                  disabled={toRecipients.length <= 1}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-blue-600 transition hover:bg-blue-100 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label={`Remove ${email}`}
                  title={
                    toRecipients.length <= 1
                      ? 'At least one To recipient is required'
                      : 'Remove recipient'
                  }
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>

        <div className="flex gap-1.5">
          <input
            id="input-email-add-to"
            type="email"
            value={newToInput}
            onChange={(e) => {
              setNewToInput(e.target.value);
              if (validationError) setValidationError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addEmailsToList('to', newToInput);
              }
            }}
            placeholder="Add To recipient email..."
            className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          <button
            id="btn-add-to-recipient"
            type="button"
            onClick={() => addEmailsToList('to', newToInput)}
            disabled={!newToInput.trim()}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Recipient</span>
          </button>
        </div>
      </div>

      {/* CC Recipients Editor (Optional) */}
      <div className="space-y-1.5">
        <label
          htmlFor="input-email-add-cc"
          className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
        >
          CC Recipients (Optional{ccRecipients.length > 0 ? ` · ${ccRecipients.length}` : ''})
        </label>

        {ccRecipients.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {ccRecipients.map((email, idx) => {
              const isEditing =
                editingChip?.list === 'cc' && editingChip.index === idx;
              return isEditing ? (
                <div
                  key={`cc-edit-${idx}`}
                  className="flex w-full items-center gap-1 rounded-xl border border-slate-400 bg-slate-50 p-1 sm:w-auto"
                >
                  <input
                    type="email"
                    autoFocus
                    value={editingChip.draft}
                    onChange={(e) =>
                      setEditingChip({ ...editingChip, draft: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCommitInlineEdit();
                      } else if (e.key === 'Escape') {
                        setEditingChip(null);
                        setValidationError(null);
                      }
                    }}
                    aria-label="Edit CC recipient email"
                    className="min-h-[34px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:outline-none sm:w-60"
                  />
                  <button
                    type="button"
                    onClick={handleCommitInlineEdit}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                    aria-label="Save edited CC email"
                    title="Save"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChip(null);
                      setValidationError(null);
                    }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200"
                    aria-label="Cancel edit"
                    title="Cancel"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <span
                  key={`cc-${email}`}
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-100 py-1 pl-2.5 pr-1 text-xs font-medium text-slate-800"
                >
                  <span className="truncate">{email}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingChip({ list: 'cc', index: idx, draft: email })
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-200 hover:text-slate-900"
                    aria-label={`Edit CC ${email}`}
                    title="Edit CC"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveRecipient('cc', idx)}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-200 hover:text-red-700"
                    aria-label={`Remove CC ${email}`}
                    title="Remove CC"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <div className="flex gap-1.5">
          <input
            id="input-email-add-cc"
            type="email"
            value={newCcInput}
            onChange={(e) => {
              setNewCcInput(e.target.value);
              if (validationError) setValidationError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addEmailsToList('cc', newCcInput);
              }
            }}
            placeholder="Add optional CC (e.g., team lead or PM)..."
            className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          <button
            id="btn-add-cc-recipient"
            type="button"
            onClick={() => addEmailsToList('cc', newCcInput)}
            disabled={!newCcInput.trim()}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add CC</span>
          </button>
        </div>
      </div>

      {/* Saved Recipients Quick-Add Presets */}
      {quickAddPresets.length > 0 && (
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 space-y-1.5">
          <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
            <Bookmark className="h-3 w-3 text-blue-600" />
            <span>Quick-Add Saved Recipients</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {quickAddPresets.map((preset) => (
              <div
                key={`preset-${preset}`}
                className="inline-flex max-w-full items-center overflow-hidden rounded-full border border-slate-200 bg-white text-[11px] font-medium text-slate-700 shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => addEmailsToList('to', preset)}
                  className="inline-flex min-h-[28px] max-w-[200px] items-center gap-1 px-2.5 text-left transition hover:bg-blue-50 hover:text-blue-800"
                  title={`Add ${preset} to To`}
                >
                  <Plus className="h-3 w-3 shrink-0 text-blue-600" />
                  <span className="truncate">{preset}</span>
                </button>
                <button
                  type="button"
                  onClick={() => addEmailsToList('cc', preset)}
                  className="inline-flex min-h-[28px] items-center border-l border-slate-200 px-2 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  title={`Add ${preset} to CC`}
                >
                  CC
                </button>
                {preset !== DEFAULT_ADMIN_EMAIL && (
                  <button
                    type="button"
                    onClick={() => handleRemovePreset(preset)}
                    className="inline-flex min-h-[28px] items-center border-l border-slate-200 px-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                    aria-label={`Forget saved recipient ${preset}`}
                    title="Remove saved preset"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subject */}
      <div>
        <label
          htmlFor="input-email-subject"
          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
        >
          Subject
        </label>
        <input
          id="input-email-subject"
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      {/* Send & mailto Fallback Actions */}
      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <button
          id="btn-send-email-report"
          type="button"
          onClick={() => void handleSendEmail()}
          disabled={sending}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {sending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{sendingPhase || 'Sending email...'}</span>
            </>
          ) : (
            <>
              <Send className="h-4 w-4" />
              <span>
                Send Email with PDF ({toRecipients.length} To
                {ccRecipients.length > 0 ? `, ${ccRecipients.length} CC` : ''})
              </span>
            </>
          )}
        </button>

        <a
          id="link-email-mailto-fallback"
          href={mailtoUrl}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          title="Open pre-filled email in your device mail app"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Open in Mail App</span>
        </a>
      </div>
    </div>
  );
}
