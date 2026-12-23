'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  FileDown,
  FileText,
  Loader2,
  Mail,
  Paperclip,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { EmailReportPanel } from '@/components/EmailReportPanel';
import { cn } from '@/lib/cn';
import { isPdfAttachment } from '@/lib/imageCompression';
import {
  createSalesV2TaskRequest,
  isLikelyNetworkError,
  postClickUpCommentRequest,
  updateClickUpStatusRequest,
  uploadClickUpAttachmentsSequentially,
  uploadClickUpFileAttachmentRequest,
  type FailedAttachmentUpload,
} from '@/services/clickupSubmitService';
import {
  buildClickUpReportPdfFileName,
  exportClientReadyServiceReportPdf,
  generateClientReadyServiceReportPdf,
} from '@/services/pdfReportGenerator';
import {
  extractClientReadyReportData,
  formatReturnVisitFollowUpComment,
  getReturnVisitFollowUps,
  getSalesFollowUps,
  normalizeServiceStatus,
} from '@/services/reportFormatter';
import type {
  PhotoAttachment,
  QueuedClickUpPost,
  SalesTaskCreatedInfo,
  ServiceReport,
} from '@/types';

export interface PostToClickUpResultMeta {
  hasAttachmentFailures: boolean;
}

interface ReportPreviewCopyModalProps {
  open: boolean;
  report: ServiceReport | null;
  clickupApiToken?: string;
  senderEmail?: string;
  activeUserId?: string;
  activeClickUpUserId?: string;
  isOnline?: boolean;
  autoSaveOnCopy?: boolean;
  onClose: () => void;
  onSaveReport?: (report: ServiceReport) => Promise<void>;
  onEmailSent?: (summaryMessage: string) => void;
  onSalesTaskCreated?: (updatedReport: ServiceReport) => Promise<void> | void;
  onQueuedOffline?: (queuedItem: QueuedClickUpPost) => Promise<void> | void;
  onPostedToClickUp?: (
    updatedReport: ServiceReport,
    meta: PostToClickUpResultMeta
  ) => Promise<void> | void;
}

