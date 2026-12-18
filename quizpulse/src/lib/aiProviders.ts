import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { randomizeMcqOptions } from '@/lib/questionShuffle';
import type { OptionColor, QuizQuestionDTO } from '@/types/quiz';

export type AiAgentChoice = 'auto' | 'gemini' | 'grok' | 'openai' | 'claude';

export const AGENT_DISPLAY_LABELS: Record<AiAgentChoice, string> = {
  auto: 'Default AI',
  gemini: 'Gemini',
  grok: 'Grok',
  openai: 'ChatGPT',
  claude: 'Claude',
};

export interface ResolvedProvider {
  kind: 'gemini' | 'grok_xai' | 'groq' | 'openai' | 'claude';
  apiKey: string;
  model?: string;
  displayLabel: string;
}

export const rawAiQuestionSchema = z.object({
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

const COLOR_ORDER: OptionColor[] = ['red', 'blue', 'yellow', 'green'];

export function isRealKey(val?: string): string {
  return val && val.trim() && !val.trim().startsWith('your-') ? val.trim() : '';
}

function getConfiguredKeys() {
  const geminiKey = isRealKey(process.env.GEMINI_API_KEY);
  const xaiKey = isRealKey(process.env.XAI_API_KEY);
  const rawOpenai = isRealKey(process.env.OPENAI_API_KEY);
  const groqKey =
    isRealKey(process.env.GROQ_API_KEY) ||
    (rawOpenai.startsWith('gsk_') ? rawOpenai : '');
  const openaiKey = rawOpenai && !rawOpenai.startsWith('gsk_') ? rawOpenai : '';
  const claudeKey = isRealKey(process.env.ANTHROPIC_API_KEY);
  return { geminiKey, xaiKey, groqKey, openaiKey, claudeKey };
}

export function resolveAiProvider(requestedAgent: AiAgentChoice): ResolvedProvider | null {
  const { geminiKey, xaiKey, groqKey, openaiKey, claudeKey } = getConfiguredKeys();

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

  const fallbackSuffix =
    requestedAgent !== 'auto'
      ? `${AGENT_DISPLAY_LABELS[requestedAgent]} (via Default)`
      : '';

  const preferred = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  if (preferred === 'gemini' && geminiKey) {
    return { kind: 'gemini', apiKey: geminiKey, displayLabel: fallbackSuffix || 'Gemini' };
  }
  if (preferred === 'groq' && groqKey) {
    return { kind: 'groq', apiKey: groqKey, displayLabel: fallbackSuffix || 'Grok' };
  }
  if (geminiKey) {
    return { kind: 'gemini', apiKey: geminiKey, displayLabel: fallbackSuffix || 'Gemini' };
  }
  if (groqKey) {
    return { kind: 'groq', apiKey: groqKey, displayLabel: fallbackSuffix || 'Grok' };
  }
  if (xaiKey) {
    return { kind: 'grok_xai', apiKey: xaiKey, displayLabel: fallbackSuffix || 'Grok' };
  }
  if (openaiKey) {
    return { kind: 'openai', apiKey: openaiKey, displayLabel: fallbackSuffix || 'ChatGPT' };
  }
  if (claudeKey) {
    return { kind: 'claude', apiKey: claudeKey, displayLabel: fallbackSuffix || 'Claude' };
  }
  return null;
}

/**
 * Builds an ordered list of model/provider candidates so transient 503 high-demand
 * or 429 spikes automatically fail over without throwing raw errors to the user.
 */
export function buildFailoverCandidates(
  requestedAgent: AiAgentChoice
): ResolvedProvider[] {
  const { geminiKey, xaiKey, groqKey, openaiKey, claudeKey } = getConfiguredKeys();
  const candidates: ResolvedProvider[] = [];

  const pushGemini = (label = 'Gemini') => {
    if (!geminiKey) return;
    const models = [
      process.env.GEMINI_MODEL?.trim(),
      'gemini-2.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash-lite',
    ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

    for (const model of models) {
      candidates.push({ kind: 'gemini', apiKey: geminiKey, model, displayLabel: label });
    }
  };

  const pushGroq = (label = 'Groq Llama/GPT-OSS') => {
    if (!groqKey) return;
    const models = [
      process.env.GROQ_MODEL?.trim(),
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
    ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

    for (const model of models) {
      candidates.push({ kind: 'groq', apiKey: groqKey, model, displayLabel: label });
    }
  };

  const pushXai = (label = 'Grok') => {
    if (!xaiKey) return;
    candidates.push({
      kind: 'grok_xai',
      apiKey: xaiKey,
      model: process.env.XAI_MODEL || 'grok-3-mini',
      displayLabel: label,
    });
  };

  const pushOpenAi = (label = 'ChatGPT') => {
    if (!openaiKey) return;
    candidates.push({
      kind: 'openai',
      apiKey: openaiKey,
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      displayLabel: label,
    });
  };

  const pushClaude = (label = 'Claude') => {
    if (!claudeKey) return;
    candidates.push({
      kind: 'claude',
      apiKey: claudeKey,
      model: process.env.ANTHROPIC_MODEL || 'claude-3-7-sonnet-latest',
      displayLabel: label,
    });
  };

  if (requestedAgent === 'grok') {
    pushXai('Grok');
    pushGroq('Grok');
    pushGemini('Gemini (Fallback)');
    pushOpenAi('ChatGPT (Fallback)');
    pushClaude('Claude (Fallback)');
  } else if (requestedAgent === 'openai') {
    pushOpenAi('ChatGPT');
    pushGemini('Gemini (Fallback)');
    pushGroq('Groq (Fallback)');
    pushClaude('Claude (Fallback)');
  } else if (requestedAgent === 'claude') {
    pushClaude('Claude');
    pushGemini('Gemini (Fallback)');
    pushGroq('Groq (Fallback)');
    pushOpenAi('ChatGPT (Fallback)');
  } else {
    pushGemini('Gemini');
    pushGroq('Groq Fallback AI');
    pushXai('Grok (Fallback)');
    pushOpenAi('ChatGPT (Fallback)');
    pushClaude('Claude (Fallback)');
  }

  return candidates;
}

export function formatFriendlyAiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'AI request failed');
  if (
    raw.includes('503') ||
    raw.toLowerCase().includes('high demand') ||
    raw.includes('UNAVAILABLE')
  ) {
    return 'Primary AI models are currently experiencing high demand. Please retry in a few seconds.';
  }
  if (raw.includes('429') || raw.toLowerCase().includes('rate limit')) {
    return 'AI rate limit temporarily reached. Please wait a moment and try again.';
  }
  if (raw.length > 240 && raw.includes('{')) {
    return 'AI service encountered a temporary error. Please try again.';
  }
  return raw;
}

export async function callProviderText(
  provider: ResolvedProvider,
  prompt: string,
  options?: { jsonMode?: boolean; temperature?: number; systemInstruction?: string }
): Promise<string> {
  const jsonMode = options?.jsonMode ?? true;
  const temperature = options?.temperature ?? 0.65;
  const sysPrompt =
    options?.systemInstruction ||
    (jsonMode
      ? 'You output strict valid JSON objects matching the requested schema.'
      : 'You are a helpful educational design assistant.');

  if (provider.kind === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: provider.apiKey });
    const response = await ai.models.generateContent({
      model: provider.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      contents: prompt,
      config: {
        ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
        temperature,
      },
    });
    return response.text || '';
  }

  if (provider.kind === 'grok_xai' || provider.kind === 'groq' || provider.kind === 'openai') {
    const client = new OpenAI({
      apiKey: provider.apiKey,
      ...(provider.kind === 'grok_xai'
        ? { baseURL: 'https://api.x.ai/v1' }
        : provider.kind === 'groq'
        ? { baseURL: 'https://api.groq.com/openai/v1' }
        : {}),
    });
    const model =
      provider.model ||
      (provider.kind === 'grok_xai'
        ? process.env.XAI_MODEL || 'grok-3-mini'
        : provider.kind === 'groq'
        ? process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
        : process.env.OPENAI_MODEL || 'gpt-4o-mini');

    const completion = await client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: prompt },
      ],
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      temperature,
    });
    return completion.choices[0]?.message?.content || '';
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': provider.apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: provider.model || process.env.ANTHROPIC_MODEL || 'claude-3-7-sonnet-latest',
      max_tokens: 4096,
      temperature,
      system: sysPrompt,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Claude request failed (${res.status})`);
  }
  const payload = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  return payload.content?.find((c) => c.type === 'text')?.text || '';
}

/**
 * Calls the preferred AI model/provider and automatically fails over across
 * alternative Gemini models and configured fallback providers (Groq, OpenAI, Grok, Claude)
 * if any candidate returns 503 high-demand, 429 rate-limit, or 404 errors.
 */
export async function callWithSmartFallback(
  requestedAgent: AiAgentChoice,
  prompt: string,
  options?: {
    jsonMode?: boolean;
    temperature?: number;
    systemInstruction?: string;
    signal?: AbortSignal;
  }
): Promise<{ text: string; displayLabel: string }> {
  const candidates = buildFailoverCandidates(requestedAgent);
  if (candidates.length === 0) {
    throw new Error('No AI API key configured on server.');
  }

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    if (options?.signal?.aborted) {
      throw new Error('Request cancelled by user.');
    }
    const cand = candidates[i];
    try {
      const text = await callProviderText(cand, prompt, options);
      if (text && text.trim()) {
        return { text, displayLabel: cand.displayLabel };
      }
      throw new Error('Empty response from AI provider.');
    } catch (err) {
      lastErr = err;
      if (i < candidates.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }
  throw new Error(formatFriendlyAiError(lastErr));
}

export function cleanJsonFence(raw: string): string {
  return raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export function normalizeGeneratedQuestion(
  raw: z.infer<typeof rawAiQuestionSchema>,
  generatedBy: string,
  autoExplanations = true,
  existingMedia?: {
    id?: string;
    imageUrl?: string;
    documentName?: string;
    documentExcerpt?: string;
  }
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

  // For True/False, standardize option order as ["True", "False"] with proper correctness mapping
  const baseOptions = isTrueFalse
    ? (() => {
        const trueEntry = sliced.find(
          (o) => o.text.trim().toLowerCase() === 'true'
        );
        const falseEntry = sliced.find(
          (o) => o.text.trim().toLowerCase() === 'false'
        );
        const trueIsCorrect = trueEntry
          ? Boolean(trueEntry.isCorrect)
          : falseEntry
          ? !falseEntry.isCorrect
          : Boolean(sliced[0]?.isCorrect);
        return [
          {
            id: uuidv4(),
            text: 'True',
            color: 'blue' as OptionColor,
            isCorrect: trueIsCorrect,
          },
          {
            id: uuidv4(),
            text: 'False',
            color: 'red' as OptionColor,
            isCorrect: !trueIsCorrect,
          },
        ];
      })()
    : sliced.map((opt, idx) => ({
        id: uuidv4(),
        text: opt.text.slice(0, 200),
        color: COLOR_ORDER[idx],
        isCorrect: Boolean(opt.isCorrect),
      }));

  const finalOptions = isTrueFalse ? baseOptions : randomizeMcqOptions(baseOptions);
  const correctCount = finalOptions.filter((o) => o.isCorrect).length;

  return {
    id: existingMedia?.id || uuidv4(),
    type: isTrueFalse ? 'true_false' : 'multiple_choice',
    prompt: raw.prompt.slice(0, 380),
    timeLimit,
    pointsMultiplier: raw.pointsMultiplier === 2 ? 2 : 1,
    explanation: autoExplanations ? (raw.explanation || '').slice(0, 580) : '',
    multiSelect: !isTrueFalse && (Boolean(raw.multiSelect) || correctCount > 1),
    generatedBy,
    imageUrl: existingMedia?.imageUrl,
    documentName: existingMedia?.documentName,
    documentExcerpt: existingMedia?.documentExcerpt,
    options: finalOptions,
  };
}
