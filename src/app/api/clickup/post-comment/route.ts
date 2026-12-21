import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';

interface PostCommentRequestBody {
  taskId?: string;
  commentText?: string;
}

export async function POST(request: NextRequest) {
  let body: PostCommentRequestBody;
  try {
    body = (await request.json()) as PostCommentRequestBody;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const taskId = body.taskId?.trim();
  const commentText = body.commentText?.trim();

  if (!taskId) {
    return NextResponse.json(
      { error: 'A linked ClickUp taskId is required.' },
      { status: 400 }
    );
  }

  if (taskId.startsWith('mock-')) {
    return NextResponse.json(
      {
        error:
          'Cannot post comments to a demo task. Select a live ClickUp task first.',
      },
      { status: 400 }
    );
  }

  if (!commentText) {
    return NextResponse.json(
      { error: 'Comment text cannot be empty.' },
      { status: 400 }
    );
  }

  const apiToken =
    process.env.CLICKUP_API_TOKEN?.trim() ||
    process.env.CLICKUP_API_KEY?.trim();

  if (!apiToken) {
    return NextResponse.json(
      {
        error:
          'CLICKUP_API_TOKEN is not configured on the server. Add it in Vercel Environment Variables to post directly to ClickUp.',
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
          notify_all: false,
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
          error: `ClickUp rejected the comment (HTTP ${response.status})${errDetail ? `: ${errDetail}` : ''}.`,
        },
        { status: response.status >= 400 && response.status < 600 ? response.status : 502 }
      );
    }

    const data = (await response.json()) as {
      id?: string | number;
      hist_id?: string;
      date?: number;
    };

    return NextResponse.json(
      {
        success: true,
        commentId: data.id !== undefined ? String(data.id) : undefined,
        postedAt: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    console.error(`[ClickUp] POST /task/${taskId}/comment failed: ${message}`);
    return NextResponse.json(
      { error: `Failed to reach ClickUp API: ${message}` },
      { status: 502 }
    );
  }
}
