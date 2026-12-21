import type {
  ClickUpTask,
  FormattedReportOutput,
  PhotoAttachment,
  QuoteProposalType,
  QuoteUrgency,
  ServiceReport,
  ServiceStatus,
} from '@/types';

const STATUS_LABELS: Record<ServiceStatus, string> = {
  completed: 'Completed / 已完成',
  follow_up_required: 'Follow-Up Required / 需跟進',
  pending_parts: 'Pending Parts / 待零件',
  monitoring: 'Monitoring / 觀察中',
};

const PROPOSAL_TYPE_LABELS: Record<QuoteProposalType, string> = {
  replacement: 'Replacement / 更換',
  upgrade: 'System Upgrade / 升級建議',
  consumable: 'Consumable / 耗材配件',
  labor_followup: 'Follow-Up Labor / 跟進工程',
  new_addition: 'New Addition / 新增設備',
};

const URGENCY_LABELS: Record<QuoteUrgency, string> = {
  immediate: 'Immediate / 緊急',
  next_visit: 'Next Visit / 下次跟進',
  optional_upgrade: 'Optional Upgrade / 可選升級',
};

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
    speechLang: defaultSpeechLang,
    photos: [],
    followUps: [],
    quoteItems: [],
    quoteHandoffSummary: '',
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}

function stripMarkdownToPlainText(md: string): string {
  if (!md.trim()) return '(No service notes entered)';

  return md
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+(.+)$/gm, (_, heading: string) => `${heading.trim().toUpperCase()}:`)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '  - ')
    .replace(/^\s*>\s?/gm, '  | ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatAttachmentSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function getDiagramReferenceLabel(
  attachment: PhotoAttachment,
  index: number
): string {
  const prefix = attachment.category === 'floor_plan' ? 'FP' : 'SCH';
  const custom = attachment.label?.trim();
  return custom ? `${prefix}-${index + 1} (${custom})` : `${prefix}-${index + 1}`;
}

