import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import {
  DEFAULT_SENDER_EMAIL,
  isValidEmailAddress,
  normalizeEmail,
  parseAndValidateEmailList,
} from '@/lib/emailUtils';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface NormalizedEmailPayload {
  to: string[];
  cc: string[];
  from: string;
  replyTo: string;
  subject: string;
  body: string;
  pdfBuffer: Buffer | null;
  filename: string;
}

function sanitizePdfFilename(raw: string | null | undefined): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/(^-|-$)/g, '');
  if (!cleaned) return 'Intersystem-Service-Report.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

async function parseIncomingRequest(request: Request): Promise<
  | { ok: true; payload: NormalizedEmailPayload }
  | { ok: false; status: number; error: string }
> {
  const contentType = request.headers.get('content-type') || '';

  let rawTo: string | string[] | undefined;
  let rawCc: string | string[] | undefined;
  let rawFrom = '';
  let rawReplyTo = '';
  let rawSubject = '';
  let rawBody = '';
  let rawFilename = '';
  let pdfBuffer: Buffer | null = null;

  if (contentType.toLowerCase().includes('multipart/form-data')) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return {
        ok: false,
        status: 400,
        error: 'Invalid multipart/form-data request payload.',
      };
    }

    const toEntries = formData
      .getAll('to')
      .filter((v): v is string => typeof v === 'string');
    const ccEntries = formData
      .getAll('cc')
      .filter((v): v is string => typeof v === 'string');

    rawTo = toEntries.length === 1 ? toEntries[0] : toEntries;
    rawCc = ccEntries.length === 1 ? ccEntries[0] : ccEntries;
    rawFrom = String(formData.get('from') ?? '');
    rawReplyTo = String(formData.get('replyTo') ?? '');
    rawSubject = String(formData.get('subject') ?? '');
    rawBody = String(formData.get('body') ?? '');
    rawFilename = String(formData.get('filename') ?? '');

    const pdfField = formData.get('pdfFile');
    if (pdfField instanceof Blob && pdfField.size > 0) {
      const arrayBuffer = await pdfField.arrayBuffer();
      pdfBuffer = Buffer.from(arrayBuffer);
      if (!rawFilename && 'name' in pdfField && typeof pdfField.name === 'string') {
        rawFilename = pdfField.name;
      }
    }
  } else {
    let json: Record<string, unknown>;
    try {
      json = (await request.json()) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        status: 400,
        error: 'Invalid JSON request payload.',
      };
    }

    if (typeof json.to === 'string' || Array.isArray(json.to)) {
      rawTo = json.to as string | string[];
    }
    if (typeof json.cc === 'string' || Array.isArray(json.cc)) {
      rawCc = json.cc as string | string[];
    }
    rawFrom = typeof json.from === 'string' ? json.from : '';
    rawReplyTo = typeof json.replyTo === 'string' ? json.replyTo : '';
    rawSubject = typeof json.subject === 'string' ? json.subject : '';
    rawBody = typeof json.body === 'string' ? json.body : '';
    rawFilename = typeof json.filename === 'string' ? json.filename : '';

    if (typeof json.pdfBase64 === 'string' && json.pdfBase64.trim()) {
      const base64Clean = json.pdfBase64.replace(
        /^data:application\/pdf;base64,/i,
        ''
      );
      pdfBuffer = Buffer.from(base64Clean, 'base64');
    }
  }

  const parsedTo = parseAndValidateEmailList(rawTo);
  if (parsedTo.invalid.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Invalid To email address(es): ${parsedTo.invalid.join(', ')}`,
    };
  }
  if (parsedTo.valid.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'At least one valid To recipient email address is required.',
    };
  }

  const parsedCc = parseAndValidateEmailList(rawCc);
  if (parsedCc.invalid.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Invalid CC email address(es): ${parsedCc.invalid.join(', ')}`,
    };
  }

  // Deduplicate CC against To so recipients do not receive duplicates
  const toSet = new Set(parsedTo.valid);
  const dedupedCc = parsedCc.valid.filter((addr) => !toSet.has(addr));

  const trimmedFrom = rawFrom.trim();
  const trimmedReplyTo = rawReplyTo.trim();

  if (trimmedFrom && !isValidEmailAddress(trimmedFrom)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid From email address: ${trimmedFrom}`,
    };
  }
  if (trimmedReplyTo && !isValidEmailAddress(trimmedReplyTo)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid Reply-To email address: ${trimmedReplyTo}`,
    };
  }

  const normalizedFrom = trimmedFrom
    ? normalizeEmail(trimmedFrom)
    : DEFAULT_SENDER_EMAIL;
  const normalizedReplyTo = trimmedReplyTo
    ? normalizeEmail(trimmedReplyTo)
    : normalizedFrom;

  const subject =
    rawSubject.trim() || 'Intersystem Controls Inc. - Service Report';
  const body =
    rawBody.trim() || 'Please find the attached service report PDF.';
  const filename = sanitizePdfFilename(rawFilename);

  return {
    ok: true,
    payload: {
      to: parsedTo.valid,
      cc: dedupedCc,
      from: normalizedFrom,
      replyTo: normalizedReplyTo,
      subject,
      body,
      pdfBuffer,
      filename,
    },
  };
}

