import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_SENDER_EMAIL,
  isValidEmailAddress,
  normalizeEmail,
  parseAndValidateEmailList,
} from '@/lib/emailUtils';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DEFAULT_RESEND_FROM =
  'P.S.R.D. Report Generator <onboarding@resend.dev>';
const DEFAULT_PDF_FILENAME = 'Intersystem-Service-Report.pdf';

function sanitizePdfFilename(raw: string | null | undefined): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/(^-|-$)/g, '');
  if (!cleaned) return DEFAULT_PDF_FILENAME;
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export async function POST(request: Request) {
  try {
    // 1. Environment check (strictly server-side; never log or expose RESEND_API_KEY)
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_NOT_CONFIGURED',
          error: 'RESEND_API_KEY is not configured on the server.',
        },
        { status: 503 }
      );
    }

    const fromAddress =
      process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_RESEND_FROM;

    // 2. Parse & validate multipart/form-data
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid multipart/form-data request payload.',
        },
        { status: 400 }
      );
    }

    const toEntries = formData
      .getAll('to')
      .filter((v): v is string => typeof v === 'string');
    const ccEntries = formData
      .getAll('cc')
      .filter((v): v is string => typeof v === 'string');

    const rawTo = toEntries.length === 1 ? toEntries[0] : toEntries;
    const rawCc = ccEntries.length === 1 ? ccEntries[0] : ccEntries;

    const { valid: parsedTo } = parseAndValidateEmailList(rawTo);
    const toList = parsedTo.length > 0 ? parsedTo : [DEFAULT_ADMIN_EMAIL];

    const toSet = new Set(toList);
    const { valid: parsedCc } = parseAndValidateEmailList(rawCc);
    const ccList = parsedCc.filter((addr) => !toSet.has(addr));

    const rawReplyTo = String(
      formData.get('replyTo') ?? formData.get('from') ?? ''
    ).trim();
    const replyTo =
      rawReplyTo && isValidEmailAddress(rawReplyTo)
        ? normalizeEmail(rawReplyTo)
        : DEFAULT_SENDER_EMAIL;

    const subject = String(formData.get('subject') ?? '').trim();
    const body = String(formData.get('body') ?? '').trim();

    if (!subject) {
      return NextResponse.json(
        { success: false, error: 'Email subject is required.' },
        { status: 400 }
      );
    }

    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Email body is required.' },
        { status: 400 }
      );
    }

    const pdfField = formData.get('pdfFile');
    if (!(pdfField instanceof Blob) || pdfField.size === 0) {
      return NextResponse.json(
        { success: false, error: 'A valid PDF attachment (pdfFile) is required.' },
        { status: 400 }
      );
    }

    const rawFilename =
      String(formData.get('filename') ?? '').trim() ||
      ('name' in pdfField && typeof pdfField.name === 'string'
        ? pdfField.name
        : '');
    const filename = sanitizePdfFilename(rawFilename);

    // 3. Convert main report PDF + any extra PDF floor plans/schematics to Buffers
    const buffer = Buffer.from(await pdfField.arrayBuffer());
    const attachments: Array<{ filename: string; content: Buffer }> = [
      {
        filename,
        content: buffer,
      },
    ];

    const usedNames = new Set<string>([filename.toLowerCase()]);
    const extraPdfEntries = formData.getAll('extraPdfFiles');
    for (let i = 0; i < extraPdfEntries.length; i += 1) {
      const entry = extraPdfEntries[i];
      if (!(entry instanceof Blob) || entry.size === 0) continue;
      const entryName =
        'name' in entry && typeof entry.name === 'string' && entry.name.trim()
          ? entry.name.trim()
          : `reference-diagram-${i + 1}.pdf`;
      let safeName = sanitizePdfFilename(entryName);
      if (usedNames.has(safeName.toLowerCase())) {
        safeName = safeName.replace(/\.pdf$/i, `-${i + 1}.pdf`);
      }
      usedNames.add(safeName.toLowerCase());
      attachments.push({
        filename: safeName,
        content: Buffer.from(await entry.arrayBuffer()),
      });
    }

    const resend = new Resend(apiKey);

    const { data, error } = await resend.emails.send({
      from: fromAddress,
      to: toList,
      ...(ccList.length > 0 ? { cc: ccList } : {}),
      replyTo,
      subject,
      text: body,
      attachments,
    });

    if (error) {
      console.error('[email/send-report] Resend API error:', error.message);
      return NextResponse.json(
        {
          success: false,
          error: error.message || 'Failed to send email via Resend.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      messageId: data?.id,
      recipients: {
        to: toList,
        cc: ccList,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected error sending email.';
    console.error('[email/send-report] Unexpected error:', message);
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
