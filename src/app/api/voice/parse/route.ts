import { NextRequest, NextResponse } from 'next/server';
import { buildStrictReportBodyMarkdown } from '@/services/reportFormatter';
import type {
  ParsedFollowUpItem,
  ParsedQuoteItem,
  VoiceParseRequest,
  VoiceParseResponse,
} from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash-lite',
];

const SYSTEM_PROMPT = `You are a senior AV & ELV field service documentation specialist.
A field technician will give you a single "whole story" voice dictation or raw text note covering their entire site visit from start to finish.
Automatically detect the input language—Cantonese (zh-HK), Traditional Chinese, Simplified Chinese, English, or mixed Cantonese/Chinese-English code-switching—without needing any language parameter.

Summarize and map the story into clean, concise, natural professional English suitable for a client-facing AV field service report.

Return STRICT JSON ONLY (no markdown code fences) matching this exact schema:
{
  "arrivalStatus": "Brief summary of site condition / client-reported issue upon arrival",
  "equipmentSummary": [
    "Optional: ONLY include if new, replaced, or decommissioned hardware was physically installed/swapped/removed on this visit. Format: Location/Subsystem - Make & Model (Qty: X). Return [] for pure service, inspection, or software-only visits."
  ],
  "findings": [
    "Bullet point finding 1 (diagnostic steps, symptoms, root causes)",
    "Bullet point finding 2"
  ],
  "actionsTaken": [
    "Category/Hardware: Action taken 1 (physical mounting, replacements, wiring, DSP/control settings changed)",
    "Category/Hardware: Action taken 2"
  ],
  "testingAndHandover": "Testing results, functional verification, and client/site handover confirmation",
  "followUpItems": [
    {
      "title": "Concise follow-up task",
      "assignee": "Colleague name if mentioned (e.g., Daniel, Walter) or empty string",
      "notes": "Context, reason, pending part, or diagram/schematic needed"
    }
  ],
  "quoteItems": [
    {
      "item": "Recommended equipment, replacement part, or system upgrade",
      "qty": 1,
      "notes": "Engineering note for quoting/sales review (no commercial pricing)"
    }
  ],
  "suggestedDurationMinutes": number | null
}

Strict Rules:
1. Auto-detect input language and translate/summarize into polished, concise, professional English. Preserve exact equipment make/model numbers, room names, colleague names, and addresses accurately.
2. Keep findings and actionsTaken clean, non-redundant bullet strings. Prefix each action in actionsTaken with a short bold-ready category like "DSP / Audio: ..." or "Cabling & Terminations: ...".
3. Do NOT put testing/handover inside actionsTaken—put all testing verification and client handover details in testingAndHandover.
4. Put ANY mentioned follow-up visits, pending parts, monitoring, or colleague handoffs (e.g., "tell Daniel to...", "need Walter to check...") into followUpItems with the colleague's name in assignee. Return [] if the job is fully complete with no follow-ups.
5. Put ANY recommended hardware replacements, cabling additions, or upgrade proposals for quoting into quoteItems. Return [] if none were mentioned.
6. equipmentSummary MUST be [] if no hardware was physically installed, replaced, or decommissioned during this visit.
7. Never invent model numbers, prices, or facts not present in the technician's story or task context.`;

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
      /^\*\s+\*\*(?:Date|Time|Prepared By|Client\s*\/\s*Project|Location):\*\*/i.test(
        trimmed
      )
    ) {
      continue;
    }
    const withoutBullet = trimmed
      .replace(/^(?:[-*+]|(?:\d+\.))\s+/, '')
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

  const zhNumMap: Record<string, number> = {
    一: 1,
    兩: 2,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
  };

  const zhHrMatch =
    /([一兩二三四五六七八]|\d+(?:\.\d+)?)\s*個?(半)?(?:鐘頭?|小時)/.exec(text);
  if (zhHrMatch) {
    const rawNum = zhHrMatch[1] ?? '';
    const base = zhNumMap[rawNum] ?? Number(rawNum);
    if (!Number.isNaN(base)) {
      const half = zhHrMatch[2] ? 30 : 0;
      return Math.round(base * 60 + half);
    }
  }

  const zhMinMatch = /(\d+)\s*分鐘/.exec(text);
  if (zhMinMatch) {
    return Number(zhMinMatch[1]);
  }

  return null;
}

