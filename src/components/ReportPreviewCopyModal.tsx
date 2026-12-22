'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileDown,
  FileText,
  Loader2,
  Mail,
  Paperclip,
  RefreshCw,
  Save,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { EmailReportPanel } from '@/components/EmailReportPanel';
import { cn } from '@/lib/cn';
import { exportClientReadyServiceReportPdf } from '@/services/pdfReportGenerator';
import { extractClientReadyReportData } from '@/services/reportFormatter';
import type { PhotoAttachment, ServiceReport } from '@/types';

export interface PostToClickUpResultMeta {
  hasAttachmentFailures: boolean;
}

interface ReportPreviewCopyModalProps {
  open: boolean;
  report: ServiceReport | null;
  clickupApiToken?: string;
  senderEmail?: string;
  autoSaveOnCopy?: boolean;
  onClose: () => void;
  onSaveReport?: (report: ServiceReport) => Promise<void>;
  onEmailSent?: (summaryMessage: string) => void;
  onPostedToClickUp?: (
    updatedReport: ServiceReport,
    meta: PostToClickUpResultMeta
  ) => Promise<void> | void;
}

interface FailedAttachmentUpload {
  id: string;
  fileName: string;
  error: string;
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Attachment data is malformed.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;]+);base64/i.exec(header);
  const mimeType = mimeMatch?.[1] || fallbackMime || 'image/jpeg';

  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function inferExtension(photo: PhotoAttachment): string {
  const mime = (photo.mimeType || '').toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  if (mime === 'application/pdf') return 'pdf';

  const nameMatch = /\.([a-zA-Z0-9]{2,5})$/.exec(photo.fileName || '');
  return nameMatch?.[1]?.toLowerCase() || 'jpg';
}