async function sendViaResend(
  apiKey: string,
  payload: NormalizedEmailPayload
): Promise<{ messageId: string }> {
  const configuredFrom = process.env.EMAIL_FROM?.trim();
  const senderAddress = configuredFrom || payload.from;

  const resendBody: Record<string, unknown> = {
    from: senderAddress,
    to: payload.to,
    reply_to: payload.replyTo,
    subject: payload.subject,
    text: payload.body,
  };

  if (payload.cc.length > 0) {
    resendBody.cc = payload.cc;
  }

  if (payload.pdfBuffer) {
    resendBody.attachments = [
      {
        filename: payload.filename,
        content: payload.pdfBuffer.toString('base64'),
      },
    ];
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(resendBody),
    cache: 'no-store',
  });

  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    message?: string;
    error?: { message?: string } | string;
  };

  if (!response.ok) {
    const providerMsg =
      (typeof data.message === 'string' && data.message) ||
      (typeof data.error === 'string' && data.error) ||
      (typeof data.error === 'object' && data.error?.message) ||
      `Resend API returned HTTP ${response.status}.`;
    throw new Error(providerMsg);
  }

  return { messageId: data.id || `resend-${Date.now()}` };
}

async function sendViaSmtp(
  payload: NormalizedEmailPayload
): Promise<{ messageId: string }> {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) {
    throw new Error('SMTP_HOST is not configured.');
  }

  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const secure =
    process.env.SMTP_SECURE === 'true' ||
    (process.env.SMTP_SECURE !== 'false' && port === 465);
  const user = (process.env.SMTP_USER || process.env.SMTP_USERNAME || '').trim();
  const pass = (process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '').trim();

  if (!user || !pass) {
    const missing = [
      !user ? 'SMTP_USER' : null,
      !pass ? 'SMTP_PASS' : null,
    ].filter(Boolean);
    throw new Error(
      `Missing ${missing.join(' and ')} in Vercel Production environment variables (SMTP_HOST is set to ${host}).`
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure && port === 587,
    auth: { user, pass },
    tls: {
      minVersion: 'TLSv1.2',
    },
  });

  const configuredFrom = process.env.EMAIL_FROM?.trim();
  const senderAddress = configuredFrom || payload.from;

  const info = await transporter.sendMail({
    from: senderAddress,
    replyTo: payload.replyTo,
    to: payload.to,
    ...(payload.cc.length > 0 ? { cc: payload.cc } : {}),
    subject: payload.subject,
    text: payload.body,
    ...(payload.pdfBuffer
      ? {
          attachments: [
            {
              filename: payload.filename,
              content: payload.pdfBuffer,
              contentType: 'application/pdf',
            },
          ],
        }
      : {}),
  });

  return { messageId: info.messageId || `smtp-${Date.now()}` };
}

export async function POST(request: Request) {
  const parsed = await parseIncomingRequest(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { success: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const { payload } = parsed;
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();

  if (!resendApiKey && !smtpHost) {
    return NextResponse.json(
      {
        success: false,
        code: 'EMAIL_NOT_CONFIGURED',
        error:
          'Server email delivery is not configured yet (set RESEND_API_KEY or SMTP_HOST in Vercel). Use "Open in Email App" below to send from your mail client.',
      },
      { status: 503 }
    );
  }

  try {
    const result = resendApiKey
      ? await sendViaResend(resendApiKey, payload)
      : await sendViaSmtp(payload);

    return NextResponse.json({
      success: true,
      messageId: result.messageId,
      recipients: {
        to: payload.to,
        cc: payload.cc,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to send report email.';
    console.error('[email/send-report] Delivery failed:', message);
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 502 }
    );
  }
}
