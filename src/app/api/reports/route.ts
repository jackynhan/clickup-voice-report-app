import { NextRequest, NextResponse } from 'next/server';
import { formatServiceReport } from '@/services/reportFormatter';
import type { ServiceReport } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      status: 'ok',
      storageStrategy: 'client-indexeddb',
      clickUpWriteBack: false,
      note: 'Vercel serverless storage is ephemeral. Reports and compressed attachments persist locally via client IndexedDB; this endpoint validates and formats reports for export or future cloud repository hooks.',
    },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  let report: Partial<ServiceReport>;
  try {
    report = (await request.json()) as Partial<ServiceReport>;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON report payload.' },
      { status: 400 }
    );
  }

  if (!report.taskTitle && !report.summaryNotesMarkdown && !report.clientName) {
    return NextResponse.json(
      {
        error:
          'Report must include at least a task title, client name, or service notes.',
      },
      { status: 400 }
    );
  }

  const normalized: ServiceReport = {
    id: report.id || `rpt-${Date.now()}`,
    taskId: report.taskId ?? null,
    taskCustomId: report.taskCustomId,
    taskTitle: report.taskTitle ?? 'Untitled Service Report',
    projectName: report.projectName ?? '',
    listName: report.listName ?? '',
    clientName: report.clientName ?? '',
    siteLocation: report.siteLocation ?? '',
    technicianName: report.technicianName ?? '',
    serviceDate: report.serviceDate ?? new Date().toISOString().slice(0, 10),
    startTime: report.startTime ?? '',
    endTime: report.endTime ?? '',
    workDurationMinutes: Number(report.workDurationMinutes ?? 0),
    serviceStatus: report.serviceStatus ?? 'completed',
    summaryNotesMarkdown: report.summaryNotesMarkdown ?? '',
    rawTranscript: report.rawTranscript,
    speechLang: report.speechLang ?? 'en-US',
    photos: Array.isArray(report.photos) ? report.photos : [],
    followUps: Array.isArray(report.followUps) ? report.followUps : [],
    quoteItems: Array.isArray(report.quoteItems) ? report.quoteItems : [],
    quoteHandoffSummary: report.quoteHandoffSummary ?? '',
    postedToClickUpAt: report.postedToClickUpAt,
    uploadedClickUpAttachmentIds: Array.isArray(
      report.uploadedClickUpAttachmentIds
    )
      ? report.uploadedClickUpAttachmentIds
      : undefined,
    clickUpStatusUpdatedTo: report.clickUpStatusUpdatedTo,
    createdAt: report.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const formatted = formatServiceReport(normalized);

  return NextResponse.json(
    {
      id: normalized.id,
      formatted,
      persistedRemotely: false,
      storageStrategy: 'client-indexeddb',
    },
    { status: 200 }
  );
}
