import { NextRequest, NextResponse } from 'next/server';
import type {
  FollowUpPriority,
  QuoteProposalType,
  QuoteUrgency,
  SuggestedFollowUp,
  SuggestedQuoteItem,
  VoiceParseRequest,
  VoiceParseResponse,
} from '@/types';

export const dynamic = 'force-dynamic';

const SYSTEM_PROMPT = `You are a senior AV & ELV field service documentation assistant in Hong Kong.
Technicians dictate field service notes in Cantonese (zh-HK), English, or mixed HK bilingual Cantonese-English.
Convert the raw transcript into a clean, professional, structured JSON response with NO markdown code fences.

Return STRICT JSON matching this schema:
{
  "formattedMarkdown": "string — concise, well-structured Markdown using headings like ### 現場檢查及處理 (On-Site Work), ### 發現問題 (Findings), ### 測試及驗證 (Verification), and clean bullet points. Preserve technical models/terms accurately.",
  "suggestedFollowUps": [
    {
      "title": "string — actionable next step",
      "assignee": "string (optional)",
      "priority": "high" | "medium" | "low",
      "notes": "string (optional)"
    }
  ],
  "suggestedQuoteItems": [
    {
      "equipmentName": "string — part/equipment recommended for replacement or upgrade",
      "modelOrSku": "string (optional)",
      "quantity": 1,
      "unit": "pcs",
      "proposalType": "replacement" | "upgrade" | "consumable" | "labor_followup" | "new_addition",
      "urgency": "immediate" | "next_visit" | "optional_upgrade",
      "engineeringNotes": "string — technical handoff note for sales/quoting team (no pricing)"
    }
  ],
  "suggestedDurationMinutes": number | null
}

Rules:
- Never fabricate model numbers or client names not present in the transcript or context.
- Keep language natural to what the technician dictated (Cantonese/Traditional Chinese + English technical terms is preferred if dictated in zh-HK).
- Only include suggestedFollowUps and suggestedQuoteItems if actually mentioned or strongly implied.`;

