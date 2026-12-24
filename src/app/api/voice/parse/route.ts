import { NextRequest, NextResponse } from 'next/server';
import {
  buildStrictReportBodyMarkdown,
  calculateDurationMinutes,
  to12HourTime,
} from '@/services/reportFormatter';
import type {
  FollowUpType,
  ParsedFollowUpItem,
  VoiceParseRequest,
  VoiceParseResponse,
} from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const GEMINI_FALLBACK_MODELS = [
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
];
const TRANSIENT_RETRY_DELAYS_MS = [800];
const MAX_TASK_DESCRIPTION_CHARS = 1500;

const SYSTEM_PROMPT = `You are a senior AV & ELV field service documentation specialist.
A field technician will give you a single "whole story" voice dictation or raw text note covering their entire site visit from start to finish.
Automatically detect the input language (including English, mixed-language dictation, or non-English notes) without needing any language parameter.

Summarize and map the story into thorough, technician-grade, natural professional English suitable for a client-facing AV field service report. Every field in your JSON response MUST be written strictly in English with zero non-English or Chinese characters.
Preserve all specific rooms/zones, device models, wiring/network findings, troubleshooting steps, symptoms, root causes, and verification results from the transcript. Do NOT over-summarize multi-zone visits into terse or generic one-liners—document each room/zone and technical step clearly.
Use taskDescription only as background context (original complaint, scheduled scope, site/device notes). Base reported work performed, findings, and resolutions primarily on the technician's voice transcript.

Return STRICT JSON ONLY (no markdown code fences) matching this exact schema:
{
  "projectName": "Concise 2-8 word summary of the rooms, zones, or systems serviced (e.g., Basement Theatre, Gym & Master Bedroom AV). Never include the client name, technician name, ClickUp boilerplate (like General Service Calls), or tags. Return empty string if unclear.",
  "serviceDate": "YYYY-MM-DD or null if not mentioned in the story",
  "startTime": "12-hour format h:mm AM/PM (e.g., 2:00 PM) or null if not mentioned in the story",
  "endTime": "12-hour format h:mm AM/PM (e.g., 3:30 PM) or null if not mentioned in the story",
  "equipmentSummary": [
    "Optional: ONLY include billable hardware, parts, cables, or consumables physically supplied/installed/consumed by the technician during THIS visit so admin knows to charge the client. NEVER prepend a street address or site location. Format cleanly as: Item / Make & Model (Qty: X) - Brief note. Return [] if no billable equipment/consumables were supplied by the technician."
  ],
  "findings": [
    "Opening finding combining initial arrival/site condition and client-reported symptoms (do NOT prefix with 'Arrival / Site Status:')",
    "Detailed bullet points covering each room/zone inspected, diagnostic steps, wiring/network findings, and identified root causes"
  ],
  "actionsTaken": [
    "Category/Hardware: Detailed action taken 1 (physical mounting, replacements, wiring/terminations, network/VLAN checks, DSP/control settings changed)",
    "Category/Hardware: Detailed action taken 2"
  ],
  "testingAndHandover": "Complete testing results, zone-by-zone functional verification, and client/site handover confirmation",
  "followUpItems": [
    {
      "title": "Concise follow-up task",
      "type": "sales_upgrade OR return_visit",
      "assignee": "Colleague name if mentioned (e.g., Daniel, Walter) or empty string",
      "notes": "Context, reason, pending part, or diagram/schematic needed"
    }
  ],
  "suggestedDurationMinutes": number | null
}

Strict Rules:
1. Auto-detect input language and translate/summarize EVERY field strictly into polished, thorough, professional English with zero Chinese or non-English characters. Preserve exact equipment make/model numbers, IP/network details, room/zone names, colleague names, and technical observations accurately.
2. Generate a clean, descriptive projectName summarizing the rooms/zones/systems from the full story (never copy ClickUp boilerplate prefixes, client names, or technician names into projectName).
3. Combine any arrival/site condition directly into the opening bullet(s) of findings. Do NOT output a separate arrivalStatus field or an "Arrival / Site Status:" prefix.
4. Keep findings and actionsTaken well-structured, thorough, non-redundant bullet strings—include separate bullets per room/zone or system when multiple areas were serviced. Prefix each action in actionsTaken with a clear category/zone like "Basement Theatre / Audio: ...", "DSP / Audio: ...", "Network / Wi-Fi: ...", or "Cabling & Terminations: ...".
5. Do NOT put testing/handover inside actionsTaken—put all testing verification results and client handover details in testingAndHandover.
6. Classify EVERY follow-up action in followUpItems into exactly one of two types:
   - "sales_upgrade": Use when the client requests a system upgrade, expansion, new equipment quote, or the technician recommends replacing/upgrading aging or faulty equipment (routes to ClickUp Sales V2 / Pipeline INTAKE).
   - "return_visit": Use when a technician must return on site because the wrong equipment was delivered/on site, ordered hardware has not arrived yet, RMA/warranty replacement parts are pending, or further on-site service/commissioning is required (posts as a separate return-visit comment and sets task status to FOLLOW UP REQUIRED).
   Return [] if the job is fully complete with no follow-ups.
7. Put ANY recommended future hardware replacements, cabling additions, system upgrade proposals, or quoting opportunities directly into followUpItems with type: "sales_upgrade". NEVER put recommended future upgrades or pending replacements into equipmentSummary.
8. Strict equipmentSummary billing rule:
   - Include ONLY hardware, parts, cables, or consumables physically supplied, installed, or consumed by the technician during THIS visit (items that incur an extra billable hardware/material charge for the client).
   - NEVER prepend or include a street address or location prefix in equipmentSummary items.
   - NEVER include client-supplied / customer-provided parts (mention installing a client-supplied part in actionsTaken only, NOT in equipmentSummary).
   - NEVER include recommended future upgrades, pending replacements, or existing on-site equipment merely inspected, tested, restarted, or reconfigured.
   - Return [] when no billable equipment or consumables were supplied/consumed during this service call.
9. Only populate serviceDate (YYYY-MM-DD), startTime (12-hour h:mm AM/PM), and endTime (12-hour h:mm AM/PM) if explicitly mentioned in the technician's story. Return null for any date or time not mentioned in the story.
10. Never invent model numbers, dates, times, prices, or facts not present in the technician's story or background taskDescription.`;

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    projectName: { type: 'STRING' },
    serviceDate: { type: 'STRING', nullable: true },
    startTime: { type: 'STRING', nullable: true },
    endTime: { type: 'STRING', nullable: true },
    equipmentSummary: { type: 'ARRAY', items: { type: 'STRING' } },
    findings: { type: 'ARRAY', items: { type: 'STRING' } },
    actionsTaken: { type: 'ARRAY', items: { type: 'STRING' } },
    testingAndHandover: { type: 'STRING' },
    followUpItems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          type: { type: 'STRING', enum: ['sales_upgrade', 'return_visit'] },
          assignee: { type: 'STRING' },
          notes: { type: 'STRING' },
        },
        required: ['title', 'type', 'assignee', 'notes'],
      },
    },
    suggestedDurationMinutes: { type: 'INTEGER', nullable: true },
  },
  required: [
    'projectName',
    'serviceDate',
    'startTime',
    'endTime',
    'equipmentSummary',
    'findings',
    'actionsTaken',
    'testingAndHandover',
    'followUpItems',
    'suggestedDurationMinutes',
  ],
};

