import type {
  ClickUpTask,
  FollowUpItem,
  FollowUpType,
  FormattedReportOutput,
  ParsedFollowUpItem,
  PhotoAttachment,
  ServiceReport,
  ServiceStatus,
  StructuredReportDraft,
} from '@/types';

export interface FormatReportOptions {
  /**
   * When false (default), output strictly adheres to the canonical 5-section
   * Service Report Markdown template with zero extra sections.
   * When true, appends an attachments index if photos/diagrams exist.
   */
  includeAttachmentsIndex?: boolean;
}

export interface StrictReportSectionsInput {
  equipmentSummary?: string[];
  findings: string[];
  actionsTaken: string[];
  testingAndHandover: string;
  followUpItems?: Array<string | ParsedFollowUpItem>;
}

export function formatDuration(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes));
  if (safeMinutes === 0) return '0m';
  const hours = Math.floor(safeMinutes / 60);
  const mins = safeMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h (${safeMinutes}m)`;
  return `${hours}h ${mins}m (${safeMinutes}m)`;
}

function parseTimeToParts(value: string): { hours24: number; minutes: number } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Match 12-hour format like "2:00 PM", "2pm", "11:30 am"
  const twelveMatch = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(trimmed);
  if (twelveMatch) {
    let h = Number(twelveMatch[1]);
    const m = twelveMatch[2] ? Number(twelveMatch[2]) : 0;
    const period = (twelveMatch[3] ?? '').toUpperCase();
    if (Number.isNaN(h) || Number.isNaN(m) || h < 1 || h > 12 || m < 0 || m > 59) {
      return null;
    }
    if (period === 'AM') {
      h = h === 12 ? 0 : h;
    } else {
      h = h === 12 ? 12 : h + 12;
    }
    return { hours24: h, minutes: m };
  }

  // Match 24-hour format like "14:00", "09:30"
  const twentyFourMatch = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (twentyFourMatch) {
    const h = Number(twentyFourMatch[1]);
    const m = Number(twentyFourMatch[2]);
    if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return null;
    }
    return { hours24: h, minutes: m };
  }

  return null;
}

/**
 * Converts a 12-hour or 24-hour time string into HTML `<input type="time">` 24-hour "HH:mm".
 */
export function to24HourTime(value: string): string {
  const parts = parseTimeToParts(value);
  if (!parts) return '';
  return `${String(parts.hours24).padStart(2, '0')}:${String(parts.minutes).padStart(2, '0')}`;
}

/**
 * Formats a 24-hour or 12-hour time string into clean 12-hour "h:mm AM/PM" (e.g., "2:00 PM").
 */
export function to12HourTime(value: string): string {
  const parts = parseTimeToParts(value);
  if (!parts) return value.trim();
  const period = parts.hours24 >= 12 ? 'PM' : 'AM';
  const h12 = parts.hours24 % 12 === 0 ? 12 : parts.hours24 % 12;
  return `${h12}:${String(parts.minutes).padStart(2, '0')} ${period}`;
}

export function calculateDurationMinutes(
  startTime: string,
  endTime: string
): number | null {
  const start = parseTimeToParts(startTime);
  const end = parseTimeToParts(endTime);
  if (!start || !end) return null;

  const startTotal = start.hours24 * 60 + start.minutes;
  const endTotal = end.hours24 * 60 + end.minutes;

  const diff = endTotal - startTotal;
  return diff >= 0 ? diff : diff + 24 * 60;
}

export interface ClickUpLinkableRecord {
  taskId?: string | null;
  clickupTaskId?: string | null;
  taskUrl?: string | null;
  clickupUrl?: string | null;
}

/**
 * Resolves a valid ClickUp task URL for a saved report or task record.
 * Prefers a stored https://app.clickup.com/... URL and falls back to
 * https://app.clickup.com/t/{taskId} for real (non-mock/local) task IDs.
 */
export function getClickUpTaskUrl(
  record: ClickUpLinkableRecord | null | undefined
): string | null {
  if (!record) return null;

  const rawUrl = (record.taskUrl || record.clickupUrl || '').trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'app.clickup.com'
      ) {
        return parsed.toString();
      }
    } catch {
      // Ignore malformed URL and fall through to taskId fallback
    }
  }

  const rawTaskId = (record.taskId || record.clickupTaskId || '').trim();
  if (!rawTaskId) return null;

  // Exclude mock/local placeholder IDs
  if (/^(mock|local|demo|adhoc|temp)-/i.test(rawTaskId)) {
    return null;
  }

  return `https://app.clickup.com/t/${encodeURIComponent(rawTaskId)}`;
}

function extractTaskLocalDateTime(iso?: string | null): {
  dateYmd: string;
  time24: string | null;
  epochMs: number;
} | null {
  if (!iso || !iso.trim()) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;

  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hours = d.getHours();
  const minutes = d.getMinutes();

  // Treat date-only midnight timestamps (00:00 local) as having no specific clock time
  const isLocalMidnight = hours === 0 && minutes === 0;
  const time24 = isLocalMidnight
    ? null
    : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

  return {
    dateYmd: `${yyyy}-${mm}-${dd}`,
    time24,
    epochMs: d.getTime(),
  };
}

