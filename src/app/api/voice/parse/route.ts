import { NextRequest, NextResponse } from 'next/server';
import { buildStrictReportBodyMarkdown } from '@/services/reportFormatter';
import type {
  FollowUpPriority,
  ParsedActionItem,
  QuoteProposalType,
  QuoteUrgency,
  SuggestedFollowUp,
  SuggestedQuoteItem,
  VoiceParseRequest,
  VoiceParseResponse,
} from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
];

const SYSTEM_PROMPT = `You are a senior AV & ELV field service documentation specialist.
Automatically detect the language of the technician's input notes—whether Cantonese (zh-HK), Traditional Chinese, Simplified Chinese, English, or mixed Cantonese/Chinese-English code-switching—without needing any language hint.
Convert the notes into a clean, natural, client-ready professional English structured JSON payload that strictly conforms to the company's Service Report Markdown template:

## Service Report
* **Date:** [YYYY-MM-DD]
* **Time:** [Start Time – End Time]
* **Prepared By:** [Technician Name, e.g., Jacky]
* **Client / Project:** [Client Name - Issue/Task Description]
* **Location:** [Full Site Address, including Postal Code]
---
### **Equipment Summary** (Optional)
* [Include ONLY if new, replaced, or decommissioned hardware is involved. Format as: Location/Subsystem - Make & Model (Qty: X). Omit this section entirely for pure service, inspection, or software-only visits.]
---
### **Key Findings & Troubleshooting**
* [Initial site status, diagnostic steps, client-reported symptoms, identified root causes]
---
### **Actions Taken**
* **[Category/Hardware]:** [Physical mounting, replacements, wiring/terminations, settings/code changed]
* **Testing, Verification & Client Handover:** [Functional verification, communication tests, system checks, handover status, client walkthrough, operational sign-off]
---
### **Follow-Up Action Items** (Optional)
* [Include ONLY if there are pending parts, open issues, follow-up monitoring, or scheduled return visits. Omit this section entirely if the job is complete.]

Return STRICT JSON ONLY (no markdown code fences) matching this exact schema:
{
  "equipmentSummary": [
    "Location/Subsystem - Make & Model (Qty: X)"
  ],
  "keyFindings": [
    "Concise bullet describing initial site status, diagnostic steps, symptoms, or root cause"
  ],
  "actionsTaken": [
    {
      "category": "Category/Hardware (e.g., DSP / Audio, Video Matrix, Cabling & Terminations)",
      "detail": "Physical mounting, replacements, wiring/terminations, or settings/code changed"
    }
  ],
  "testingAndHandover": "Functional verification, communication tests, system checks, handover status, client walkthrough, and operational sign-off",
  "followUpItems": [
    "Pending parts, open issue, monitoring item, or scheduled return visit"
  ],
  "suggestedFollowUps": [
    {
      "title": "Actionable follow-up task",
      "assignee": "string (optional)",
      "priority": "high" | "medium" | "low",
      "notes": "string (optional)"
    }
  ],
  "suggestedQuoteItems": [
    {
      "equipmentName": "Equipment or part name",
      "modelOrSku": "Make & model (optional)",
      "quantity": 1,
      "unit": "pcs",
      "proposalType": "replacement" | "upgrade" | "consumable" | "labor_followup" | "new_addition",
      "urgency": "immediate" | "next_visit" | "optional_upgrade",
      "engineeringNotes": "Technical handoff note for sales/quoting team (no pricing)"
    }
  ],
  "suggestedDurationMinutes": number | null
}

Strict Rules:
1. Auto-detect input language (Cantonese, Traditional/Simplified Chinese, English, or mixed code-switching) and output polished, concise, natural professional English technical prose while preserving exact make/model numbers, room names, and site addresses verbatim.
2. If the input already contains Markdown headings, bullets, or dividers from an earlier structuring pass, treat the underlying content cleanly and NEVER duplicate headings, stack sections, or nest bullets.
3. equipmentSummary MUST be [] (empty array) for pure service, inspection, troubleshooting, or software/configuration-only visits where no hardware was newly installed, replaced, or decommissioned. When hardware IS involved, strictly format each entry as "Location/Subsystem - Make & Model (Qty: X)".
4. Do NOT include a "Testing, Verification & Client Handover" entry inside actionsTaken — place that exclusively in the testingAndHandover string field.
5. followUpItems MUST be [] (empty array) if the job is complete with no pending parts, open issues, monitoring, or return visits.
6. Never invent model numbers, postal codes, or hardware not supported by the transcript or task context.`;

