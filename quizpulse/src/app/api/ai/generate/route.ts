import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { requireAuth } from '@/lib/auth';
import { randomizeMcqOptions } from '@/lib/questionShuffle';
import type { OptionColor, QuizQuestionDTO } from '@/types/quiz';

export const maxDuration = 300;

export type AiAgentChoice = 'auto' | 'gemini' | 'grok' | 'openai' | 'claude';

const AGENT_DISPLAY_LABELS: Record<AiAgentChoice, string> = {
  auto: 'Default AI',
  gemini: 'Gemini',
  grok: 'Grok',
  openai: 'ChatGPT',
  claude: 'Claude',
};

const generateRequestSchema = z.object({
  topic: z.string().trim().max(300).optional().default(''),
  notes: z.string().trim().max(300000).optional().default(''),
  sourceUrl: z.string().trim().max(1000).optional().default(''),
  customPrompt: z.string().trim().max(4000).optional().default(''),
  agent: z
    .enum(['auto', 'gemini', 'grok', 'openai', 'claude'])
    .optional()
    .default('auto'),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  questionStyle: z
    .enum([
      'Conceptual',
      'Scenario-Based',
      'Numerical/Code Output',
      'Exam-Style',
      'Rapid-Fire',
    ])
    .optional()
    .default('Conceptual'),
  count: z.number().int().min(1).max(1000).default(10),
  includeTrueFalse: z.boolean().optional().default(true),
  autoExplanations: z.boolean().optional().default(true),
  includeMultiSelect: z.boolean().optional().default(false),
  stream: z.boolean().optional().default(true),
});

const rawAiQuestionSchema = z.object({
  type: z.enum(['multiple_choice', 'true_false']).default('multiple_choice'),
  prompt: z.string().min(4),
  timeLimit: z.number().optional(),
  pointsMultiplier: z.number().optional(),
  multiSelect: z.boolean().optional(),
  options: z
    .array(
      z.object({
        text: z.string().min(1),
        isCorrect: z.boolean(),
      })
    )
    .min(2)
    .max(4),
  explanation: z.string().optional().default(''),
});

const rawAiResponseSchema = z.object({
  questions: z.array(rawAiQuestionSchema).min(1),
});

const COLOR_ORDER: OptionColor[] = ['red', 'blue', 'yellow', 'green'];
const BATCH_SIZE = 25;

function normalizeQuestion(
  raw: z.infer<typeof rawAiQuestionSchema>,
  generatedBy: string,
  autoExplanations = true
): QuizQuestionDTO {
  const isTrueFalse = raw.type === 'true_false' || raw.options.length === 2;
  const sliced = isTrueFalse ? raw.options.slice(0, 2) : raw.options.slice(0, 4);

  if (!sliced.some((o) => o.isCorrect)) {
    sliced[0].isCorrect = true;
  }

  const allowedTimes = [10, 20, 30, 60] as const;
  const rawTime = raw.timeLimit ?? 20;
  const timeLimit = allowedTimes.includes(rawTime as 10 | 20 | 30 | 60)
    ? (rawTime as 10 | 20 | 30 | 60)
    : 20;

  const baseOptions = sliced.map((opt, idx) => ({
    id: uuidv4(),
    text: opt.text.slice(0, 200),
    color: isTrueFalse ? (idx === 0 ? 'blue' : 'red') : COLOR_ORDER[idx],
    isCorrect: Boolean(opt.isCorrect),
  }));

  // Strict Fisher-Yates shuffle on every multiple-choice question so answer slots vary uniformly
  const finalOptions = isTrueFalse ? baseOptions : randomizeMcqOptions(baseOptions);
  const correctCount = finalOptions.filter((o) => o.isCorrect).length;

  return {
    id: uuidv4(),
    type: isTrueFalse ? 'true_false' : 'multiple_choice',
    prompt: raw.prompt.slice(0, 380),
    timeLimit,
    pointsMultiplier: raw.pointsMultiplier === 2 ? 2 : 1,
    explanation: autoExplanations ? (raw.explanation || '').slice(0, 580) : '',
    multiSelect: !isTrueFalse && (Boolean(raw.multiSelect) || correctCount > 1),
    generatedBy,
    options: finalOptions,
  };
}

function isSafePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function fetchUrlStudyText(rawUrl: string): Promise<string> {
  const safe = isSafePublicUrl(rawUrl);
  if (!safe) return '';

  try {
    const res = await fetch(safe.toString(), {
      headers: {
        'User-Agent': 'QuizPulseBot/1.0 (+https://quizpulse.app)',
        Accept: 'text/html, text/plain, application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return '';
    const html = await res.text();
    const cleaned = html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.slice(0, 24000);
  } catch {
    return '';
  }
}

function splitNotesIntoChunks(notes: string, totalBatches: number): string[] {
  if (!notes) return Array.from({ length: totalBatches }, () => '');
  const maxChunkChars = 7500;

  if (notes.length <= maxChunkChars) {
    return Array.from({ length: totalBatches }, () => notes);
  }

  const chunkCount = Math.max(totalBatches, Math.ceil(notes.length / maxChunkChars));
  const step = Math.ceil(notes.length / chunkCount);
  const overlap = 250;

  const chunks: string[] = [];
  for (let i = 0; i < totalBatches; i++) {
    const idx = i % chunkCount;
    const start = Math.max(0, idx * step - (idx > 0 ? overlap : 0));
    const end = Math.min(notes.length, start + maxChunkChars);
    chunks.push(notes.slice(start, end));
  }
  return chunks;
}

function buildBatchPrompt(params: {
  topic: string;
  chunkText: string;
  customPrompt?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  questionStyle: string;
  batchCount: number;
  batchIndex: number;
  totalBatches: number;
  includeTrueFalse: boolean;
  autoExplanations: boolean;
  includeMultiSelect: boolean;
  recentPrompts: string[];
}): string {
  const sourceBlock = params.chunkText
    ? `Source study material (section ${params.batchIndex + 1} of ${params.totalBatches}):\n"""\n${params.chunkText}\n"""\nSTRICT GROUNDING RULE: Every question MUST come directly from the facts, concepts, or questions in the source study material above. Do NOT invent unrelated trivia. If the source already contains a numbered list or table of questions, extract/adapt ONLY those existing questions cleanly.\n`
    : '';

  const customBlock = params.customPrompt?.trim()
    ? `\nCUSTOM USER PROMPT INSTRUCTIONS (Follow closely):\n${params.customPrompt.trim()}\n`
    : '';

  const dedupeBlock =
    params.recentPrompts.length > 0
      ? `\nDO NOT repeat, rephrase, or duplicate any of these already-generated questions:\n${params.recentPrompts
          .slice(-50)
          .map((p, i) => `${i + 1}. ${p}`)
          .join('\n')}\n`
      : '';

  return `You are an expert educational quiz designer creating an engaging Kahoot-style live multiplayer quiz.

Topic: ${params.topic || 'Based on provided study material'}
Difficulty: ${params.difficulty}
Question Style: ${params.questionStyle}
Batch: ${params.batchIndex + 1} of ${params.totalBatches} (explore distinct sub-topics, facts, edge cases, and concepts for this batch).
Exact number of NEW questions to generate in this batch: ${params.batchCount}
Question types allowed: ${
    params.includeTrueFalse
      ? 'mix of "multiple_choice" (4 options) and "true_false" (2 options: True and False)'
      : 'only "multiple_choice" (4 options each)'
  }
${params.includeMultiSelect ? 'Multi-select questions: Include some multiple_choice questions with 2 correct options ("multiSelect": true).' : 'Single-select: Exactly 1 option with "isCorrect": true per question.'}
Explanations: ${params.autoExplanations ? 'Include a concise 1-sentence "explanation" for every question.' : 'Keep "explanation" as "".'}

${customBlock}${sourceBlock}${dedupeBlock}
Return ONLY valid JSON matching this exact structure:
{
  "questions": [
    {
      "type": "multiple_choice",
      "prompt": "Clear, concise question under 200 characters?",
      "timeLimit": 20,
      "pointsMultiplier": 1,
      "multiSelect": false,
      "options": [
        { "text": "Option A", "isCorrect": false },
        { "text": "Option B", "isCorrect": true },
        { "text": "Option C", "isCorrect": false },
        { "text": "Option D", "isCorrect": false }
      ],
      "explanation": "Brief 1-sentence explanation."
    }
  ]
}

Rules:
- Generate EXACTLY ${params.batchCount} unique questions tailored to "${params.questionStyle}" style.
- Every multiple_choice question MUST have 4 short, distinct options (<= 100 chars each) and at least 1 option with "isCorrect": true.
- Every true_false question MUST have 2 options ("True" and "False") and exactly 1 with "isCorrect": true.
- timeLimit must be one of 10, 20, 30, or 60.
- pointsMultiplier must be 1 (or occasionally 2 for harder bonus questions).
- Output raw JSON only, no markdown fences.`;
}

interface ResolvedProvider {
  kind: 'gemini' | 'grok_xai' | 'groq' | 'openai' | 'claude';
  apiKey: string;
  displayLabel: string;
}

function isRealKey(val?: string): string {
  return val && val.trim() && !val.trim().startsWith('your-') ? val.trim() : '';
}

function resolveAiProvider(requestedAgent: AiAgentChoice): ResolvedProvider | null {
  const geminiKey = isRealKey(process.env.GEMINI_API_KEY);
  const xaiKey = isRealKey(process.env.XAI_API_KEY);
  const groqKey =
    isRealKey(process.env.GROQ_API_KEY) ||
    (isRealKey(process.env.OPENAI_API_KEY).startsWith('gsk_')
      ? isRealKey(process.env.OPENAI_API_KEY)
      : '');
  const openaiRaw = isRealKey(process.env.OPENAI_API_KEY);
  const openaiKey = openaiRaw && !openaiRaw.startsWith('gsk_') ? openaiRaw : '';
  const claudeKey = isRealKey(process.env.ANTHROPIC_API_KEY);

  if (requestedAgent === 'gemini' && geminiKey) {
    return { kind: 'gemini', apiKey: geminiKey, displayLabel: 'Gemini' };
  }
  if (requestedAgent === 'grok') {
    if (xaiKey) return { kind: 'grok_xai', apiKey: xaiKey, displayLabel: 'Grok' };
    if (groqKey) return { kind: 'groq', apiKey: groqKey, displayLabel: 'Grok' };
  }
  if (requestedAgent === 'openai' && openaiKey) {
    return { kind: 'openai', apiKey: openaiKey, displayLabel: 'ChatGPT' };
  }
  if (requestedAgent === 'claude' && claudeKey) {
    return { kind: 'claude', apiKey: claudeKey, displayLabel: 'Claude' };
  }

  // Fallback chain while preserving clear requested attribution if needed
  const fallbackSuffix =
    requestedAgent !== 'auto'
      ? `${AGENT_DISPLAY_LABELS[requestedAgent]} (via Default)`
      : '';

  const preferred = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  if (preferred === 'gemini' && geminiKey) {
    return {
      kind: 'gemini',
      apiKey: geminiKey,
      displayLabel: fallbackSuffix || 'Gemini',
    };
  }
  if (preferred === 'groq' && groqKey) {
    return {
      kind: 'groq',
      apiKey: groqKey,
      displayLabel: fallbackSuffix || 'Grok',
    };
  }
  if (geminiKey) {
    return {
      kind: 'gemini',
      apiKey: geminiKey,
      displayLabel: fallbackSuffix || 'Gemini',
    };
  }
  if (groqKey) {
    return {
      kind: 'groq',
      apiKey: groqKey,
      displayLabel: fallbackSuffix || 'Grok',
    };
  }
  if (xaiKey) {
    return {
      kind: 'grok_xai',
      apiKey: xaiKey,
      displayLabel: fallbackSuffix || 'Grok',
    };
  }
  if (openaiKey) {
    return {
      kind: 'openai',
      apiKey: openaiKey,
      displayLabel: fallbackSuffix || 'ChatGPT',
    };
  }
  if (claudeKey) {
    return {
      kind: 'claude',
      apiKey: claudeKey,
      displayLabel: fallbackSuffix || 'Claude',
    };
  }
  return null;
}

async function generateSingleBatch(
  provider: ResolvedProvider,
  prompt: string,
  autoExplanations: boolean
): Promise<QuizQuestionDTO[]> {
  let rawJsonText = '';

  if (provider.kind === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: provider.apiKey });
    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    });
    rawJsonText = response.text || '';
  } else if (provider.kind === 'grok_xai') {
    const xai = new OpenAI({
      apiKey: provider.apiKey,
      baseURL: 'https://api.x.ai/v1',
    });
    const completion = await xai.chat.completions.create({
      model: process.env.XAI_MODEL || 'grok-3-mini',
      messages: [
        { role: 'system', content: 'You output strict JSON objects containing quiz questions.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.7,
    });
    rawJsonText = completion.choices[0]?.message?.content || '';
  } else if (provider.kind === 'groq') {
    const groq = new OpenAI({
      apiKey: provider.apiKey,
      baseURL: 'https://api.groq.com/openai/v1',
    });
    const completion = await groq.chat.completions.create({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: 'You output strict JSON objects containing quiz questions.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.7,
    });
    rawJsonText = completion.choices[0]?.message?.content || '';
  } else if (provider.kind === 'claude') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': provider.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-3-7-sonnet-latest',
        max_tokens: 4096,
        temperature: 0.7,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) {
      throw new Error(`Claude request failed (${res.status})`);
    }
    const payload = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    rawJsonText =
      payload.content?.find((c) => c.type === 'text')?.text || '';
  } else {
    const openai = new OpenAI({ apiKey: provider.apiKey });
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4o',
      messages: [
        { role: 'system', content: 'You output strict JSON objects containing quiz questions.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.7,
    });
    rawJsonText = completion.choices[0]?.message?.content || '';
  }

  const cleaned = rawJsonText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonData = JSON.parse(cleaned);
  const validated = rawAiResponseSchema.parse(jsonData);
  return validated.questions.map((q) =>
    normalizeQuestion(q, provider.displayLabel, autoExplanations)
  );
}