function shiftTime24ByMinutes(time24: string, deltaMinutes: number): string {
  const parts = parseTimeToParts(time24);
  if (!parts) return time24;
  const total =
    (((parts.hours24 * 60 + parts.minutes + deltaMinutes) % (24 * 60)) +
      24 * 60) %
    (24 * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function createEmptyReport(
  task?: ClickUpTask,
  defaultTechnician = '',
  defaultSpeechLang = 'en-US'
): ServiceReport {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');

  const startDateObj = new Date(now.getTime() - 60 * 60 * 1000);
  const defaultStart24 = `${String(startDateObj.getHours()).padStart(2, '0')}:${String(startDateObj.getMinutes()).padStart(2, '0')}`;
  const defaultEnd24 = `${hh}:${min}`;
  let serviceDate = `${yyyy}-${mm}-${dd}`;
  let startTime = defaultStart24;
  let endTime = defaultEnd24;

  const taskStart = extractTaskLocalDateTime(task?.startDate);
  const taskDue = extractTaskLocalDateTime(task?.dueDate);

  if (taskStart?.dateYmd) {
    serviceDate = taskStart.dateYmd;
  } else if (taskDue?.dateYmd) {
    serviceDate = taskDue.dateYmd;
  }

  if (taskStart?.time24 && taskDue?.time24) {
    // Guard against identical midnight or zero-length fallback timestamps
    if (taskStart.time24 !== taskDue.time24) {
      startTime = taskStart.time24;
      endTime = taskDue.time24;
    } else {
      startTime = taskStart.time24;
      endTime = shiftTime24ByMinutes(taskStart.time24, 60);
    }
  } else if (taskStart?.time24) {
    startTime = taskStart.time24;
    endTime = shiftTime24ByMinutes(taskStart.time24, 60);
  } else if (taskDue?.time24) {
    endTime = taskDue.time24;
    startTime = shiftTime24ByMinutes(taskDue.time24, -60);
  }

  const computedDuration = calculateDurationMinutes(startTime, endTime);
  const workDurationMinutes =
    computedDuration !== null && computedDuration > 0 ? computedDuration : 60;

  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `rpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const isoNow = now.toISOString();
  const resolvedTaskUrl = task?.isMock
    ? undefined
    : getClickUpTaskUrl({ taskId: task?.id, taskUrl: task?.url }) ?? undefined;

  const resolvedTech = defaultTechnician || task?.assignees[0] || '';
  const resolvedClientName = task
    ? resolveClientNameFromTask(task, resolvedTech)
    : '';

  return {
    id,
    taskId: task?.id ?? null,
    taskCustomId: task?.customId,
    ...(resolvedTaskUrl ? { taskUrl: resolvedTaskUrl } : {}),
    taskTitle: task?.name ?? '',
    taskDescription: (task?.description ?? '').trim(),
    projectName: '',
    listName: task?.listName ?? '',
    clientName: resolvedClientName,
    siteLocation: task?.siteLocation ?? '',
    technicianName: resolvedTech,
    serviceDate,
    startTime,
    endTime,
    workDurationMinutes,
    serviceStatus: 'completed',
    summaryNotesMarkdown: '',
    rawTranscript: '',
    structuredDraft: undefined,
    speechLang: defaultSpeechLang,
    photos: [],
    followUps: [],
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}

function cleanBulletText(line: string): string {
  return line
    .replace(/^\s*(?:[-*+]|(?:\d+\.))\s+/, '')
    .replace(/^\*?\*?arrival\s*\/\s*site\s*status:\*?\*?\s*/i, '')
    .trim();
}

function normalizeBulletList(lines: string[] | undefined): string[] {
  if (!lines) return [];
  return lines
    .map((line) => cleanBulletText(line))
    .filter((line) => line.length > 0 && line !== '---');
}

function formatActionBullet(line: string): string {
  const cleaned = cleanBulletText(line);
  if (/^\*\*[^*]+:\*\*/.test(cleaned)) return cleaned;
  const colonMatch = /^([^:]{2,42}):\s+(.+)$/.exec(cleaned);
  if (colonMatch && colonMatch[1] && colonMatch[2]) {
    return `**${colonMatch[1].trim()}:** ${colonMatch[2].trim()}`;
  }
  return cleaned;
}

function formatParsedFollowUpLine(item: string | ParsedFollowUpItem): string {
  if (typeof item === 'string') return cleanBulletText(item);
  const title = item.title.trim();
  if (!title) return '';
  const assignee = item.assignee.trim();
  const notes = item.notes.trim();
  const parts: string[] = [title];
  if (assignee) parts.push(`(Owner: ${assignee})`);
  if (notes) parts.push(`— ${notes}`);
  return parts.join(' ');
}

/**
 * Builds the strict Markdown body sections from structured fields.
 * Used both by /api/voice/parse and when the user tweaks structured fields in the UI.
 */
export function buildStrictReportBodyMarkdown(
  sections: StrictReportSectionsInput
): string {
  const blocks: string[] = [];

  const equipment = normalizeBulletList(sections.equipmentSummary);
  if (equipment.length > 0) {
    blocks.push(
      ['### **Equipment Summary**', ...equipment.map((item) => `* ${item}`)].join(
        '\n'
      )
    );
  }

  const findings = normalizeBulletList(sections.findings);
  const findingBullets = findings.map((finding) => `* ${finding}`);

  blocks.push(
    [
      '### **Key Findings & Troubleshooting**',
      ...(findingBullets.length > 0
        ? findingBullets
        : ['* Site inspection and diagnostic checks completed.']),
    ].join('\n')
  );

  const actionLines = normalizeBulletList(sections.actionsTaken)
    .filter(
      (line) => !/testing,\s*verification\s*&\s*client\s*handover/i.test(line)
    )
    .map((line) => `* ${formatActionBullet(line)}`);

  const testingDetail = sections.testingAndHandover.trim();
  actionLines.push(
    `* **Testing, Verification & Client Handover:** ${
      testingDetail ||
      'Functional verification and system checks completed; system confirmed operational.'
    }`
  );

  blocks.push(['### **Actions Taken**', ...actionLines].join('\n'));

  const followUps = (sections.followUpItems ?? [])
    .map(formatParsedFollowUpLine)
    .filter((line) => line.length > 0);

  if (followUps.length > 0) {
    blocks.push(
      [
        '### **Follow-Up Action Items**',
        ...followUps.map((item) => `* ${item}`),
      ].join('\n')
    );
  }

  return blocks.join('\n\n---\n\n');
}

export function buildStructuredDraftMarkdown(
  draft: StructuredReportDraft
): string {
  return buildStrictReportBodyMarkdown({
    equipmentSummary: draft.equipmentSummary,
    findings: draft.findings,
    actionsTaken: draft.actionsTaken,
    testingAndHandover: draft.testingAndHandover,
  });
}

interface ExtractedMarkdownSections {
  hasStrictHeadings: boolean;
  equipmentBullets: string[];
  findingsBullets: string[];
  actionsBullets: string[];
  followUpBullets: string[];
  unstructuredBullets: string[];
}

function parseEditorMarkdownSections(markdown: string): ExtractedMarkdownSections {
  const result: ExtractedMarkdownSections = {
    hasStrictHeadings: false,
    equipmentBullets: [],
    findingsBullets: [],
    actionsBullets: [],
    followUpBullets: [],
    unstructuredBullets: [],
  };

  if (!markdown.trim()) return result;

  type Bucket =
    | 'none'
    | 'header'
    | 'equipment'
    | 'findings'
    | 'actions'
    | 'followups';

  let currentBucket: Bucket = 'none';
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^-{3,}$/.test(trimmed)) continue;

    if (/^#{1,3}\s*\*?\*?service report\*?\*?/i.test(trimmed)) {
      currentBucket = 'header';
      result.hasStrictHeadings = true;
      continue;
    }

    if (/^#{1,4}\s*\*?\*?equipment summary\*?\*?/i.test(trimmed)) {
      currentBucket = 'equipment';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      /^#{1,4}\s*\*?\*?(?:key findings(?:\s*&\s*troubleshooting)?|findings|issues)/i.test(
        trimmed
      )
    ) {
      currentBucket = 'findings';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      /^#{1,4}\s*\*?\*?(?:actions taken|on-site work)/i.test(trimmed)
    ) {
      currentBucket = 'actions';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      /^#{1,4}\s*\*?\*?(?:follow-?up action items?|follow-?up)/i.test(trimmed)
    ) {
      currentBucket = 'followups';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      currentBucket === 'header' &&
      /^\*\s+\*\*(?:Date|Time|Prepared By|Client(?:\s*\/\s*Project)?|Location):\*\*/i.test(
        trimmed
      )
    ) {
      continue;
    }

    const cleaned = cleanBulletText(trimmed);
    if (!cleaned) continue;

    switch (currentBucket) {
      case 'equipment':
        result.equipmentBullets.push(cleaned);
        break;
      case 'findings':
        result.findingsBullets.push(cleaned);
        break;
      case 'actions':
        result.actionsBullets.push(cleaned);
        break;
      case 'followups':
        result.followUpBullets.push(cleaned);
        break;
      default:
        result.unstructuredBullets.push(cleaned);
        break;
    }
  }

  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips any accidental street-address or site-location prefix from an
 * Equipment Summary line since site location is already displayed in the header.
 */
function stripLocationPrefixFromEquipmentLine(
  item: string,
  siteLocation?: string
): string {
  let cleaned = cleanBulletText(item);
  if (!cleaned) return '';

  if (siteLocation?.trim()) {
    const candidates = [
      siteLocation.trim(),
      siteLocation.split(',')[0]?.trim() || '',
    ].filter((c) => c.length >= 4);

    for (const loc of candidates) {
      const pattern = new RegExp(`^${escapeRegExp(loc)}\\s*[-–—:]\\s*`, 'i');
      cleaned = cleaned.replace(pattern, '').trim();
    }
  }

  cleaned = cleaned
    .replace(
      /^\d{1,6}\s+[A-Za-z0-9.\s,'#-]{3,60}\b(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|cres|crescent|hwy|highway|pkwy|parkway)\b[^-–—]*\s*[-–—]\s+/i,
      ''
    )
    .trim();

  return cleaned;
}

function getDiagramReferenceLabel(
  attachment: PhotoAttachment,
  index: number
): string {
  const prefix = attachment.category === 'floor_plan' ? 'FP' : 'SCH';
  const custom = attachment.label?.trim();
  return custom ? `${prefix}-${index + 1} (${custom})` : `${prefix}-${index + 1}`;
}

function formatAttachmentSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Strips raw Markdown tokens (##, ###, **, ---, *, backticks) so text posted to
 * ClickUp's literal comment_text field always renders cleanly as plain text.
 */
export function sanitizePlainTextLine(input: string): string {
  return input
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*/g, '')
    .replace(/^\s*-{3,}\s*$/gm, '')
    .replace(/-{3,}/g, '-')
    .replace(/—/g, '-')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function sanitizeClickUpCommentText(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    if (/^-{3,}$/.test(trimmed) || /^={3,}$/.test(trimmed)) {
      continue;
    }

    const isBullet = /^\s*[-*+•]\s+/.test(rawLine);
    const strippedHeading = trimmed.replace(/^#{1,6}\s*/, '');
    const strippedBullet = isBullet
      ? strippedHeading.replace(/^[-*+•]\s+/, '')
      : strippedHeading;
    const clean = sanitizePlainTextLine(strippedBullet);

    if (!clean) continue;
    out.push(isBullet ? `- ${clean}` : clean);
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function formatClientProjectHeader(
  report: Pick<
    ServiceReport,
    'clientName' | 'projectName' | 'taskTitle' | 'technicianName'
  >
): {
  client: string;
  project: string;
  combined: string;
} {
  const resolvedClient =
    extractClientName(report.clientName, report.technicianName) ||
    report.clientName.trim() ||
    extractClientName(report.taskTitle, report.technicianName);
  const client = resolvedClient ? sanitizePlainTextLine(resolvedClient) : '';
  const project = report.projectName.trim()
    ? sanitizePlainTextLine(report.projectName.trim())
    : '';
  const combined =
    client && project
      ? `${client} – ${project}`
      : client || project || 'N/A';

  return {
    client: client || 'N/A',
    project,
    combined,
  };
}

const HANDOVER_LABEL_REGEX =
  /^\*?\*?testing,\s*verification\s*&\s*(?:client\s*)?handover:\*?\*?\s*/i;

export function formatServiceReport(
  report: ServiceReport,
  options: FormatReportOptions = {}
): FormattedReportOutput {
  const parsed = parseEditorMarkdownSections(
    report.summaryNotesMarkdown || report.rawTranscript || ''
  );

  // Build diagram lookup for linking in follow-up bullets
  const floorPlans = report.photos.filter((p) => p.category === 'floor_plan');
  const schematics = report.photos.filter(
    (p) => p.category === 'system_schematic'
  );
  const onsitePhotos = report.photos.filter(
    (p) => p.category === 'onsite_photo'
  );

  const diagramLookup = new Map<string, string>();
  floorPlans.forEach((fp, idx) => {
    diagramLookup.set(
      fp.id,
      `${getDiagramReferenceLabel(fp, idx)}${fp.caption ? `: ${fp.caption}` : ''}`
    );
  });
  schematics.forEach((sch, idx) => {
    diagramLookup.set(
      sch.id,
      `${getDiagramReferenceLabel(sch, idx)}${sch.caption ? `: ${sch.caption}` : ''}`
    );
  });

  // 1. Header fields (format times in 12-hour h:mm AM/PM format)
  const start12 = report.startTime.trim()
    ? to12HourTime(report.startTime)
    : '';
  const end12 = report.endTime.trim() ? to12HourTime(report.endTime) : '';

  const timeRange =
    start12 && end12
      ? `${start12} – ${end12}`
      : start12 || end12 || 'N/A';

  const plainTimeRange =
    start12 && end12
      ? `${start12} - ${end12}`
      : start12 || end12 || 'N/A';

  const { combined: clientProjectLine } = formatClientProjectHeader(report);

  const locationLine = report.siteLocation.trim() || 'N/A';
  const preparedBy = report.technicianName.trim() || 'Technician';
  const dateLine = report.serviceDate.trim() || 'N/A';

  const blocks: string[] = [];
  const plainSections: string[] = [];

  blocks.push(
    [
      '## Service Report',
      '',
      `* **Date:** ${dateLine}`,
      `* **Time:** ${timeRange}`,
      `* **Prepared By:** ${preparedBy}`,
      `* **Client / Project:** ${clientProjectLine}`,
      `* **Location:** ${locationLine}`,
    ].join('\n')
  );

  plainSections.push(
    [
      'SERVICE REPORT',
      `Date: ${sanitizePlainTextLine(dateLine)}`,
      `Time: ${sanitizePlainTextLine(plainTimeRange)}`,
      `Prepared By: ${sanitizePlainTextLine(preparedBy)}`,
      `Client / Project: ${sanitizePlainTextLine(clientProjectLine)}`,
      `Location: ${sanitizePlainTextLine(locationLine)}`,
    ].join('\n')
  );

  // 2. Equipment Summary (Optional — strictly billable parts/equipment supplied or consumed on this visit; omit entirely when empty)
  const rawEquipmentList =
    report.structuredDraft !== undefined
      ? report.structuredDraft.equipmentSummary ?? []
      : parsed.equipmentBullets;

  const equipmentBullets = dedupeStrings(
    rawEquipmentList
      .map((item) =>
        stripLocationPrefixFromEquipmentLine(item, report.siteLocation)
      )
      .filter(Boolean)
  );

  if (equipmentBullets.length > 0) {
    blocks.push(
      [
        '### **Equipment Summary**',
        ...equipmentBullets.map((item) => `* ${item}`),
      ].join('\n')
    );

    const plainEquipment = equipmentBullets
      .map((item) => sanitizePlainTextLine(item))
      .filter(Boolean);
    if (plainEquipment.length > 0) {
      plainSections.push(
        ['EQUIPMENT SUMMARY', ...plainEquipment.map((item) => `- ${item}`)].join(
          '\n'
        )
      );
    }
  }

  // 3. Key Findings & Troubleshooting (Required)
  const findingsBullets = dedupeStrings([
    ...parsed.findingsBullets,
    ...(!parsed.hasStrictHeadings ? parsed.unstructuredBullets : []),
  ]);

  const effectiveFindings =
    findingsBullets.length > 0
      ? findingsBullets
      : ['Initial site check and diagnostic review performed.'];

  blocks.push(
    [
      '### **Key Findings & Troubleshooting**',
      ...effectiveFindings.map((item) => `* ${item}`),
    ].join('\n')
  );

  plainSections.push(
    [
      'KEY FINDINGS & TROUBLESHOOTING',
      ...effectiveFindings
        .map((item) => sanitizePlainTextLine(item))
        .filter(Boolean)
        .map((item) => `- ${item}`),
    ].join('\n')
  );

  // 4. Actions Taken (Required, including Testing, Verification & Client Handover)
  const actionsBullets = dedupeStrings(parsed.actionsBullets).map(
    formatActionBullet
  );

  const hasHandoverBullet = actionsBullets.some((line) =>
    /testing,\s*verification\s*&\s*(?:client\s*)?handover/i.test(line)
  );

  if (actionsBullets.length === 0) {
    actionsBullets.push(
      '**On-Site Service:** Completed on-site troubleshooting and system adjustments as documented above.'
    );
  }

  const normalizedStatus = normalizeServiceStatus(report.serviceStatus);
  const defaultStatusNote =
    normalizedStatus === 'completed'
      ? 'Completed functional verification and system checks; confirmed operational and handed over to client.'
      : 'Completed interim functional checks and updated client on required follow-up steps.';

  if (!hasHandoverBullet) {
    actionsBullets.push(
      `**Testing, Verification & Client Handover:** ${defaultStatusNote}`
    );
  }

  blocks.push(
    ['### **Actions Taken**', ...actionsBullets.map((item) => `* ${item}`)].join(
      '\n'
    )
  );

  // Separate plain-text ACTIONS TAKEN and TESTING, VERIFICATION & HANDOVER sections
  const plainActionBullets: string[] = [];
  const plainHandoverBullets: string[] = [];

  for (const item of actionsBullets) {
    if (HANDOVER_LABEL_REGEX.test(item)) {
      const stripped = sanitizePlainTextLine(
        item.replace(HANDOVER_LABEL_REGEX, '')
      );
      if (stripped) plainHandoverBullets.push(stripped);
    } else {
      const clean = sanitizePlainTextLine(item);
      if (clean) plainActionBullets.push(clean);
    }
  }

  if (plainActionBullets.length > 0) {
    plainSections.push(
      ['ACTIONS TAKEN', ...plainActionBullets.map((item) => `- ${item}`)].join(
        '\n'
      )
    );
  }

  plainSections.push(
    [
      'TESTING, VERIFICATION & HANDOVER',
      ...(plainHandoverBullets.length > 0
        ? plainHandoverBullets
        : [sanitizePlainTextLine(defaultStatusNote)]
      ).map((item) => `- ${item}`),
    ].join('\n')
  );

  // 5. Follow-Up Action Items (Optional — prefer structured form items to avoid duplicating Markdown notes)
  const followUpFromForm = report.followUps
    .filter((f) => f.title.trim())
    .map((f) => {
      const followUpType = getFollowUpItemType(f);
      const typePrefix =
        followUpType === 'sales_upgrade'
          ? '[Sales / Upgrade] '
          : '[Return Visit] ';
      const meta: string[] = [];
      if (f.assignee.trim()) meta.push(`Owner: ${f.assignee.trim()}`);
      if (f.dueDate.trim()) meta.push(`Due: ${f.dueDate.trim()}`);
      if (f.priority && f.priority !== 'medium') {
        meta.push(`Priority: ${f.priority.toUpperCase()}`);
      }
      const metaSuffix = meta.length > 0 ? ` (${meta.join(' | ')})` : '';
      const notesSuffix = f.notes.trim() ? ` — ${f.notes.trim()}` : '';
      const linkedNames = f.linkedAttachmentIds
        .map((id) => diagramLookup.get(id))
        .filter(Boolean);
      const diagramSuffix =
        linkedNames.length > 0 ? ` [Ref: ${linkedNames.join('; ')}]` : '';
      const donePrefix = f.completed ? '[Completed] ' : '';
      return `${donePrefix}${typePrefix}${f.title.trim()}${metaSuffix}${notesSuffix}${diagramSuffix}`;
    });

  // Only fall back to markdown follow-up bullets if the structured form has none
  const allFollowUps = dedupeStrings(
    followUpFromForm.length > 0 ? followUpFromForm : parsed.followUpBullets
  );

  if (allFollowUps.length > 0) {
    blocks.push(
      [
        '### **Follow-Up Action Items**',
        ...allFollowUps.map((item) => `* ${item}`),
      ].join('\n')
    );

    const plainFollowUps = allFollowUps
      .map((item) => sanitizePlainTextLine(item))
      .filter(Boolean);
    if (plainFollowUps.length > 0) {
      plainSections.push(
        [
          'FOLLOW-UP ACTION ITEMS',
          ...plainFollowUps.map((item) => `- ${item}`),
        ].join('\n')
      );
    }
  }

  // Optional Attachments Index (off by default to preserve strict template)
  if (
    options.includeAttachmentsIndex &&
    (onsitePhotos.length > 0 || floorPlans.length > 0 || schematics.length > 0)
  ) {
    const attLines: string[] = ['### **Attachments Reference**'];
    const plainAttLines: string[] = ['ATTACHMENTS REFERENCE'];

    onsitePhotos.forEach((photo, idx) => {
      const desc = photo.caption.trim() || 'No caption';
      attLines.push(
        `* **On-Site Photo #${idx + 1}:** ${desc} (\`${photo.fileName}\`, ${formatAttachmentSize(photo.sizeBytes)})`
      );
      plainAttLines.push(
        `- On-Site Photo #${idx + 1}: ${sanitizePlainTextLine(desc)} (${sanitizePlainTextLine(photo.fileName)}, ${formatAttachmentSize(photo.sizeBytes)})`
      );
    });
    floorPlans.forEach((fp, idx) => {
      const desc = fp.caption.trim() || 'No description';
      const ref = getDiagramReferenceLabel(fp, idx);
      attLines.push(
        `* **Floor Plan ${ref}:** ${desc} (\`${fp.fileName}\`)`
      );
      plainAttLines.push(
        `- Floor Plan ${sanitizePlainTextLine(ref)}: ${sanitizePlainTextLine(desc)} (${sanitizePlainTextLine(fp.fileName)})`
      );
    });
    schematics.forEach((sch, idx) => {
      const desc = sch.caption.trim() || 'No description';
      const ref = getDiagramReferenceLabel(sch, idx);
      attLines.push(
        `* **System Schematic ${ref}:** ${desc} (\`${sch.fileName}\`)`
      );
      plainAttLines.push(
        `- System Schematic ${sanitizePlainTextLine(ref)}: ${sanitizePlainTextLine(desc)} (${sanitizePlainTextLine(sch.fileName)})`
      );
    });
    blocks.push(attLines.join('\n'));
    plainSections.push(plainAttLines.join('\n'));
  }

  const markdown = blocks.join('\n\n---\n\n');
  const plainText = sanitizeClickUpCommentText(plainSections.join('\n\n'));

  return {
    markdown,
    plainText,
    generatedAt: new Date().toISOString(),
  };
}