/**
 * Strips previously generated Service Report Markdown headings, horizontal rules,
 * and bullet markers so re-parsing already-structured notes stays clean and idempotent.
 */
function stripExistingMarkdownScaffolding(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const cleanedLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^-{3,}$/.test(trimmed)) continue;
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
      .replace(/^\*\*Testing,\s*Verification\s*&\s*Client\s*Handover:\*\*\s*/i, 'Testing & handover: ')
      .replace(/^\*\*([^*]{1,48}):\*\*\s*/, '$1: ')
      .trim();

    if (withoutBullet) {
      cleanedLines.push(withoutBullet);
    }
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
      /(?:[。！？!?;\n]+|(?:\.\s+)|(?:，(?=\s*(?:另外|跟住|然後|需要|建議|之後|下次|同埋|已經))))/
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 1);

  const equipmentSummary: string[] = [];
  const keyFindings: string[] = [];
  const actionsTaken: ParsedActionItem[] = [];
  const testingParts: string[] = [];
  const followUpItems: string[] = [];
  const quoteSentences: string[] = [];

  const hardwareChangeRegex =
    /(?:replaced|installed|mounted|decommissioned|swapped|new unit|安裝咗|換咗|更換咗|拆除咗)/i;
  const findingRegex =
    /(?:問題|故障|壞|冇聲|無聲|回音|斷線|干擾|黑畫面|閃|發現|檢查咗|接觸不良|issue|fault|echo|dropout|intermittent|failed|broken|defect|shift|noise|symptom|found|root cause)/i;
  const testingRegex =
    /(?:測試|驗證|正常|交接|handover|verified|tested|confirmed|walkthrough|sign-?off|operational)/i;
  const followUpRegex =
    /(?:跟進|下次|再返去|安排|預約|覆檢|確認|線路圖|平面圖|pending|follow[\s-]?up|next visit|schedule|check again|revisit|return visit|monitoring|todo|need to)/i;
  const quoteRegex =
    /(?:報價|換|更換|升級|加裝|買|訂|零件|線材|quote|replace|upgrade|new|add|install|cable|dsp|mic|microphone|switch|amplifier|projector|receiver|antenna|card)/i;

  const locationPrefix =
    taskContext?.siteLocation?.split(',')[0]?.trim() ||
    taskContext?.projectName?.trim() ||
    'On-Site AV System';

  const seenSegments = new Set<string>();
  for (const seg of segments) {
    const cleanSeg = seg
      .replace(/^Testing\s*&\s*handover:\s*/i, '')
      .trim();
    if (!cleanSeg) continue;
    const dedupeKey = cleanSeg.toLowerCase().replace(/[.。]+$/, '');
    if (seenSegments.has(dedupeKey)) continue;
    seenSegments.add(dedupeKey);

    if (hardwareChangeRegex.test(cleanSeg)) {
      equipmentSummary.push(`${locationPrefix} - ${cleanSeg} (Qty: 1)`);
    }
    if (followUpRegex.test(cleanSeg)) {
      followUpItems.push(cleanSeg);
    }
    if (quoteRegex.test(cleanSeg)) {
      quoteSentences.push(cleanSeg);
    }

    if (testingRegex.test(cleanSeg) && !followUpRegex.test(cleanSeg)) {
      testingParts.push(cleanSeg);
    } else if (findingRegex.test(cleanSeg)) {
      keyFindings.push(cleanSeg);
    } else if (!followUpRegex.test(cleanSeg)) {
      const colonSplit = /^([^:]{2,36}):\s+(.+)$/.exec(cleanSeg);
      if (colonSplit && colonSplit[1] && colonSplit[2]) {
        actionsTaken.push({
          category: colonSplit[1].trim(),
          detail: colonSplit[2].trim(),
        });
      } else {
        actionsTaken.push({
          category: inferActionCategory(cleanSeg),
          detail: cleanSeg,
        });
      }
    }
  }

  if (keyFindings.length === 0) {
    keyFindings.push(cleaned);
  }

  if (actionsTaken.length === 0) {
    actionsTaken.push({
      category: 'On-Site Service',
      detail: 'Performed diagnostic inspection and on-site AV adjustments.',
    });
  }

  const testingAndHandover =
    testingParts.length > 0
      ? testingParts.join(' ')
      : followUpItems.length > 0
        ? 'Completed interim functional checks and updated client on next follow-up steps.'
        : 'Completed functional verification and system checks; confirmed operational with client.';

  const formattedMarkdown = buildStrictReportBodyMarkdown({
    equipmentSummary,
    keyFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
  });

  const suggestedFollowUps: SuggestedFollowUp[] = followUpItems
    .slice(0, 4)
    .map((s) => ({
      title: s.length > 90 ? `${s.slice(0, 87)}...` : s,
      priority: /緊急|urgent|immediately|asap/i.test(s) ? 'high' : 'medium',
      notes: s.length > 90 ? s : '',
    }));

  const suggestedQuoteItems: SuggestedQuoteItem[] = quoteSentences
    .slice(0, 4)
    .map((s) => {
      const proposalType: QuoteProposalType = /升級|upgrade/i.test(s)
        ? 'upgrade'
        : /加裝|新增|add|new/i.test(s)
          ? 'new_addition'
          : /線|cable|connector|耗材/i.test(s)
            ? 'consumable'
            : 'replacement';

      const urgency: QuoteUrgency = /緊急|壞|urgent|broken|failed/i.test(s)
        ? 'immediate'
        : /建議|升級|optional|upgrade/i.test(s)
          ? 'optional_upgrade'
          : 'next_visit';

      return {
        equipmentName: s.length > 56 ? `${s.slice(0, 53)}...` : s,
        quantity: 1,
        unit: 'pcs',
        proposalType,
        urgency,
        engineeringNotes: s,
      };
    });

  return {
    provider: 'heuristic',
    formattedMarkdown,
    equipmentSummary,
    keyFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
    suggestedFollowUps,
    suggestedQuoteItems,
    suggestedDurationMinutes: parseDurationHeuristic(cleaned),
    notice:
      'Structured into the strict Service Report template via local parser (set GEMINI_API_KEY or OPENAI_API_KEY for full AI translation & structuring).',
  };
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function sanitizeParsedPayload(
  raw: Record<string, unknown>,
  provider: 'gemini' | 'openai',
  fallbackTranscript: string,
  modelUsed?: string
): VoiceParseResponse {
  const equipmentSummary = toStringArray(raw.equipmentSummary);
  const keyFindings = toStringArray(raw.keyFindings);
  const followUpItems = toStringArray(raw.followUpItems);

  const rawActions = Array.isArray(raw.actionsTaken) ? raw.actionsTaken : [];
  const actionsTaken: ParsedActionItem[] = rawActions
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null
    )
    .map((item) => ({
      category:
        typeof item.category === 'string' && item.category.trim()
          ? item.category.trim()
          : 'AV System Service',
      detail: typeof item.detail === 'string' ? item.detail.trim() : '',
    }))
    .filter((item) => item.detail.length > 0);

  const testingAndHandover =
    typeof raw.testingAndHandover === 'string'
      ? raw.testingAndHandover.trim()
      : '';

  const formattedMarkdown = buildStrictReportBodyMarkdown({
    equipmentSummary,
    keyFindings: keyFindings.length > 0 ? keyFindings : [fallbackTranscript],
    actionsTaken,
    testingAndHandover,
    followUpItems,
  });

  const validPriorities = new Set<FollowUpPriority>(['high', 'medium', 'low']);
  const validTypes = new Set<QuoteProposalType>([
    'replacement',
    'upgrade',
    'consumable',
    'labor_followup',
    'new_addition',
  ]);
  const validUrgencies = new Set<QuoteUrgency>([
    'immediate',
    'next_visit',
    'optional_upgrade',
  ]);

  const rawFollowUps = Array.isArray(raw.suggestedFollowUps)
    ? raw.suggestedFollowUps
    : [];
  const suggestedFollowUps: SuggestedFollowUp[] = rawFollowUps
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null
    )
    .map((item) => {
      const priority = validPriorities.has(item.priority as FollowUpPriority)
        ? (item.priority as FollowUpPriority)
        : 'medium';
      return {
        title: typeof item.title === 'string' ? item.title.trim() : '',
        assignee: typeof item.assignee === 'string' ? item.assignee.trim() : '',
        priority,
        notes: typeof item.notes === 'string' ? item.notes.trim() : '',
      };
    })
    .filter((item) => item.title.length > 0);

  const rawQuotes = Array.isArray(raw.suggestedQuoteItems)
    ? raw.suggestedQuoteItems
    : [];
  const suggestedQuoteItems: SuggestedQuoteItem[] = rawQuotes
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null
    )
    .map((item) => {
      const proposalType = validTypes.has(
        item.proposalType as QuoteProposalType
      )
        ? (item.proposalType as QuoteProposalType)
        : 'replacement';
      const urgency = validUrgencies.has(item.urgency as QuoteUrgency)
        ? (item.urgency as QuoteUrgency)
        : 'next_visit';
      const qty = Number(item.quantity);
      return {
        equipmentName:
          typeof item.equipmentName === 'string'
            ? item.equipmentName.trim()
            : '',
        modelOrSku:
          typeof item.modelOrSku === 'string' ? item.modelOrSku.trim() : '',
        quantity: Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 1,
        unit:
          typeof item.unit === 'string' && item.unit.trim()
            ? item.unit.trim()
            : 'pcs',
        proposalType,
        urgency,
        engineeringNotes:
          typeof item.engineeringNotes === 'string'
            ? item.engineeringNotes.trim()
            : '',
      };
    })
    .filter((item) => item.equipmentName.length > 0);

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
    formattedMarkdown,
    equipmentSummary,
    keyFindings,
    actionsTaken,
    testingAndHandover,
    followUpItems,
    suggestedFollowUps,
    suggestedQuoteItems,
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