function stripExistingMarkdownScaffolding(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const cleanedLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^-{3,}$/.test(trimmed)) continue;
    if (
      /^#{1,4}\s*\*?\*?(?:service report|equipment summary|key findings(?:\s*&\s*troubleshooting)?|actions taken|follow-?up action items?|attachments reference)\*?\*?/i.test(
        trimmed
      )
    ) {
      continue;
    }
    if (
      /^\*\s+\*\*(?:Date|Time|Prepared By|Client(?:\s*\/\s*Project)?|Location):\*\*/i.test(
        trimmed
      )
    ) {
      continue;
    }
    const withoutBullet = trimmed
      .replace(/^(?:[-*+]|(?:\d+\.))\s+/, '')
      .replace(/^\*?\*?arrival\s*\/\s*site\s*status:\*?\*?\s*/i, '')
      .replace(
        /^\*\*Testing,\s*Verification\s*&\s*Client\s*Handover:\*\*\s*/i,
        'Testing & handover: '
      )
      .replace(/^\*\*([^*]{1,48}):\*\*\s*/, '$1: ')
      .trim();
    if (withoutBullet) cleanedLines.push(withoutBullet);
  }

  return cleanedLines.join('\n').trim() || raw.trim();
}

function normalizeServiceDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /^null$/i.test(trimmed)) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function normalize12HourTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /^null$/i.test(trimmed)) return null;
  const formatted = to12HourTime(trimmed);
  return /^\d{1,2}:\d{2}\s+(?:AM|PM)$/.test(formatted) ? formatted : null;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function extractDateTimeHeuristic(
  text: string,
  referenceDate?: string
): {
  serviceDate: string | null;
  startTime: string | null;
  endTime: string | null;
} {
  let serviceDate: string | null = null;
  const refDate =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? referenceDate
      : new Date().toISOString().slice(0, 10);
  const refYear = Number(refDate.slice(0, 4));

  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch?.[1]) {
    serviceDate = isoMatch[1];
  } else {
    const monthDayMatch =
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/i.exec(
        text
      );
    if (monthDayMatch?.[1] && monthDayMatch[2]) {
      const m = MONTH_NAME_MAP[monthDayMatch[1].toLowerCase()];
      const d = Number(monthDayMatch[2]);
      const y = monthDayMatch[3] ? Number(monthDayMatch[3]) : refYear;
      if (m && d >= 1 && d <= 31) {
        serviceDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    } else if (/\byesterday\b/i.test(text)) {
      const dt = new Date(`${refDate}T12:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - 1);
      serviceDate = dt.toISOString().slice(0, 10);
    } else if (/\btoday\b/i.test(text)) {
      serviceDate = refDate;
    }
  }

  let startTime: string | null = null;
  let endTime: string | null = null;

  // Match explicit time ranges like "2:00 PM to 3:30 PM", "9am - 11:30am", "from 2 to 3:30 PM"
  const rangeMatch =
    /\b(?:from\s+)?(\d{1,2}(?::\d{2})?)\s*(am|pm)?\s*(?:to|-|–|until)\s*(\d{1,2}(?::\d{2})?)\s*(am|pm)\b/i.exec(
      text
    );
  if (rangeMatch?.[1] && rangeMatch[3] && rangeMatch[4]) {
    const endMeridiem = rangeMatch[4].toUpperCase();
    const startMeridiem = (rangeMatch[2] || endMeridiem).toUpperCase();
    startTime = normalize12HourTime(`${rangeMatch[1]} ${startMeridiem}`);
    endTime = normalize12HourTime(`${rangeMatch[3]} ${endMeridiem}`);
  } else {
    // Match 24-hour time range like "14:00 - 15:30" or "14:00 to 15:30"
    const range24Match =
      /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:to|-|–|until)\s*([01]?\d|2[0-3]):([0-5]\d)\b/i.exec(
        text
      );
    if (
      range24Match?.[1] &&
      range24Match[2] &&
      range24Match[3] &&
      range24Match[4]
    ) {
      startTime = normalize12HourTime(`${range24Match[1]}:${range24Match[2]}`);
      endTime = normalize12HourTime(`${range24Match[3]}:${range24Match[4]}`);
    }
  }

  return { serviceDate, startTime, endTime };
}

function parseDurationHeuristic(text: string): number | null {
  const lower = text.toLowerCase();

  const hrMinMatch =
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\s*(?:(\d+)\s*(?:minutes?|mins?|m))?/i.exec(
      lower
    );
  if (hrMinMatch) {
    const hrs = Number(hrMinMatch[1]);
    const mins = hrMinMatch[2] ? Number(hrMinMatch[2]) : 0;
    if (!Number.isNaN(hrs)) return Math.round(hrs * 60 + mins);
  }

  const minOnlyMatch = /(\d+)\s*(?:minutes?|mins?)/i.exec(lower);
  if (minOnlyMatch) {
    return Number(minOnlyMatch[1]);
  }

  return null;
}

function extractColleagueAssignee(text: string): string {
  const match =
    /(?:assign(?:ed)?\s*to|for|ask|tell|have)\s+([A-Z][a-z]{2,18})\b/.exec(
      text
    );
  if (match && match[1]) return match[1].trim();
  const known = /\b(Daniel|Walter|Jacky|Trevor|Josh|Arnaud|Alan|Syed)\b/i.exec(
    text
  );
  if (known && known[1]) {
    const name = known[1];
    return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
  }
  return '';
}

function inferActionCategory(segment: string): string {
  if (
    /(?:dsp|q-sys|biamp|audio|mic|shure|speaker|echo|aec|dante)/i.test(segment)
  ) {
    return 'Audio / DSP';
  }
  if (
    /(?:hdmi|matrix|display|tv|projector|led|novastar|video|screen)/i.test(
      segment
    )
  ) {
    return 'Video / Display';
  }
  if (
    /(?:crestron|extron|touch\s*panel|control|firmware|code|program)/i.test(
      segment
    )
  ) {
    return 'Control / Configuration';
  }
  if (/(?:cable|usb-c|cat6|wiring|terminat|rack|antenna|rf)/i.test(segment)) {
    return 'Cabling & Hardware';
  }
  return 'AV System Service';
}

const WORD_QTY_MAP: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
};

const NON_BILLABLE_EQUIPMENT_REGEX =
  /\b(?:client[- ]?supplied|customer[- ]?supplied|client[- ]?provided|customer[- ]?provided|owner[- ]?supplied|their own|supplied by (?:the )?(?:client|customer)|recommended?\s+(?:future\s+)?upgrade|future\s+upgrade|system\s+upgrade|upgrade\s+proposal|required\s+to\s+replace|needs?\s+to\s+replace|pending\s+replacement|to\s+be\s+replaced|to\s+be\s+quoted|for\s+quoting|quote\s+for)\b/i;

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripLocationPrefixFromItem(
  item: string,
  siteLocation?: string
): string {
  let cleaned = item.trim();
  if (!cleaned) return '';

  // Remove explicit full siteLocation or street address segment if prepended (e.g. "123 Main St - Item")
  const locationCandidates = new Set<string>();
  if (siteLocation?.trim()) {
    locationCandidates.add(siteLocation.trim());
    const streetOnly = siteLocation.split(',')[0]?.trim();
    if (streetOnly && streetOnly.length >= 4) {
      locationCandidates.add(streetOnly);
    }
  }

  for (const loc of locationCandidates) {
    const pattern = new RegExp(
      `^${escapeRegexLiteral(loc)}\\s*[-–—:]\\s*`,
      'i'
    );
    cleaned = cleaned.replace(pattern, '').trim();
  }

  // Also strip generic street-address prefixes like "1234 Oak Street - " or "450 West Georgia St, Suite 200 - "
  cleaned = cleaned
    .replace(
      /^\d{1,6}\s+[A-Za-z0-9.\s,'#-]{3,60}\b(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|cres|crescent|hwy|highway|pkwy|parkway)\b[^-–—]*\s*[-–—]\s+/i,
      ''
    )
    .trim();

  return cleaned;
}

function sanitizeEquipmentSummaryList(
  items: string[],
  siteLocation?: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of items) {
    const withoutLoc = stripLocationPrefixFromItem(raw, siteLocation);
    if (!withoutLoc) continue;
    if (NON_BILLABLE_EQUIPMENT_REGEX.test(withoutLoc)) continue;
    const key = withoutLoc.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(withoutLoc);
    }
  }

  return out;
}

function formatBillablePartName(rawPart: string): string {
  const trimmed = rawPart
    .replace(/^(?:new|replacement|spare|extra|additional)\s+/i, '')
    .replace(/\s+(?:to|for|in|at|on|from|because|due|as)\b.*$/i, '')
    .replace(/[.,;]+$/, '')
    .trim();
  if (!trimmed) return '';
  // Singularize simple trailing plural "s" when quantity > 1 (preserve "supplies" -> "supply", keep "ups"/"dante"/"q-sys")
  const singular = /ies$/i.test(trimmed)
    ? trimmed.replace(/ies$/i, 'y')
    : /[^su]s$/i.test(trimmed) && trimmed.length > 3
      ? trimmed.slice(0, -1)
      : trimmed;

  return singular
    .split(/\s+/)
    .map((word) => {
      if (/[0-9]/.test(word) || /^[A-Z0-9-]{2,}$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function extractBillableEquipmentFromSegment(segment: string): string[] {
  // Never extract from client-supplied, recommended/future, or follow-up/quoting statements
  if (
    NON_BILLABLE_EQUIPMENT_REGEX.test(segment) ||
    /\b(?:recommend(?:ed|ing)?|propos(?:e|ed|ing)|quote|quoting|upgrade|pending|follow[\s-]?up|next visit|return visit|schedule|need(?:s|ed)?\s+to\s+(?:replace|install|order))\b/i.test(
      segment
    )
  ) {
    return [];
  }

  // Must indicate technician physically used, supplied, provided, or installed parts on this visit
  const supplyActionMatch =
    /\b(?:used|supplied|provided|consumed|installed|replaced\s+(?:the\s+\w+\s+)?with)\s+(.+)$/i.exec(
      segment
    );
  if (!supplyActionMatch?.[1]) {
    return [];
  }

  const tail = supplyActionMatch[1].trim();
  // Exclude pure software/config/reboot/re-seat actions
  if (
    /\b(?:firmware|software|driver|setting|config|routing|reboot|restart|re-?seated|tested|checked|verified|inspected)\b/i.test(
      tail
    ) &&
    !/\b(?:cable|patch|jumper|cord|adapter|power\s*supply|psu|connector|jack|plug|switch|extender|balun|matrix|mic|microphone|speaker|amp|amplifier|injector|poe|bracket|mount|battery|batteries|fuse|lamp|bulb|module|receiver|transmitter|transceiver|camera|sensor|relay|panel|controller|router|access\s*point|ap)\b/i.test(
      tail
    )
  ) {
    return [];
  }

  // Split compound lists like "two Cat6 patch cables and one 24V power supply"
  const clauses = tail
    .split(/\s*(?:,\s*and\s+|\s+and\s+|,\s*)/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const extracted: string[] = [];
  for (const clause of clauses) {
    if (NON_BILLABLE_EQUIPMENT_REGEX.test(clause)) continue;

    const qtyMatch =
      /^(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(.+)$/i.exec(
        clause
      );
    if (!qtyMatch?.[1] || !qtyMatch[2]) continue;

    const rawQty = qtyMatch[1].toLowerCase();
    const qty = /^\d+$/.test(rawQty)
      ? Number(rawQty)
      : (WORD_QTY_MAP[rawQty] ?? 1);
    const partName = formatBillablePartName(qtyMatch[2]);
    if (!partName || partName.length < 3) continue;

    // Guard against capturing generic non-hardware phrases like "a test call" or "two hours"
    if (
      /^(?:test|call|hour|minute|min|check|meeting|visit|walkthrough|reboot|reset|issue|problem|drop|echo|step)/i.test(
        partName
      )
    ) {
      continue;
    }

    extracted.push(`${partName} (Qty: ${qty})`);
  }

  return extracted;
}

function sanitizeProjectName(value: unknown, clientName?: string): string {
  if (typeof value !== 'string') return '';
  let s = value.trim();
  if (!s) return '';

  // Strip ClickUp boilerplate prefixes, tags, and accidental leading client name
  s = s
    .replace(/^\[\s*sales\s+opportunity\s*\]\s*/i, '')
    .replace(/^(?:general\s+service\s+calls?|service\s+calls?)\s*[-–—|:/]*\s*/i, '')
    .replace(/\s*(?:\{[^}]*\}|\[[^\]]*\])\s*/g, ' ')
    .replace(/^[-–—|:/]+\s*/, '')
    .replace(/\s*[-–—|:/]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const trimmedClient = (clientName || '').trim();
  if (trimmedClient.length >= 2) {
    const clientPrefix = new RegExp(
      `^${escapeRegexLiteral(trimmedClient)}\\s*[-–—|:/]+\\s*`,
      'i'
    );
    s = s.replace(clientPrefix, '').trim();
    if (s.toLowerCase() === trimmedClient.toLowerCase()) {
      return '';
    }
  }

  if (/^(?:general\s+service\s+calls?|service\s+calls?|n\/a|none)$/i.test(s)) {
    return '';
  }

  return s.slice(0, 90);
}

const HEURISTIC_ROOM_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bbasement\s+theat(?:re|er)\b/i, label: 'Basement Theatre' },
  { pattern: /\bhome\s+theat(?:re|er)\b/i, label: 'Home Theatre' },
  { pattern: /\bmedia\s+room\b/i, label: 'Media Room' },
  { pattern: /\bmaster\s+bedroom\b/i, label: 'Master Bedroom' },
  { pattern: /\bprimary\s+bedroom\b/i, label: 'Primary Bedroom' },
  { pattern: /\bguest\s+bedroom\b/i, label: 'Guest Bedroom' },
  { pattern: /\bgym\b/i, label: 'Gym' },
  { pattern: /\bliving\s+room\b/i, label: 'Living Room' },
  { pattern: /\bfamily\s+room\b/i, label: 'Family Room' },
  { pattern: /\bdining\s+room\b/i, label: 'Dining Room' },
  { pattern: /\bkitchen\b/i, label: 'Kitchen' },
  { pattern: /\bboardroom\b/i, label: 'Boardroom' },
  { pattern: /\bconference\s+room\b/i, label: 'Conference Room' },
  { pattern: /\bmeeting\s+room\b/i, label: 'Meeting Room' },
  { pattern: /\btraining\s+room\b/i, label: 'Training Room' },
  { pattern: /\bexecutive\s+office\b/i, label: 'Executive Office' },
  { pattern: /\bhome\s+office\b/i, label: 'Home Office' },
  { pattern: /\boffice\b/i, label: 'Office' },
  { pattern: /\blobby\b/i, label: 'Lobby' },
  { pattern: /\bpatio\b/i, label: 'Patio' },
  { pattern: /\brack\s+room\b/i, label: 'Equipment Rack' },
  { pattern: /\btheat(?:re|er)\b/i, label: 'Theatre' },
];

function inferProjectNameHeuristic(text: string): string {
  const rooms: string[] = [];
  for (const { pattern, label } of HEURISTIC_ROOM_PATTERNS) {
    if (pattern.test(text) && !rooms.includes(label)) {
      // Avoid adding generic "Theatre" if "Basement Theatre" or "Home Theatre" already matched
      if (
        label === 'Theatre' &&
        rooms.some((r) => r.toLowerCase().includes('theatre'))
      ) {
        continue;
      }
      if (
        label === 'Office' &&
        rooms.some((r) => r.toLowerCase().includes('office'))
      ) {
        continue;
      }
      rooms.push(label);
      if (rooms.length >= 3) break;
    }
  }

  const hasAudio =
    /\b(?:audio|dsp|q-sys|biamp|mic|microphone|speaker|sonos|amp|amplifier|echo|dante)\b/i.test(
      text
    );
  const hasVideo =
    /\b(?:video|hdmi|matrix|display|tv|projector|lamp|screen|led|apple\s*tv)\b/i.test(
      text
    );
  const hasWifi = /\b(?:wi-?fi|access\s+point|wap|network|switch|router)\b/i.test(
    text
  );
  const hasControl =
    /\b(?:crestron|control4|savant|extron|touch\s*panel|lighting|lutron|shades)\b/i.test(
      text
    );

  const systemParts: string[] = [];
  if (hasAudio && hasVideo) {
    systemParts.push('AV');
  } else if (/\bprojector\b/i.test(text)) {
    systemParts.push('Projector');
  } else if (hasVideo) {
    systemParts.push('Video');
  } else if (hasAudio) {
    systemParts.push('Audio');
  }
  if (hasWifi) systemParts.push('Wi-Fi');
  if (hasControl && systemParts.length < 2) systemParts.push('Control');

  const systemSuffix =
    systemParts.length > 0 ? systemParts.slice(0, 2).join(' & ') : 'AV';

  if (rooms.length > 0) {
    const joinedRooms =
      rooms.length === 1
        ? rooms[0]
        : rooms.length === 2
          ? `${rooms[0]} & ${rooms[1]}`
          : `${rooms.slice(0, -1).join(', ')} & ${rooms[rooms.length - 1]}`;
    return `${joinedRooms} ${systemSuffix}`.slice(0, 90);
  }

  return `${systemSuffix} System Service`;
}

function runLocalHeuristicParser(
  transcript: string,
  clientName?: string
): VoiceParseResponse {
  const normalizedInput = stripExistingMarkdownScaffolding(transcript);
  const cleaned = normalizedInput.replace(/\s+/g, ' ').trim();
  const segments = normalizedInput
    .split(/(?:[!?;\n]+|(?:\.\s+))/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);

  const extractedDateTime = extractDateTimeHeuristic(cleaned);

  const rawEquipmentSummary: string[] = [];
  const arrivalFindings: string[] = [];
  const findings: string[] = [];
  const actionsTaken: string[] = [];
  const testingParts: string[] = [];
  const followUpItems: ParsedFollowUpItem[] = [];

  const arrivalRegex =
    /(?:on arrival|arrived|upon arrival|client reported|reported that)/i;
  const findingRegex =
    /(?:issue|fault|echo|dropout|intermittent|failed|broken|defect|shift|noise|symptom|found|root cause|loose|misconfigured|black screen|non-functional|dead)/i;
  const testingRegex =
    /(?:handover|verified|tested|confirmed|walkthrough|sign-?off|operational)/i;
  const returnVisitRegex =
    /(?:pending|waiting\s+(?:on|for)|wrong\s+(?:equipment|part|model|bracket|hardware)|didn'?t\s+arrive|did\s+not\s+arrive|hasn'?t\s+arrived|backorder|rma|return\s+visit|revisit|next\s+visit|come\s+back|schedule\s+(?:a\s+)?return|follow[\s-]?up\s+visit|check\s+again)/i;
  const salesUpgradeRegex =
    /(?:quote|quoting|sales|upgrade|propos(?:e|al)|recommend(?:ed|ing)?\s+(?:a\s+|an\s+|to\s+)?(?:replace|replac\w+|upgrad\w+|new\s+|system)|client\s+(?:requested|wants|asked\s+for|interested\s+in)\s+(?:a\s+|an\s+)?(?:upgrade|quote|new\s+|replacement)|required\s+to\s+replace|needs?\s+(?:a\s+)?(?:new|replacement)\s+(?:mic|cable|switch|dsp|display|camera|access point|wi-?fi|processor|matrix|amp|projector|system))/i;
  const generalFollowUpRegex =
    /(?:follow[\s-]?up|todo|need\s+to|schedule)/i;

  const classifyFollowUpType = (text: string): FollowUpType => {
    const isReturn = returnVisitRegex.test(text);
    const isSales = salesUpgradeRegex.test(text);
    if (isSales && !isReturn) return 'sales_upgrade';
    if (isReturn) return 'return_visit';
    return 'return_visit';
  };

  const seen = new Set<string>();
  for (const seg of segments) {
    const cleanSeg = seg
      .replace(/^Testing\s*&\s*handover:\s*/i, '')
      .replace(/^Arrival\s*\/\s*Site\s*Status:\s*/i, '')
      .trim();
    if (!cleanSeg) continue;
    const key = cleanSeg.toLowerCase().replace(/\.+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);

    const billableParts = extractBillableEquipmentFromSegment(cleanSeg);
    if (billableParts.length > 0) {
      rawEquipmentSummary.push(...billableParts);
    }

    const isReturnSeg = returnVisitRegex.test(cleanSeg);
    const isSalesSeg = salesUpgradeRegex.test(cleanSeg);
    const isGeneralFollowUpSeg = generalFollowUpRegex.test(cleanSeg);

    if (isReturnSeg || isSalesSeg || isGeneralFollowUpSeg) {
      followUpItems.push({
        title: cleanSeg.length > 90 ? `${cleanSeg.slice(0, 87)}...` : cleanSeg,
        type: classifyFollowUpType(cleanSeg),
        assignee: extractColleagueAssignee(cleanSeg),
        notes: cleanSeg.length > 90 ? cleanSeg : '',
      });
    }

    if (testingRegex.test(cleanSeg) && !isReturnSeg && !isGeneralFollowUpSeg) {
      testingParts.push(cleanSeg);
    } else if (arrivalRegex.test(cleanSeg)) {
      arrivalFindings.push(cleanSeg);
    } else if (findingRegex.test(cleanSeg) && !isReturnSeg && !isSalesSeg) {
      findings.push(cleanSeg);
    } else if (!isReturnSeg && !isSalesSeg && !isGeneralFollowUpSeg) {
      const colonSplit = /^([^:]{2,36}):\s+(.+)$/.exec(cleanSeg);
      if (colonSplit && colonSplit[1] && colonSplit[2]) {
        actionsTaken.push(`${colonSplit[1].trim()}: ${colonSplit[2].trim()}`);
      } else {
        actionsTaken.push(`${inferActionCategory(cleanSeg)}: ${cleanSeg}`);
      }
    }
  }

  const equipmentSummary = sanitizeEquipmentSummaryList(rawEquipmentSummary);

  const combinedFindings = [...arrivalFindings, ...findings];
  if (combinedFindings.length === 0) {
    combinedFindings.push(cleaned);
  }

  if (actionsTaken.length === 0) {
    actionsTaken.push(
      'On-Site Service: Performed diagnostic inspection and on-site AV adjustments.'
    );
  }

  const hasReturnVisit = followUpItems.some(
    (item) => item.type !== 'sales_upgrade'
  );
  const testingAndHandover =
    testingParts.length > 0
      ? testingParts.join(' ')
      : hasReturnVisit
        ? 'Completed interim functional checks and updated client on required return visit steps.'
        : 'Completed functional verification and system checks; confirmed operational with client.';

  const formattedMarkdown = buildStrictReportBodyMarkdown({
    equipmentSummary,
    findings: combinedFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
  });

  const computedDurationFromTimes =
    extractedDateTime.startTime && extractedDateTime.endTime
      ? calculateDurationMinutes(
          extractedDateTime.startTime,
          extractedDateTime.endTime
        )
      : null;

  const projectName = sanitizeProjectName(
    inferProjectNameHeuristic(cleaned),
    clientName
  );

  return {
    provider: 'heuristic',
    projectName,
    serviceDate: extractedDateTime.serviceDate,
    startTime: extractedDateTime.startTime,
    endTime: extractedDateTime.endTime,
    equipmentSummary,
    findings: combinedFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems: followUpItems.slice(0, 6),
    formattedMarkdown,
    suggestedDurationMinutes:
      parseDurationHeuristic(cleaned) ?? computedDurationFromTimes,
    notice:
      'Summarized via local fallback parser (set GEMINI_API_KEY or OPENAI_API_KEY for full AI translation & structuring).',
  };
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function parseActionsArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    } else if (typeof item === 'object' && item !== null) {
      const obj = item as Record<string, unknown>;
      const cat = typeof obj.category === 'string' ? obj.category.trim() : '';
      const detail = typeof obj.detail === 'string' ? obj.detail.trim() : '';
      if (detail) {
        out.push(cat ? `${cat}: ${detail}` : detail);
      }
    }
  }
  return out;
}

function inferFollowUpTypeFromText(rawType: unknown, combinedText: string): FollowUpType {
  if (typeof rawType === 'string') {
    const normalized = rawType.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (
      normalized === 'sales_upgrade' ||
      normalized === 'sales' ||
      normalized === 'upgrade' ||
      normalized === 'sale_v2'
    ) {
      return 'sales_upgrade';
    }
    if (
      normalized === 'return_visit' ||
      normalized === 'return' ||
      normalized === 'pending_hardware' ||
      normalized === 'hardware'
    ) {
      return 'return_visit';
    }
  }

  const hasReturnHints =
    /\b(?:pending\s+(?:part|hardware|delivery)|waiting\s+(?:on|for)|wrong\s+(?:equipment|part|model|hardware)|return\s+visit|revisit|did\s+not\s+arrive|backorder|rma)\b/i.test(
      combinedText
    );
  const hasSalesHints =
    /\b(?:upgrade|quote|quoting|sales|propos(?:e|al)|recommend(?:ed|ing)?\s+(?:replac|upgrad|new)|system\s+replacement)\b/i.test(
      combinedText
    );

  if (hasSalesHints && !hasReturnHints) return 'sales_upgrade';
  return 'return_visit';
}

function parseFollowUpsArray(value: unknown): ParsedFollowUpItem[] {
  if (!Array.isArray(value)) return [];
  const out: ParsedFollowUpItem[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      const title = item.trim();
      out.push({
        title,
        type: inferFollowUpTypeFromText(undefined, title),
        assignee: '',
        notes: '',
      });
    } else if (typeof item === 'object' && item !== null) {
      const obj = item as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      if (!title) continue;
      const notes = typeof obj.notes === 'string' ? obj.notes.trim() : '';
      out.push({
        title,
        type: inferFollowUpTypeFromText(
          obj.type ?? obj.category ?? obj.followUpType,
          `${title} ${notes}`
        ),
        assignee: typeof obj.assignee === 'string' ? obj.assignee.trim() : '',
        notes,
      });
    }
  }
  return out;
}

function sanitizeParsedPayload(
  raw: Record<string, unknown>,
  provider: 'gemini' | 'openai',
  fallbackTranscript: string,
  modelUsed?: string,
  clientName?: string
): VoiceParseResponse {
  const projectName = sanitizeProjectName(raw.projectName, clientName);
  const serviceDate = normalizeServiceDate(raw.serviceDate);
  const startTime = normalize12HourTime(raw.startTime);
  const endTime = normalize12HourTime(raw.endTime);

  // Fold any stray arrivalStatus returned by the model into the front of findings
  const strayArrival =
    typeof raw.arrivalStatus === 'string'
      ? raw.arrivalStatus
          .replace(/^arrival\s*\/\s*site\s*status:\s*/i, '')
          .trim()
      : '';
  const equipmentSummary = sanitizeEquipmentSummaryList(
    toStringArray(raw.equipmentSummary)
  );
  const rawFindings = toStringArray(raw.findings ?? raw.keyFindings).map((f) =>
    f.replace(/^arrival\s*\/\s*site\s*status:\s*/i, '').trim()
  );
  const mergedFindings: string[] = [];
  if (strayArrival) {
    mergedFindings.push(strayArrival);
  }
  for (const f of rawFindings) {
    if (
      f &&
      !mergedFindings.some((m) => m.toLowerCase() === f.toLowerCase())
    ) {
      mergedFindings.push(f);
    }
  }

  const actionsTaken = parseActionsArray(raw.actionsTaken);
  const testingAndHandover =
    typeof raw.testingAndHandover === 'string'
      ? raw.testingAndHandover.trim()
      : '';
  const followUpItems = parseFollowUpsArray(
    raw.followUpItems ?? raw.suggestedFollowUps
  );

  const safeFindings =
    mergedFindings.length > 0 ? mergedFindings : [fallbackTranscript];

  const formattedMarkdown = buildStrictReportBodyMarkdown({
    equipmentSummary,
    findings: safeFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
  });

  const rawDuration = raw.suggestedDurationMinutes;
  const parsedDuration =
    typeof rawDuration === 'number' &&
    Number.isFinite(rawDuration) &&
    rawDuration > 0
      ? Math.round(rawDuration)
      : null;

  const computedFromTimes =
    startTime && endTime ? calculateDurationMinutes(startTime, endTime) : null;

  return {
    provider,
    modelUsed,
    projectName,
    serviceDate,
    startTime,
    endTime,
    equipmentSummary,
    findings: safeFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
    formattedMarkdown,
    suggestedDurationMinutes: parsedDuration ?? computedFromTimes,
  };
}

function extractJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(stripped) as Record<string, unknown>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getGeminiModelCandidates(): string[] {
  const envModel = process.env.GEMINI_MODEL?.trim().replace(/^models\//i, '');
  const list = [
    ...(envModel ? [envModel] : []),
    ...GEMINI_FALLBACK_MODELS,
  ];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const m of list) {
    const key = m.toLowerCase();
    if (m && !seen.has(key)) {
      seen.add(key);
      unique.push(m);
    }
  }
  return unique;
}

async function callGeminiOnce(
  apiKey: string,
  model: string,
  userPrompt: string,
  disableThinking: boolean
): Promise<Response> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    maxOutputTokens: 4096,
    responseMimeType: 'application/json',
    responseSchema: GEMINI_RESPONSE_SCHEMA,
  };

  if (disableThinking) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(20000),
  });
}

async function parseWithGemini(
  apiKey: string,
  userPrompt: string,
  transcript: string,
  clientName?: string
): Promise<VoiceParseResponse> {
  const candidates = getGeminiModelCandidates();
  const attemptErrors: string[] = [];
  const maxAttempts = 1 + TRANSIENT_RETRY_DELAYS_MS.length;

  for (const model of candidates) {
    const isGemini25 = /^gemini-2\.5-/i.test(model);
    let finalModelError: string | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      let response: Response;
      try {
        response = await callGeminiOnce(apiKey, model, userPrompt, isGemini25);

        // If a model rejects thinkingConfig with HTTP 400, retry once without it
        if (response.status === 400 && isGemini25) {
          response = await callGeminiOnce(apiKey, model, userPrompt, false);
        }
      } catch (err) {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'TimeoutError' || /timed?\s*out/i.test(err.message));
        const rawMsg =
          err instanceof Error ? err.message : 'network/timeout error';
        console.error(
          `[Gemini] model=${model} attempt=${attempt + 1}/${maxAttempts} request failed: ${rawMsg}`
        );
        finalModelError = `${model}: ${isTimeout ? 'timeout' : 'network error'}`;
        break;
      }

      if (!response.ok) {
        let googleMessage = '';
        try {
          const errPayload = (await response.json()) as {
            error?: { message?: string; status?: string };
          };
          googleMessage = errPayload.error?.message || '';
        } catch {
          googleMessage = (await response.text().catch(() => '')).slice(0, 200);
        }

        // Log HTTP status + model + Google error message (never log GEMINI_API_KEY)
        console.error(
          `[Gemini] model=${model} attempt=${attempt + 1}/${maxAttempts} HTTP ${response.status}${googleMessage ? `: ${googleMessage}` : ''}`
        );

        const conciseError = `${model}: HTTP ${response.status}`;

        // 404: model unavailable — skip immediately without retrying
        if (response.status === 404) {
          finalModelError = conciseError;
          break;
        }

        // 503 (high demand) or 429 (rate limit): cap to 1 retry per model with short backoff
        if (response.status === 503 || response.status === 429) {
          finalModelError = conciseError;
          const retryDelayMs = TRANSIENT_RETRY_DELAYS_MS[attempt];
          if (retryDelayMs !== undefined) {
            await sleep(retryDelayMs);
            continue;
          }
          break;
        }

        // Other 5xx: fail over directly to the next model
        if (response.status >= 500) {
          finalModelError = conciseError;
          break;
        }

        // Non-retriable client error (e.g., 400/401/403)
        throw new Error(conciseError);
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        };
      };

      if (data.usageMetadata) {
        const {
          promptTokenCount = 0,
          candidatesTokenCount = 0,
          totalTokenCount = 0,
        } = data.usageMetadata;
        console.info(
          `[Gemini] usage model=${model} promptTokenCount=${promptTokenCount} candidatesTokenCount=${candidatesTokenCount} totalTokenCount=${totalTokenCount}`
        );
      }

      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        console.error(
          `[Gemini] model=${model} attempt=${attempt + 1}/${maxAttempts} returned empty response`
        );
        finalModelError = `${model}: empty response`;
        break;
      }

      const parsed = extractJsonObject(text);
      return sanitizeParsedPayload(
        parsed,
        'gemini',
        transcript,
        model,
        clientName
      );
    }

    if (finalModelError) {
      attemptErrors.push(finalModelError);
    }
  }

  throw new Error(attemptErrors.join(' | ') || 'All Gemini models failed');
}

async function parseWithOpenAI(
  apiKey: string,
  userPrompt: string,
  transcript: string,
  clientName?: string
): Promise<VoiceParseResponse> {
  const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    const errText = (await response.text().catch(() => '')).slice(0, 200);
    console.error(`[OpenAI] model=${model} HTTP ${response.status}: ${errText}`);
    throw new Error(`OpenAI API HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned empty response');

  const parsed = extractJsonObject(text);
  return sanitizeParsedPayload(
    parsed,
    'openai',
    transcript,
    model,
    clientName
  );
}

export async function POST(request: NextRequest) {
  let body: VoiceParseRequest;
  try {
    body = (await request.json()) as VoiceParseRequest;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const rawTranscript = body.transcript?.trim();
  if (!rawTranscript) {
    return NextResponse.json(
      { error: 'Transcript is required.' },
      { status: 400 }
    );
  }

  const cleanTranscript = stripExistingMarkdownScaffolding(rawTranscript);
  const clientName = (
    body.clientName ??
    body.taskContext?.clientName ??
    ''
  ).trim();
  const rawTaskDescription = (
    body.taskDescription ??
    body.taskContext?.taskDescription ??
    ''
  ).trim();
  const taskDescription =
    rawTaskDescription.length > MAX_TASK_DESCRIPTION_CHARS
      ? rawTaskDescription.slice(0, MAX_TASK_DESCRIPTION_CHARS).trim()
      : rawTaskDescription;

  // Send only clientName, capped taskDescription (background context), and transcript
  const promptParts: string[] = [];
  if (clientName) {
    promptParts.push(`Client: ${clientName}`);
  }
  if (taskDescription) {
    promptParts.push(`taskDescription (background context only):\n${taskDescription}`);
  }
  promptParts.push(`Transcript:\n${cleanTranscript}`);
  const userPrompt = promptParts.join('\n\n');

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    try {
      const result = await parseWithGemini(
        geminiKey,
        userPrompt,
        cleanTranscript,
        clientName
      );
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const fallback = runLocalHeuristicParser(cleanTranscript, clientName);
      fallback.notice = `Gemini parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local fallback parser.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  if (openaiKey) {
    try {
      const result = await parseWithOpenAI(
        openaiKey,
        userPrompt,
        cleanTranscript,
        clientName
      );
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const fallback = runLocalHeuristicParser(cleanTranscript, clientName);
      fallback.notice = `OpenAI parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local fallback parser.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  const result = runLocalHeuristicParser(cleanTranscript, clientName);
  return NextResponse.json(result, { status: 200 });
}
