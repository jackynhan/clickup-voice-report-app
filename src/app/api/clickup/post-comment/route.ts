import { NextRequest, NextResponse } from 'next/server';
import { resolveClickUpToken } from '@/lib/clickupAuth';
import { sanitizeClickUpCommentText } from '@/services/reportFormatter';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';

interface PostCommentRequestBody {
  taskId?: unknown;
  commentText?: unknown;
  notifyAll?: unknown;
}

export async function POST(request: NextRequest) {
  let body: PostCommentRequestBody;
  try {
    body = (await request.json()) as PostCommentRequestBody;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
  const rawCommentText =
    typeof body.commentText === 'string' ? body.commentText.trim() : '';
  const commentText = sanitizeClickUpCommentText(rawCommentText);
  const notifyAll =
    typeof body.notifyAll === 'boolean' ? body.notifyAll : false;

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
          'Cannot post comments to a demo task. Link a live ClickUp task first.',
      },
      { status: 400 }
    );
  }

  if (!commentText) {
    return NextResponse.json(
      { success: false, error: 'Comment text cannot be empty.' },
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

  try {
    const response = await fetch(
      `${CLICKUP_API_BASE}/task/${encodeURIComponent(taskId)}/comment`,
      {
        method: 'POST',
        headers: {
          Authorization: apiToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          comment_text: commentText,
          notify_all: notifyAll,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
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
        `[ClickUp] POST /task/${taskId}/comment -> HTTP ${response.status}${errDetail ? `: ${errDetail}` : ''}`
      );

      return NextResponse.json(
        {
          success: false,
          error: `ClickUp rejected the comment (HTTP ${response.status})${errDetail ? `: ${errDetail}` : ''}.`,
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
      id?: string | number;
      hist_id?: string;
      date?: number | string;
    };

    return NextResponse.json(
      {
        success: true,
        commentId: data.id !== undefined ? String(data.id) : undefined,
        date: data.date ?? Date.now(),
      },
      { status: 200 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    console.error(`[ClickUp] POST /task/${taskId}/comment failed: ${message}`);
    return NextResponse.json(
      { success: false, error: `Failed to reach ClickUp API: ${message}` },
      { status: 502 }
    );
  }
}