async function parseWithGemini(
  apiKey: string,
  userPrompt: string,
  transcript: string
): Promise<VoiceParseResponse> {
  const candidates = getGeminiModelCandidates();
  let lastErrorMessage = 'Gemini API request failed';

  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(20000),
    });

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

      // Log status + model + Google error message (never log GEMINI_API_KEY)
      console.error(
        `[Gemini] model=${model} HTTP ${response.status}${googleMessage ? `: ${googleMessage}` : ''}`
      );
      lastErrorMessage = `Gemini API HTTP ${response.status} (${model})${googleMessage ? `: ${googleMessage.slice(0, 140)}` : ''}`;

      // If model was deprecated/not found (404), try the next fallback model
      if (response.status === 404) {
        continue;
      }
      throw new Error(lastErrorMessage);
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      lastErrorMessage = `Gemini (${model}) returned an empty response`;
      throw new Error(lastErrorMessage);
    }

    const parsed = extractJsonObject(text);
    return sanitizeParsedPayload(parsed, 'gemini', transcript, model);
  }

  throw new Error(lastErrorMessage);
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

  // Strip any previously generated Markdown scaffolding so repeated structuring stays clean & idempotent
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

  const userPrompt = `${contextLines}\n\nTechnician Notes (auto-detect language):\n${cleanTranscript}`;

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
      fallback.notice = `Gemini parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local heuristic fallback.`;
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
      fallback.notice = `OpenAI parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local heuristic fallback.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  const result = runLocalHeuristicParser(cleanTranscript, ctx);
  return NextResponse.json(result, { status: 200 });
}