function formatBytesShort(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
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
  activeUserId = 'jacky',
  activeClickUpUserId,
  isOnline = true,
  autoSaveOnCopy = true,
  onClose,
  onSaveReport,
  onEmailSent,
  onSalesTaskCreated,
  onQueuedOffline,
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
  const [localReturnVisitPostedAt, setLocalReturnVisitPostedAt] = useState<
    string | null
  >(null);
  const [returnVisitCommentError, setReturnVisitCommentError] = useState<
    string | null
  >(null);
  const [localUploadedIds, setLocalUploadedIds] = useState<string[]>([]);
  const [lastUploadedCount, setLastUploadedCount] = useState<number>(0);
  const [localUpdatedStatus, setLocalUpdatedStatus] = useState<string | null>(
    null
  );
  const [statusUpdateError, setStatusUpdateError] = useState<string | null>(
    null
  );
  const [justPostedBanner, setJustPostedBanner] = useState(false);
  const [queuedOfflineBanner, setQueuedOfflineBanner] = useState(false);
  const [networkFailureOfferQueue, setNetworkFailureOfferQueue] =
    useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [failedAttachments, setFailedAttachments] = useState<
    FailedAttachmentUpload[]
  >([]);
  const [pdfReportUploaded, setPdfReportUploaded] = useState(false);
  const [pdfReportUploadError, setPdfReportUploadError] = useState<
    string | null
  >(null);

  const [autoCreateSalesTask, setAutoCreateSalesTask] = useState(true);
  const [creatingSalesTask, setCreatingSalesTask] = useState(false);
  const [localSalesTask, setLocalSalesTask] =
    useState<SalesTaskCreatedInfo | null>(null);
  const [salesTaskError, setSalesTaskError] = useState<string | null>(null);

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
      setLocalReturnVisitPostedAt(null);
      setReturnVisitCommentError(null);
      setLocalUploadedIds([]);
      setLastUploadedCount(0);
      setLocalUpdatedStatus(null);
      setStatusUpdateError(null);
      setJustPostedBanner(false);
      setQueuedOfflineBanner(false);
      setNetworkFailureOfferQueue(false);
      setPostError(null);
      setFailedAttachments([]);
      setPdfReportUploaded(false);
      setPdfReportUploadError(null);
      setAutoCreateSalesTask(true);
      setCreatingSalesTask(false);
      setLocalSalesTask(null);
      setSalesTaskError(null);
    }
  }, [open]);

  if (!open || !report || !clientReport) return null;

  const hasAttachments = report.photos.length > 0;
  const hasRealClickUpTask = Boolean(
    report.taskId && !report.taskId.startsWith('mock-')
  );

  const salesFollowUps = getSalesFollowUps(report);
  const returnVisitFollowUps = getReturnVisitFollowUps(report);
  const returnVisitCommentText = formatReturnVisitFollowUpComment(report);

  // Return Visit / Pending Hardware follow-ups or Follow-Up Required status set ClickUp to FOLLOW UP REQUIRED;
  // completed visits (including pure Sales / Upgrade follow-ups routed to Sales V2) move to TO BILL.
  const targetClickUpStatus: 'TO BILL' | 'FOLLOW UP REQUIRED' =
    returnVisitFollowUps.length > 0 ||
    normalizeServiceStatus(report.serviceStatus) === 'follow_up_required'
      ? 'FOLLOW UP REQUIRED'
      : 'TO BILL';

  const effectivePostedAt = localPostedAt ?? report.postedToClickUpAt ?? null;
  const effectiveReturnVisitPostedAt =
    localReturnVisitPostedAt ?? report.returnVisitCommentPostedAt ?? null;
  const effectiveUpdatedStatus =
    localUpdatedStatus ?? report.clickUpStatusUpdatedTo ?? null;
  const effectiveSalesTask = localSalesTask ?? report.salesTaskCreated ?? null;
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

  const backgroundFindings =
    clientReport.sections.find((s) =>
      s.title.toUpperCase().includes('KEY FINDINGS')
    )?.items ?? [];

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

  const handleCreateSalesTaskStandalone = async () => {
    if (
      salesFollowUps.length === 0 ||
      creatingSalesTask ||
      postingToClickUp ||
      Boolean(effectiveSalesTask)
    ) {
      return;
    }

    setCreatingSalesTask(true);
    setSalesTaskError(null);
    try {
      const res = await createSalesV2TaskRequest({
        report,
        salesFollowUps,
        backgroundFindings,
        clickupApiToken,
        assigneeClickUpUserId: activeClickUpUserId,
      });

      if (!res.ok || !res.salesTask) {
        setSalesTaskError(
          res.error || 'Failed to create task in ClickUp list "sale V2".'
        );
        return;
      }

      setLocalSalesTask(res.salesTask);
      const updatedReport: ServiceReport = {
        ...report,
        salesTaskCreated: res.salesTask,
        updatedAt: new Date().toISOString(),
      };
      if (onSalesTaskCreated) {
        await onSalesTaskCreated(updatedReport);
      } else if (onSaveReport) {
        await triggerSave(updatedReport);
      }
    } finally {
      setCreatingSalesTask(false);
    }
  };

  const uploadAttachmentsToClickUp = async (
    taskId: string,
    targets: PhotoAttachment[]
  ): Promise<{
    succeededIds: string[];
    failures: FailedAttachmentUpload[];
  }> => {
    return uploadClickUpAttachmentsSequentially({
      taskId,
      allPhotos: report.photos,
      targets,
      clickupApiToken,
      onProgress: (label) => setPostingPhaseLabel(label),
    });
  };

  const updateClickUpTaskStatus = async (
    taskId: string,
    status: 'TO BILL' | 'FOLLOW UP REQUIRED'
  ): Promise<{ ok: boolean; appliedStatus?: string; error?: string }> => {
    setPostingPhaseLabel(`Updating status to ${status}...`);
    return updateClickUpStatusRequest({
      taskId,
      status,
      clickupApiToken,
    });
  };

  const handleQueueOffline = async () => {
    if (!hasRealClickUpTask || !report.taskId || !onQueuedOffline) return;

    setPostingToClickUp(true);
    setPostingPhaseLabel('Saving to offline queue...');
    setPostError(null);
    setNetworkFailureOfferQueue(false);

    try {
      const queuedAt = new Date().toISOString();
      const queueId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `q-${crypto.randomUUID()}`
          : `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const queuedItem: QueuedClickUpPost = {
        id: queueId,
        reportId: report.id,
        taskId: report.taskId,
        taskTitle: report.taskTitle || report.clientName || 'Service Report',
        clientName: report.clientName || '',
        commentText: clientReport.plainText,
        ...(returnVisitCommentText
          ? {
              returnVisitCommentText,
              returnVisitCommentPosted: false,
            }
          : {}),
        targetStatus: targetClickUpStatus,
        attachments: report.photos,
        uploadedAttachmentIds: Array.from(uploadedIdSet),
        commentPosted: false,
        statusUpdated: false,
        userProfileId: activeUserId,
        queuedAt,
        attempts: 0,
        status: 'queued',
        reportSnapshot: {
          ...report,
          updatedAt: queuedAt,
        },
      };

      await onQueuedOffline(queuedItem);
      setQueuedOfflineBanner(true);
      setSavedConfirmed(true);
    } catch (err) {
      setPostError(
        err instanceof Error
          ? err.message
          : 'Failed to save report to the offline queue.'
      );
    } finally {
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
    }
  };

  const generateAndUploadReportPdf = async (
    taskId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    setPostingPhaseLabel('Generating & attaching report PDF...');
    try {
      const { blob } = await generateClientReadyServiceReportPdf(report);
      const pdfFilename = buildClickUpReportPdfFileName(report);
      const res = await uploadClickUpFileAttachmentRequest({
        taskId,
        blob,
        filename: pdfFilename,
        clickupApiToken,
      });
      if (!res.ok) {
        return {
          ok: false,
          error:
            res.error || `Failed to upload "${pdfFilename}" to ClickUp.`,
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to generate or upload report PDF to ClickUp.',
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

    // If offline, queue immediately instead of attempting a doomed network request
    const currentlyOffline =
      !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    if (currentlyOffline && onQueuedOffline) {
      await handleQueueOffline();
      return;
    }

    setPostingToClickUp(true);
    setPostingPhaseLabel('Posting report...');
    setPostError(null);
    setNetworkFailureOfferQueue(false);
    setReturnVisitCommentError(null);
    setStatusUpdateError(null);
    setSalesTaskError(null);
    setFailedAttachments([]);
    setPdfReportUploaded(false);
    setPdfReportUploadError(null);

    try {
      // 1. Always send clean plain text with zero raw Markdown syntax to ClickUp
      await postClickUpCommentRequest({
        taskId: report.taskId,
        commentText: clientReport.plainText,
        clickupApiToken,
      });

      const postedIso = new Date().toISOString();

      // 2. If Return Visit / Pending Hardware follow-ups exist, post them as a separate dedicated comment
      let returnVisitPostedIso: string | undefined =
        effectiveReturnVisitPostedAt ?? undefined;
      if (returnVisitCommentText && (!effectiveReturnVisitPostedAt || allowRepost)) {
        setPostingPhaseLabel('Posting return-visit follow-up comment...');
        try {
          await postClickUpCommentRequest({
            taskId: report.taskId,
            commentText: returnVisitCommentText,
            clickupApiToken,
          });
          returnVisitPostedIso = new Date().toISOString();
          setLocalReturnVisitPostedAt(returnVisitPostedIso);
        } catch (rvErr) {
          setReturnVisitCommentError(
            rvErr instanceof Error
              ? rvErr.message
              : 'Failed to post separate Return Visit follow-up comment.'
          );
        }
      }

      const existingUploaded = Array.from(uploadedIdSet);
      const attachmentsToUpload = report.photos.filter(
        (photo) => !uploadedIdSet.has(photo.id)
      );

      let newlyUploadedIds: string[] = [];
      let uploadFailures: FailedAttachmentUpload[] = [];

      // 3. Upload any attached photos/diagrams (JPG/PNG/PDF) sequentially
      if (attachmentsToUpload.length > 0) {
        const uploadResult = await uploadAttachmentsToClickUp(
          report.taskId,
          attachmentsToUpload
        );
        newlyUploadedIds = uploadResult.succeededIds;
        uploadFailures = uploadResult.failures;
      }

      // 4. Automatically update ClickUp task status (TO BILL vs FOLLOW UP REQUIRED)
      const statusResult = await updateClickUpTaskStatus(
        report.taskId,
        targetClickUpStatus
      );

      // 5. Generate and upload the client-ready Service Report PDF (non-blocking for comment/status)
      const pdfUploadResult = await generateAndUploadReportPdf(report.taskId);

      // 6. If Sales / Upgrade follow-ups exist and auto-create is checked, create & link task in "sale V2"
      let createdSalesTaskInfo: SalesTaskCreatedInfo | undefined =
        effectiveSalesTask ?? undefined;
      if (
        salesFollowUps.length > 0 &&
        autoCreateSalesTask &&
        !effectiveSalesTask
      ) {
        setPostingPhaseLabel('Creating task in "sale V2"...');
        const salesRes = await createSalesV2TaskRequest({
          report,
          salesFollowUps,
          backgroundFindings,
          clickupApiToken,
          assigneeClickUpUserId: activeClickUpUserId,
        });
        if (salesRes.ok && salesRes.salesTask) {
          createdSalesTaskInfo = salesRes.salesTask;
          setLocalSalesTask(salesRes.salesTask);
        } else if (salesRes.error) {
          setSalesTaskError(salesRes.error);
        }
      }

      const mergedUploadedIds = Array.from(
        new Set([...existingUploaded, ...newlyUploadedIds])
      );

      const updatedReport: ServiceReport = {
        ...report,
        postedToClickUpAt: postedIso,
        ...(returnVisitPostedIso
          ? { returnVisitCommentPostedAt: returnVisitPostedIso }
          : {}),
        ...(createdSalesTaskInfo
          ? { salesTaskCreated: createdSalesTaskInfo }
          : {}),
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
      setPdfReportUploaded(pdfUploadResult.ok);
      if (!pdfUploadResult.ok) {
        setPdfReportUploadError(
          pdfUploadResult.error ||
            'Failed to attach generated PDF report to ClickUp.'
        );
      }
      if (statusResult.ok && statusResult.appliedStatus) {
        setLocalUpdatedStatus(statusResult.appliedStatus);
      } else if (statusResult.error) {
        setStatusUpdateError(statusResult.error);
      }
      setJustPostedBanner(true);
      setSavedConfirmed(true);

      if (onPostedToClickUp) {
        await onPostedToClickUp(updatedReport, {
          hasAttachmentFailures:
            uploadFailures.length > 0 || !pdfUploadResult.ok,
        });
      } else if (onSaveReport) {
        await triggerSave(updatedReport);
      }
    } catch (err) {
      const isNetErr = isLikelyNetworkError(err);
      if (isNetErr && onQueuedOffline) {
        setNetworkFailureOfferQueue(true);
        setPostError(
          'Network connection lost while posting to ClickUp. Save this report to the Offline Queue so it syncs automatically once signal returns.'
        );
      } else {
        setPostError(
          err instanceof Error
            ? err.message
            : 'Failed to post report to ClickUp Task Activity.'
        );
      }
    } finally {
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
    }
  };

  const handleRetryPdfReportUploadOnly = async () => {
    if (!hasRealClickUpTask || !report.taskId || postingToClickUp) return;

    setPostingToClickUp(true);
    setPdfReportUploadError(null);
    try {
      const pdfUploadResult = await generateAndUploadReportPdf(report.taskId);
      if (pdfUploadResult.ok) {
        setPdfReportUploaded(true);
      } else {
        setPdfReportUploadError(
          pdfUploadResult.error ||
            'Failed to attach generated PDF report to ClickUp.'
        );
      }
    } finally {
      setPostingToClickUp(false);
      setPostingPhaseLabel('');
    }
  };

  const handleRetryReturnVisitCommentOnly = async () => {
    if (
      !hasRealClickUpTask ||
      !report.taskId ||
      !returnVisitCommentText ||
      postingToClickUp
    ) {
      return;
    }

    setPostingToClickUp(true);
    setPostingPhaseLabel('Posting return-visit follow-up comment...');
    setReturnVisitCommentError(null);
    try {
      await postClickUpCommentRequest({
        taskId: report.taskId,
        commentText: returnVisitCommentText,
        clickupApiToken,
      });
      const rvIso = new Date().toISOString();
      setLocalReturnVisitPostedAt(rvIso);
      const updatedReport: ServiceReport = {
        ...report,
        postedToClickUpAt: effectivePostedAt ?? rvIso,
        returnVisitCommentPostedAt: rvIso,
        uploadedClickUpAttachmentIds: Array.from(uploadedIdSet),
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
    } catch (err) {
      setReturnVisitCommentError(
        err instanceof Error
          ? err.message
          : 'Failed to post separate Return Visit follow-up comment.'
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
              className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                {lastUploadedCount > 0
                  ? `Posted report & ${lastUploadedCount} ${lastUploadedCount === 1 ? 'file' : 'files'} to ClickUp`
                  : 'Posted to ClickUp'}
                {pdfReportUploaded ? ' · PDF report attached' : ''}
                {effectiveReturnVisitPostedAt
                  ? ' · Separate return-visit follow-up comment posted'
                  : ''}
                {effectiveUpdatedStatus
                  ? ` · Status updated to ${effectiveUpdatedStatus.toUpperCase()}`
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

          {returnVisitCommentError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-2"
            >
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Main report was posted, but the separate Return Visit follow-up comment failed:
                </span>
              </div>
              <p className="pl-6 text-[11px] text-amber-900">
                {returnVisitCommentError}
              </p>
              <div className="pl-6">
                <button
                  type="button"
                  onClick={() => void handleRetryReturnVisitCommentOnly()}
                  disabled={postingToClickUp}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry Return-Visit Comment</span>
                </button>
              </div>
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

          {pdfReportUploadError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-2"
            >
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Report comment was posted, but the generated PDF report could not be attached to ClickUp:
                </span>
              </div>
              <p className="pl-6 text-[11px] text-amber-900">
                {pdfReportUploadError}
              </p>
              <div className="pl-6">
                <button
                  type="button"
                  onClick={() => void handleRetryPdfReportUploadOnly()}
                  disabled={postingToClickUp}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry PDF Upload</span>
                </button>
              </div>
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
                    ? 'file failed'
                    : 'files failed'}{' '}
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

          {queuedOfflineBanner && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900"
            >
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Queued (Offline) — saved locally with{' '}
                {report.photos.length > 0
                  ? `${report.photos.length} attached ${report.photos.length === 1 ? 'file' : 'files'}`
                  : 'plain-text report'}
                {returnVisitCommentText
                  ? ', separate return-visit comment,'
                  : ''}{' '}
                and target status <strong>{targetClickUpStatus}</strong>. Will sync automatically once back online.
              </span>
            </div>
          )}

          {postError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{postError}</span>
              </div>
              {networkFailureOfferQueue &&
                hasRealClickUpTask &&
                onQueuedOffline &&
                !queuedOfflineBanner && (
                  <div className="pl-6">
                    <button
                      id="btn-offer-queue-offline"
                      type="button"
                      onClick={() => void handleQueueOffline()}
                      disabled={postingToClickUp}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-60"
                    >
                      <CloudOff className="h-3.5 w-3.5" />
                      <span>Save to Offline Queue</span>
                    </button>
                  </div>
                )}
            </div>
          )}

          {/* SALES / UPGRADE FOLLOW-UP -> CLICKUP "sale V2" CARD */}
          {salesFollowUps.length > 0 && (
            <div
              id="card-sales-v2-followup"
              className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    <span>
                      Sales / Upgrade Follow-Ups ({salesFollowUps.length}) → ClickUp &ldquo;sale V2&rdquo;
                    </span>
                  </p>
                  <p className="text-[11px] text-indigo-800/85">
                    Creates a linked sales opportunity task in the <strong>sale V2</strong> list with service context and a link to this service call.
                  </p>
                </div>

                {!effectiveSalesTask && (
                  <button
                    id="btn-create-sale-v2-task"
                    type="button"
                    onClick={() => void handleCreateSalesTaskStandalone()}
                    disabled={creatingSalesTask || postingToClickUp || !isOnline}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {creatingSalesTask ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Creating...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Create Sale V2 Task</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <ul className="list-disc pl-5 text-xs text-indigo-950 space-y-0.5">
                {salesFollowUps.map((item) => (
                  <li key={item.id}>
                    <strong>{item.title}</strong>
                    {item.notes ? ` — ${item.notes}` : ''}
                  </li>
                ))}
              </ul>

              {effectiveSalesTask ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      Created in <strong>{effectiveSalesTask.listName}</strong>
                      {effectiveSalesTask.linkedOriginalTask
                        ? ' · Linked to service call'
                        : ''}
                    </span>
                  </div>
                  <a
                    href={effectiveSalesTask.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <span>Open Sale V2 Task</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ) : (
                !isPosted &&
                hasRealClickUpTask && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-indigo-900">
                    <input
                      type="checkbox"
                      checked={autoCreateSalesTask}
                      onChange={(e) => setAutoCreateSalesTask(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-600"
                    />
                    <span>
                      Automatically create &ldquo;sale V2&rdquo; task when clicking Post to Task Activity
                    </span>
                  </label>
                )
              )}

              {salesTaskError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                  <span>{salesTaskError}</span>
                </div>
              )}
            </div>
          )}

          {/* RETURN VISIT / PENDING HARDWARE CALLOUT */}
          {returnVisitFollowUps.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-950 space-y-1">
              <p className="flex items-center gap-1.5 font-bold">
                <Wrench className="h-3.5 w-3.5 text-amber-700" />
                <span>
                  Return Visit / Pending Hardware ({returnVisitFollowUps.length})
                </span>
              </p>
              <p className="text-[11px] text-amber-900/90">
                Posting to ClickUp will add a separate <strong>FOLLOW-UP / RETURN VISIT REQUIRED:</strong> comment on this task and set its status to <strong>FOLLOW UP REQUIRED</strong>.
              </p>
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
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <p className="text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    Attached Media ({report.photos.length}):
                  </span>{' '}
                  Included automatically when exporting PDF or posting to ClickUp Task Activity.
                </p>
                <div className="flex flex-wrap gap-2">
                  {report.photos.map((att) => {
                    const isPdf = isPdfAttachment(att);
                    const catLabel =
                      att.category === 'floor_plan'
                        ? 'Floor Plan'
                        : att.category === 'system_schematic'
                          ? 'Schematic'
                          : 'Photo';
                    return (
                      <div
                        key={att.id}
                        className="inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700"
                      >
                        {isPdf ? (
                          <span className="inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                            <FileText className="h-3 w-3" />
                            PDF
                          </span>
                        ) : (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={att.dataUrl}
                            alt={att.caption || att.fileName}
                            className="h-6 w-6 rounded object-cover border border-slate-200 bg-white"
                          />
                        )}
                        <span className="truncate max-w-[180px] font-medium text-slate-900">
                          {att.label?.trim() || att.fileName}
                        </span>
                        <span className="shrink-0 text-slate-400">
                          {catLabel} · {formatBytesShort(att.sizeBytes)}
                        </span>
                      </div>
                    );
                  })}
                </div>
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
                disabled={
                  !hasRealClickUpTask ||
                  postingToClickUp ||
                  isPosted ||
                  queuedOfflineBanner
                }
                title={
                  hasRealClickUpTask
                    ? isPosted
                      ? 'Already posted to ClickUp Task Activity'
                      : queuedOfflineBanner
                        ? 'Queued for automatic ClickUp sync once back online'
                        : !isOnline
                          ? `Offline — queue report and status (${targetClickUpStatus}) for automatic sync`
                          : `Post clean plain-text report, upload attachments, and update task status to ${targetClickUpStatus}`
                    : 'Link a ClickUp task to post directly.'
                }
                className={cn(
                  'inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-xs transition active:scale-[0.98] disabled:cursor-not-allowed',
                  isPosted
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                    : queuedOfflineBanner
                      ? 'border border-amber-200 bg-amber-50 text-amber-900'
                      : hasRealClickUpTask
                        ? !isOnline
                          ? 'bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60'
                          : 'bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-60'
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
                        ? `Posted report & ${uploadedIdSet.size} ${uploadedIdSet.size === 1 ? 'file' : 'files'} to ClickUp`
                        : 'Posted'}
                      {effectiveUpdatedStatus
                        ? ` (${effectiveUpdatedStatus.toUpperCase()})`
                        : ''}
                    </span>
                  </>
                ) : queuedOfflineBanner ? (
                  <>
                    <CloudOff className="h-4 w-4 text-amber-700" />
                    <span>Queued (Offline)</span>
                  </>
                ) : !isOnline ? (
                  <>
                    <CloudOff className="h-4 w-4" />
                    <span>
                      Queue for Offline Sync
                      {pendingAttachments.length > 0
                        ? ` (+${pendingAttachments.length} ${pendingAttachments.length === 1 ? 'File' : 'Files'})`
                        : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>
                      Post to Task Activity
                      {pendingAttachments.length > 0
                        ? ` (+${pendingAttachments.length} ${pendingAttachments.length === 1 ? 'File' : 'Files'})`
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
                            ? 'Retry Failed Files'
                            : `Upload ${pendingAttachments.length} New ${pendingAttachments.length === 1 ? 'File' : 'Files'}`}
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
            ) : !isPosted && !queuedOfflineBanner ? (
              <p className="flex flex-wrap items-center justify-center gap-1 text-center text-[11px] text-slate-500">
                {!isOnline ? (
                  <span>
                    Offline — saves locally in the Offline Queue and syncs to ClickUp ({targetClickUpStatus}) when back online.
                  </span>
                ) : (
                  <>
                    {pendingAttachments.length > 0 && (
                      <Paperclip className="h-3 w-3 shrink-0 text-slate-400" />
                    )}
                    <span>
                      Posts plain text
                      {returnVisitFollowUps.length > 0
                        ? ' + separate return-visit comment'
                        : ''}
                      {pendingAttachments.length > 0
                        ? `, uploads ${pendingAttachments.length} ${pendingAttachments.length === 1 ? 'file' : 'files'}`
                        : ''}
                      {salesFollowUps.length > 0 &&
                      autoCreateSalesTask &&
                      !effectiveSalesTask
                        ? ', creates "sale V2" task'
                        : ''}
                      , and sets ClickUp status to{' '}
                      <strong>{targetClickUpStatus}</strong>.
                    </span>
                  </>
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