export interface ClientReadyReportSection {
  title: string;
  items: string[];
}

export interface ClientReadyReportData {
  date: string;
  time12Hour: string;
  preparedBy: string;
  client: string;
  project: string;
  clientProject: string;
  location: string;
  statusLabel: string;
  sections: ClientReadyReportSection[];
  plainText: string;
}

const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  completed: 'Completed',
  follow_up_required: 'Follow-Up Required',
};

/**
 * Safely normalizes any stored or incoming service status value, mapping legacy
 * "pending_parts" / "monitoring" records cleanly to "follow_up_required".
 */
export function normalizeServiceStatus(
  status: string | null | undefined
): ServiceStatus {
  const normalized = (status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (
    normalized === 'follow_up_required' ||
    normalized === 'pending_parts' ||
    normalized === 'monitoring' ||
    normalized.includes('follow') ||
    normalized.includes('pending')
  ) {
    return 'follow_up_required';
  }
  return 'completed';
}

/**
 * Extracts clean, client-ready metadata and structured sections with zero raw
 * Markdown symbols and 12-hour formatted time for the preview modal and PDF export.
 */
export function extractClientReadyReportData(
  report: ServiceReport,
  options: FormatReportOptions = {}
): ClientReadyReportData {
  const formatted = formatServiceReport(report, options);

  const start12 = report.startTime.trim()
    ? to12HourTime(report.startTime)
    : '';
  const end12 = report.endTime.trim() ? to12HourTime(report.endTime) : '';
  const time12Hour =
    start12 && end12 ? `${start12} - ${end12}` : start12 || end12 || 'N/A';

  const {
    client,
    project,
    combined: clientProject,
  } = formatClientProjectHeader(report);

  const sections: ClientReadyReportSection[] = [];
  const rawBlocks = formatted.plainText.split(/\n{2,}/);

  // Skip block 0 (SERVICE REPORT header metadata block)
  for (let i = 1; i < rawBlocks.length; i += 1) {
    const block = rawBlocks[i]?.trim();
    if (!block) continue;
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const title = lines[0];
    if (!title) continue;
    const items = lines
      .slice(1)
      .map((l) => l.replace(/^-\s+/, '').trim())
      .filter(Boolean);
    if (items.length > 0) {
      sections.push({ title, items });
    }
  }

  return {
    date: sanitizePlainTextLine(report.serviceDate.trim() || 'N/A'),
    time12Hour: sanitizePlainTextLine(time12Hour),
    preparedBy: sanitizePlainTextLine(
      report.technicianName.trim() || 'Technician'
    ),
    client,
    project,
    clientProject,
    location: sanitizePlainTextLine(report.siteLocation.trim() || 'N/A'),
    statusLabel:
      SERVICE_STATUS_LABELS[normalizeServiceStatus(report.serviceStatus)],
    sections,
    plainText: formatted.plainText,
  };
}

/**
 * Resolves the follow-up category, defaulting legacy/unspecified items to 'return_visit'.
 */
export function getFollowUpItemType(
  item: { type?: FollowUpType } | null | undefined
): FollowUpType {
  return item?.type === 'sales_upgrade' ? 'sales_upgrade' : 'return_visit';
}

export function getSalesFollowUps(report: ServiceReport): FollowUpItem[] {
  return report.followUps.filter(
    (f) => f.title.trim().length > 0 && getFollowUpItemType(f) === 'sales_upgrade'
  );
}

export function getReturnVisitFollowUps(report: ServiceReport): FollowUpItem[] {
  return report.followUps.filter(
    (f) => f.title.trim().length > 0 && getFollowUpItemType(f) === 'return_visit'
  );
}

/**
 * Formats Return Visit / Pending Hardware follow-up items as a standalone
 * plain-text comment (zero raw Markdown) for ClickUp Task Activity.
 * Returns null if no return-visit follow-up items exist.
 */
export function formatReturnVisitFollowUpComment(
  report: ServiceReport
): string | null {
  const items = getReturnVisitFollowUps(report);
  if (items.length === 0) return null;

  const floorPlans = report.photos.filter((p) => p.category === 'floor_plan');
  const schematics = report.photos.filter(
    (p) => p.category === 'system_schematic'
  );
  const diagramLookup = new Map<string, string>();
  floorPlans.forEach((fp, idx) => {
    diagramLookup.set(
      fp.id,
      `${getDiagramReferenceLabel(fp, idx)}${fp.caption ? `: ${fp.caption}` : ''}`
    );
  });
  schematics.forEach((sch, idx) => {
    diagramLookup.set(
      sch.id,
      `${getDiagramReferenceLabel(sch, idx)}${sch.caption ? `: ${sch.caption}` : ''}`
    );
  });

  const { combined: clientProjectLine } = formatClientProjectHeader(report);

  const headerLines = [
    'FOLLOW-UP / RETURN VISIT REQUIRED:',
    `Date: ${sanitizePlainTextLine(report.serviceDate.trim() || 'N/A')}`,
    `Prepared By: ${sanitizePlainTextLine(report.technicianName.trim() || 'Technician')}`,
    `Client / Project: ${sanitizePlainTextLine(clientProjectLine)}`,
    ...(report.siteLocation.trim()
      ? [`Location: ${sanitizePlainTextLine(report.siteLocation.trim())}`]
      : []),
  ];

  const actionLines = items.map((f) => {
    const meta: string[] = [];
    if (f.assignee.trim()) meta.push(`Owner: ${f.assignee.trim()}`);
    if (f.dueDate.trim()) meta.push(`Due: ${f.dueDate.trim()}`);
    if (f.priority && f.priority !== 'medium') {
      meta.push(`Priority: ${f.priority.toUpperCase()}`);
    }
    const metaSuffix = meta.length > 0 ? ` (${meta.join(' | ')})` : '';
    const notesSuffix = f.notes.trim() ? ` - ${f.notes.trim()}` : '';
    const linkedNames = f.linkedAttachmentIds
      .map((id) => diagramLookup.get(id))
      .filter(Boolean);
    const diagramSuffix =
      linkedNames.length > 0 ? ` [Ref: ${linkedNames.join('; ')}]` : '';
    const donePrefix = f.completed ? '[Completed] ' : '';
    return `- ${sanitizePlainTextLine(`${donePrefix}${f.title.trim()}${metaSuffix}${notesSuffix}${diagramSuffix}`)}`;
  });

  return sanitizeClickUpCommentText(
    [
      headerLines.join('\n'),
      ['PENDING ACTIONS / HARDWARE:', ...actionLines].join('\n'),
    ].join('\n\n')
  );
}

const GENERIC_SERVICE_LIST_PREFIX_REGEX =
  /^(?:\[\s*sales\s+opportunity\s*\]\s*)?(?:general\s+service\s+calls?|service\s+calls?|general\s+tasks?)\s*(?:[-–—|:/]+\s*)?/i;

const BARE_GENERIC_LIST_REGEX =
  /^(?:general\s+service\s+calls?|service\s+calls?|general\s+tasks?)$/i;

/**
 * Extracts a clean client name from a ClickUp task title or field by stripping
 * boilerplate prefixes and tags:
 * - Leading "[Sales Opportunity]"
 * - Leading "General Service Calls" / "General Service Call" / "Service Call(s)"
 * - Leading technician name prefixes (e.g. "- Jacky |" or "Jacky -")
 * - Trailing tags such as "{Service}" or "[Service]"
 *
 * Example: "General Service Calls - Jacky | Greg Peet {Service}" -> "Greg Peet"
 */
export function extractClientName(
  taskTitle: string,
  technicianName?: string
): string {
  let s = (taskTitle || '').trim();
  if (!s) return '';

  // Remove leading [Sales Opportunity] prefix if present
  s = s.replace(/^\[\s*sales\s+opportunity\s*\]\s*/i, '').trim();

  // Remove leading "General Service Calls" / "General Service Call" / "Service Call(s)" + separators
  s = s.replace(GENERIC_SERVICE_LIST_PREFIX_REGEX, '').trim();

  // Remove stray leading separators
  s = s.replace(/^[-–—|:/]+\s*/, '').trim();

  // Strip pipe-delimited technician/prefix segment like "Jacky | Greg Peet {Service}"
  if (s.includes('|')) {
    const pipeParts = s
      .split('|')
      .map((part) => part.trim())
      .filter(Boolean);
    if (pipeParts.length >= 2) {
      const left = pipeParts[0] ?? '';
      const techFirst = (technicianName || '').trim().split(/\s+/)[0] || '';
      const leftLooksLikeTechOrPrefix =
        (techFirst.length >= 2 &&
          new RegExp(`^${escapeRegExp(techFirst)}(?:\\s+\\w+)?$`, 'i').test(
            left
          )) ||
        /^(?:general\s+service\s+calls?|service\s+calls?|[A-Za-z]{2,18})$/i.test(
          left
        );
      if (leftLooksLikeTechOrPrefix) {
        s = pipeParts.slice(1).join(' - ').trim();
      }
    }
  }

  // Strip leading technician name followed by separator (e.g. "Jacky - Greg Peet" or "Jacky — Greg Peet")
  const techFull = (technicianName || '').trim();
  const techFirst = techFull.split(/\s+/)[0] || '';
  for (const techCandidate of [techFull, techFirst].filter(
    (t) => t.length >= 2
  )) {
    const techPattern = new RegExp(
      `^${escapeRegExp(techCandidate)}\\s*[-–—|:/]+\\s*`,
      'i'
    );
    s = s.replace(techPattern, '').trim();
  }

  // Strip curly-brace and square-bracket tags such as "{Service}", "[Service]", "{Install}"
  s = s.replace(/\s*(?:\{[^}]*\}|\[[^\]]*\])\s*/g, ' ').trim();

  // Ignore bare generic service call labels
  if (BARE_GENERIC_LIST_REGEX.test(s)) {
    return '';
  }

  s = s
    .replace(/^[-–—|:/]+\s*/, '')
    .replace(/\s*[-–—|:/]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return sanitizePlainTextLine(s);
}