async function generateBatchWithRetry(
  provider: ResolvedProvider,
  prompt: string,
  autoExplanations: boolean,
  signal?: AbortSignal
): Promise<QuizQuestionDTO[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) {
      throw new Error('Generation cancelled by user.');
    }
    try {
      return await generateSingleBatch(provider, prompt, autoExplanations);
    } catch (err) {
      lastError = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const parsed = generateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid generation input' },
        { status: 400 }
      );
    }

    let combinedNotes = parsed.data.notes || '';
    if (parsed.data.sourceUrl) {
      const fetched = await fetchUrlStudyText(parsed.data.sourceUrl);
      if (fetched) {
        combinedNotes = combinedNotes
          ? `${combinedNotes}\n\n[Source URL Content]:\n${fetched}`
          : fetched;
      }
    }

    if (!parsed.data.topic && !combinedNotes) {
      return NextResponse.json(
        { error: 'Please enter a topic, paste a Wikipedia/article URL, or upload study notes.' },
        { status: 400 }
      );
    }

    const provider = resolveAiProvider(parsed.data.agent);
    if (!provider) {
      return NextResponse.json(
        {
          error:
            'No AI API key configured. Set GEMINI_API_KEY, GROQ_API_KEY, XAI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY.',
        },
        { status: 503 }
      );
    }

    const totalRequested = parsed.data.count;
    const totalBatches = Math.ceil(totalRequested / BATCH_SIZE);
    const chunks = splitNotesIntoChunks(combinedNotes, totalBatches);

    if (!parsed.data.stream) {
      const allQuestions: QuizQuestionDTO[] = [];
      const seenPrompts: string[] = [];

      for (let b = 0; b < totalBatches; b++) {
        const remaining = totalRequested - allQuestions.length;
        if (remaining <= 0) break;
        const batchCount = Math.min(BATCH_SIZE, remaining);
        const prompt = buildBatchPrompt({
          topic: parsed.data.topic,
          chunkText: chunks[b],
          customPrompt: parsed.data.customPrompt,
          difficulty: parsed.data.difficulty,
          questionStyle: parsed.data.questionStyle,
          batchCount,
          batchIndex: b,
          totalBatches,
          includeTrueFalse: parsed.data.includeTrueFalse,
          autoExplanations: parsed.data.autoExplanations,
          includeMultiSelect: parsed.data.includeMultiSelect,
          recentPrompts: seenPrompts,
        });
        const batch = await generateBatchWithRetry(
          provider,
          prompt,
          parsed.data.autoExplanations,
          req.signal
        );
        for (const q of batch) {
          seenPrompts.push(q.prompt);
          allQuestions.push(q);
        }
      }

      return NextResponse.json({
        questions: allQuestions.slice(0, totalRequested),
        generatedBy: provider.displayLabel,
      });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const writeLine = (obj: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
        };

        const seenPromptLower = new Set<string>();
        const recentPrompts: string[] = [];
        let generatedSoFar = 0;

        try {
          writeLine({
            type: 'start',
            totalRequested,
            totalBatches,
            batchSize: BATCH_SIZE,
            provider: provider.displayLabel,
          });

          for (let b = 0; b < totalBatches; b++) {
            if (req.signal.aborted || generatedSoFar >= totalRequested) break;

            const remaining = totalRequested - generatedSoFar;
            const batchCount = Math.min(BATCH_SIZE, remaining);

            const prompt = buildBatchPrompt({
              topic: parsed.data.topic,
              chunkText: chunks[b],
              customPrompt: parsed.data.customPrompt,
              difficulty: parsed.data.difficulty,
              questionStyle: parsed.data.questionStyle,
              batchCount,
              batchIndex: b,
              totalBatches,
              includeTrueFalse: parsed.data.includeTrueFalse,
              autoExplanations: parsed.data.autoExplanations,
              includeMultiSelect: parsed.data.includeMultiSelect,
              recentPrompts,
            });

            const batch = await generateBatchWithRetry(
              provider,
              prompt,
              parsed.data.autoExplanations,
              req.signal
            );

            const uniqueBatch: QuizQuestionDTO[] = [];
            for (const q of batch) {
              const norm = q.prompt.trim().toLowerCase();
              if (!seenPromptLower.has(norm)) {
                seenPromptLower.add(norm);
                recentPrompts.push(q.prompt);
                uniqueBatch.push(q);
              }
            }

            const cappedBatch = uniqueBatch.slice(0, remaining);
            generatedSoFar += cappedBatch.length;

            writeLine({
              type: 'progress',
              batch: b + 1,
              totalBatches,
              generatedSoFar,
              totalRequested,
              generatedBy: provider.displayLabel,
              questions: cappedBatch,
            });

            if (b < totalBatches - 1 && !req.signal.aborted) {
              await new Promise((r) => setTimeout(r, 350));
            }
          }

          writeLine({
            type: 'done',
            totalGenerated: generatedSoFar,
            totalRequested,
            generatedBy: provider.displayLabel,
          });
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Batched AI generation encountered an error.';
          writeLine({
            type: 'error',
            error: message,
            totalGenerated: generatedSoFar,
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    console.error('AI generation error:', err);
    return NextResponse.json(
      {
        error:
          'Failed to generate quiz questions. Please check your AI API key and try again.',
      },
      { status: 500 }
    );
  }
}