export function formatServiceReport(
  report: ServiceReport
): FormattedReportOutput {
  const onsitePhotos = report.photos.filter(
    (p) => p.category === 'onsite_photo'
  );
  const floorPlans = report.photos.filter((p) => p.category === 'floor_plan');
  const schematics = report.photos.filter(
    (p) => p.category === 'system_schematic'
  );

  const diagramLookup = new Map<string, string>();
  floorPlans.forEach((fp, idx) => {
    diagramLookup.set(
      fp.id,
      `${getDiagramReferenceLabel(fp, idx)} — ${fp.caption || fp.fileName}`
    );
  });
  schematics.forEach((sch, idx) => {
    diagramLookup.set(
      sch.id,
      `${getDiagramReferenceLabel(sch, idx)} — ${sch.caption || sch.fileName}`
    );
  });

  const taskRef = report.taskCustomId
    ? `${report.taskCustomId}${report.taskId ? ` (${report.taskId})` : ''}`
    : report.taskId ?? 'Ad-Hoc / Unlinked';

  const timeRange =
    report.startTime && report.endTime
      ? `${report.startTime} – ${report.endTime}`
      : report.startTime || report.endTime || 'N/A';

  const durationText = formatDuration(report.workDurationMinutes);
  const statusText = STATUS_LABELS[report.serviceStatus];

  // =====================
  // 1. MARKDOWN FORMAT
  // =====================
  const mdLines: string[] = [];
  mdLines.push(`# Field Service Report — ${report.taskTitle || 'Untitled Service Visit'}`);
  mdLines.push('');
  mdLines.push('## Service Overview');
  mdLines.push(`- **Client:** ${report.clientName || 'N/A'}`);
  mdLines.push(`- **Project / List:** ${report.projectName || 'N/A'}${report.listName ? ` / ${report.listName}` : ''}`);
  if (report.siteLocation) {
    mdLines.push(`- **Site Location:** ${report.siteLocation}`);
  }
  mdLines.push(`- **ClickUp Task Ref:** \`${taskRef}\``);
  mdLines.push(`- **Technician:** ${report.technicianName || 'N/A'}`);
  mdLines.push(`- **Service Date & Time:** ${report.serviceDate || 'N/A'} (${timeRange})`);
  mdLines.push(`- **Work Time Tracked:** **${durationText}**`);
  mdLines.push(`- **Service Status:** ${statusText}`);
  mdLines.push('');

  mdLines.push('## Service Notes & Technical Findings');
  mdLines.push(
    report.summaryNotesMarkdown.trim() || '_No service notes recorded._'
  );
  mdLines.push('');

  // On-Site Photos
  mdLines.push(`## On-Site Service Photos (${onsitePhotos.length})`);
  if (onsitePhotos.length === 0) {
    mdLines.push('_No on-site photos attached._');
  } else {
    onsitePhotos.forEach((photo, idx) => {
      const caption = photo.caption.trim() || 'No caption';
      mdLines.push(
        `${idx + 1}. **${caption}** — \`${photo.fileName}\` (${formatAttachmentSize(photo.sizeBytes)})`
      );
    });
  }
  mdLines.push('');

  // Floor Plans & Schematics (explicitly separated)
  const totalDiagrams = floorPlans.length + schematics.length;
  mdLines.push(
    `## Floor Plans & System Schematics / 平面圖及線路圖 (${totalDiagrams})`
  );
  if (totalDiagrams === 0) {
    mdLines.push('_No floor plans or system schematics attached._');
  } else {
    if (floorPlans.length > 0) {
      mdLines.push('### Floor Plans (平面圖)');
      floorPlans.forEach((fp, idx) => {
        const ref = getDiagramReferenceLabel(fp, idx);
        const caption = fp.caption.trim() || 'No description';
        mdLines.push(
          `- **${ref}:** ${caption} — \`${fp.fileName}\` (${formatAttachmentSize(fp.sizeBytes)})`
        );
      });
    }
    if (schematics.length > 0) {
      mdLines.push('### System Schematics / Wiring Diagrams (線路圖)');
      schematics.forEach((sch, idx) => {
        const ref = getDiagramReferenceLabel(sch, idx);
        const caption = sch.caption.trim() || 'No description';
        mdLines.push(
          `- **${ref}:** ${caption} — \`${sch.fileName}\` (${formatAttachmentSize(sch.sizeBytes)})`
        );
      });
    }
  }
  mdLines.push('');

  // Follow-Up Actions
  mdLines.push(`## Follow-Up Actions (${report.followUps.length})`);
  if (report.followUps.length === 0) {
    mdLines.push('_No follow-up actions required._');
  } else {
    report.followUps.forEach((item) => {
      const check = item.completed ? 'x' : ' ';
      const meta: string[] = [];
      if (item.priority) meta.push(`Priority: ${item.priority.toUpperCase()}`);
      if (item.assignee.trim()) meta.push(`Owner: ${item.assignee.trim()}`);
      if (item.dueDate.trim()) meta.push(`Due: ${item.dueDate.trim()}`);
      const metaStr = meta.length > 0 ? ` _(${meta.join(' | ')})_` : '';
      mdLines.push(`- [${check}] **${item.title.trim() || 'Untitled follow-up'}**${metaStr}`);
      if (item.notes.trim()) {
        mdLines.push(`  - Notes: ${item.notes.trim()}`);
      }
      if (item.linkedAttachmentIds.length > 0) {
        const linkedNames = item.linkedAttachmentIds
          .map((id) => diagramLookup.get(id))
          .filter(Boolean);
        if (linkedNames.length > 0) {
          mdLines.push(`  - Linked Diagrams: ${linkedNames.join('; ')}`);
        }
      }
    });
  }
  mdLines.push('');

  // Quote & Upgrade Handoff
  mdLines.push(
    `## Quote & Upgrade Recommendations — Handoff for Sales/Quoting (${report.quoteItems.length})`
  );
  mdLines.push(
    '> _Engineering handoff only (for quoting/sales team review; not final commercial pricing)._'
  );
  if (report.quoteHandoffSummary.trim()) {
    mdLines.push('');
    mdLines.push(`**Handoff Summary:** ${report.quoteHandoffSummary.trim()}`);
  }
  mdLines.push('');
  if (report.quoteItems.length === 0) {
    mdLines.push('_No equipment replacements or upgrade items recommended._');
  } else {
    mdLines.push(
      '| Equipment / Part | Model / SKU | Qty | Type | Urgency | Engineering Notes |'
    );
    mdLines.push('| --- | --- | --- | --- | --- | --- |');
    report.quoteItems.forEach((item) => {
      const esc = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ');
      mdLines.push(
        `| ${esc(item.equipmentName || 'TBD')} | ${esc(item.modelOrSku || '-')} | ${item.quantity} ${esc(item.unit || 'pcs')} | ${PROPOSAL_TYPE_LABELS[item.proposalType]} | ${URGENCY_LABELS[item.urgency]} | ${esc(item.engineeringNotes || '-')} |`
      );
    });
  }

  // =====================
  // 2. PLAIN TEXT FORMAT
  // =====================
  const txtLines: string[] = [];
  txtLines.push('============================================================');
  txtLines.push(`FIELD SERVICE REPORT: ${report.taskTitle || 'Untitled Service Visit'}`);
  txtLines.push('============================================================');
  txtLines.push(`Client:            ${report.clientName || 'N/A'}`);
  txtLines.push(
    `Project / List:    ${report.projectName || 'N/A'}${report.listName ? ` / ${report.listName}` : ''}`
  );
  if (report.siteLocation) {
    txtLines.push(`Site Location:     ${report.siteLocation}`);
  }
  txtLines.push(`ClickUp Task Ref:  ${taskRef}`);
  txtLines.push(`Technician:        ${report.technicianName || 'N/A'}`);
  txtLines.push(`Service Date/Time: ${report.serviceDate || 'N/A'} (${timeRange})`);
  txtLines.push(`Work Time Tracked: ${durationText}`);
  txtLines.push(`Service Status:    ${statusText}`);
  txtLines.push('');

  txtLines.push('------------------------------------------------------------');
  txtLines.push('1. SERVICE NOTES & TECHNICAL FINDINGS');
  txtLines.push('------------------------------------------------------------');
  txtLines.push(stripMarkdownToPlainText(report.summaryNotesMarkdown));
  txtLines.push('');

  txtLines.push('------------------------------------------------------------');
  txtLines.push(`2. ON-SITE SERVICE PHOTOS (${onsitePhotos.length})`);
  txtLines.push('------------------------------------------------------------');
  if (onsitePhotos.length === 0) {
    txtLines.push('None attached.');
  } else {
    onsitePhotos.forEach((photo, idx) => {
      txtLines.push(
        `  ${idx + 1}. ${photo.caption.trim() || 'No caption'} [${photo.fileName}, ${formatAttachmentSize(photo.sizeBytes)}]`
      );
    });
  }
  txtLines.push('');

  txtLines.push('------------------------------------------------------------');
  txtLines.push(
    `3. FLOOR PLANS & SYSTEM SCHEMATICS / 平面圖及線路圖 (${totalDiagrams})`
  );
  txtLines.push('------------------------------------------------------------');
  if (totalDiagrams === 0) {
    txtLines.push('None attached.');
  } else {
    if (floorPlans.length > 0) {
      txtLines.push('Floor Plans (平面圖):');
      floorPlans.forEach((fp, idx) => {
        txtLines.push(
          `  - ${getDiagramReferenceLabel(fp, idx)}: ${fp.caption.trim() || 'No description'} [${fp.fileName}]`
        );
      });
    }
    if (schematics.length > 0) {
      txtLines.push('System Schematics / Wiring Diagrams (線路圖):');
      schematics.forEach((sch, idx) => {
        txtLines.push(
          `  - ${getDiagramReferenceLabel(sch, idx)}: ${sch.caption.trim() || 'No description'} [${sch.fileName}]`
        );
      });
    }
  }
  txtLines.push('');

  txtLines.push('------------------------------------------------------------');
  txtLines.push(`4. FOLLOW-UP ACTIONS (${report.followUps.length})`);
  txtLines.push('------------------------------------------------------------');
  if (report.followUps.length === 0) {
    txtLines.push('No follow-up actions required.');
  } else {
    report.followUps.forEach((item, idx) => {
      const box = item.completed ? '[DONE]' : '[OPEN]';
      const meta = [
        item.priority ? `Priority: ${item.priority.toUpperCase()}` : '',
        item.assignee.trim() ? `Owner: ${item.assignee.trim()}` : '',
        item.dueDate.trim() ? `Due: ${item.dueDate.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      txtLines.push(
        `  ${idx + 1}. ${box} ${item.title.trim() || 'Untitled follow-up'}${meta ? ` (${meta})` : ''}`
      );
      if (item.notes.trim()) {
        txtLines.push(`     Notes: ${item.notes.trim()}`);
      }
      if (item.linkedAttachmentIds.length > 0) {
        const linkedNames = item.linkedAttachmentIds
          .map((id) => diagramLookup.get(id))
          .filter(Boolean);
        if (linkedNames.length > 0) {
          txtLines.push(`     Linked Diagrams: ${linkedNames.join('; ')}`);
        }
      }
    });
  }
  txtLines.push('');

  txtLines.push('------------------------------------------------------------');
  txtLines.push(
    `5. QUOTE & UPGRADE HANDOFF FOR SALES (${report.quoteItems.length})`
  );
  txtLines.push('(Engineering handoff notes only — not final pricing)');
  txtLines.push('------------------------------------------------------------');
  if (report.quoteHandoffSummary.trim()) {
    txtLines.push(`Handoff Summary: ${report.quoteHandoffSummary.trim()}`);
    txtLines.push('');
  }
  if (report.quoteItems.length === 0) {
    txtLines.push('No equipment or upgrade items recommended.');
  } else {
    report.quoteItems.forEach((item, idx) => {
      txtLines.push(
        `  ${idx + 1}. ${item.equipmentName || 'TBD'}${item.modelOrSku ? ` (${item.modelOrSku})` : ''} x ${item.quantity} ${item.unit || 'pcs'}`
      );
      txtLines.push(
        `     Type: ${PROPOSAL_TYPE_LABELS[item.proposalType]} | Urgency: ${URGENCY_LABELS[item.urgency]}`
      );
      if (item.engineeringNotes.trim()) {
        txtLines.push(`     Engineering Notes: ${item.engineeringNotes.trim()}`);
      }
    });
  }

  return {
    markdown: mdLines.join('\n').trim(),
    plainText: txtLines.join('\n').trim(),
    generatedAt: new Date().toISOString(),
  };
}
