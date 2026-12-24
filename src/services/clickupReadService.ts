import {
  loadServerTechnicianRoster,
  toPublicTechnicianOption,
  type ServerTechnicianRecord,
} from '@/config/technicians';
import { extractClientName } from '@/services/reportFormatter';
import type {
  ClickUpTask,
  ClickUpTasksResponse,
  TaskPriority,
} from '@/types';

interface ClickUpRawAssignee {
  id?: number | string;
  username?: string;
  email?: string;
}

interface ClickUpRawCustomField {
  name?: string;
  value?: unknown;
  type_config?: {
    options?: Array<{ id?: string; name?: string; orderindex?: number }>;
  };
}

interface ClickUpRawTask {
  id: string;
  custom_id?: string | null;
  name: string;
  description?: string | null;
  text_content?: string | null;
  status?: { status?: string; color?: string };
  priority?: { priority?: string } | null;
  folder?: { name?: string };
  space?: { name?: string };
  list?: { name?: string };
  assignees?: ClickUpRawAssignee[];
  start_date?: string | null;
  due_date?: string | null;
  date_created?: string | null;
  date_updated?: string | null;
  url?: string;
  tags?: Array<{ name?: string }>;
  custom_fields?: ClickUpRawCustomField[];
}

interface ClickUpTeamTasksPayload {
  tasks?: ClickUpRawTask[];
  last_page?: boolean;
}

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';
const MAX_CLICKUP_PAGES = 15; // Up to 1,500 tasks per technician across paginated API pages

/**
 * Strictly scoped demo tasks for local/unconfigured previews.
 * Only shown for the primary demo user ("jacky") when live ClickUp credentials are absent.
 */