function parseDurationHeuristic(text: string): number | null {
  const lower = text.toLowerCase();

  // English hours & minutes e.g. "2.5 hours", "1 hr 30 min", "90 mins"
  const hrMinMatch = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\s*(?:(\d+)\s*(?:minutes?|mins?|m))?/i.exec(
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

  // Cantonese/Chinese patterns e.g. "兩個半鐘", "2個鐘", "90分鐘", "一個鐘"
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

  const zhHrMatch = /([一兩二三四五六七八]|\d+(?:\.\d+)?)\s*個?(半)?(?:鐘頭?|小時)/.exec(
    text
  );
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

function runLocalHeuristicParser(
  transcript: string,
  lang?: string
): VoiceParseResponse {
  const cleaned = transcript.replace(/\s+/g, ' ').trim();
  const segments = cleaned
    .split(/(?:[。！？!?;\n]+|(?:\.\s+)|(?:，(?=\s*(?:另外|跟住|然後|需要|建議|之後|下次|同埋))))/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);

  const workBullets: string[] = [];
  const findingBullets: string[] = [];
  const followUpSentences: string[] = [];
  const quoteSentences: string[] = [];

  const findingRegex =
    /(?:問題|故障|壞|冇聲|無聲|回音|斷線|干擾|黑畫面|閃|issue|fault|echo|dropout|intermittent|failed|broken|defect|shift|noise)/i;
  const followUpRegex =
    /(?:跟進|下次|再返去|安排|預約|覆檢|確認|線路圖|平面圖|follow[\s-]?up|next visit|schedule|check again|revisit|todo|need to)/i;
  const quoteRegex =
    /(?:報價|換|更換|升級|加裝|買|訂|零件|線材|quote|replace|upgrade|new|add|install|cable|dsp|mic|microphone|switch|amplifier|projector|receiver|antenna|card)/i;

  for (const seg of segments) {
    if (followUpRegex.test(seg)) {
      followUpSentences.push(seg);
    }
    if (quoteRegex.test(seg)) {
      quoteSentences.push(seg);
    }
    if (findingRegex.test(seg)) {
      findingBullets.push(seg);
    } else {
      workBullets.push(seg);
    }
  }

  const isZh = (lang ?? 'zh-HK').toLowerCase().startsWith('zh');
  const mdParts: string[] = [];

  mdParts.push(
    isZh
      ? '### 現場檢查及處理 (On-Site Work Performed)'
      : '### On-Site Work Performed'
  );
  if (workBullets.length > 0) {
    workBullets.forEach((b) => mdParts.push(`- ${b}`));
  } else {
    mdParts.push(`- ${cleaned}`);
  }

  if (findingBullets.length > 0) {
    mdParts.push('');
    mdParts.push(
      isZh ? '### 發現問題及診斷 (Issues & Findings)' : '### Issues & Findings'
    );
    findingBullets.forEach((b) => mdParts.push(`- ${b}`));
  }

  const suggestedFollowUps: SuggestedFollowUp[] = followUpSentences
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
    formattedMarkdown: mdParts.join('\n'),
    suggestedFollowUps,
    suggestedQuoteItems,
    suggestedDurationMinutes: parseDurationHeuristic(cleaned),
    notice:
      'Structured using local heuristic parser (set GEMINI_API_KEY or OPENAI_API_KEY for LLM-enhanced structuring).',
  };
}

function sanitizeParsedPayload(
  raw: Record<string, unknown>,
  provider: 'gemini' | 'openai',
  fallbackTranscript: string
): VoiceParseResponse {
  const formattedMarkdown =
    typeof raw.formattedMarkdown === 'string' && raw.formattedMarkdown.trim()
      ? raw.formattedMarkdown.trim()
      : fallbackTranscript;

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
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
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
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => {
      const proposalType = validTypes.has(item.proposalType as QuoteProposalType)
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
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'pcs',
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
    typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.round(rawDuration)
      : null;

  return {
    provider,
    formattedMarkdown,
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

async function parseWithGemini(
  apiKey: string,
  userPrompt: string,
  transcript: string
): Promise<VoiceParseResponse> {
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.0-flash';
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
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`Gemini API HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned empty response');

  const parsed = extractJsonObject(text);
  return sanitizeParsedPayload(parsed, 'gemini', transcript);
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
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`OpenAI API HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned empty response');

  const parsed = extractJsonObject(text);
  return sanitizeParsedPayload(parsed, 'openai', transcript);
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

  const transcript = body.transcript?.trim();
  if (!transcript) {
    return NextResponse.json(
      { error: 'Transcript is required.' },
      { status: 400 }
    );
  }

  const contextLines = [
    body.taskContext?.taskTitle ? `Task: ${body.taskContext.taskTitle}` : '',
    body.taskContext?.clientName ? `Client: ${body.taskContext.clientName}` : '',
    body.taskContext?.projectName
      ? `Project: ${body.taskContext.projectName}`
      : '',
    body.taskContext?.siteLocation
      ? `Site: ${body.taskContext.siteLocation}`
      : '',
    `Speech Language: ${body.lang || 'zh-HK'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = `${contextLines}\n\nRaw Technician Voice Transcript:\n${transcript}`;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    try {
      const result = await parseWithGemini(geminiKey, userPrompt, transcript);
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const fallback = runLocalHeuristicParser(transcript, body.lang);
      fallback.notice = `Gemini parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local heuristic fallback.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  if (openaiKey) {
    try {
      const result = await parseWithOpenAI(openaiKey, userPrompt, transcript);
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const fallback = runLocalHeuristicParser(transcript, body.lang);
      fallback.notice = `OpenAI parse failed (${error instanceof Error ? error.message : 'unknown error'}); applied local heuristic fallback.`;
      return NextResponse.json(fallback, { status: 200 });
    }
  }

  const result = runLocalHeuristicParser(transcript, body.lang);
  return NextResponse.json(result, { status: 200 });
}
