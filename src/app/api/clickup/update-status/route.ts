import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';

const ALLOWED_STATUSES = ['TO BILL', 'FOLLOW UP REQUIRED'] as const;
type AllowedClickUpStatus = (typeof ALLOWED_STATUSES)[number];

interface UpdateStatusRequestBody {
  taskId?: unknown;
  status?: unknown;
}

function normalizeStatusKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function resolveAllowedStatus(raw: unknown): AllowedClickUpStatus | null {
  if (typeof raw !== 'string') return null;
  const normalized = normalizeStatusKey(raw);
  if (normalized === 'to bill') return 'TO BILL';
  if (normalized === 'follow up required') return 'FOLLOW UP REQUIRED';
  return null;
}

async function findMatchingListStatusName(
  apiToken: string,
  taskId: string,
  targetStatus: AllowedClickUpStatus
): Promise<{ matchedName: string | null; availableStatuses: string[] }> {
  try {
    const taskRes = await fetch(
      `${CLICKUP_API_BASE}/task/${encodeURIComponent(taskId)}`,
      {
        method: 'GET',
        headers: { Authorization: apiToken },
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!taskRes.ok) return { matchedName: null, availableStatuses: [] };

    const taskData = (await taskRes.json()) as {
      list?: { id?: string };
    };
    const listId = taskData.list?.id;
    if (!listId) return { matchedName: null, availableStatuses: [] };

    const listRes = await fetch(
      `${CLICKUP_API_BASE}/list/${encodeURIComponent(listId)}`,
      {
        method: 'GET',
        headers: { Authorization: apiToken },
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!listRes.ok) return { matchedName: null, availableStatuses: [] };

    const listData = (await listRes.json()) as {
      statuses?: Array<{ status?: string }>;
    };
    const availableStatuses = (listData.statuses ?? [])
      .map((s) => s.status?.trim() ?? '')
      .filter(Boolean);

    const targetNorm = normalizeStatusKey(targetStatus);
    const matched =
      availableStatuses.find((s) => normalizeStatusKey(s) === targetNorm) ??
      null;

    return { matchedName: matched, availableStatuses };
  } catch {
    return { matchedName: null, availableStatuses: [] };
  }
}

async function putTaskStatus(
  apiToken: string,
  taskId: string,
  statusName: string
): Promise<Response> {
  return fetch(`${CLICKUP_API_BASE}/task/${encodeURIComponent(taskId)}`, {
    method: 'PUT',
    headers: {
      Authorization: apiToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status: statusName }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
}

async function extractClickUpError(response: Response): Promise<string> {
  try {
    const errJson = (await response.json()) as {
      err?: string;
      ECODE?: string;
    };
    return [errJson.err, errJson.ECODE].filter(Boolean).join(' ');
  } catch {
    return (await response.text().catch(() => '')).slice(0, 160);
  }
}

export async function POST(request: NextRequest) {
  let body: UpdateStatusRequestBody;
  try {
    body = (await request.json()) as UpdateStatusRequestBody;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
  const requestedStatus = resolveAllowedStatus(body.status);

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
          'Cannot update status on a demo task. Link a live ClickUp task first.',
      },
      { status: 400 }
    );
  }

  if (!requestedStatus) {
    return NextResponse.json(
      {
        success: false,
        error: `Status must be one of: ${ALLOWED_STATUSES.join(', ')}.`,
      },
      { status: 400 }
    );
  }

  const apiToken =
    process.env.CLICKUP_API_TOKEN?.trim() ||
    process.env.CLICKUP_API_KEY?.trim();

  if (!apiToken) {
    return NextResponse.json(
      {
        success: false,
        error:
          'CLICKUP_API_TOKEN is not configured on the server. Add it in Vercel Environment Variables to update ClickUp task status.',
      },
      { status: 503 }
    );
  }

  try {
    let response = await putTaskStatus(apiToken, taskId, requestedStatus);
    let appliedStatus: string = requestedStatus;

    // If ClickUp rejects the status casing or punctuation (e.g., "Follow-Up Required" vs "FOLLOW UP REQUIRED"),
    // inspect the task's list statuses and retry once with the exact configured status label.
    if (!response.ok && response.status === 400) {
      const initialErr = await extractClickUpError(response);
      const { matchedName, availableStatuses } =
        await findMatchingListStatusName(apiToken, taskId, requestedStatus);

      if (matchedName && matchedName !== requestedStatus) {
        response = await putTaskStatus(apiToken, taskId, matchedName);
        appliedStatus = matchedName;
      } else {
        const availableHint =
          availableStatuses.length > 0
            ? ` Available statuses in this ClickUp list: ${availableStatuses.join(', ')}.`
            : '';
        console.error(
          `[ClickUp] PUT /task/${taskId} status="${requestedStatus}" -> HTTP 400${initialErr ? `: ${initialErr}` : ''}${availableHint}`
        );
        return NextResponse.json(
          {
            success: false,
            error: `ClickUp rejected status "${requestedStatus}" (HTTP 400)${initialErr ? `: ${initialErr}` : ''}.${availableHint}`,
          },
          { status: 400 }
        );
      }
    }

    if (!response.ok) {
      const errDetail = await extractClickUpError(response);
      console.error(
        `[ClickUp] PUT /task/${taskId} status="${appliedStatus}" -> HTTP ${response.status}${errDetail ? `: ${errDetail}` : ''}`
      );

      return NextResponse.json(
        {
          success: false,
          error: `ClickUp rejected status "${appliedStatus}" (HTTP ${response.status})${errDetail ? `: ${errDetail}` : ''}.`,
        },
        {
          status:
            response.status >= 400 && response.status < 600
              ? response.status
              : 502,
        }
      );
    }

    const updatedTask = (await response.json().catch(() => ({}))) as {
      status?: { status?: string };
    };
    const confirmedStatus =
      updatedTask.status?.status?.trim() || appliedStatus;

    return NextResponse.json(
      {
        success: true,
        status: confirmedStatus,
        requestedStatus,
      },
      { status: 200 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    console.error(
      `[ClickUp] PUT /task/${taskId} status="${requestedStatus}" failed: ${message}`
    );
    return NextResponse.json(
      {
        success: false,
        error: `Failed to update ClickUp task status: ${message}`,
      },
      { status: 502 }
    );
  }
}
