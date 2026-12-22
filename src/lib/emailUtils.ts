export const DEFAULT_ADMIN_EMAIL = 'rayan.javier@intersystemcontrols.com';
export const DEFAULT_SENDER_EMAIL = 'jacky@intersystemcontrols.com';
export const EMAIL_RECIPIENTS_STORAGE_KEY = 'psrd_email_recipients_v1';

const EMAIL_PATTERN = /^[^\s@<>(),;:"'[\]\\]+@[^\s@<>(),;:"'[\]\\]+\.[^\s@<>(),;:"'[\]\\]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmailAddress(raw: string): boolean {
  const value = normalizeEmail(raw);
  if (!value || value.length > 254) return false;
  return EMAIL_PATTERN.test(value);
}

/**
 * Splits a comma/semicolon/newline-separated string or array of email strings
 * into deduplicated, normalized email entries and tracks any invalid addresses.
 */
export function parseAndValidateEmailList(
  input: string | string[] | null | undefined
): { valid: string[]; invalid: string[] } {
  const rawEntries: string[] = [];

  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        rawEntries.push(...item.split(/[,;\n]+/));
      }
    }
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string') {
              rawEntries.push(...item.split(/[,;\n]+/));
            }
          }
        } else {
          rawEntries.push(...trimmed.split(/[,;\n]+/));
        }
      } catch {
        rawEntries.push(...trimmed.split(/[,;\n]+/));
      }
    } else {
      rawEntries.push(...trimmed.split(/[,;\n]+/));
    }
  }

  const seenValid = new Set<string>();
  const seenInvalid = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const entry of rawEntries) {
    const cleaned = entry.trim();
    if (!cleaned) continue;
    const normalized = normalizeEmail(cleaned);
    if (isValidEmailAddress(normalized)) {
      if (!seenValid.has(normalized)) {
        seenValid.add(normalized);
        valid.push(normalized);
      }
    } else if (!seenInvalid.has(cleaned)) {
      seenInvalid.add(cleaned);
      invalid.push(cleaned);
    }
  }

  return { valid, invalid };
}

/**
 * Formats a concise human-readable confirmation summary for emailed recipients,
 * e.g. "rayan.javier@intersystemcontrols.com (+1 CC)".
 */
export function formatRecipientsConfirmation(
  to: string[],
  cc: string[]
): string {
  const toSummary = to.join(', ');
  if (cc.length === 0) {
    return toSummary;
  }
  return `${toSummary} (+${cc.length} CC)`;
}

/**
 * Builds a mailto: URL populated with To, CC, Subject, and clean plain-text Body.
 */
export function buildMailtoFallbackUrl(params: {
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
}): string {
  const toSegment = params.to.map((e) => encodeURIComponent(e)).join(',');
  const queryParts: string[] = [];
  const ccList = (params.cc ?? []).filter(Boolean);
  if (ccList.length > 0) {
    queryParts.push(`cc=${encodeURIComponent(ccList.join(','))}`);
  }
  queryParts.push(`subject=${encodeURIComponent(params.subject)}`);
  // Truncate very long bodies safely for mailto: URL limits (~1800 chars)
  const safeBody =
    params.body.length > 1800
      ? `${params.body.slice(0, 1740).trimEnd()}\n\n[Truncated for mail app URL limit - paste full report or attach exported PDF.]`
      : params.body;
  queryParts.push(`body=${encodeURIComponent(safeBody)}`);
  return `mailto:${toSegment}?${queryParts.join('&')}`;
}
