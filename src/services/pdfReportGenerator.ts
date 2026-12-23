'use client';

import { jsPDF } from 'jspdf';
import { isPdfAttachment } from '@/lib/imageCompression';
import {
  extractClientName,
  extractClientReadyReportData,
} from '@/services/reportFormatter';
import type { PhotoAttachment, ServiceReport } from '@/types';

const COMPANY_NAME = 'Intersystem Controls Inc.';
const COMPANY_SUBTITLE = 'AV & Controls Field Service Report';

const LOGO_CANDIDATE_URLS = [
  '/intersystem-controls-logo.png',
  '/intersystem-controls-logo.svg',
];

interface LoadedRasterImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

async function rasterizeImageUrlToPng(
  url: string
): Promise<LoadedRasterImage | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;

    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await loadImageElement(objectUrl);
      const naturalW = img.naturalWidth || img.width || 220;
      const naturalH = img.naturalHeight || img.height || 56;
      const scale = naturalW >= 800 ? 1 : 2;

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(naturalW * scale));
      canvas.height = Math.max(1, Math.round(naturalH * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      return {
        dataUrl: canvas.toDataURL('image/png'),
        format: 'PNG',
        width: naturalW,
        height: naturalH,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

async function loadCompanyLogo(): Promise<LoadedRasterImage | null> {
  for (const url of LOGO_CANDIDATE_URLS) {
    const loaded = await rasterizeImageUrlToPng(url);
    if (loaded) return loaded;
  }
  return null;
}

async function preparePhotoForPdf(
  photo: PhotoAttachment
): Promise<LoadedRasterImage | null> {
  if (!photo.dataUrl) return null;
  try {
    const img = await loadImageElement(photo.dataUrl);
    const width = img.naturalWidth || img.width || 800;
    const height = img.naturalHeight || img.height || 600;

    if (photo.dataUrl.startsWith('data:image/jpeg')) {
      return { dataUrl: photo.dataUrl, format: 'JPEG', width, height };
    }
    if (photo.dataUrl.startsWith('data:image/png')) {
      return { dataUrl: photo.dataUrl, format: 'PNG', width, height };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.85),
      format: 'JPEG',
      width,
      height,
    };
  } catch {
    return null;
  }
}

function buildPdfFileName(report: ServiceReport): string {
  const rawSlugSource =
    report.clientName.trim() ||
    extractClientName(report.taskTitle, report.technicianName) ||
    'visit';
  const slug = rawSlugSource
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const datePart =
    report.serviceDate.trim() || new Date().toISOString().slice(0, 10);
  return `Intersystem-Service-Report-${slug || 'visit'}-${datePart}.pdf`;
}

/**
 * Builds a clean, filename-safe ClickUp attachment name for the generated PDF:
 * "{clientName} - Service Report - {date}.pdf"
 */
export function buildClickUpReportPdfFileName(report: ServiceReport): string {
  const rawClient =
    extractClientName(report.clientName, report.technicianName) ||
    report.clientName.trim() ||
    extractClientName(report.taskTitle, report.technicianName) ||
    'Client';
  const safeClient =
    rawClient
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/[^a-zA-Z0-9 ._-]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'Client';
  const fallbackDate = new Date().toISOString().slice(0, 10);
  const safeDate =
    (report.serviceDate.trim() || fallbackDate).replace(/[^0-9-]+/g, '') ||
    fallbackDate;
  return `${safeClient} - Service Report - ${safeDate}.pdf`;
}

function formatSectionHeadingTitle(rawUpper: string): string {
  const lower = rawUpper.toLowerCase();
  if (lower.includes('key findings')) return 'Key Findings & Troubleshooting';
  if (lower.includes('equipment summary')) return 'Equipment Summary';
  if (lower.includes('actions taken')) return 'Actions Taken';
  if (lower.includes('testing')) return 'Testing, Verification & Handover';
  if (lower.includes('follow-up')) return 'Follow-Up Action Items';
  return rawUpper
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export interface GeneratedPdfReport {
  blob: Blob;
  filename: string;
}

/**
 * Generates a client-ready PDF service report branded for Intersystem Controls Inc.
 * Runs 100% client-side with zero server dependencies.
 */
export async function generateClientReadyServiceReportPdf(
  report: ServiceReport
): Promise<GeneratedPdfReport> {
  const data = extractClientReadyReportData(report, {
    includeAttachmentsIndex: false,
  });

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 612pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 792pt
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 54;

  // Color palette (Industrial Precision Navy + Royal Blue)
  const slate900: [number, number, number] = [15, 23, 42];
  const slate700: [number, number, number] = [51, 65, 85];
  const slate500: [number, number, number] = [100, 116, 139];
  const slate200: [number, number, number] = [226, 232, 240];
  const slate50: [number, number, number] = [248, 250, 252];
  const blue700: [number, number, number] = [29, 78, 216];

  let cursorY = 0;

  const ensureSpace = (neededPt: number) => {
    if (cursorY + neededPt > bottomLimit) {
      doc.addPage();
      cursorY = 48;
    }
  };

  // --- TOP BRAND ACCENT BAR ---
  doc.setFillColor(...slate900);
  doc.rect(0, 0, pageWidth, 8, 'F');
  doc.setFillColor(...blue700);
  doc.rect(0, 0, pageWidth * 0.36, 8, 'F');

  cursorY = 26;

  // --- COMPANY HEADER WITH LOGO ---
  const logo = await loadCompanyLogo();
  const headerTopY = cursorY;

  if (logo) {
    const maxLogoH = 38;
    const maxLogoW = 190;
    const ratio = Math.min(maxLogoW / logo.width, maxLogoH / logo.height);
    const drawW = logo.width * ratio;
    const drawH = logo.height * ratio;
    const drawY = headerTopY + (maxLogoH - drawH) / 2;
    doc.addImage(logo.dataUrl, logo.format, marginX, drawY, drawW, drawH);

    // If the logo is compact/square (e.g. an icon-only PNG), print company name next to it
    if (drawW / drawH < 2.2) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(...slate900);
      doc.text(COMPANY_NAME, marginX + drawW + 10, headerTopY + 16);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...slate500);
      doc.text(COMPANY_SUBTITLE, marginX + drawW + 10, headerTopY + 29);
    }
  } else {
    // Clean drawn fallback emblem if no logo asset loads
    doc.setFillColor(...blue700);
    doc.roundedRect(marginX, headerTopY, 34, 34, 6, 6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text('IC', marginX + 17, headerTopY + 22, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...slate900);
    doc.text(COMPANY_NAME, marginX + 44, headerTopY + 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...slate500);
    doc.text(COMPANY_SUBTITLE, marginX + 44, headerTopY + 28);
  }

  // Right-aligned Document Title & Date
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...slate900);
  doc.text('SERVICE REPORT', pageWidth - marginX, headerTopY + 16, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...blue700);
  doc.text(
    `${COMPANY_NAME}  |  ${data.date}`,
    pageWidth - marginX,
    headerTopY + 30,
    { align: 'right' }
  );

  cursorY = headerTopY + 48;
  doc.setDrawColor(...slate200);
  doc.setLineWidth(1);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  cursorY += 16;

  // --- METADATA SUMMARY CARD ---
  const metaRows: Array<{
    leftLabel: string;
    leftValue: string;
    rightLabel: string;
    rightValue: string;
  }> = [
    {
      leftLabel: 'DATE',
      leftValue: data.date,
      rightLabel: 'TIME',
      rightValue: data.time12Hour,
    },
    {
      leftLabel: 'PREPARED BY',
      leftValue: data.preparedBy,
      rightLabel: 'STATUS',
      rightValue: data.statusLabel,
    },
  ];

  const colGap = 18;
  const halfW = (contentWidth - colGap - 28) / 2;
  const clientLines = doc.splitTextToSize(
    data.clientProject,
    contentWidth - 28
  ) as string[];
  const locationLines = doc.splitTextToSize(
    data.location,
    contentWidth - 28
  ) as string[];

  const cardHeight =
    14 +
    metaRows.length * 30 +
    14 +
    clientLines.length * 13 +
    18 +
    locationLines.length * 13 +
    12;

  doc.setFillColor(...slate50);
  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.75);
  doc.roundedRect(marginX, cursorY, contentWidth, cardHeight, 6, 6, 'FD');

  let metaY = cursorY + 18;
  const leftX = marginX + 14;
  const rightX = marginX + 14 + halfW + colGap;

  for (const row of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...slate500);
    doc.text(row.leftLabel, leftX, metaY);
    doc.text(row.rightLabel, rightX, metaY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...slate900);
    doc.text(row.leftValue, leftX, metaY + 13);
    doc.text(row.rightValue, rightX, metaY + 13);

    metaY += 30;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...slate500);
  doc.text('CLIENT / PROJECT', leftX, metaY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...slate900);
  doc.text(clientLines, leftX, metaY + 13);
  metaY += 16 + clientLines.length * 13;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...slate500);
  doc.text('LOCATION', leftX, metaY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...slate700);
  doc.text(locationLines, leftX, metaY + 13);

  cursorY += cardHeight + 22;

  // --- STRUCTURED REPORT SECTIONS ---
  for (const section of data.sections) {
    if (section.title.toUpperCase().includes('ATTACHMENTS')) continue;

    const headingText = formatSectionHeadingTitle(section.title);
    ensureSpace(46);

    // Section heading + blue accent bar
    doc.setFillColor(...blue700);
    doc.rect(marginX, cursorY - 10, 3, 13, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...slate900);
    doc.text(headingText, marginX + 9, cursorY);

    cursorY += 6;
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.6);
    doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
    cursorY += 15;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.75);
    doc.setTextColor(...slate700);

    for (const item of section.items) {
      const wrapped = doc.splitTextToSize(item, contentWidth - 16) as string[];
      const blockH = wrapped.length * 14 + 5;
      ensureSpace(blockH);

      // Clean bullet dot + hanging indent
      doc.setFillColor(...blue700);
      doc.circle(marginX + 5, cursorY - 3.2, 1.8, 'F');

      // Bold category prefix (e.g., "Audio / DSP: ...") cleanly if present
      const colonMatch = /^([^:]{2,40}:)\s+(.+)$/.exec(item);
      if (colonMatch && colonMatch[1] && colonMatch[2] && wrapped.length === 1) {
        const prefix = `${colonMatch[1]} `;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...slate900);
        doc.text(prefix, marginX + 14, cursorY);
        const prefixW = doc.getTextWidth(prefix);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...slate700);
        doc.text(colonMatch[2], marginX + 14 + prefixW, cursorY);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...slate700);
        doc.text(wrapped, marginX + 14, cursorY);
      }

      cursorY += blockH;
    }

    cursorY += 12;
  }

  // --- ON-SITE PHOTOS & TECHNICAL DIAGRAMS ---
  const onsitePhotos = report.photos.filter(
    (p) => p.category === 'onsite_photo'
  );
  const diagrams = report.photos.filter(
    (p) => p.category === 'floor_plan' || p.category === 'system_schematic'
  );

  if (onsitePhotos.length > 0) {
    ensureSpace(190);
    doc.setFillColor(...blue700);
    doc.rect(marginX, cursorY - 10, 3, 13, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...slate900);
    doc.text('On-Site Service Photos', marginX + 9, cursorY);
    cursorY += 6;
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.6);
    doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
    cursorY += 14;

    const gap = 14;
    const cellW = (contentWidth - gap) / 2;
    const imgBoxH = 152;
    const captionH = 28;
    const rowTotalH = imgBoxH + captionH + 14;

    for (let i = 0; i < onsitePhotos.length; i += 2) {
      ensureSpace(rowTotalH);
      const pair = onsitePhotos.slice(i, i + 2);

      for (let col = 0; col < pair.length; col += 1) {
        const photo = pair[col];
        if (!photo) continue;
        const cellX = marginX + col * (cellW + gap);
        const prepared = await preparePhotoForPdf(photo);

        doc.setFillColor(...slate50);
        doc.setDrawColor(...slate200);
        doc.setLineWidth(0.6);
        doc.roundedRect(cellX, cursorY, cellW, imgBoxH, 5, 5, 'FD');

        if (prepared) {
          const pad = 6;
          const availW = cellW - pad * 2;
          const availH = imgBoxH - pad * 2;
          const scale = Math.min(
            availW / prepared.width,
            availH / prepared.height
          );
          const drawW = prepared.width * scale;
          const drawH = prepared.height * scale;
          const drawX = cellX + (cellW - drawW) / 2;
          const drawY = cursorY + (imgBoxH - drawH) / 2;
          doc.addImage(
            prepared.dataUrl,
            prepared.format,
            drawX,
            drawY,
            drawW,
            drawH
          );
        }

        const captionText =
          photo.caption.trim() || `On-Site Photo #${i + col + 1}`;
        const capLines = doc
          .splitTextToSize(captionText, cellW - 4)
          .slice(0, 2) as string[];
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...slate700);
        doc.text(capLines, cellX + 2, cursorY + imgBoxH + 12);
      }

      cursorY += rowTotalH;
    }

    cursorY += 6;
  }

  if (diagrams.length > 0) {
    ensureSpace(120);
    doc.setFillColor(...blue700);
    doc.rect(marginX, cursorY - 10, 3, 13, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...slate900);
    doc.text('Floor Plans & System Schematics', marginX + 9, cursorY);
    cursorY += 6;
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.6);
    doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
    cursorY += 14;

    const boxH = 240;
    const blockTotalH = boxH + 38;
    const red600: [number, number, number] = [220, 38, 38];

    for (let i = 0; i < diagrams.length; i += 1) {
      const diagram = diagrams[i];
      if (!diagram) continue;

      const typeLabel =
        diagram.category === 'floor_plan' ? 'Floor Plan' : 'System Schematic';
      const titleText = diagram.label?.trim()
        ? `${typeLabel}: ${diagram.label.trim()}`
        : `${typeLabel} #${i + 1}`;

      if (isPdfAttachment(diagram)) {
        const cardH = diagram.caption.trim() ? 66 : 52;
        ensureSpace(cardH + 16);

        doc.setFillColor(...slate50);
        doc.setDrawColor(...slate200);
        doc.setLineWidth(0.75);
        doc.roundedRect(marginX, cursorY, contentWidth, cardH, 6, 6, 'FD');

        // PDF badge pill
        doc.setFillColor(...red600);
        doc.roundedRect(marginX + 12, cursorY + 12, 34, 20, 4, 4, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.text('PDF', marginX + 29, cursorY + 25, { align: 'center' });

        const textX = marginX + 56;
        const sizeLabel =
          diagram.sizeBytes >= 1024 * 1024
            ? `${(diagram.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(diagram.sizeBytes / 1024))} KB`;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...slate900);
        doc.text(titleText, textX, cursorY + 20);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...slate500);
        doc.text(
          `${diagram.fileName} (${sizeLabel}) — Attached separately as a PDF reference file`,
          textX,
          cursorY + 34
        );

        if (diagram.caption.trim()) {
          const capLine = doc
            .splitTextToSize(diagram.caption.trim(), contentWidth - 68)
            .slice(0, 1) as string[];
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(...slate700);
          doc.text(capLine, textX, cursorY + 49);
        }

        cursorY += cardH + 12;
        continue;
      }

      ensureSpace(blockTotalH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...slate900);
      doc.text(titleText, marginX, cursorY);
      cursorY += 8;

      doc.setFillColor(...slate50);
      doc.setDrawColor(...slate200);
      doc.setLineWidth(0.6);
      doc.roundedRect(marginX, cursorY, contentWidth, boxH, 5, 5, 'FD');

      const prepared = await preparePhotoForPdf(diagram);
      if (prepared) {
        const pad = 8;
        const availW = contentWidth - pad * 2;
        const availH = boxH - pad * 2;
        const scale = Math.min(
          availW / prepared.width,
          availH / prepared.height
        );
        const drawW = prepared.width * scale;
        const drawH = prepared.height * scale;
        const drawX = marginX + (contentWidth - drawW) / 2;
        const drawY = cursorY + (boxH - drawH) / 2;
        doc.addImage(
          prepared.dataUrl,
          prepared.format,
          drawX,
          drawY,
          drawW,
          drawH
        );
      }

      cursorY += boxH + 12;
      if (diagram.caption.trim()) {
        const noteLines = doc
          .splitTextToSize(diagram.caption.trim(), contentWidth)
          .slice(0, 2) as string[];
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...slate700);
        doc.text(noteLines, marginX, cursorY);
        cursorY += noteLines.length * 11 + 8;
      } else {
        cursorY += 8;
      }
    }
  }

  // --- RUNNING FOOTER ON EVERY PAGE ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.5);
    doc.line(marginX, pageHeight - 36, pageWidth - marginX, pageHeight - 36);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...slate500);
    doc.text(`${COMPANY_NAME}  ·  Service Report`, marginX, pageHeight - 22);
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 22,
      { align: 'right' }
    );
  }

  const filename = buildPdfFileName(report);
  const blob = doc.output('blob');
  return { blob, filename };
}

/**
 * Generates and downloads a client-ready PDF service report branded for
 * Intersystem Controls Inc.
 */
export async function exportClientReadyServiceReportPdf(
  report: ServiceReport
): Promise<string> {
  const { blob, filename } = await generateClientReadyServiceReportPdf(report);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return filename;
}
