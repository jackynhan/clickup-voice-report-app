import type { PublicTechnicianOption } from '@/types';

/**
 * Server-only technician entry. Never serialize clickupUserId or email
 * into client responses or client bundles.
 */
export interface ServerTechnicianRecord {
  key: string;
  name: string;
  clickupUserId: string;
  email?: string;
}

export interface TechnicianRosterState {
  roster: ServerTechnicianRecord[];
  defaultKey: string;
  configuredViaEnv: boolean;
  parseError?: string;
}

/**
 * Default baseline roster (display names only, zero hardcoded ClickUp IDs or secrets).
 * Future technicians can be added purely via CLICKUP_TECHNICIAN_MAP_JSON without code changes.
 */
const BASELINE_ROSTER: ServerTechnicianRecord[] = [
  { key: 'jacky', name: 'Jacky', clickupUserId: '' },
  { key: 'max', name: 'Max', clickupUserId: '' },
  { key: 'warren', name: 'Warren', clickupUserId: '' },
];

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase();
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Loads the server-side technician roster from CLICKUP_TECHNICIAN_MAP_JSON
 * and DEFAULT_TECHNICIAN. Strictly server-only.
 */
export function loadServerTechnicianRoster(): TechnicianRosterState {
  const rawMap = process.env.CLICKUP_TECHNICIAN_MAP_JSON?.trim();
  const envDefault = normalizeKey(process.env.DEFAULT_TECHNICIAN || 'jacky');

  if (!rawMap) {
    const defaultKey =
      BASELINE_ROSTER.find((t) => t.key === envDefault)?.key ??
      BASELINE_ROSTER[0]?.key ??
      'jacky';

    return {
      roster: BASELINE_ROSTER.map((t) => ({ ...t })),
      defaultKey,
      configuredViaEnv: false,
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawMap);
    if (!isRecord(parsed)) {
      return {
        roster: [],
        defaultKey: envDefault,
        configuredViaEnv: true,
        parseError:
          'CLICKUP_TECHNICIAN_MAP_JSON must be a JSON object mapping technician keys (e.g., "jacky", "max", "warren") to { name, clickupUserId, email }.',
      };
    }

    const roster: ServerTechnicianRecord[] = [];
    for (const [rawKey, entry] of Object.entries(parsed)) {
      const key = normalizeKey(rawKey);
      if (!key || !isRecord(entry)) continue;

      const name =
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim()
          : key.charAt(0).toUpperCase() + key.slice(1);

      const clickupUserId =
        typeof entry.clickupUserId === 'string'
          ? entry.clickupUserId.trim()
          : typeof entry.clickupUserId === 'number' &&
              Number.isFinite(entry.clickupUserId)
            ? String(entry.clickupUserId)
            : '';

      const email =
        typeof entry.email === 'string' && entry.email.trim()
          ? entry.email.trim()
          : undefined;

      roster.push({ key, name, clickupUserId, email });
    }

    const defaultKey =
      roster.find((t) => t.key === envDefault)?.key ??
      roster[0]?.key ??
      envDefault;

    return {
      roster,
      defaultKey,
      configuredViaEnv: true,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Invalid JSON';
    return {
      roster: [],
      defaultKey: envDefault,
      configuredViaEnv: true,
      parseError: `Failed to parse CLICKUP_TECHNICIAN_MAP_JSON (${msg}).`,
    };
  }
}

export function toPublicTechnicianOption(
  record: ServerTechnicianRecord
): PublicTechnicianOption {
  return {
    key: record.key,
    name: record.name,
    configured: Boolean(record.clickupUserId),
  };
}