function extractColleagueAssignee(text: string): string {
  const match =
    /(?:叫|俾|畀|搵|比|assign(?:ed)?\s*to|for|ask|tell|have)\s+([A-Z][a-z]{2,18})\b/.exec(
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
    /(?:dsp|q-sys|biamp|audio|mic|shure|speaker|echo|aec|dante|收音咪|喇叭|回音)/i.test(
      segment
    )
  ) {
    return 'Audio / DSP';
  }
  if (
    /(?:hdmi|matrix|display|tv|projector|led|novastar|video|screen|黑畫面|投影機|畫面)/i.test(
      segment
    )
  ) {
    return 'Video / Display';
  }
  if (
    /(?:crestron|extron|touch\s*panel|control|firmware|code|program|設定|更新)/i.test(
      segment
    )
  ) {
    return 'Control / Configuration';
  }
  if (
    /(?:cable|usb-c|cat6|wiring|terminat|rack|antenna|rf|線|走線|天線)/i.test(
      segment
    )
  ) {
    return 'Cabling & Hardware';
  }
  return 'AV System Service';
}

function runLocalHeuristicParser(
  transcript: string,
  taskContext?: VoiceParseRequest['taskContext']
): VoiceParseResponse {
  const normalizedInput = stripExistingMarkdownScaffolding(transcript);
  const cleaned = normalizedInput.replace(/\s+/g, ' ').trim();
  const segments = normalizedInput
    .split(
      /(?:[。！？!?;\n]+|(?:\.\s+)|(?:，(?=\s*(?:另外|跟住|然後|需要|建議|之後|下次|同埋|已經|到達|去到))))/
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 1);

  let arrivalStatus = '';
  const equipmentSummary: string[] = [];
  const findings: string[] = [];
  const actionsTaken: string[] = [];
  const testingParts: string[] = [];
  const followUpItems: ParsedFollowUpItem[] = [];
  const quoteItems: ParsedQuoteItem[] = [];

  const arrivalRegex =
    /(?:到達|去到|到場|一開始|on arrival|arrived|upon arrival|client reported|reported that)/i;
  const hardwareChangeRegex =
    /(?:replaced|installed|mounted|decommissioned|swapped|new unit|安裝咗|換咗|更換咗|拆除咗)/i;
  const findingRegex =
    /(?:問題|故障|壞|冇聲|無聲|回音|斷線|干擾|黑畫面|閃|發現|檢查咗|接觸不良|issue|fault|echo|dropout|intermittent|failed|broken|defect|shift|noise|symptom|found|root cause)/i;
  const testingRegex =
    /(?:測試|驗證|正常|交接|handover|verified|tested|confirmed|walkthrough|sign-?off|operational)/i;
  const followUpRegex =
    /(?:跟進|下次|再返去|安排|預約|覆檢|確認|線路圖|平面圖|pending|follow[\s-]?up|next visit|schedule|check again|revisit|return visit|monitoring|todo|need to)/i;
  const quoteRegex =
    /(?:報價|建議換|建議更換|建議升級|加裝|升級|quote|upgrade|recommend|propose|replace.*with|new\s+(?:mic|cable|switch|dsp|display|camera))/i;

  const locationPrefix =
    taskContext?.siteLocation?.split(',')[0]?.trim() ||
    taskContext?.projectName?.trim() ||
    'On-Site AV System';

  const seen = new Set<string>();
  for (const seg of segments) {
    const cleanSeg = seg.replace(/^Testing\s*&\s*handover:\s*/i, '').trim();
    if (!cleanSeg) continue;
    const key = cleanSeg.toLowerCase().replace(/[.。]+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);

    if (!arrivalStatus && arrivalRegex.test(cleanSeg)) {
      arrivalStatus = cleanSeg;
    }

    if (hardwareChangeRegex.test(cleanSeg)) {
      equipmentSummary.push(`${locationPrefix} - ${cleanSeg} (Qty: 1)`);
    }

    if (followUpRegex.test(cleanSeg)) {
      followUpItems.push({
        title: cleanSeg.length > 90 ? `${cleanSeg.slice(0, 87)}...` : cleanSeg,
        assignee: extractColleagueAssignee(cleanSeg),
        notes: cleanSeg.length > 90 ? cleanSeg : '',
      });
    }

    if (quoteRegex.test(cleanSeg)) {
      const qtyMatch = /(\d+)\s*(?:條|隻|個|套|pcs|units?|sets?|m\b)/i.exec(
        cleanSeg
      );
      const qty = qtyMatch && Number(qtyMatch[1]) > 0 ? Number(qtyMatch[1]) : 1;
      quoteItems.push({
        item: cleanSeg.length > 64 ? `${cleanSeg.slice(0, 61)}...` : cleanSeg,
        qty,
        notes: cleanSeg,
      });
    }

    if (testingRegex.test(cleanSeg) && !followUpRegex.test(cleanSeg)) {
      testingParts.push(cleanSeg);
    } else if (findingRegex.test(cleanSeg)) {
      findings.push(cleanSeg);
    } else if (!followUpRegex.test(cleanSeg) && !quoteRegex.test(cleanSeg)) {
      const colonSplit = /^([^:]{2,36}):\s+(.+)$/.exec(cleanSeg);
      if (colonSplit && colonSplit[1] && colonSplit[2]) {
        actionsTaken.push(`${colonSplit[1].trim()}: ${colonSplit[2].trim()}`);
      } else {
        actionsTaken.push(`${inferActionCategory(cleanSeg)}: ${cleanSeg}`);
      }
    }
  }

  if (!arrivalStatus) {
    arrivalStatus =
      segments[0] ||
      'Arrived on site for scheduled AV inspection and troubleshooting.';
  }

  if (findings.length === 0) {
    findings.push(cleaned);
  }

  if (actionsTaken.length === 0) {
    actionsTaken.push(
      'On-Site Service: Performed diagnostic inspection and on-site AV adjustments.'
    );
  }

  const testingAndHandover =
    testingParts.length > 0
      ? testingParts.join(' ')
      : followUpItems.length > 0
        ? 'Completed interim functional checks and updated client on next follow-up steps.'
        : 'Completed functional verification and system checks; confirmed operational with client.';

  const formattedMarkdown = buildStrictReportBodyMarkdown({
    arrivalStatus,
    equipmentSummary,
    findings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
  });

  return {
    provider: 'heuristic',
    arrivalStatus,
    equipmentSummary,
    findings,
    actionsTaken,
    testingAndHandover,
    followUpItems: followUpItems.slice(0, 6),
    quoteItems: quoteItems.slice(0, 6),
    formattedMarkdown,
    suggestedDurationMinutes: parseDurationHeuristic(cleaned),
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

function parseFollowUpsArray(value: unknown): ParsedFollowUpItem[] {
  if (!Array.isArray(value)) return [];
  const out: ParsedFollowUpItem[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ title: item.trim(), assignee: '', notes: '' });
    } else if (typeof item === 'object' && item !== null) {
      const obj = item as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      if (!title) continue;
      out.push({
        title,
        assignee: typeof obj.assignee === 'string' ? obj.assignee.trim() : '',
        notes: typeof obj.notes === 'string' ? obj.notes.trim() : '',
      });
    }
  }
  return out;
}