function buildDemoTasksForUser(technicianName: string): ClickUpTask[] {
  const now = new Date();
  const addDays = (days: number): string => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d.toISOString();
  };
  const todayAt = (hour: number, minute: number): string => {
    const d = new Date(now);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const hoursAgo = (hours: number): string => {
    return new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();
  };

  const label = technicianName.trim() || 'Jacky';

  return [
    {
      id: 'mock-cu-86a101',
      customId: 'AV-2041',
      name: 'Boardroom 18F — Q-SYS DSP Echo & HDMI Matrix Intermittent Signal',
      description:
        'Client reported far-end echo on Microsoft Teams calls and occasional 2-second black screen on main 98" display when switching laptop USB-C input.',
      status: 'in progress',
      statusColor: '#1d4ed8',
      priority: 'urgent',
      project: 'Pacific Financial Group',
      folderName: 'Pacific Financial Group',
      spaceName: 'Field Service',
      listName: 'Service Calls',
      clientName: 'Pacific Financial Group',
      siteLocation: '100 King St W, Suite 1800, Toronto, ON M5X 1A9',
      assignees: [label],
      startDate: todayAt(9, 30),
      dueDate: todayAt(11, 30),
      dateCreated: hoursAgo(6),
      dateUpdated: hoursAgo(1),
      url: 'https://app.clickup.com',
      tags: ['Service Call', 'Urgent', 'Q-SYS'],
      isMock: true,
    },
    {
      id: 'mock-cu-86a102',
      customId: 'AV-2044',
      name: 'Grand Ballroom — Shure Axient Wireless Mic RF Scan & Antenna Audit',
      description:
        'Check RF dropout near stage left during gala rehearsal. Inspect paddle antenna coax runs and evaluate need for UA844+ / fiber RF distribution upgrade.',
      status: 'scheduled',
      statusColor: '#0284c7',
      priority: 'high',
      project: 'Harbourview Grand Hotel',
      folderName: 'Harbourview Grand Hotel',
      spaceName: 'Field Service',
      listName: 'Service Calls',
      clientName: 'Harbourview Grand Hotel',
      siteLocation: '1 Harbour Square, 3/F Ballroom, Toronto, ON M5J 1A6',
      assignees: [label],
      dueDate: addDays(1),
      dateCreated: hoursAgo(24),
      dateUpdated: hoursAgo(4),
      url: 'https://app.clickup.com',
      tags: ['Service Call', 'Quote', 'Shure-RF'],
      isMock: true,
    },
    {
      id: 'mock-cu-86a103',
      customId: 'AV-2048',
      name: 'Conference Rooms A & B — Crestron Touch Panel Sync & PTZ Presets',
      description:
        'Re-calibrate divisible room partition sensor and update Sony SRG-X400 camera presets. Client also asked about adding ceiling beamforming mics for Room B.',
      status: 'pending parts',
      statusColor: '#ea580c',
      priority: 'normal',
      project: 'Meridian Law Partners',
      folderName: 'Meridian Law Partners',
      spaceName: 'Field Service',
      listName: 'Follow-Up Visits',
      clientName: 'Meridian Law Partners',
      siteLocation: '181 Bay St, Suite 2400, Toronto, ON M5J 2T3',
      assignees: [label],
      dueDate: addDays(2),
      dateCreated: hoursAgo(72),
      dateUpdated: hoursAgo(18),
      url: 'https://app.clickup.com',
      tags: ['Follow-Up', 'Crestron', 'PTZ'],
      isMock: true,
    },
    {
      id: 'mock-cu-86a104',
      customId: 'AV-2052',
      name: 'Flagship Showroom — Fine-Pitch LED Wall Module Calibration & Schematic Check',
      description:
        'Column 4 cabinet 2 showing slight magenta shift. Inspect Novastar receiving card, verify redundant Cat6A loop, and capture updated wiring schematic.',
      status: 'in progress',
      statusColor: '#1d4ed8',
      priority: 'high',
      project: 'Apex Mobility Showroom',
      folderName: 'Apex Mobility Showroom',
      spaceName: 'Installations',
      listName: 'Installations',
      clientName: 'Apex Mobility',
      siteLocation: '220 Yonge St, Ground Floor Showroom, Toronto, ON M5B 2H1',
      assignees: [label],
      dueDate: addDays(0),
      dateCreated: hoursAgo(48),
      dateUpdated: hoursAgo(3),
      url: 'https://app.clickup.com',
      tags: ['Installation', 'LED-Wall', 'Novastar'],
      isMock: true,
    },
    {
      id: 'mock-cu-86a105',
      customId: 'AV-2059',
      name: 'Townhall Auditorium — Wireless Presentation & Assistive Listening Upgrade Survey',
      description:
        'Pre-sales technical site survey. Capture floor plan annotations for ceiling speakers, projector throw distance, and Barco ClickShare / Dante audio rack handoff.',
      status: 'site survey',
      statusColor: '#d97706',
      priority: 'low',
      project: 'Northstar Innovation Hub',
      folderName: 'Northstar Innovation Hub',
      spaceName: 'Pre-Sales',
      listName: 'Quote & Upgrades',
      clientName: 'Northstar Innovation Hub',
      siteLocation: '150 Bloor St W, 9/F Townhall, Toronto, ON M5S 2X9',
      assignees: [label],
      dueDate: addDays(4),
      dateCreated: hoursAgo(120),
      dateUpdated: hoursAgo(36),
      url: 'https://app.clickup.com',
      tags: ['Quote', 'Dante', 'Site-Survey'],
      isMock: true,
    },
    {
      id: 'mock-cu-86a106',
      customId: 'AV-2063',
      name: 'Executive Lounge — Biamp TesiraFORTE Firmware Patch & Ceiling Mic Re-tuning',
      description:
        'Apply latest Biamp firmware update, re-verify Dante clock leader/follower stability, and walk through mute-sync indicators with office manager.',
      status: 'to do',
      statusColor: '#64748b',
      priority: 'normal',
      project: 'Pacific Financial Group',
      folderName: 'Pacific Financial Group',
      spaceName: 'Field Service',
      listName: 'Follow-Up Visits',
      clientName: 'Pacific Financial Group',
      siteLocation: '100 King St W, Suite 2200, Toronto, ON M5X 1A9',
      assignees: [label],
      dueDate: addDays(3),
      dateCreated: hoursAgo(96),
      dateUpdated: hoursAgo(12),
      url: 'https://app.clickup.com',
      tags: ['Follow-Up', 'Service Call', 'Biamp'],
      isMock: true,
    },
  ];
}