function buildClickUpAttachmentFileName(
  photo: PhotoAttachment,
  indexInCategory: number
): string {
  const prefix =
    photo.category === 'floor_plan'
      ? 'floor-plan'
      : photo.category === 'system_schematic'
        ? 'system-schematic'
        : 'onsite-photo';

  const rawDetail = (photo.caption || photo.label || '').trim();
  const slug = rawDetail
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);

  const ext = inferExtension(photo);
  return slug
    ? `${prefix}-${indexInCategory + 1}-${slug}.${ext}`
    : `${prefix}-${indexInCategory + 1}.${ext}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ReportPreviewCopyModal({
  open,
  report,
  clickupApiToken,
  senderEmail,
  autoSaveOnCopy = true,
  onClose,
  onSaveReport,
  onEmailSent,
  onPostedToClickUp,
}: ReportPreviewCopyModalProps) {
  const [includeAttachmentsIndex, setIncludeAttachmentsIndex] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);

  const [showEmailPanel, setShowEmailPanel] = useState(false);
  const [emailSentBadge, setEmailSentBadge] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportedPdfName, setExportedPdfName] = useState<string | null>(null);
  const [pdfExportError, setPdfExportError] = useState<string | null>(null);

  const [postingToClickUp, setPostingToClickUp] = useState(false);
  const [postingPhaseLabel, setPostingPhaseLabel] = useState<string>('');
  const [localPostedAt, setLocalPostedAt] = useState<string | null>(null);
  const [localUploadedIds, setLocalUploadedIds] = useState<string[]>([]);
  const [lastUploadedCount, setLastUploadedCount] = useState<number>(0);
  const [localUpdatedStatus, setLocalUpdatedStatus] = useState<string | null>(
    null
  );
  const [statusUpdateError, setStatusUpdateError] = useState<string | null>(
    null
  );
  const [justPostedBanner, setJustPostedBanner] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [failedAttachments, setFailedAttachments] = useState<
    FailedAttachmentUpload[]
  >([]);

  const clientReport = useMemo(() => {
    if (!report) return null;
    return extractClientReadyReportData(report, { includeAttachmentsIndex });
  }, [report, includeAttachmentsIndex]);

  useEffect(() => {
    if (!open) {
      setCopiedReport(false);
      setSavedConfirmed(false);
      setShowEmailPanel(false);
      setEmailSentBadge(null);
      setExportingPdf(false);
      setExportedPdfName(null);
      setPdfExportError(null);
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
      setLocalPostedAt(null);
      setLocalUploadedIds([]);
      setLastUploadedCount(0);
      setLocalUpdatedStatus(null);
      setStatusUpdateError(null);
      setJustPostedBanner(false);
      setPostError(null);
      setFailedAttachments([]);
    }
  }, [open]);

  if (!open || !report || !clientReport) return null;

  const hasAttachments = report.photos.length > 0;
  const hasRealClickUpTask = Boolean(
    report.taskId && !report.taskId.startsWith('mock-')
  );
  const hasFollowUpItems = report.followUps.some(
    (item) => item.title.trim().length > 0
  );
  const targetClickUpStatus: 'TO BILL' | 'FOLLOW UP REQUIRED' =
    hasFollowUpItems ? 'FOLLOW UP REQUIRED' : 'TO BILL';

  const effectivePostedAt = localPostedAt ?? report.postedToClickUpAt ?? null;
  const effectiveUpdatedStatus =
    localUpdatedStatus ?? report.clickUpStatusUpdatedTo ?? null;
  const isPosted = Boolean(effectivePostedAt);
  const editedSinceLastPost = Boolean(
    effectivePostedAt &&
      !localPostedAt &&
      report.updatedAt &&
      new Date(report.updatedAt).getTime() >
        new Date(effectivePostedAt).getTime() + 1000
  );

  const uploadedIdSet = new Set<string>([
    ...(report.uploadedClickUpAttachmentIds ?? []),
    ...localUploadedIds,
  ]);
  const pendingAttachments = report.photos.filter(
    (photo) => !uploadedIdSet.has(photo.id)
  );

  const triggerSave = async (targetReport: ServiceReport = report) => {
    if (!onSaveReport) return;
    setSaving(true);
    try {
      await onSaveReport(targetReport);
      setSavedConfirmed(true);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyReport = async () => {
    const copied = await copyTextToClipboard(clientReport.plainText);
    if (copied) {
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2600);
    }
    if (autoSaveOnCopy && onSaveReport) {
      await triggerSave();
    }
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPdfExportError(null);
    setExportedPdfName(null);
    try {
      const filename = await exportClientReadyServiceReportPdf(report);
      setExportedPdfName(filename);
      window.setTimeout(() => setExportedPdfName(null), 4000);
    } catch (err) {
      setPdfExportError(
        err instanceof Error
          ? err.message
          : 'Failed to generate client-ready PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const buildClickUpHeaders = (
    extra?: Record<string, string>
  ): Record<string, string> => {
    const headers: Record<string, string> = { ...(extra ?? {}) };
    const trimmedToken = clickupApiToken?.trim();
    if (trimmedToken) {
      headers['X-ClickUp-Token'] = trimmedToken;
    }
    return headers;
  };

  const uploadAttachmentsToClickUp = async (
    taskId: string,
    targets: PhotoAttachment[]
  ): Promise<{
    succeededIds: string[];
    failures: FailedAttachmentUpload[];
  }> => {
    const succeededIds: string[] = [];
    const failures: FailedAttachmentUpload[] = [];

    // Compute per-category 0-based index across the full report.photos list
    const categoryIndexes = new Map<string, number>();
    const categoryCounts: Record<string, number> = {};
    for (const p of report.photos) {
      const idx = categoryCounts[p.category] ?? 0;
      categoryIndexes.set(p.id, idx);
      categoryCounts[p.category] = idx + 1;
    }

    for (let i = 0; i < targets.length; i += 1) {
      const photo = targets[i];
      if (!photo) continue;
      const uploadName = buildClickUpAttachmentFileName(
        photo,
        categoryIndexes.get(photo.id) ?? i
      );
      setPostingPhaseLabel(
        `Uploading photo ${i + 1} of ${targets.length}...`
      );

      try {
        const blob = dataUrlToBlob(photo.dataUrl, photo.mimeType);
        const formData = new FormData();
        formData.append('taskId', taskId);
        formData.append('filename', uploadName);
        if (photo.caption?.trim() || photo.label?.trim()) {
          formData.append(
            'caption',
            (photo.caption || photo.label || '').trim()
          );
        }
        formData.append('file', blob, uploadName);

        const response = await fetch('/api/clickup/upload-attachment', {
          method: 'POST',
          headers: buildClickUpHeaders(),
          body: formData,
        });

        const data = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          error?: string;
        };

        if (!response.ok || !data.success) {
          throw new Error(
            data.error || `Upload failed (HTTP ${response.status}).`
          );
        }

        succeededIds.push(photo.id);
      } catch (err) {
        failures.push({
          id: photo.id,
          fileName: uploadName,
          error:
            err instanceof Error
              ? err.message
              : 'Attachment upload failed.',
        });
      }
    }

    return { succeededIds, failures };
  };

  const updateClickUpTaskStatus = async (
    taskId: string,
    status: 'TO BILL' | 'FOLLOW UP REQUIRED'
  ): Promise<{ ok: boolean; appliedStatus?: string; error?: string }> => {
    setPostingPhaseLabel(`Updating status to ${status}...`);
    try {
      const response = await fetch('/api/clickup/update-status', {
        method: 'POST',
        headers: buildClickUpHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ taskId, status }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        status?: string;
        error?: string;
      };

      if (!response.ok || !data.success) {
        return {
          ok: false,
          error:
            data.error ||
            `Failed to update ClickUp task status (HTTP ${response.status}).`,
        };
      }

      return {
        ok: true,
        appliedStatus: data.status || status,
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to update ClickUp task status.',
      };
    }
  };

  const handlePostToClickUp = async (allowRepost = false) => {
    if (!hasRealClickUpTask || !report.taskId || postingToClickUp) {
      return;
    }
    if (isPosted && !allowRepost) {
      return;
    }

    setPostingToClickUp(true);
    setPostingPhaseLabel('Posting report...');
    setPostError(null);
    setStatusUpdateError(null);
    setFailedAttachments([]);

    try {
      // 1. Always send clean plain text with zero raw Markdown syntax to ClickUp
      const response = await fetch('/api/clickup/post-comment', {
        method: 'POST',
        headers: buildClickUpHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          taskId: report.taskId,
          commentText: clientReport.plainText,
          notifyAll: false,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        commentId?: string;
        date?: number | string;
        error?: string;
      };

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || `Failed to post comment (HTTP ${response.status}).`
        );
      }

      const postedIso = new Date().toISOString();
      const existingUploaded = Array.from(uploadedIdSet);
      const attachmentsToUpload = report.photos.filter(
        (photo) => !uploadedIdSet.has(photo.id)
      );

      let newlyUploadedIds: string[] = [];
      let uploadFailures: FailedAttachmentUpload[] = [];

      // 2. Upload any attached photos/diagrams sequentially
      if (attachmentsToUpload.length > 0) {
        const uploadResult = await uploadAttachmentsToClickUp(
          report.taskId,
          attachmentsToUpload
        );
        newlyUploadedIds = uploadResult.succeededIds;
        uploadFailures = uploadResult.failures;
      }

      // 3. Automatically update ClickUp task status (TO BILL vs FOLLOW UP REQUIRED)
      const statusResult = await updateClickUpTaskStatus(
        report.taskId,
        targetClickUpStatus
      );

      const mergedUploadedIds = Array.from(
        new Set([...existingUploaded, ...newlyUploadedIds])
      );

      const updatedReport: ServiceReport = {
        ...report,
        postedToClickUpAt: postedIso,
        uploadedClickUpAttachmentIds: mergedUploadedIds,
        ...(statusResult.ok && statusResult.appliedStatus
          ? { clickUpStatusUpdatedTo: statusResult.appliedStatus }
          : {}),
        updatedAt: postedIso,
      };

      setLocalPostedAt(postedIso);
      setLocalUploadedIds(mergedUploadedIds);
      setLastUploadedCount(newlyUploadedIds.length);
      setFailedAttachments(uploadFailures);
      if (statusResult.ok && statusResult.appliedStatus) {
        setLocalUpdatedStatus(statusResult.appliedStatus);
      } else if (statusResult.error) {
        setStatusUpdateError(statusResult.error);
      }
      setJustPostedBanner(true);
      setSavedConfirmed(true);

      if (onPostedToClickUp) {
        await onPostedToClickUp(updatedReport, {
          hasAttachmentFailures: uploadFailures.length > 0,
        });
      } else if (onSaveReport) {
        await triggerSave(updatedReport);
      }
    } catch (err) {
      setPostError(
        err instanceof Error
          ? err.message
          : 'Failed to post report to ClickUp Task Activity.'
      );
    } finally {
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
    }
  };

  const handleRetryStatusUpdateOnly = async () => {
    if (!hasRealClickUpTask || !report.taskId || postingToClickUp) return;

    setPostingToClickUp(true);
    setStatusUpdateError(null);
    try {
      const statusResult = await updateClickUpTaskStatus(
        report.taskId,
        targetClickUpStatus
      );

      if (statusResult.ok && statusResult.appliedStatus) {
        setLocalUpdatedStatus(statusResult.appliedStatus);
        setJustPostedBanner(true);
        const updatedReport: ServiceReport = {
          ...report,
          postedToClickUpAt: effectivePostedAt ?? new Date().toISOString(),
          uploadedClickUpAttachmentIds: Array.from(uploadedIdSet),
          clickUpStatusUpdatedTo: statusResult.appliedStatus,
          updatedAt: report.updatedAt,
        };
        if (onPostedToClickUp) {
          await onPostedToClickUp(updatedReport, {
            hasAttachmentFailures:
              failedAttachments.length > 0 || pendingAttachments.length > 0,
          });
        } else if (onSaveReport) {
          await triggerSave(updatedReport);
        }
      } else if (statusResult.error) {
        setStatusUpdateError(statusResult.error);
      }
    } finally {
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
    }
  };

  const handleUploadPendingAttachmentsOnly = async () => {
    if (
      !hasRealClickUpTask ||
      !report.taskId ||
      postingToClickUp ||
      pendingAttachments.length === 0
    ) {
      return;
    }

    setPostingToClickUp(true);
    setPostError(null);
    setFailedAttachments([]);

    try {
      const { succeededIds, failures } = await uploadAttachmentsToClickUp(
        report.taskId,
        pendingAttachments
      );

      const mergedUploadedIds = Array.from(
        new Set([...Array.from(uploadedIdSet), ...succeededIds])
      );

      setLocalUploadedIds(mergedUploadedIds);
      setLastUploadedCount(succeededIds.length);
      setFailedAttachments(failures);

      if (succeededIds.length > 0) {
        setJustPostedBanner(true);
        const updatedReport: ServiceReport = {
          ...report,
          postedToClickUpAt: effectivePostedAt ?? new Date().toISOString(),
          uploadedClickUpAttachmentIds: mergedUploadedIds,
          updatedAt: report.updatedAt,
        };
        if (onPostedToClickUp) {
          await onPostedToClickUp(updatedReport, {
            hasAttachmentFailures: failures.length > 0,
          });
        } else if (onSaveReport) {
          await triggerSave(updatedReport);
        }
      }
    } finally {
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-report-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2
              id="modal-report-title"
              className="truncate text-base font-bold text-slate-900"
            >
              Report Preview, Copy &amp; Export
            </h2>
            <p className="text-xs text-slate-500">
              Post clean text + attachments to ClickUp, copy the report, or export a client-ready PDF.
            </p>
          </div>

          <button
            id="btn-close-preview-modal"
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Status & Options Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 sm:px-5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <FileText className="h-3.5 w-3.5 text-blue-700" />
            <span>Client-Ready Service Report</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasAttachments && (
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeAttachmentsIndex}
                  onChange={(e) =>
                    setIncludeAttachmentsIndex(e.target.checked)
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Append Attachments List</span>
              </label>
            )}
            {isPosted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                Posted to ClickUp Task Activity
              </span>
            )}
            {emailSentBadge && (
              <span className="inline-flex max-w-[260px] items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{emailSentBadge}</span>
              </span>
            )}
            {savedConfirmed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                Saved to History
              </span>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-3"
        >
          {showEmailPanel && (
            <EmailReportPanel
              report={report}
              clientReport={clientReport}
              defaultSenderEmail={senderEmail}
              onEmailSent={(summary) => {
                setEmailSentBadge(summary);
                onEmailSent?.(summary);
              }}
            />
          )}

          {justPostedBanner && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800"
            >
              <Check className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                {lastUploadedCount > 0
                  ? `Posted report & ${lastUploadedCount} ${lastUploadedCount === 1 ? 'photo' : 'photos'} to ClickUp`
                  : 'Posted to ClickUp'}
                {effectiveUpdatedStatus
                  ? ` & status updated to ${effectiveUpdatedStatus.toUpperCase()}`
                  : ''}
              </span>
            </div>
          )}

          {exportedPdfName && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-semibold text-blue-900"
            >
              <Check className="h-4 w-4 shrink-0 text-blue-700" />
              <span className="truncate">Exported PDF: {exportedPdfName}</span>
            </div>
          )}

          {pdfExportError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{pdfExportError}</span>
            </div>
          )}

          {statusUpdateError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-1.5"
            >
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Report was posted, but ClickUp task status could not be updated to{' '}
                  <strong>{targetClickUpStatus}</strong>:
                </span>
              </div>
              <p className="pl-6 text-[11px] text-amber-900">
                {statusUpdateError}
              </p>
            </div>
          )}

          {failedAttachments.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-1.5"
            >
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Report comment was posted, but {failedAttachments.length}{' '}
                  {failedAttachments.length === 1
                    ? 'photo failed'
                    : 'photos failed'}{' '}
                  to upload:
                </span>
              </div>
              <ul className="list-disc pl-6 space-y-0.5 text-[11px] text-amber-900">
                {failedAttachments.map((f) => (
                  <li key={f.id}>
                    <strong>{f.fileName}:</strong> {f.error}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {postError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{postError}</span>
            </div>
          )}

          {/* Clean Client-Ready Plain-Text Report Preview (zero raw Markdown symbols) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                Intersystem Controls Inc.
              </p>
              <h3 className="text-base font-bold text-slate-900">
                Service Report
              </h3>
              <dl className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
                <div className="flex gap-1.5">
                  <dt className="font-semibold text-slate-500">Date:</dt>
                  <dd className="text-slate-900">{clientReport.date}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="font-semibold text-slate-500">Time:</dt>
                  <dd className="text-slate-900">{clientReport.time12Hour}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="font-semibold text-slate-500">Prepared By:</dt>
                  <dd className="text-slate-900">{clientReport.preparedBy}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="font-semibold text-slate-500">Status:</dt>
                  <dd className="text-slate-900">{clientReport.statusLabel}</dd>
                </div>
                <div className="flex gap-1.5 sm:col-span-2">
                  <dt className="shrink-0 font-semibold text-slate-500">
                    Client / Project:
                  </dt>
                  <dd className="text-slate-900">
                    {clientReport.clientProject}
                  </dd>
                </div>
                <div className="flex gap-1.5 sm:col-span-2">
                  <dt className="shrink-0 font-semibold text-slate-500">
                    Location:
                  </dt>
                  <dd className="text-slate-900">{clientReport.location}</dd>
                </div>
              </dl>
            </div>

            <div className="space-y-4">
              {clientReport.sections.map((section) => (
                <section key={section.title} className="space-y-1.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    {section.title}
                  </h4>
                  <ul className="space-y-1.5 pl-4 list-disc text-sm leading-relaxed text-slate-800">
                    {section.items.map((item, idx) => (
                      <li key={`${section.title}-${idx}`}>{item}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            {hasAttachments && (
              <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">
                  Attached Media ({report.photos.length}):
                </span>{' '}
                Included automatically when exporting PDF or posting to ClickUp Task Activity.
              </div>
            )}
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 pb-safe sm:px-5 space-y-2">
          {/* Primary Direct ClickUp Post Action */}
          <div className="space-y-1.5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                id="btn-post-to-clickup"
                type="button"
                onClick={() => void handlePostToClickUp(false)}
                disabled={!hasRealClickUpTask || postingToClickUp || isPosted}
                title={
                  hasRealClickUpTask
                    ? isPosted
                      ? 'Already posted to ClickUp Task Activity'
                      : `Post clean plain-text report, upload attachments, and update task status to ${targetClickUpStatus}`
                    : 'Link a ClickUp task to post directly.'
                }
                className={cn(
                  'inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-xs transition active:scale-[0.98] disabled:cursor-not-allowed',
                  isPosted
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                    : hasRealClickUpTask
                      ? 'bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-60'
                      : 'border border-slate-200 bg-slate-100 text-slate-400'
                )}
              >
                {postingToClickUp ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{postingPhaseLabel || 'Posting report...'}</span>
                  </>
                ) : isPosted ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span>
                      {uploadedIdSet.size > 0
                        ? `Posted report & ${uploadedIdSet.size} ${uploadedIdSet.size === 1 ? 'photo' : 'photos'} to ClickUp`
                        : 'Posted'}
                      {effectiveUpdatedStatus
                        ? ` (${effectiveUpdatedStatus.toUpperCase()})`
                        : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>
                      Post to Task Activity
                      {pendingAttachments.length > 0
                        ? ` (+${pendingAttachments.length} ${pendingAttachments.length === 1 ? 'Photo' : 'Photos'})`
                        : ''}
                    </span>
                  </>
                )}
              </button>

              {isPosted && statusUpdateError && hasRealClickUpTask && (
                <button
                  id="btn-retry-status-update"
                  type="button"
                  onClick={() => void handleRetryStatusUpdateOnly()}
                  disabled={postingToClickUp}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-amber-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {postingToClickUp ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{postingPhaseLabel || 'Updating status...'}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4" />
                      <span>Retry Status Update</span>
                    </>
                  )}
                </button>
              )}

              {isPosted &&
                pendingAttachments.length > 0 &&
                hasRealClickUpTask && (
                  <button
                    id="btn-upload-pending-attachments"
                    type="button"
                    onClick={() => void handleUploadPendingAttachmentsOnly()}
                    disabled={postingToClickUp}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-amber-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {postingToClickUp ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>{postingPhaseLabel || 'Uploading...'}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        <span>
                          {failedAttachments.length > 0
                            ? 'Retry Failed Photos'
                            : `Upload ${pendingAttachments.length} New ${pendingAttachments.length === 1 ? 'Photo' : 'Photos'}`}
                        </span>
                      </>
                    )}
                  </button>
                )}

              {isPosted && editedSinceLastPost && hasRealClickUpTask && (
                <button
                  id="btn-post-again-clickup"
                  type="button"
                  onClick={() => void handlePostToClickUp(true)}
                  disabled={postingToClickUp}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {postingToClickUp ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{postingPhaseLabel || 'Posting...'}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4" />
                      <span>Post Again</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {!hasRealClickUpTask ? (
              <p className="text-center text-xs text-slate-500">
                Link a ClickUp task to post directly.
              </p>
            ) : !isPosted ? (
              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500">
                {pendingAttachments.length > 0 ? (
                  <>
                    <Paperclip className="h-3 w-3 shrink-0 text-slate-400" />
                    <span>
                      Posts plain text, uploads {pendingAttachments.length}{' '}
                      {pendingAttachments.length === 1
                        ? 'photo/diagram'
                        : 'photos/diagrams'}
                      , and sets ClickUp status to{' '}
                      <strong>{targetClickUpStatus}</strong>.
                    </span>
                  </>
                ) : (
                  <span>
                    Posts clean plain text and sets ClickUp status to{' '}
                    <strong>{targetClickUpStatus}</strong>.
                  </span>
                )}
              </p>
            ) : null}
          </div>

          {/* Copy Report, Export PDF, Email to Admin & Save Row */}
          <div
            className={cn(
              'grid grid-cols-2 gap-2',
              onSaveReport ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
            )}
          >
            <button
              id="btn-copy-report"
              type="button"
              onClick={() => void handleCopyReport()}
              className={cn(
                'inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white shadow-xs transition active:scale-[0.98] sm:text-sm',
                copiedReport
                  ? 'bg-emerald-600'
                  : 'bg-blue-700 hover:bg-blue-800'
              )}
            >
              {copiedReport ? (
                <>
                  <Check className="h-4 w-4 shrink-0" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0" />
                  <span>Copy Report</span>
                </>
              )}
            </button>

            <button
              id="btn-export-pdf"
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exportingPdf}
              className={cn(
                'inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold shadow-xs transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm',
                exportedPdfName
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
              )}
            >
              {exportingPdf ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>PDF...</span>
                </>
              ) : exportedPdfName ? (
                <>
                  <Check className="h-4 w-4 shrink-0" />
                  <span>PDF Saved!</span>
                </>
              ) : (
                <>
                  <FileDown className="h-4 w-4 shrink-0" />
                  <span>Export PDF</span>
                </>
              )}
            </button>

            <button
              id="btn-email-to-admin"
              type="button"
              onClick={() => {
                setShowEmailPanel((prev) => {
                  const next = !prev;
                  if (next) {
                    requestAnimationFrame(() => {
                      scrollContainerRef.current?.scrollTo({
                        top: 0,
                        behavior: 'smooth',
                      });
                    });
                  }
                  return next;
                });
              }}
              aria-expanded={showEmailPanel}
              className={cn(
                'inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold shadow-xs transition active:scale-[0.98] sm:text-sm',
                showEmailPanel
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : emailSentBadge
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
              )}
            >
              <Mail className="h-4 w-4 shrink-0" />
              <span>{showEmailPanel ? 'Hide Email' : 'Email Admin'}</span>
            </button>

            {onSaveReport && (
              <button
                id="btn-save-history-modal"
                type="button"
                onClick={() => void triggerSave()}
                disabled={saving}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 active:scale-[0.98] disabled:opacity-60 sm:text-sm"
              >
                <Save className="h-4 w-4 shrink-0" />
                <span>{savedConfirmed ? 'Saved' : 'Save Only'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
