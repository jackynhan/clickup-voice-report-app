import type {
  ClickUpTask,
  ClickUpTasksResponse,
  TaskPriority,
} from '@/types';

interface ClickUpRawAssignee {
  id?: number;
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

const CLICKUP_API_BASE = 'https://api.clickup.com/api/v2';

function buildMockTasks(): ClickUpTask[] {
  const now = new Date();
  const addDays = (days: number): string => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d.toISOString();
  };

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
      listName: 'Quarterly AV Maintenance',
      clientName: 'Pacific Financial Group (IFC)',
      siteLocation: 'Two IFC, 18/F Executive Boardroom, Central',
      assignees: ['Jacky N.', 'Kelvin C.'],
      dueDate: addDays(0),
      url: 'https://app.clickup.com',
      tags: ['Q-SYS', 'MTR', 'HDMI-Matrix'],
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
      listName: 'On-Site Support Tickets',
      clientName: 'Harbourview Grand Hotel',
      siteLocation: '3/F Grand Ballroom & AV Control Booth, Kowloon Bay',
      assignees: ['Jacky N.'],
      dueDate: addDays(1),
      url: 'https://app.clickup.com',
      tags: ['Shure-RF', 'Audio', 'Upgrade-Survey'],
      isMock: true,
    },
    {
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
      siteLocation: 'Pacific Place Two, 24/F Conf A/B, Admiralty',
      assignees: ['Kelvin C.', 'Raymond L.'],
      dueDate: addDays(2),
      url: 'https://app.clickup.com',
      tags: ['Crestron', 'PTZ', 'Floor-Plan-Needed'],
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
      listName: 'LED Wall Maintenance',
      clientName: 'Apex Mobility HK',
      siteLocation: 'G/F Flagship Showroom, Causeway Bay',
      assignees: ['Jacky N.', 'Raymond L.'],
      dueDate: addDays(0),
      url: 'https://app.clickup.com',
      tags: ['LED-Wall', 'Novastar', 'Schematic'],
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
      project: 'Taikoo Innovation Hub',
      listName: 'Upgrade Proposals',
      clientName: 'Taikoo Innovation Hub',
      siteLocation: 'Taikoo Place, 9/F Townhall, Quarry Bay',
      assignees: ['Jacky N.'],
      dueDate: addDays(4),
      url: 'https://app.clickup.com',
      tags: ['Site-Survey', 'Dante', 'Quote-Handoff'],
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
      const maybeObj = field.value as { formatted_address?: string; name?: string };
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

export async function fetchAssignedClickUpTasks(
  search?: string
): Promise<ClickUpTasksResponse> {
  const apiToken = process.env.CLICKUP_API_TOKEN?.trim();
  const teamId = process.env.CLICKUP_TEAM_ID?.trim();
  const assigneeIdsRaw = process.env.CLICKUP_ASSIGNEE_IDS?.trim();

  const filterTasks = (tasks: ClickUpTask[]): ClickUpTask[] => {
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

  if (!apiToken || !teamId) {
    return {
      tasks: filterTasks(buildMockTasks()),
      source: 'mock',
      fetchedAt: new Date().toISOString(),
      notice:
        'Demo mode active: set CLICKUP_API_TOKEN and CLICKUP_TEAM_ID in environment variables to load live read-only ClickUp tasks.',
    };
  }

  const params = new URLSearchParams({
    include_closed: 'false',
    subtasks: 'true',
    order_by: 'due_date',
  });

  if (assigneeIdsRaw) {
    for (const rawId of assigneeIdsRaw.split(',')) {
      const id = rawId.trim();
      if (id) params.append('assignees[]', id);
    }
  }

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
        tasks: filterTasks(buildMockTasks()),
        source: 'mock',
        fetchedAt: new Date().toISOString(),
        notice: `ClickUp API returned HTTP ${response.status}${errorText ? ` (${errorText.slice(0, 120)})` : ''}. Showing fallback demo tasks so field reporting remains available.`,
      };
    }

    const payload = (await response.json()) as ClickUpTeamTasksPayload;
    const mapped = (payload.tasks ?? []).map(mapRawTask);

    return {
      tasks: filterTasks(mapped),
      source: 'clickup',
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown network error';
    return {
      tasks: filterTasks(buildMockTasks()),
      source: 'mock',
      fetchedAt: new Date().toISOString(),
      notice: `Could not reach ClickUp API (${message}). Showing fallback demo tasks.`,
    };
  }
}