function normalizePriority(raw?: string | null): TaskPriority | null {
  if (!raw) return null;
  const val = raw.toLowerCase();
  if (val === 'urgent' || val === 'high' || val === 'normal' || val === 'low') {
    return val;
  }
  return null;
}

function extractCustomFieldValue(
  fields: ClickUpRawCustomField[] | undefined,
  candidateNames: string[]
): string | undefined {
  if (!fields || fields.length === 0) return undefined;

  for (const field of fields) {
    const fieldName = field.name?.trim().toLowerCase();
    if (!fieldName) continue;
    const matches = candidateNames.some((candidate) =>
      fieldName.includes(candidate)
    );
    if (!matches || field.value === undefined || field.value === null) continue;

    if (typeof field.value === 'string' && field.value.trim()) {
      return field.value.trim();
    }

    if (typeof field.value === 'number' && field.type_config?.options) {
      const option = field.type_config.options.find(
        (opt) => opt.orderindex === field.value
      );
      if (option?.name) return option.name.trim();
    }

    if (typeof field.value === 'object' && field.value !== null) {
      const maybeObj = field.value as {
        formatted_address?: string;
        name?: string;
      };
      if (maybeObj.formatted_address) return maybeObj.formatted_address;
      if (maybeObj.name) return maybeObj.name;
    }
  }

  return undefined;
}

function parseClickUpDateToIso(
  rawValue: string | number | null | undefined
): string | null {
  if (rawValue === null || rawValue === undefined) return null;
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue) || rawValue <= 0) return null;
    const ms = rawValue < 1e11 ? rawValue * 1000 : rawValue;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    const ms = num < 1e11 ? num * 1000 : num;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function mapRawTask(raw: ClickUpRawTask): ClickUpTask {
  const folderName =
    raw.folder?.name && raw.folder.name !== 'hidden'
      ? raw.folder.name
      : undefined;
  const spaceName = raw.space?.name?.trim() || undefined;
  const listName = raw.list?.name?.trim() || 'General Tasks';
  const project = folderName ?? spaceName ?? listName;

  const customClient = extractCustomFieldValue(raw.custom_fields, [
    'client',
    'customer',
    'company',
    'account',
  ]);

  const customLocation = extractCustomFieldValue(raw.custom_fields, [
    'site',
    'location',
    'venue',
    'address',
    'room',
  ]);

  const startDate = parseClickUpDateToIso(raw.start_date);
  const dueDate = parseClickUpDateToIso(raw.due_date);
  const dateCreated = parseClickUpDateToIso(raw.date_created);
  const dateUpdated = parseClickUpDateToIso(raw.date_updated);

  const assigneeNames = (raw.assignees ?? [])
    .map((a) => a.username ?? a.email ?? '')
    .filter(Boolean);
  const resolvedClientName =
    extractClientName(customClient ?? '', assigneeNames[0]) ||
    extractClientName(raw.name, assigneeNames[0]) ||
    extractClientName(project, assigneeNames[0]) ||
    customClient ||
    project;

  return {
    id: raw.id,
    customId: raw.custom_id ?? undefined,
    name: raw.name,
    description:
      raw.text_content?.trim() || raw.description?.trim() || undefined,
    status: raw.status?.status ?? 'open',
    statusColor: raw.status?.color,
    priority: normalizePriority(raw.priority?.priority),
    project,
    listName,
    folderName,
    spaceName,
    clientName: resolvedClientName,
    siteLocation: customLocation,
    assignees: assigneeNames,
    startDate,
    dueDate,
    dateCreated,
    dateUpdated,
    url: raw.url,
    tags: (raw.tags ?? []).map((t) => t.name ?? '').filter(Boolean),
    isMock: false,
  };
}

/**
 * Strict server-side post-filter ensuring every returned ClickUp task
 * explicitly has the selected technician's ClickUp user ID in task.assignees.
 * Rejects unassigned tasks and tasks belonging only to other assignees.
 */