/**
 * Resolves the cleaned Client Name when a technician selects a ClickUp task.
 * Skips generic list/folder names like "General Service Calls" so the client
 * name is extracted directly from the task title when needed.
 */
export function resolveClientNameFromTask(
  task: Pick<ClickUpTask, 'clientName' | 'name' | 'project'> | null | undefined,
  technicianName?: string
): string {
  if (!task) return '';
  return (
    extractClientName(task.clientName ?? '', technicianName) ||
    extractClientName(task.name ?? '', technicianName) ||
    extractClientName(task.project ?? '', technicianName) ||
    ''
  );
}

/**
 * Extracts a clean client name for Sales V2 task titles, reusing extractClientName.
 */
export function extractCleanSalesClientName(input: {
  clientName?: string;
  taskTitle?: string;
  projectName?: string;
  technicianName?: string;
}): string {
  const candidates = [input.clientName ?? '', input.taskTitle ?? ''];

  for (const raw of candidates) {
    const cleaned = extractClientName(raw, input.technicianName);
    if (cleaned) return cleaned;
  }

  return 'Service Client';
}

/**
 * Formats a clean Sales V2 task title: "{Client Name} - {Short Summary}"
 * with no "[Sales Opportunity]", "General Service Calls", technician prefix, or "{Service}" tag.
 */
export function buildCleanSalesTaskTitle(input: {
  clientName?: string;
  taskTitle?: string;
  projectName?: string;
  technicianName?: string;
  firstSummaryTitle: string;
  additionalCount?: number;
}): string {
  const cleanClient = extractCleanSalesClientName(input);
  let shortSummary = sanitizePlainTextLine(
    input.firstSummaryTitle
      .replace(/^\[\s*sales\s+opportunity\s*\]\s*/i, '')
      .trim() || 'System Upgrade'
  );

  // Avoid duplicating the client name if already at the start of the summary
  if (cleanClient && cleanClient !== 'Service Client') {
    const dupPrefix = new RegExp(
      `^${escapeRegExp(cleanClient)}\\s*[-–—|:/]+\\s*`,
      'i'
    );
    const stripped = shortSummary.replace(dupPrefix, '').trim();
    if (stripped) shortSummary = stripped;
  }

  const extra = input.additionalCount ?? 0;
  const summaryLabel =
    extra > 0 ? `${shortSummary} (+${extra} more)` : shortSummary;

  return sanitizePlainTextLine(`${cleanClient} - ${summaryLabel}`).slice(
    0,
    180
  );
}


