import type {
  ClickUpTask,
  FormattedReportOutput,
  ParsedFollowUpItem,
  PhotoAttachment,
  QuoteItem,
  ServiceReport,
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
  arrivalStatus?: string;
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

export function calculateDurationMinutes(
  startTime: string,
  endTime: string
): number | null {
  const startMatch = /^(\d{1,2}):(\d{2})$/.exec(startTime.trim());
  const endMatch = /^(\d{1,2}):(\d{2})$/.exec(endTime.trim());
  if (!startMatch || !endMatch) return null;

  const startTotal = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endTotal = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  if (Number.isNaN(startTotal) || Number.isNaN(endTotal)) return null;

  const diff = endTotal - startTotal;
  return diff >= 0 ? diff : diff + 24 * 60;
}

export function createEmptyReport(
  task?: ClickUpTask,
  defaultTechnician = '',
  defaultSpeechLang = 'zh-HK'
): ServiceReport {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');

  const startDate = new Date(now.getTime() - 60 * 60 * 1000);
  const startHh = String(startDate.getHours()).padStart(2, '0');
  const startMin = String(startDate.getMinutes()).padStart(2, '0');

  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `rpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const isoNow = now.toISOString();

  return {
    id,
    taskId: task?.id ?? null,
    taskCustomId: task?.customId,
    taskTitle: task?.name ?? '',
    projectName: task?.project ?? '',
    listName: task?.listName ?? '',
    clientName: task?.clientName ?? '',
    siteLocation: task?.siteLocation ?? '',
    technicianName: defaultTechnician || task?.assignees[0] || '',
    serviceDate: `${yyyy}-${mm}-${dd}`,
    startTime: `${startHh}:${startMin}`,
    endTime: `${hh}:${min}`,
    workDurationMinutes: 60,
    serviceStatus: 'completed',
    summaryNotesMarkdown: '',
    rawTranscript: '',
    structuredDraft: undefined,
    speechLang: defaultSpeechLang,
    photos: [],
    followUps: [],
    quoteItems: [],
    quoteHandoffSummary: '',
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}

function cleanBulletText(line: string): string {
  return line.replace(/^\s*(?:[-*+]|(?:\d+\.))\s+/, '').trim();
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

  const arrival = sections.arrivalStatus?.trim();
  const findings = normalizeBulletList(sections.findings);
  const findingBullets: string[] = [];
  if (arrival) {
    findingBullets.push(`* **Arrival / Site Status:** ${arrival}`);
  }
  for (const finding of findings) {
    if (arrival && finding.toLowerCase() === arrival.toLowerCase()) continue;
    findingBullets.push(`* ${finding}`);
  }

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
    arrivalStatus: draft.arrivalStatus,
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
      /^#{1,4}\s*\*?\*?(?:key findings(?:\s*&\s*troubleshooting)?|發現問題|findings|issues)/i.test(
        trimmed
      )
    ) {
      currentBucket = 'findings';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      /^#{1,4}\s*\*?\*?(?:actions taken|現場檢查及處理|on-site work)/i.test(
        trimmed
      )
    ) {
      currentBucket = 'actions';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      /^#{1,4}\s*\*?\*?(?:follow-?up action items?|follow-?up|跟進事項)/i.test(
        trimmed
      )
    ) {
      currentBucket = 'followups';
      result.hasStrictHeadings = true;
      continue;
    }

    if (
      currentBucket === 'header' &&
      /^\*\s+\*\*(?:Date|Time|Prepared By|Client\s*\/\s*Project|Location):\*\*/i.test(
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

function formatQuoteItemAsEquipmentBullet(
  item: QuoteItem,
  fallbackLocation: string
): string {
  const subsystem = fallbackLocation.trim() || 'On-Site AV System';
  const makeModel = [item.equipmentName.trim(), item.modelOrSku.trim()]
    .filter(Boolean)
    .join(' ');
  const label = makeModel || 'Hardware Item';
  const qtyText =
    item.unit && item.unit.trim().toLowerCase() !== 'pcs'
      ? `Qty: ${item.quantity} ${item.unit.trim()}`
      : `Qty: ${item.quantity}`;
  const noteSuffix = item.engineeringNotes.trim()
    ? ` — ${item.engineeringNotes.trim()}`
    : '';
  return `${subsystem} - ${label} (${qtyText})${noteSuffix}`;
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

function markdownToPlainText(md: string): string {
  return md
    .replace(/\r\n/g, '\n')
    .replace(/^##\s+(.+)$/gm, (_, heading: string) => {
      const clean = heading.replace(/\*\*/g, '').trim().toUpperCase();
      return `${clean}\n${'='.repeat(clean.length)}`;
    })
    .replace(/^###\s+(.+)$/gm, (_, heading: string) => {
      return heading.replace(/\*\*/g, '').trim().toUpperCase();
    })
    .replace(/^---$/gm, '------------------------------------------------------------')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\*\s+/gm, '- ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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

  // 1. Header fields
  const timeRange =
    report.startTime && report.endTime
      ? `${report.startTime} – ${report.endTime}`
      : report.startTime || report.endTime || 'N/A';

  const clientProjectParts = [
    report.clientName.trim(),
    report.taskTitle.trim() || report.projectName.trim(),
  ].filter(Boolean);
  const clientProjectLine =
    clientProjectParts.length > 0 ? clientProjectParts.join(' - ') : 'N/A';

  const locationLine = report.siteLocation.trim() || 'N/A';
  const preparedBy = report.technicianName.trim() || 'Technician';
  const dateLine = report.serviceDate.trim() || 'N/A';

  const blocks: string[] = [];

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

  // 2. Equipment Summary (Optional — omit entirely when no hardware is involved)
  const hardwareFromForm = report.quoteItems
    .filter((q) => q.equipmentName.trim() || q.modelOrSku.trim())
    .map((q) =>
      formatQuoteItemAsEquipmentBullet(
        q,
        report.siteLocation || report.projectName
      )
    );

  const equipmentBullets = dedupeStrings([
    ...parsed.equipmentBullets,
    ...hardwareFromForm,
  ]);

  if (equipmentBullets.length > 0) {
    blocks.push(
      [
        '### **Equipment Summary**',
        ...equipmentBullets.map((item) => `* ${item}`),
      ].join('\n')
    );
  }

  // 3. Key Findings & Troubleshooting (Required)
  const findingsBullets = dedupeStrings([
    ...parsed.findingsBullets,
    ...(!parsed.hasStrictHeadings ? parsed.unstructuredBullets : []),
  ]);

  blocks.push(
    [
      '### **Key Findings & Troubleshooting**',
      ...(findingsBullets.length > 0
        ? findingsBullets.map((item) => `* ${item}`)
        : ['* Initial site check and diagnostic review performed.']),
    ].join('\n')
  );

  // 4. Actions Taken (Required, including Testing, Verification & Client Handover)
  const actionsBullets = dedupeStrings(parsed.actionsBullets).map(
    formatActionBullet
  );

  const hasHandoverBullet = actionsBullets.some((line) =>
    /testing,\s*verification\s*&\s*client\s*handover/i.test(line)
  );

  if (actionsBullets.length === 0) {
    actionsBullets.push(
      '**On-Site Service:** Completed on-site troubleshooting and system adjustments as documented above.'
    );
  }

  if (!hasHandoverBullet) {
    const statusNote =
      report.serviceStatus === 'completed'
        ? 'Completed functional verification and system checks; confirmed operational and handed over to client.'
        : report.serviceStatus === 'pending_parts'
          ? 'Completed interim functional checks; system remains pending replacement hardware as noted below.'
          : report.serviceStatus === 'monitoring'
            ? 'Completed functional verification; system handed over under client monitoring.'
            : 'Completed interim testing and updated client on required follow-up steps.';
    actionsBullets.push(
      `**Testing, Verification & Client Handover:** ${statusNote}`
    );
  }

  blocks.push(
    ['### **Actions Taken**', ...actionsBullets.map((item) => `* ${item}`)].join(
      '\n'
    )
  );

  // 5. Follow-Up Action Items (Optional — prefer structured form items to avoid duplicating Markdown notes)
  const followUpFromForm = report.followUps
    .filter((f) => f.title.trim())
    .map((f) => {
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
      return `${donePrefix}${f.title.trim()}${metaSuffix}${notesSuffix}${diagramSuffix}`;
    });

  const quoteSummaryFollowUp = report.quoteHandoffSummary.trim()
    ? [`Quote / Sales Handoff: ${report.quoteHandoffSummary.trim()}`]
    : [];

  // Only fall back to markdown follow-up bullets if the structured form has none
  const allFollowUps = dedupeStrings([
    ...(followUpFromForm.length > 0
      ? followUpFromForm
      : parsed.followUpBullets),
    ...quoteSummaryFollowUp,
  ]);

  if (allFollowUps.length > 0) {
    blocks.push(
      [
        '### **Follow-Up Action Items**',
        ...allFollowUps.map((item) => `* ${item}`),
      ].join('\n')
    );
  }

  // Optional Attachments Index (off by default to preserve strict template)
  if (
    options.includeAttachmentsIndex &&
    (onsitePhotos.length > 0 || floorPlans.length > 0 || schematics.length > 0)
  ) {
    const attLines: string[] = ['### **Attachments Reference**'];
    onsitePhotos.forEach((photo, idx) => {
      attLines.push(
        `* **On-Site Photo #${idx + 1}:** ${photo.caption.trim() || 'No caption'} (\`${photo.fileName}\`, ${formatAttachmentSize(photo.sizeBytes)})`
      );
    });
    floorPlans.forEach((fp, idx) => {
      attLines.push(
        `* **Floor Plan (平面圖) ${getDiagramReferenceLabel(fp, idx)}:** ${fp.caption.trim() || 'No description'} (\`${fp.fileName}\`)`
      );
    });
    schematics.forEach((sch, idx) => {
      attLines.push(
        `* **System Schematic (線路圖) ${getDiagramReferenceLabel(sch, idx)}:** ${sch.caption.trim() || 'No description'} (\`${sch.fileName}\`)`
      );
    });
    blocks.push(attLines.join('\n'));
  }

  const markdown = blocks.join('\n\n---\n\n');
  const plainText = markdownToPlainText(markdown);

  return {
    markdown,
    plainText,
    generatedAt: new Date().toISOString(),
  };
}