function isTaskStrictlyAssignedToTechnician(
  rawTask: ClickUpRawTask,
  technician: ServerTechnicianRecord
): boolean {
  if (!technician.clickupUserId) return false;
  if (!Array.isArray(rawTask.assignees) || rawTask.assignees.length === 0) {
    return false;
  }

  const targetId = String(technician.clickupUserId).trim();
  return rawTask.assignees.some(
    (assignee) =>
      assignee.id !== undefined &&
      assignee.id !== null &&
      String(assignee.id).trim() === targetId
  );
}

export interface FetchAssignedTasksOptions {
  technicianKey?: string;
  userIdOverride?: string;
  apiTokenOverride?: string;
  search?: string;
  includeClosed?: boolean;
  includeDebug?: boolean;
}

async function fetchSafeClickUpAccountDiagnostics(
  apiToken: string,
  configuredTeamId: string
): Promise<{
  tokenOwnerUserId?: string;
  tokenOwnerUsername?: string;
  configuredTeamIdMatchesTokenTeams?: boolean;
  accessibleTeams?: Array<{ id: string; name: string }>;
}> {
  const out: {
    tokenOwnerUserId?: string;
    tokenOwnerUsername?: string;
    configuredTeamIdMatchesTokenTeams?: boolean;
    accessibleTeams?: Array<{ id: string; name: string }>;
  } = {};

  try {
    const [userRes, teamRes] = await Promise.all([
      fetch(`${CLICKUP_API_BASE}/user`, {
        method: 'GET',
        headers: { Authorization: apiToken },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`${CLICKUP_API_BASE}/team`, {
        method: 'GET',
        headers: { Authorization: apiToken },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    if (userRes.ok) {
      const userData = (await userRes.json()) as {
        user?: { id?: number | string; username?: string };
      };
      if (userData.user?.id !== undefined) {
        out.tokenOwnerUserId = String(userData.user.id);
      }
      if (userData.user?.username) {
        out.tokenOwnerUsername = userData.user.username;
      }
    }

    if (teamRes.ok) {
      const teamData = (await teamRes.json()) as {
        teams?: Array<{ id?: number | string; name?: string }>;
      };
      const teams = (teamData.teams ?? [])
        .filter((t) => t.id !== undefined)
        .map((t) => ({ id: String(t.id), name: t.name ?? '' }));
      out.accessibleTeams = teams;
      out.configuredTeamIdMatchesTokenTeams = teams.some(
        (t) => t.id === configuredTeamId
      );
    }
  } catch {
    // Diagnostics are best-effort only
  }

  return out;
}

export async function fetchAssignedClickUpTasks(
  options: FetchAssignedTasksOptions = {}
): Promise<ClickUpTasksResponse> {
  const {
    technicianKey,
    userIdOverride,
    apiTokenOverride,
    search,
    includeClosed = false,
    includeDebug,
  } = options;
  const cleanUserIdOverride = userIdOverride?.trim() || '';
  const rosterState = loadServerTechnicianRoster();
  const publicTechnicians = rosterState.roster.map(toPublicTechnicianOption);

  const requestedKey = (technicianKey || rosterState.defaultKey || 'jacky')
    .trim()
    .toLowerCase();

  const fetchedAt = new Date().toISOString();

  if (rosterState.parseError && !cleanUserIdOverride) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: null,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      totalFetched: 0,
      pagesFetched: 0,
      fetchedAt,
      notice: rosterState.parseError,
    };
  }

  if (rosterState.roster.length === 0 && !cleanUserIdOverride) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: null,
      technicians: [],
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      totalFetched: 0,
      pagesFetched: 0,
      fetchedAt,
      notice:
        'No users configured. Open the top-right user menu to add a user with a ClickUp User ID, or configure CLICKUP_TECHNICIAN_MAP_JSON on the server.',
    };
  }

  const matchedTech = rosterState.roster.find((t) => t.key === requestedKey);
  if (!matchedTech && !cleanUserIdOverride) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: null,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      totalFetched: 0,
      pagesFetched: 0,
      fetchedAt,
      notice: `User "${requestedKey}" has no ClickUp User ID set. Open the top-right user menu to edit or add a ClickUp User ID.`,
    };
  }

  const effectiveTech: ServerTechnicianRecord = matchedTech
    ? {
        ...matchedTech,
        clickupUserId: cleanUserIdOverride || matchedTech.clickupUserId,
      }
    : {
        key: requestedKey,
        name:
          requestedKey.charAt(0).toUpperCase() + requestedKey.slice(1),
        clickupUserId: cleanUserIdOverride,
      };

  const selectedPublic = toPublicTechnicianOption(effectiveTech);

  const filterBySearch = (tasks: ClickUpTask[]): ClickUpTask[] => {
    const query = search?.trim().toLowerCase();
    if (!query) return tasks;
    return tasks.filter((task) => {
      const haystack = [
        task.name,
        task.customId,
        task.clientName,
        task.project,
        task.listName,
        task.folderName,
        task.spaceName,
        task.siteLocation,
        task.status,
        ...task.assignees,
        ...task.tags,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  };

  // Prefer active user's X-ClickUp-Token header, falling back to server-only env vars
  const apiToken =
    apiTokenOverride?.trim() ||
    process.env.CLICKUP_API_TOKEN?.trim() ||
    process.env.CLICKUP_API_KEY?.trim();
  const teamId = process.env.CLICKUP_TEAM_ID?.trim();

  // Case 1: Live ClickUp credentials are NOT configured
  if (!apiToken || !teamId) {
    if (rosterState.configuredViaEnv && !effectiveTech.clickupUserId) {
      return {
        tasks: [],
        source: 'unconfigured',
        selectedTechnician: selectedPublic,
        technicians: publicTechnicians,
        defaultTechnicianKey: rosterState.defaultKey,
        configurationRequired: true,
        totalFetched: 0,
        pagesFetched: 0,
        fetchedAt,
        notice: `No ClickUp User ID is configured for ${effectiveTech.name}. Edit your ClickUp User ID in the top-right user menu or configure server env variables.`,
      };
    }

    const demoTasks = filterBySearch(buildDemoTasksForUser(effectiveTech.name));
    return {
      tasks: demoTasks,
      source: 'mock',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      totalFetched: demoTasks.length,
      pagesFetched: 1,
      fetchedAt,
      notice: `Demo mode (${demoTasks.length} sample tasks for ${effectiveTech.name}): configure CLICKUP_API_KEY (or CLICKUP_API_TOKEN) and CLICKUP_TEAM_ID in Vercel for live ClickUp tasks.`,
    };
  }

  // Case 2: Live ClickUp credentials ARE configured, but no ClickUp User ID is mapped or provided
  // STRICT RULE: Never query ClickUp without assignees[] or fall back to workspace-wide/unassigned tasks!
  if (!effectiveTech.clickupUserId) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      totalFetched: 0,
      pagesFetched: 0,
      fetchedAt,
      notice: `ClickUp User ID is missing for ${effectiveTech.name}. Open the top-right user menu to enter your ClickUp User ID (workspace-wide and unassigned tasks are intentionally blocked).`,
    };
  }

  // Guard: detect if the Workspace/Team ID was accidentally entered as a ClickUp User ID
  if (effectiveTech.clickupUserId === teamId) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      totalFetched: 0,
      pagesFetched: 0,
      fetchedAt,
      notice: `"${effectiveTech.clickupUserId}" is your ClickUp Workspace / Team ID, not a personal ClickUp User ID. Open the top-right user menu and enter your personal numeric ClickUp User ID (e.g., 89329348 for Jacky).`,
    };
  }

  // Case 3: Paginated ClickUp API v2 query strictly scoped to this single technician's clickupUserId.
  // Uses literal unencoded `assignees[]=<id>`, `subtasks=true`, `order_by=updated` (newest first),
  // and `include_closed=${includeClosed}` so active tasks (including "Test") appear immediately at the top.
  const seenIds = new Set<string>();
  const allStrictlyAssigned: ClickUpRawTask[] = [];
  let pagesFetched = 0;
  let rawTasksCount = 0;
  let lastHttpStatus = 200;
  let reachedLastPage = false;
  let lastQueryUsed = '';

  try {
    for (let page = 0; page < MAX_CLICKUP_PAGES; page += 1) {
      const queryString = [
        `assignees[]=${encodeURIComponent(effectiveTech.clickupUserId)}`,
        'subtasks=true',
        `include_closed=${includeClosed ? 'true' : 'false'}`,
        'order_by=updated',
        `page=${page}`,
      ].join('&');
      lastQueryUsed = queryString;

      const response = await fetch(
        `${CLICKUP_API_BASE}/team/${encodeURIComponent(teamId)}/task?${queryString}`,
        {
          method: 'GET',
          headers: {
            Authorization: apiToken,
            'Content-Type': 'application/json',
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        }
      );

      lastHttpStatus = response.status;

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        console.warn(
          `[ClickUp] GET /team/${teamId}/task?${queryString} -> HTTP ${response.status}: ${errorText.slice(0, 200)}`
        );
        if (allStrictlyAssigned.length > 0) {
          break;
        }
        const accountDiag = includeDebug
          ? await fetchSafeClickUpAccountDiagnostics(apiToken, teamId)
          : undefined;
        return {
          tasks: [],
          source: 'clickup',
          selectedTechnician: selectedPublic,
          technicians: publicTechnicians,
          defaultTechnicianKey: rosterState.defaultKey,
          totalFetched: 0,
          pagesFetched,
          fetchedAt,
          notice: `ClickUp API returned HTTP ${response.status}${errorText ? ` (${errorText.slice(0, 140)})` : ''}. Verify CLICKUP_API_TOKEN, CLICKUP_TEAM_ID, and ${effectiveTech.name}'s ClickUp User ID (${effectiveTech.clickupUserId}).`,
          ...(includeDebug
            ? {
                diagnostics: {
                  clickupHttpStatus: lastHttpStatus,
                  queryUsed: lastQueryUsed,
                  rawTasksCount,
                  postFilteredCount: 0,
                  pagesFetched,
                  lastPage: false,
                  ...accountDiag,
                },
              }
            : {}),
        };
      }

      const payload = (await response.json()) as ClickUpTeamTasksPayload;
      pagesFetched += 1;

      const batch = payload.tasks ?? [];
      rawTasksCount += batch.length;
      for (const rawTask of batch) {
        if (
          !seenIds.has(rawTask.id) &&
          isTaskStrictlyAssignedToTechnician(rawTask, effectiveTech)
        ) {
          seenIds.add(rawTask.id);
          allStrictlyAssigned.push(rawTask);
        }
      }

      if (payload.last_page === true || batch.length === 0) {
        reachedLastPage = true;
        break;
      }
    }

    // Sort newest updated tasks first so newly created/active tasks always appear at the top
    allStrictlyAssigned.sort((a, b) => {
      const timeA = Number(a.date_updated || 0);
      const timeB = Number(b.date_updated || 0);
      return timeB - timeA;
    });

    console.info(
      `[ClickUp] user=${effectiveTech.clickupUserId} includeClosed=${includeClosed} status=${lastHttpStatus} pages=${pagesFetched} raw=${rawTasksCount} matched=${allStrictlyAssigned.length}`
    );

    const mapped = allStrictlyAssigned.map(mapRawTask);
    const filtered = filterBySearch(mapped);

    const accountDiag = includeDebug
      ? await fetchSafeClickUpAccountDiagnostics(apiToken, teamId)
      : undefined;

    return {
      tasks: filtered,
      source: 'clickup',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      totalFetched: mapped.length,
      pagesFetched,
      fetchedAt,
      ...(filtered.length === 0
        ? {
            notice: `No ClickUp tasks found assigned to ${effectiveTech.name} (ClickUp ID ${effectiveTech.clickupUserId}).`,
          }
        : {}),
      ...(includeDebug
        ? {
            diagnostics: {
              clickupHttpStatus: lastHttpStatus,
              queryUsed: lastQueryUsed,
              rawTasksCount,
              postFilteredCount: allStrictlyAssigned.length,
              pagesFetched,
              lastPage: reachedLastPage,
              ...accountDiag,
            },
          }
        : {}),
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    return {
      tasks: [],
      source: 'clickup',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      totalFetched: 0,
      pagesFetched,
      fetchedAt,
      notice: `Could not reach ClickUp API (${message}).`,
    };
  }
}
