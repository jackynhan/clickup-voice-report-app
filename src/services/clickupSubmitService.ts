'use client';

import type {
  FollowUpItem,
  PhotoAttachment,
  SalesTaskCreatedInfo,
  ServiceReport,
} from '@/types';

export interface FailedAttachmentUpload {
  id: string;
  fileName: string;
  error: string;
}

export function dataUrlToBlob(
  dataUrl: string,
  fallbackMime = 'application/octet-stream'
): Blob {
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

export function buildClickUpAttachmentFileName(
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

export function buildClickUpAuthHeaders(
  clickupApiToken?: string,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const trimmedToken = clickupApiToken?.trim();
  if (trimmedToken) {
    headers['X-ClickUp-Token'] = trimmedToken;
  }
  return headers;
}

/**
 * Returns true if the caught error looks like a client connectivity/network
 * failure (offline, dropped LTE, DNS failure) rather than a ClickUp API 4xx/5xx error.
 */
export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed') ||
      msg.includes('internet connection') ||
      msg.includes('offline')
    );
  }
  return false;
}

export async function postClickUpCommentRequest(params: {
  taskId: string;
  commentText: string;
  clickupApiToken?: string;
}): Promise<{ commentId?: string; date?: number | string }> {
  const response = await fetch('/api/clickup/post-comment', {
    method: 'POST',
    headers: buildClickUpAuthHeaders(params.clickupApiToken, {
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      taskId: params.taskId,
      commentText: params.commentText,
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

  return { commentId: data.commentId, date: data.date };
}

export async function uploadClickUpAttachmentsSequentially(params: {
  taskId: string;
  allPhotos: PhotoAttachment[];
  targets: PhotoAttachment[];
  clickupApiToken?: string;
  onProgress?: (label: string) => void;
}): Promise<{
  succeededIds: string[];
  failures: FailedAttachmentUpload[];
}> {
  const succeededIds: string[] = [];
  const failures: FailedAttachmentUpload[] = [];

  // Compute per-category 0-based index across the full report photo list
  const categoryIndexes = new Map<string, number>();
  const categoryCounts: Record<string, number> = {};
  for (const p of params.allPhotos) {
    const idx = categoryCounts[p.category] ?? 0;
    categoryIndexes.set(p.id, idx);
    categoryCounts[p.category] = idx + 1;
  }

  for (let i = 0; i < params.targets.length; i += 1) {
    const photo = params.targets[i];
    if (!photo) continue;
    const uploadName = buildClickUpAttachmentFileName(
      photo,
      categoryIndexes.get(photo.id) ?? i
    );
    const isPdf =
      photo.mimeType === 'application/pdf' ||
      uploadName.toLowerCase().endsWith('.pdf');
    params.onProgress?.(
      `Uploading ${isPdf ? 'PDF' : 'file'} ${i + 1} of ${params.targets.length}...`
    );

    try {
      const blob = dataUrlToBlob(photo.dataUrl, photo.mimeType);
      const formData = new FormData();
      formData.append('taskId', params.taskId);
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
        headers: buildClickUpAuthHeaders(params.clickupApiToken),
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
          err instanceof Error ? err.message : 'Attachment upload failed.',
      });
    }
  }

  return { succeededIds, failures };
}

export async function uploadClickUpFileAttachmentRequest(params: {
  taskId: string;
  blob: Blob;
  filename: string;
  clickupApiToken?: string;
}): Promise<{
  ok: boolean;
  attachmentId?: string;
  title?: string;
  error?: string;
}> {
  try {
    const formData = new FormData();
    formData.append('taskId', params.taskId);
    formData.append('filename', params.filename);
    formData.append('file', params.blob, params.filename);

    const response = await fetch('/api/clickup/upload-attachment', {
      method: 'POST',
      headers: buildClickUpAuthHeaders(params.clickupApiToken),
      body: formData,
    });

    const data = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      attachmentId?: string;
      title?: string;
      error?: string;
    };

    if (!response.ok || !data.success) {
      return {
        ok: false,
        error:
          data.error ||
          `Failed to upload "${params.filename}" (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      attachmentId: data.attachmentId,
      title: data.title || params.filename,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : `Failed to upload "${params.filename}" to ClickUp.`,
    };
  }
}

export async function updateClickUpStatusRequest(params: {
  taskId: string;
  status: 'TO BILL' | 'FOLLOW UP REQUIRED';
  clickupApiToken?: string;
}): Promise<{ ok: boolean; appliedStatus?: string; error?: string }> {
  try {
    const response = await fetch('/api/clickup/update-status', {
      method: 'POST',
      headers: buildClickUpAuthHeaders(params.clickupApiToken, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        taskId: params.taskId,
        status: params.status,
      }),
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
      appliedStatus: data.status || params.status,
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
}

export async function createSalesV2TaskRequest(params: {
  report: ServiceReport;
  salesFollowUps: FollowUpItem[];
  backgroundFindings?: string[];
  clickupApiToken?: string;
  assigneeClickUpUserId?: string | number;
}): Promise<{ ok: boolean; salesTask?: SalesTaskCreatedInfo; error?: string }> {
  try {
    const response = await fetch('/api/clickup/create-sales-task', {
      method: 'POST',
      headers: buildClickUpAuthHeaders(params.clickupApiToken, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        originalTaskId: params.report.taskId,
        originalTaskUrl: params.report.taskUrl,
        assigneeClickUpUserId: params.assigneeClickUpUserId,
        clientName: params.report.clientName,
        projectName: params.report.projectName,
        taskTitle: params.report.taskTitle,
        siteLocation: params.report.siteLocation,
        technicianName: params.report.technicianName,
        serviceDate: params.report.serviceDate,
        backgroundFindings: params.backgroundFindings ?? [],
        salesFollowUps: params.salesFollowUps.map((f) => ({
          title: f.title,
          assignee: f.assignee,
          dueDate: f.dueDate,
          priority: f.priority,
          notes: f.notes,
        })),
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      taskId?: string;
      taskUrl?: string;
      taskName?: string;
      listId?: string;
      listName?: string;
      linkedOriginalTask?: boolean;
      error?: string;
    };

    if (!response.ok || !data.success || !data.taskId) {
      return {
        ok: false,
        error:
          data.error ||
          `Failed to create task in "sale V2" (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      salesTask: {
        id: data.taskId,
        url:
          data.taskUrl ||
          `https://app.clickup.com/t/${encodeURIComponent(data.taskId)}`,
        name: data.taskName || 'Sales Opportunity',
        listName: data.listName || 'sale V2',
        linkedOriginalTask: Boolean(data.linkedOriginalTask),
        createdAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to create task in "sale V2".',
    };
  }
}
