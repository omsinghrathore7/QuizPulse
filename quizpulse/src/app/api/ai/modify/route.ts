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

export const maxDuration = 120;

const questionInputSchema = z.object({
  id: z.string(),
  type: z.enum(['multiple_choice', 'true_false']),
  prompt: z.string(),
  timeLimit: z.number(),
  pointsMultiplier: z.number(),
  multiSelect: z.boolean().optional(),
  explanation: z.string().optional(),
  imageUrl: z.string().optional(),
  documentName: z.string().optional(),
  documentExcerpt: z.string().optional(),
  options: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      color: z.enum(['red', 'blue', 'yellow', 'green']),
      isCorrect: z.boolean(),
    })
  ),
});

const modifyRequestSchema = z.object({
  instruction: z.string().trim().min(2).max(3000),
  scope: z.enum(['selected', 'all']).default('selected'),
  selectedIndex: z.number().int().min(0).default(0),
  agent: z
    .enum(['auto', 'gemini', 'grok', 'openai', 'claude'])
    .optional()
    .default('auto'),
  questions: z.array(questionInputSchema).min(1).max(200),
  chatHistory: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1200),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

const aiModifyOutputSchema = z.object({
  assistantReply: z.string().optional().default('Updated your quiz question(s).'),
  operation: z
    .enum(['replace_selected', 'replace_all', 'append'])
    .default('replace_selected'),
  questions: z.array(rawAiQuestionSchema).min(1),
});

function findNearestPrevious<T>(
  questions: T[],
  beforeIdx: number,
  predicate: (q: T) => boolean
): T | undefined {
  for (let i = Math.min(beforeIdx, questions.length - 1); i >= 0; i--) {
    if (predicate(questions[i])) return questions[i];
  }
  return undefined;
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const parsed = modifyRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid modification prompt.' },
        { status: 400 }
      );
    }

    const { instruction, scope, selectedIndex, agent, questions, chatHistory } =
      parsed.data;

    if (!resolveAiProvider(agent as AiAgentChoice)) {
      return NextResponse.json(
        { error: 'No AI API key configured on server.' },
        { status: 503 }
      );
    }

    const safeIdx = Math.min(Math.max(0, selectedIndex), questions.length - 1);
    const targetQuestion = questions[safeIdx];

    const prevMcq = findNearestPrevious(
      questions,
      safeIdx - 1,
      (q) => q.type === 'multiple_choice'
    );
    const nextMcq = questions
      .slice(safeIdx + 1)
      .find((q) => q.type === 'multiple_choice');
    const prevTf = findNearestPrevious(
      questions,
      safeIdx - 1,
      (q) => q.type === 'true_false'
    );
    const lastMcq = findNearestPrevious(
      questions,
      questions.length - 1,
      (q) => q.type === 'multiple_choice'
    );
    const lastTf = findNearestPrevious(
      questions,
      questions.length - 1,
      (q) => q.type === 'true_false'
    );

    const prevTfIsTrue = getTrueFalseAnswerValue(prevTf);
    const lastTfIsTrue = getTrueFalseAnswerValue(lastTf);

    const serializeQ = (q: z.infer<typeof questionInputSchema>, idx: number) => ({
      index: idx + 1,
      type: q.type,
      prompt: q.prompt,
      timeLimit: q.timeLimit,
      pointsMultiplier: q.pointsMultiplier,
      multiSelect: Boolean(q.multiSelect),
      explanation: q.explanation || '',
      options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
    });

    const contextData =
      scope === 'selected'
        ? {
            targetScope: `ONLY Question #${safeIdx + 1}`,
            question: serializeQ(targetQuestion, safeIdx),
          }
        : {
            targetScope: `All ${questions.length} Questions`,
            questions: questions.slice(0, 40).map((q, idx) => serializeQ(q, idx)),
          };

    const historyBlock =
      chatHistory.length > 0
        ? `Recent chat context:\n${chatHistory
            .slice(-6)
            .map((m) => `${m.role === 'user' ? 'Host' : 'Copilot'}: ${m.content}`)
            .join('\n')}\n\n`
        : '';

    const alternationHint =
      typeof prevTfIsTrue === 'boolean' || typeof lastTfIsTrue === 'boolean'
        ? `- If creating or updating a true_false question for replace_selected, prefer making its correct answer "${
            prevTfIsTrue ? 'False' : 'True'
          }" (alternating from the previous True/False question); for append, prefer "${
            lastTfIsTrue ? 'False' : 'True'
          }"; for replace_all, strictly alternate True and False across consecutive true_false questions.\n`
        : '- If generating multiple true_false questions, strictly alternate True and False answers.\n';

    const prompt = `You are QuizPulse AI Copilot embedded in the Quiz Creator right sidebar. The host wants to modify or expand their quiz using a natural language prompt.

${historyBlock}Target Scope: ${contextData.targetScope}
Current Quiz JSON:
${JSON.stringify(contextData, null, 2)}

Host's Prompt Instruction:
"""
${instruction}
"""

Choose the appropriate operation:
- "replace_selected": When editing/improving/rewriting Question #${safeIdx + 1} (return 1 question in "questions").
- "replace_all": When modifying, translating, re-leveling, or rewriting all questions in the quiz (return all modified questions in order).
- "append": When the host explicitly asks to ADD new question(s) without removing existing ones (return only the NEW question(s) to append).

Return ONLY valid JSON matching this schema:
{
  "assistantReply": "Friendly 1-2 sentence summary explaining what you updated.",
  "operation": "replace_selected" | "replace_all" | "append",
  "questions": [
    {
      "type": "multiple_choice",
      "prompt": "Updated question stem?",
      "timeLimit": 20,
      "pointsMultiplier": 1,
      "multiSelect": false,
      "options": [
        { "text": "Option 1", "isCorrect": false },
        { "text": "Option 2", "isCorrect": true },
        { "text": "Option 3", "isCorrect": false },
        { "text": "Option 4", "isCorrect": false }
      ],
      "explanation": "Brief 1-sentence explanation."
    }
  ]
}

Rules:
- Respect scope strictly unless the host explicitly asks to add new questions ("append").
- Keep multiple_choice questions at 4 options and true_false at 2 options ("True" and "False").
${alternationHint}- Ensure at least 1 option has "isCorrect": true.
- timeLimit must be 10, 20, 30, or 60.
- Output raw JSON only, no markdown fences.`;

    const { text: rawText, displayLabel } = await callWithSmartFallback(
      agent as AiAgentChoice,
      prompt,
      {
        jsonMode: true,
        temperature: 0.65,
      }
    );

    const parsedJson = JSON.parse(cleanJsonFence(rawText));
    const validated = aiModifyOutputSchema.parse(parsedJson);

    const rawNormalized: QuizQuestionDTO[] = validated.questions.map((rawQ, idx) => {
      const sourceRef =
        validated.operation === 'replace_selected'
          ? targetQuestion
          : validated.operation === 'replace_all'
          ? questions[idx]
          : undefined;

      return normalizeGeneratedQuestion(rawQ, displayLabel, true, {
        id: sourceRef?.id,
        imageUrl: sourceRef?.imageUrl,
        documentName: sourceRef?.documentName,
        documentExcerpt: sourceRef?.documentExcerpt,
      });
    });

    const seqContext =
      validated.operation === 'replace_selected'
        ? {
            prevMcqSlot: getSingleCorrectMcqSlot(prevMcq),
            nextMcqSlot: getSingleCorrectMcqSlot(nextMcq),
            prevTrueFalseIsTrue: prevTfIsTrue,
          }
        : validated.operation === 'append'
        ? {
            prevMcqSlot: getSingleCorrectMcqSlot(lastMcq),
            prevTrueFalseIsTrue: lastTfIsTrue,
          }
        : undefined;

    const updatedQuestions = enforceQuizAnswerSequence(rawNormalized, seqContext);

    return NextResponse.json({
      assistantReply: validated.assistantReply,
      operation: validated.operation,
      updatedQuestions,
      provider: displayLabel,
    });
  } catch (err) {
    console.error('AI modify error:', err);
    return NextResponse.json(
      { error: formatFriendlyAiError(err) },
      { status: 500 }
    );
  }
}