function parseQuoteItemsArray(value: unknown): ParsedQuoteItem[] {
  if (!Array.isArray(value)) return [];
  const out: ParsedQuoteItem[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const obj = entry as Record<string, unknown>;
    const rawName =
      typeof obj.item === 'string'
        ? obj.item.trim()
        : typeof obj.equipmentName === 'string'
          ? obj.equipmentName.trim()
          : '';
    if (!rawName) continue;
    const rawQty = Number(obj.qty ?? obj.quantity ?? 1);
    const qty = Number.isFinite(rawQty) && rawQty > 0 ? Math.round(rawQty) : 1;
    const notes =
      typeof obj.notes === 'string'
        ? obj.notes.trim()
        : typeof obj.engineeringNotes === 'string'
          ? obj.engineeringNotes.trim()
          : '';
    out.push({ item: rawName, qty, notes });
  }
  return out;
}

function sanitizeParsedPayload(
  raw: Record<string, unknown>,
  provider: 'gemini' | 'openai',
  fallbackTranscript: string,
  modelUsed?: string
): VoiceParseResponse {
  const arrivalStatus =
    typeof raw.arrivalStatus === 'string' ? raw.arrivalStatus.trim() : '';
  const equipmentSummary = toStringArray(raw.equipmentSummary);
  const findings = toStringArray(raw.findings ?? raw.keyFindings);
  const actionsTaken = parseActionsArray(raw.actionsTaken);
  const testingAndHandover =
    typeof raw.testingAndHandover === 'string'
      ? raw.testingAndHandover.trim()
      : '';
  const followUpItems = parseFollowUpsArray(
    raw.followUpItems ?? raw.suggestedFollowUps
  );
  const quoteItems = parseQuoteItemsArray(
    raw.quoteItems ?? raw.suggestedQuoteItems
  );

  const safeFindings =
    findings.length > 0 ? findings : [fallbackTranscript];

  const formattedMarkdown = buildStrictReportBodyMarkdown({
    arrivalStatus,
    equipmentSummary,
    findings: safeFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
  });

  const rawDuration = raw.suggestedDurationMinutes;
  const suggestedDurationMinutes =
    typeof rawDuration === 'number' &&
    Number.isFinite(rawDuration) &&
    rawDuration > 0
      ? Math.round(rawDuration)
      : null;

  return {
    provider,
    modelUsed,
    arrivalStatus,
    equipmentSummary,
    findings: safeFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
    quoteItems,
    formattedMarkdown,
    suggestedDurationMinutes,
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

function getGeminiModelCandidates(): string[] {
  const envModel = process.env.GEMINI_MODEL?.trim().replace(/^models\//i, '');
  const list = [envModel || DEFAULT_GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS];
  const unique: string[] = [];
  for (const m of list) {
    if (m && !unique.includes(m)) unique.push(m);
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
    maxOutputTokens: 2048,
    responseMimeType: 'application/json',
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
    signal: AbortSignal.timeout(10000),
  });
}

async function parseWithGemini(
  apiKey: string,
  userPrompt: string,
  transcript: string
): Promise<VoiceParseResponse> {
  const candidates = getGeminiModelCandidates();
  const attemptErrors: string[] = [];

  for (const model of candidates) {
    const isGemini25 = /^gemini-2\.5-/i.test(model);

    let response: Response;
    try {
      response = await callGeminiOnce(apiKey, model, userPrompt, isGemini25);

      // If a model rejects thinkingConfig with HTTP 400, retry once without it
      if (response.status === 400 && isGemini25) {
        response = await callGeminiOnce(apiKey, model, userPrompt, false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'network/timeout error';
      console.error(`[Gemini] model=${model} request failed: ${msg}`);
      attemptErrors.push(`${model}: ${msg}`);
      continue;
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
        `[Gemini] model=${model} HTTP ${response.status}${googleMessage ? `: ${googleMessage}` : ''}`
      );
      const summary = `${model}: HTTP ${response.status}${googleMessage ? ` (${googleMessage.slice(0, 100)})` : ''}`;
      attemptErrors.push(summary);

      // Fail over to the next candidate on 404 (retired), 429 (quota), or 5xx (transient overload)
      if (
        response.status === 404 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        continue;
      }
      throw new Error(summary);
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      attemptErrors.push(`${model}: empty response`);
      continue;
    }

    const parsed = extractJsonObject(text);
    return sanitizeParsedPayload(parsed, 'gemini', transcript, model);
  }

  throw new Error(attemptErrors.join(' | ') || 'All Gemini models failed');
}

async function parseWithOpenAI(
  apiKey: string,
  userPrompt: string,
  transcript: string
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
  return sanitizeParsedPayload(parsed, 'openai', transcript, model);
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

  const ctx = body.taskContext;
  const contextLines = [
    ctx?.serviceDate ? `Date: ${ctx.serviceDate}` : '',
    ctx?.startTime || ctx?.endTime
      ? `Time: ${ctx?.startTime || '?'} – ${ctx?.endTime || '?'}`
      : '',
    ctx?.technicianName ? `Prepared By: ${ctx.technicianName}` : '',
    ctx?.clientName || ctx?.taskTitle
      ? `Client / Project: ${[ctx?.clientName, ctx?.taskTitle].filter(Boolean).join(' - ')}`
      : '',
    ctx?.siteLocation ? `Location: ${ctx.siteLocation}` : '',
    ctx?.serviceStatus ? `Current Service Status: ${ctx.serviceStatus}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = `${contextLines}\n\nTechnician's Full Story (auto-detect language):\n${cleanTranscript}`;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    try {
      const result = await parseWithGemini(
        geminiKey,
        userPrompt,
        cleanTranscript
      );
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const fallback = runLocalHeuristicParser(cleanTranscript, ctx);
      fallback.notice = `Gemini parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local fallback parser.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  if (openaiKey) {
    try {
      const result = await parseWithOpenAI(
        openaiKey,
        userPrompt,
        cleanTranscript
      );
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const fallback = runLocalHeuristicParser(cleanTranscript, ctx);
      fallback.notice = `OpenAI parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local fallback parser.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  const result = runLocalHeuristicParser(cleanTranscript, ctx);
  return NextResponse.json(result, { status: 200 });
}
