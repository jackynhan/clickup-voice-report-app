import { NextRequest, NextResponse } from 'next/server';
import { resolveClickUpToken } from '@/lib/clickupAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';

function sanitizeFileName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return `attachment-${Date.now()}.jpg`;
  const clean = trimmed
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/[^a-zA-Z0-9 ._-]+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.\s]+|[-.\s]+$/g, '')
    .slice(0, 120);
  return clean || `attachment-${Date.now()}.jpg`;
}

export async function POST(request: NextRequest) {
  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: 'Expected multipart/form-data with taskId and file.',
      },
      { status: 400 }
    );
  }

  const rawTaskId = incomingForm.get('taskId');
  const taskId = typeof rawTaskId === 'string' ? rawTaskId.trim() : '';

  if (!taskId) {
    return NextResponse.json(
      { success: false, error: 'A linked ClickUp taskId is required.' },
      { status: 400 }
    );
  }

  if (taskId.startsWith('mock-')) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Cannot upload attachments to a demo task. Link a live ClickUp task first.',
      },
      { status: 400 }
    );
  }

  const fileEntry = incomingForm.get('file');
  if (!(fileEntry instanceof Blob) || fileEntry.size === 0) {
    return NextResponse.json(
      { success: false, error: 'A non-empty attachment file is required.' },
      { status: 400 }
    );
  }

  const apiToken = resolveClickUpToken(request);

  if (!apiToken) {
    return NextResponse.json(
      {
        success: false,
        error:
          'ClickUp API Token is not configured. Add a personal token in your user profile or set CLICKUP_API_TOKEN on the server.',
      },
      { status: 503 }
    );
  }

  const rawFilename =
    incomingForm.get('filename') ?? incomingForm.get('fileName');
  const rawCaption = incomingForm.get('caption');
  const captionSlug =
    typeof rawCaption === 'string' && rawCaption.trim()
      ? rawCaption
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
          .slice(0, 48)
      : '';

  const fallbackExt =
    fileEntry.type === 'image/png'
      ? 'png'
      : fileEntry.type === 'image/webp'
        ? 'webp'
        : fileEntry.type === 'application/pdf'
          ? 'pdf'
          : 'jpg';

  const originalName =
    typeof rawFilename === 'string' && rawFilename.trim()
      ? rawFilename.trim()
      : 'name' in fileEntry &&
          typeof fileEntry.name === 'string' &&
          fileEntry.name.trim() &&
          fileEntry.name !== 'blob'
        ? fileEntry.name.trim()
        : captionSlug
          ? `${captionSlug}.${fallbackExt}`
          : `service-attachment-${Date.now()}.${fallbackExt}`;

  const safeFileName = sanitizeFileName(originalName);

  try {
    const arrayBuffer = await fileEntry.arrayBuffer();
    const isPdfByName = safeFileName.toLowerCase().endsWith('.pdf');
    const mimeType =
      isPdfByName &&
      (!fileEntry.type || fileEntry.type === 'application/octet-stream')
        ? 'application/pdf'
        : fileEntry.type || (isPdfByName ? 'application/pdf' : 'image/jpeg');
    const outboundBlob = new Blob([arrayBuffer], { type: mimeType });

    const outboundForm = new FormData();
    outboundForm.append('attachment', outboundBlob, safeFileName);

    const response = await fetch(
      `${CLICKUP_API_BASE}/task/${encodeURIComponent(taskId)}/attachment`,
      {
        method: 'POST',
        headers: {
          Authorization: apiToken,
        },
        body: outboundForm,
        cache: 'no-store',
        signal: AbortSignal.timeout(30000),
      }
    );

    if (!response.ok) {
      let errDetail = '';
      try {
        const errJson = (await response.json()) as {
          err?: string;
          ECODE?: string;
        };
        errDetail = [errJson.err, errJson.ECODE].filter(Boolean).join(' ');
      } catch {
        errDetail = (await response.text().catch(() => '')).slice(0, 160);
      }

      console.error(
        `[ClickUp] POST /task/${taskId}/attachment (${safeFileName}) -> HTTP ${response.status}${errDetail ? `: ${errDetail}` : ''}`
      );

      return NextResponse.json(
        {
          success: false,
          error: `ClickUp rejected attachment "${safeFileName}" (HTTP ${response.status})${errDetail ? `: ${errDetail}` : ''}.`,
        },
        {
          status:
            response.status >= 400 && response.status < 600
              ? response.status
              : 502,
        }
      );
    }

    const data = (await response.json()) as {
      id?: string;
      title?: string;
      url?: string;
      date?: number | string;
    };

    return NextResponse.json(
      {
        success: true,
        attachmentId: data.id ? String(data.id) : undefined,
        title: data.title || safeFileName,
        url: data.url,
        date: data.date ?? Date.now(),
      },
      { status: 200 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    console.error(
      `[ClickUp] POST /task/${taskId}/attachment (${safeFileName}) failed: ${message}`
    );
    return NextResponse.json(
      {
        success: false,
        error: `Failed to upload "${safeFileName}" to ClickUp: ${message}`,
      },
      { status: 502 }
    );
  }
}
