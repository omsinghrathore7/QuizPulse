import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import {
  callWithSmartFallback,
  cleanJsonFence,
  formatFriendlyAiError,
  normalizeGeneratedQuestion,
  rawAiQuestionSchema,
  resolveAiProvider,
  type AiAgentChoice,
} from '@/lib/aiProviders';
import {
  enforceQuizAnswerSequence,
  getSingleCorrectMcqSlot,
  getTrueFalseAnswerValue,
} from '@/lib/questionShuffle';
import type { QuizQuestionDTO } from '@/types/quiz';

export const maxDuration = 300;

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

const rawAiResponseSchema = z.object({
  questions: z.array(rawAiQuestionSchema).min(1),
});

const BATCH_SIZE = 25;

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

  return `You are an expert educational quiz designer creating an engaging live multiplayer quiz.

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
- Every true_false question MUST have 2 options ("True" and "False") and exactly 1 with "isCorrect": true. Strictly alternate True and False facts (~50% True, ~50% False) so consecutive true_false questions alternate answers rather than all being True.
- timeLimit must be one of 10, 20, 30, or 60.
- pointsMultiplier must be 1 (or occasionally 2 for harder bonus questions).
- Output raw JSON only, no markdown fences.`;
}

async function generateBatchWithFallback(
  agent: AiAgentChoice,
  prompt: string,
  autoExplanations: boolean,
  signal?: AbortSignal
): Promise<{ questions: QuizQuestionDTO[]; generatedBy: string }> {
  const { text, displayLabel } = await callWithSmartFallback(agent, prompt, {
    jsonMode: true,
    temperature: 0.7,
    systemInstruction: 'You output strict JSON objects containing quiz questions.',
    signal,
  });

  const jsonData = JSON.parse(cleanJsonFence(text));
  const validated = rawAiResponseSchema.parse(jsonData);
  const normalized = validated.questions.map((q) =>
    normalizeGeneratedQuestion(q, displayLabel, autoExplanations)
  );
  return { questions: normalized, generatedBy: displayLabel };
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

    const initialProvider = resolveAiProvider(parsed.data.agent as AiAgentChoice);
    if (!initialProvider) {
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

    let prevMcqSlot: number | undefined;
    let prevTrueFalseIsTrue: boolean | undefined;

    const sequenceBatch = (batch: QuizQuestionDTO[]) => {
      const sequenced = enforceQuizAnswerSequence(batch, {
        prevMcqSlot,
        prevTrueFalseIsTrue,
      });
      for (const q of sequenced) {
        const mcqSlot = getSingleCorrectMcqSlot(q);
        if (typeof mcqSlot === 'number') prevMcqSlot = mcqSlot;
        const tfVal = getTrueFalseAnswerValue(q);
        if (typeof tfVal === 'boolean') prevTrueFalseIsTrue = tfVal;
      }
      return sequenced;
    };

    if (!parsed.data.stream) {
      const allQuestions: QuizQuestionDTO[] = [];
      const seenPrompts: string[] = [];
      let usedProviderLabel = initialProvider.displayLabel;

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
        const { questions: rawBatch, generatedBy } = await generateBatchWithFallback(
          parsed.data.agent as AiAgentChoice,
          prompt,
          parsed.data.autoExplanations,
          req.signal
        );
        usedProviderLabel = generatedBy;
        const sequenced = sequenceBatch(rawBatch);
        for (const q of sequenced) {
          seenPrompts.push(q.prompt);
          allQuestions.push(q);
        }
      }

      return NextResponse.json({
        questions: allQuestions.slice(0, totalRequested),
        generatedBy: usedProviderLabel,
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
        let lastProviderLabel = initialProvider.displayLabel;

        try {
          writeLine({
            type: 'start',
            totalRequested,
            totalBatches,
            batchSize: BATCH_SIZE,
            provider: initialProvider.displayLabel,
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

            const { questions: batch, generatedBy } = await generateBatchWithFallback(
              parsed.data.agent as AiAgentChoice,
              prompt,
              parsed.data.autoExplanations,
              req.signal
            );
            lastProviderLabel = generatedBy;

            const uniqueBatch: QuizQuestionDTO[] = [];
            for (const q of batch) {
              const norm = q.prompt.trim().toLowerCase();
              if (!seenPromptLower.has(norm)) {
                seenPromptLower.add(norm);
                recentPrompts.push(q.prompt);
                uniqueBatch.push(q);
              }
            }

            const cappedBatch = sequenceBatch(uniqueBatch.slice(0, remaining));
            generatedSoFar += cappedBatch.length;

            writeLine({
              type: 'progress',
              batch: b + 1,
              totalBatches,
              generatedSoFar,
              totalRequested,
              generatedBy,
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
            generatedBy: lastProviderLabel,
          });
        } catch (err) {
          writeLine({
            type: 'error',
            error: formatFriendlyAiError(err),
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
      { error: formatFriendlyAiError(err) },
      { status: 500 }
    );
  }
}
