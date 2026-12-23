import { NextRequest, NextResponse } from 'next/server';
import { resolveClickUpToken } from '@/lib/clickupAuth';
import {
  getClickUpTaskUrl,
  sanitizeClickUpCommentText,
  sanitizePlainTextLine,
} from '@/services/reportFormatter';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';
const TARGET_LIST_NAME = 'sale V2';

interface SalesFollowUpInput {
  title?: string;
  assignee?: string;
  dueDate?: string;
  priority?: string;
  notes?: string;
}

interface CreateSalesTaskBody {
  originalTaskId?: string | null;
  originalTaskUrl?: string | null;
  clientName?: string;
  projectName?: string;
  taskTitle?: string;
  siteLocation?: string;
  technicianName?: string;
  serviceDate?: string;
  backgroundFindings?: string[];
  salesFollowUps?: SalesFollowUpInput[];
}

interface ClickUpListSummary {
  id: string;
  name: string;
}

function normalizeListName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function clickupGetJson<T>(url: string, apiToken: string): Promise<T | null> {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: apiToken,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

async function resolveSaleV2List(
  apiToken: string
): Promise<{ listId: string; listName: string } | null> {
  const envListId = process.env.CLICKUP_SALES_V2_LIST_ID?.trim();
  if (envListId) {
    return { listId: envListId, listName: TARGET_LIST_NAME };
  }

  const teamIds: string[] = [];
  const envTeamId = process.env.CLICKUP_TEAM_ID?.trim();
  if (envTeamId) {
    teamIds.push(envTeamId);
  } else {
    const teamsResp = await clickupGetJson<{
      teams?: Array<{ id: string }>;
    }>(`${CLICKUP_API_BASE}/team`, apiToken);
    for (const t of teamsResp?.teams ?? []) {
      if (t?.id) teamIds.push(String(t.id));
    }
  }

  let fallbackMatch: { listId: string; listName: string } | null = null;

  for (const teamId of teamIds) {
    const spacesResp = await clickupGetJson<{
      spaces?: Array<{ id: string; name?: string }>;
    }>(
      `${CLICKUP_API_BASE}/team/${encodeURIComponent(teamId)}/space?archived=false`,
      apiToken
    );

    for (const space of spacesResp?.spaces ?? []) {
      if (!space?.id) continue;

      const [folderlessResp, foldersResp] = await Promise.all([
        clickupGetJson<{ lists?: ClickUpListSummary[] }>(
          `${CLICKUP_API_BASE}/space/${encodeURIComponent(space.id)}/list?archived=false`,
          apiToken
        ),
        clickupGetJson<{
          folders?: Array<{ id: string; lists?: ClickUpListSummary[] }>;
        }>(
          `${CLICKUP_API_BASE}/space/${encodeURIComponent(space.id)}/folder?archived=false`,
          apiToken
        ),
      ]);

      const candidateLists: ClickUpListSummary[] = [
        ...(folderlessResp?.lists ?? []),
        ...(foldersResp?.folders ?? []).flatMap((f) => f.lists ?? []),
      ];

      for (const list of candidateLists) {
        if (!list?.id || !list?.name) continue;
        const normalized = normalizeListName(list.name);
        if (normalized === 'sale v2') {
          return { listId: String(list.id), listName: list.name };
        }
        if (!fallbackMatch && (normalized === 'sales v2' || normalized.includes('sale v2'))) {
          fallbackMatch = { listId: String(list.id), listName: list.name };
        }
      }
    }
  }

  return fallbackMatch;
}

export async function POST(request: NextRequest) {
  let body: CreateSalesTaskBody;
  try {
    body = (await request.json()) as CreateSalesTaskBody;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const salesFollowUps = (body.salesFollowUps ?? [])
    .map((item) => ({
      title: String(item.title ?? '').trim(),
      assignee: String(item.assignee ?? '').trim(),
      dueDate: String(item.dueDate ?? '').trim(),
      priority: String(item.priority ?? '').trim(),
      notes: String(item.notes ?? '').trim(),
    }))
    .filter((item) => item.title.length > 0);

  if (salesFollowUps.length === 0) {
    return NextResponse.json(
      {
        success: false,
        error:
          'At least one Sales / Upgrade follow-up item is required to create a sale V2 task.',
      },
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
    const targetList = await resolveSaleV2List(apiToken);
    if (!targetList) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Could not find ClickUp list "sale V2". Verify your ClickUp workspace access or set CLICKUP_SALES_V2_LIST_ID in environment variables.',
        },
        { status: 404 }
      );
    }

    const clientProjectParts = [
      String(body.clientName ?? '').trim(),
      String(body.taskTitle ?? '').trim() || String(body.projectName ?? '').trim(),
    ].filter(Boolean);
    const clientProject =
      clientProjectParts.length > 0
        ? sanitizePlainTextLine(clientProjectParts.join(' - '))
        : 'Service Client';

    const firstTitle = sanitizePlainTextLine(salesFollowUps[0]?.title || 'System Upgrade');
    const summaryLabel =
      salesFollowUps.length > 1
        ? `${firstTitle} (+${salesFollowUps.length - 1} more)`
        : firstTitle;

    const taskName = sanitizePlainTextLine(
      `[Sales Opportunity] ${clientProject} - ${summaryLabel}`
    ).slice(0, 180);

    const rawOriginalTaskId = String(body.originalTaskId ?? '').trim();
    const isRealOriginalTask =
      rawOriginalTaskId.length > 0 &&
      !/^(mock|local|demo|adhoc|temp)-/i.test(rawOriginalTaskId);

    const originalTaskUrl = getClickUpTaskUrl({
      taskId: isRealOriginalTask ? rawOriginalTaskId : null,
      taskUrl: body.originalTaskUrl,
    });

    const headerLines = [
      'SALES OPPORTUNITY / UPGRADE RECOMMENDATION',
      `Client / Project: ${clientProject}`,
      `Location: ${sanitizePlainTextLine(String(body.siteLocation ?? '').trim() || 'N/A')}`,
      `Service Date: ${sanitizePlainTextLine(String(body.serviceDate ?? '').trim() || 'N/A')}`,
      `Reported By: ${sanitizePlainTextLine(String(body.technicianName ?? '').trim() || 'Technician')}`,
      ...(originalTaskUrl
        ? [`Original Service Call Task: ${originalTaskUrl}`]
        : []),
    ];

    const upgradeLines = salesFollowUps.map((item) => {
      const meta: string[] = [];
      if (item.assignee) meta.push(`Owner: ${item.assignee}`);
      if (item.dueDate) meta.push(`Due: ${item.dueDate}`);
      if (item.priority && item.priority !== 'medium') {
        meta.push(`Priority: ${item.priority.toUpperCase()}`);
      }
      const metaSuffix = meta.length > 0 ? ` (${meta.join(' | ')})` : '';
      const notesSuffix = item.notes ? ` - ${item.notes}` : '';
      return `- ${sanitizePlainTextLine(`${item.title}${metaSuffix}${notesSuffix}`)}`;
    });

    const findings = (body.backgroundFindings ?? [])
      .map((f) => sanitizePlainTextLine(String(f ?? '')))
      .filter(Boolean);

    const descriptionBlocks = [
      headerLines.join('\n'),
      ['RECOMMENDED UPGRADE / REPLACEMENT:', ...upgradeLines].join('\n'),
      ...(findings.length > 0
        ? [
            [
              'SERVICE CALL BACKGROUND & FINDINGS:',
              ...findings.map((f) => `- ${f}`),
            ].join('\n'),
          ]
        : []),
    ];

    const description = sanitizeClickUpCommentText(
      descriptionBlocks.join('\n\n')
    );

    const createRes = await fetch(
      `${CLICKUP_API_BASE}/list/${encodeURIComponent(targetList.listId)}/task`,
      {
        method: 'POST',
        headers: {
          Authorization: apiToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: taskName,
          description,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      }
    );

    if (!createRes.ok) {
      let errDetail = '';
      try {
        const errJson = (await createRes.json()) as {
          err?: string;
          ECODE?: string;
        };
        errDetail = [errJson.err, errJson.ECODE].filter(Boolean).join(' ');
      } catch {
        errDetail = (await createRes.text().catch(() => '')).slice(0, 160);
      }

      console.error(
        `[ClickUp] POST /list/${targetList.listId}/task -> HTTP ${createRes.status}${errDetail ? `: ${errDetail}` : ''}`
      );

      return NextResponse.json(
        {
          success: false,
          error: `ClickUp rejected creating task in "${targetList.listName}" (HTTP ${createRes.status})${errDetail ? `: ${errDetail}` : ''}.`,
        },
        {
          status:
            createRes.status >= 400 && createRes.status < 600
              ? createRes.status
              : 502,
        }
      );
    }

    const created = (await createRes.json()) as {
      id?: string;
      name?: string;
      url?: string;
    };

    const newTaskId = created.id ? String(created.id) : '';
    const newTaskUrl =
      created.url ||
      (newTaskId ? `https://app.clickup.com/t/${encodeURIComponent(newTaskId)}` : '');

    // Best-effort ClickUp API v2 task link so original service call appears in Relationships
    let linkedOriginalTask = false;
    if (newTaskId && isRealOriginalTask) {
      try {
        const linkRes = await fetch(
          `${CLICKUP_API_BASE}/task/${encodeURIComponent(newTaskId)}/link/${encodeURIComponent(rawOriginalTaskId)}`,
          {
            method: 'POST',
            headers: {
              Authorization: apiToken,
              'Content-Type': 'application/json',
            },
            cache: 'no-store',
            signal: AbortSignal.timeout(10000),
          }
        );
        linkedOriginalTask = linkRes.ok;
      } catch {
        linkedOriginalTask = false;
      }
    }

    return NextResponse.json(
      {
        success: true,
        taskId: newTaskId,
        taskUrl: newTaskUrl,
        taskName: created.name || taskName,
        listId: targetList.listId,
        listName: targetList.listName,
        linkedOriginalTask,
      },
      { status: 200 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    console.error(`[ClickUp] create-sales-task failed: ${message}`);
    return NextResponse.json(
      {
        success: false,
        error: `Failed to create sale V2 task in ClickUp: ${message}`,
      },
      { status: 502 }
    );
  }
}
