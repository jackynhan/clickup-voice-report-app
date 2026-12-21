import {
  loadServerTechnicianRoster,
  toPublicTechnicianOption,
  type ServerTechnicianRecord,
} from '@/config/technicians';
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
  due_date?: string | null;
  url?: string;
  tags?: Array<{ name?: string }>;
  custom_fields?: ClickUpRawCustomField[];
}

interface ClickUpTeamTasksPayload {
  tasks?: ClickUpRawTask[];
}

interface ScopedMockTask extends ClickUpTask {
  assignedTechKey: string;
}

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';

/**
 * Strictly technician-scoped demo tasks for out-of-the-box local previews
 * when ClickUp credentials are not yet configured. Never contains unassigned
 * tasks or returns another technician's tasks.
 */
function buildScopedMockTasks(technicianKey: string): ClickUpTask[] {
  const now = new Date();
  const addDays = (days: number): string => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d.toISOString();
  };

  const allScopedDemoTasks: ScopedMockTask[] = [
    {
      assignedTechKey: 'jacky',
      id: 'mock-cu-86a101',
      customId: 'AV-2041',
      name: 'Boardroom 18F — Q-SYS DSP Echo & HDMI Matrix Intermittent Signal',
      description:
        'Client reported far-end echo on Microsoft Teams calls and occasional 2-second black screen on main 98" display when switching laptop USB-C input.',
      status: 'in progress',
      statusColor: '#1d4ed8',
      priority: 'urgent',
      project: 'Pacific Financial Group',
      listName: 'Quarterly AV Maintenance',
      clientName: 'Pacific Financial Group',
      siteLocation: '100 King St W, Suite 1800, Toronto, ON M5X 1A9',
      assignees: ['Jacky'],
      dueDate: addDays(0),
      url: 'https://app.clickup.com',
      tags: ['Q-SYS', 'MTR', 'HDMI-Matrix'],
      isMock: true,
    },
    {
      assignedTechKey: 'jacky',
      id: 'mock-cu-86a102',
      customId: 'AV-2044',
      name: 'Grand Ballroom — Shure Axient Wireless Mic RF Scan & Antenna Audit',
      description:
        'Check RF dropout near stage left during gala rehearsal. Inspect paddle antenna coax runs and evaluate need for UA844+ / fiber RF distribution upgrade.',
      status: 'scheduled',
      statusColor: '#0284c7',
      priority: 'high',
      project: 'Harbourview Grand Hotel',
      listName: 'On-Site Support Tickets',
      clientName: 'Harbourview Grand Hotel',
      siteLocation: '1 Harbour Square, 3/F Ballroom, Toronto, ON M5J 1A6',
      assignees: ['Jacky'],
      dueDate: addDays(1),
      url: 'https://app.clickup.com',
      tags: ['Shure-RF', 'Audio', 'Upgrade-Survey'],
      isMock: true,
    },
    {
      assignedTechKey: 'max',
      id: 'mock-cu-86a103',
      customId: 'AV-2048',
      name: 'Conference Rooms A & B — Crestron Touch Panel Sync & PTZ Presets',
      description:
        'Re-calibrate divisible room partition sensor and update Sony SRG-X400 camera presets. Client also asked about adding ceiling beamforming mics for Room B.',
      status: 'to do',
      statusColor: '#64748b',
      priority: 'normal',
      project: 'Meridian Law Partners',
      listName: 'Support & Upgrades',
      clientName: 'Meridian Law Partners',
      siteLocation: '181 Bay St, Suite 2400, Toronto, ON M5J 2T3',
      assignees: ['Max'],
      dueDate: addDays(1),
      url: 'https://app.clickup.com',
      tags: ['Crestron', 'PTZ', 'Floor-Plan-Needed'],
      isMock: true,
    },
    {
      assignedTechKey: 'max',
      id: 'mock-cu-86a104',
      customId: 'AV-2052',
      name: 'Flagship Showroom — Fine-Pitch LED Wall Module Calibration & Schematic Check',
      description:
        'Column 4 cabinet 2 showing slight magenta shift. Inspect Novastar receiving card, verify redundant Cat6A loop, and capture updated wiring schematic.',
      status: 'in progress',
      statusColor: '#1d4ed8',
      priority: 'high',
      project: 'Apex Mobility Showroom',
      listName: 'LED Wall Maintenance',
      clientName: 'Apex Mobility',
      siteLocation: '220 Yonge St, Ground Floor Showroom, Toronto, ON M5B 2H1',
      assignees: ['Max'],
      dueDate: addDays(0),
      url: 'https://app.clickup.com',
      tags: ['LED-Wall', 'Novastar', 'Schematic'],
      isMock: true,
    },
    {
      assignedTechKey: 'warren',
      id: 'mock-cu-86a105',
      customId: 'AV-2059',
      name: 'Townhall Auditorium — Wireless Presentation & Assistive Listening Upgrade Survey',
      description:
        'Pre-sales technical site survey. Capture floor plan annotations for ceiling speakers, projector throw distance, and Barco ClickShare / Dante audio rack handoff.',
      status: 'site survey',
      statusColor: '#d97706',
      priority: 'normal',
      project: 'Northstar Innovation Hub',
      listName: 'Upgrade Proposals',
      clientName: 'Northstar Innovation Hub',
      siteLocation: '150 Bloor St W, 9/F Townhall, Toronto, ON M5S 2X9',
      assignees: ['Warren'],
      dueDate: addDays(2),
      url: 'https://app.clickup.com',
      tags: ['Site-Survey', 'Dante', 'Quote-Handoff'],
      isMock: true,
    },
  ];

  const normalized = technicianKey.trim().toLowerCase();
  return allScopedDemoTasks
    .filter((task) => task.assignedTechKey === normalized)
    .map(({ assignedTechKey: _unused, ...task }) => {
      void _unused;
      return task;
    });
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

function mapRawTask(raw: ClickUpRawTask): ClickUpTask {
  const folderName =
    raw.folder?.name && raw.folder.name !== 'hidden'
      ? raw.folder.name
      : undefined;
  const listName = raw.list?.name ?? 'General Tasks';
  const project = folderName ?? raw.space?.name ?? listName;

  const customClient = extractCustomFieldValue(raw.custom_fields, [
    'client',
    'customer',
    'company',
    'account',
    '客戶',
  ]);

  const customLocation = extractCustomFieldValue(raw.custom_fields, [
    'site',
    'location',
    'venue',
    'address',
    'room',
    '地點',
  ]);

  const dueDate =
    raw.due_date && !Number.isNaN(Number(raw.due_date))
      ? new Date(Number(raw.due_date)).toISOString()
      : null;

  return {
    id: raw.id,
    customId: raw.custom_id ?? undefined,
    name: raw.name,
    description: raw.text_content ?? raw.description ?? undefined,
    status: raw.status?.status ?? 'open',
    statusColor: raw.status?.color,
    priority: normalizePriority(raw.priority?.priority),
    project,
    listName,
    clientName: customClient ?? project,
    siteLocation: customLocation,
    assignees: (raw.assignees ?? [])
      .map((a) => a.username ?? a.email ?? '')
      .filter(Boolean),
    dueDate,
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
  search?: string;
}

export async function fetchAssignedClickUpTasks(
  options: FetchAssignedTasksOptions = {}
): Promise<ClickUpTasksResponse> {
  const { technicianKey, userIdOverride, search } = options;
  const cleanUserIdOverride = userIdOverride?.trim() || '';
  const rosterState = loadServerTechnicianRoster();
  const publicTechnicians = rosterState.roster.map(toPublicTechnicianOption);

  const requestedKey = (technicianKey || rosterState.defaultKey || 'jacky')
    .trim()
    .toLowerCase();

  const fetchedAt = new Date().toISOString();

  // Invalid CLICKUP_TECHNICIAN_MAP_JSON -> never fall back to workspace-wide tasks
  if (rosterState.parseError && !cleanUserIdOverride) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: null,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      fetchedAt,
      notice: rosterState.parseError,
    };
  }

  // Empty roster when CLICKUP_TECHNICIAN_MAP_JSON="{}" -> strict empty state unless explicit userId override supplied
  if (rosterState.roster.length === 0 && !cleanUserIdOverride) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: null,
      technicians: [],
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      fetchedAt,
      notice:
        'CLICKUP_TECHNICIAN_MAP_JSON is empty. Add technician entries or edit your ClickUp User ID in the top-right user menu.',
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
      fetchedAt,
      notice: `Technician "${requestedKey}" is not in the configured technician roster. Select a configured technician or set a ClickUp User ID in the top-right menu.`,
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
        task.siteLocation,
        ...task.assignees,
        ...task.tags,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  };

  // Support both CLICKUP_API_TOKEN and CLICKUP_API_KEY (server-only)
  const apiToken =
    process.env.CLICKUP_API_TOKEN?.trim() ||
    process.env.CLICKUP_API_KEY?.trim();
  const teamId = process.env.CLICKUP_TEAM_ID?.trim();

  // Case 1: Live ClickUp credentials are NOT configured
  if (!apiToken || !teamId) {
    // If CLICKUP_TECHNICIAN_MAP_JSON was explicitly configured but this technician lacks a user ID,
    // strictly return empty list with a configuration notice.
    if (rosterState.configuredViaEnv && !effectiveTech.clickupUserId) {
      return {
        tasks: [],
        source: 'unconfigured',
        selectedTechnician: selectedPublic,
        technicians: publicTechnicians,
        defaultTechnicianKey: rosterState.defaultKey,
        configurationRequired: true,
        fetchedAt,
        notice: `No ClickUp User ID is configured for ${effectiveTech.name}. Edit your ClickUp User ID in the top-right user menu or configure server env variables.`,
      };
    }

    const demoTasks = filterBySearch(buildScopedMockTasks(effectiveTech.key));
    return {
      tasks: demoTasks,
      source: 'mock',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      fetchedAt,
      notice:
        demoTasks.length > 0
          ? `Demo mode (${effectiveTech.name}'s scoped sample tasks): configure CLICKUP_API_KEY (or CLICKUP_API_TOKEN) and CLICKUP_TEAM_ID in Vercel for live ClickUp tasks.`
          : `No demo tasks assigned to ${effectiveTech.name}. Configure CLICKUP_API_KEY and CLICKUP_TEAM_ID for live ClickUp tasks.`,
    };
  }

  // Case 2: Live ClickUp credentials ARE configured, but technician mapping is missing or empty
  // STRICT RULE: Never query ClickUp without assignees[] or fall back to workspace-wide/unassigned tasks!
  if (!effectiveTech.clickupUserId) {
    return {
      tasks: [],
      source: 'unconfigured',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      configurationRequired: true,
      fetchedAt,
      notice: `ClickUp User ID is missing for ${effectiveTech.name}. Open the top-right user menu to edit your ClickUp User ID, or configure the server technician roster (workspace-wide and unassigned tasks are intentionally blocked).`,
    };
  }

  // Case 3: Live ClickUp API query strictly scoped to this single technician's clickupUserId
  const params = new URLSearchParams({
    include_closed: 'false',
    subtasks: 'true',
    order_by: 'due_date',
  });
  params.append('assignees[]', effectiveTech.clickupUserId);

  try {
    const response = await fetch(
      `${CLICKUP_API_BASE}/team/${encodeURIComponent(teamId)}/task?${params.toString()}`,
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

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      return {
        tasks: [],
        source: 'clickup',
        selectedTechnician: selectedPublic,
        technicians: publicTechnicians,
        defaultTechnicianKey: rosterState.defaultKey,
        fetchedAt,
        notice: `ClickUp API returned HTTP ${response.status}${errorText ? ` (${errorText.slice(0, 120)})` : ''}. Verify CLICKUP_API_KEY, CLICKUP_TEAM_ID, and ${effectiveTech.name}'s ClickUp User ID.`,
      };
    }

    const payload = (await response.json()) as ClickUpTeamTasksPayload;

    // Strict server-side post-filter on raw task.assignees
    const strictlyAssignedRaw = (payload.tasks ?? []).filter((rawTask) =>
      isTaskStrictlyAssignedToTechnician(rawTask, effectiveTech)
    );

    const mapped = strictlyAssignedRaw.map(mapRawTask);
    const filtered = filterBySearch(mapped);

    return {
      tasks: filtered,
      source: 'clickup',
      selectedTechnician: selectedPublic,
      technicians: publicTechnicians,
      defaultTechnicianKey: rosterState.defaultKey,
      fetchedAt,
      ...(filtered.length === 0
        ? {
            notice: `No open ClickUp tasks currently assigned to ${effectiveTech.name}.`,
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
      fetchedAt,
      notice: `Could not reach ClickUp API (${message}).`,
    };
  }
}
