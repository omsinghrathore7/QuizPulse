import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import {
  callProviderText,
  isRealKey,
  resolveAiProvider,
  type AiAgentChoice,
} from '@/lib/aiProviders';

const generateImageSchema = z.object({
  questionText: z.string().trim().max(400).optional().default(''),
  topic: z.string().trim().max(200).optional().default(''),
  customPrompt: z.string().trim().max(400).optional().default(''),
  agent: z
    .enum(['auto', 'gemini', 'grok', 'openai', 'claude'])
    .optional()
    .default('auto'),
});

function sanitizeSvg(rawSvg: string): string | null {
  const match = rawSvg.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0];
  // Strip any script, foreignObject, external event handlers, or external URLs
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(?:"https?:[^"]*"|'https?:[^']*')/gi, '');

  if (!/xmlns\s*=/.test(svg)) {
    svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildFallbackConceptSvg(subject: string): string {
  const lower = subject.toLowerCase();
  const palettes = [
    { c1: '#312E81', c2: '#0F172A', accent: '#38BDF8' },
    { c1: '#4C1D95', c2: '#701A75', accent: '#FACC15' },
    { c1: '#064E3B', c2: '#1E293B', accent: '#34D399' },
    { c1: '#881337', c2: '#3B0764', accent: '#FB7185' },
  ];
  const palette =
    lower.includes('bio') || lower.includes('eco') || lower.includes('plant')
      ? palettes[2]
      : lower.includes('hist') || lower.includes('art') || lower.includes('lit')
      ? palettes[1]
      : lower.includes('med') || lower.includes('heart')
      ? palettes[3]
      : palettes[0];

  const shortTitle = escapeXml(
    (subject || 'AI Visual Concept').replace(/\s+/g, ' ').trim().slice(0, 46)
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450">
  <defs>
    <linearGradient id="aiFallbackGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.c1}"/>
      <stop offset="100%" stop-color="${palette.c2}"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" fill="url(#aiFallbackGrad)"/>
  <circle cx="170" cy="110" r="110" fill="${palette.accent}" fill-opacity="0.14"/>
  <circle cx="660" cy="340" r="135" fill="${palette.accent}" fill-opacity="0.12"/>
  <g stroke="${palette.accent}" stroke-opacity="0.35" stroke-width="3" fill="none">
    <circle cx="400" cy="205" r="96"/>
    <circle cx="400" cy="205" r="64" stroke-dasharray="12 8"/>
    <polygon points="400,125 468,245 332,245" fill="${palette.accent}" fill-opacity="0.2"/>
  </g>
  <circle cx="400" cy="205" r="22" fill="${palette.accent}"/>
  <rect x="130" y="348" width="540" height="54" rx="16" fill="#0F172A" fill-opacity="0.65" stroke="${palette.accent}" stroke-opacity="0.4"/>
  <text x="400" y="382" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="800" fill="#F8FAFC">${shortTitle}</text>
</svg>`;
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const parsed = generateImageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid image request' },
        { status: 400 }
      );
    }

    const { questionText, topic, customPrompt, agent } = parsed.data;
    const concept =
      customPrompt ||
      [topic, questionText].filter(Boolean).join(' — ').trim() ||
      'Classroom quiz visual illustration';

    // 1. Attempt Gemini native image generation first if key is available & compatible
    const geminiKey = isRealKey(process.env.GEMINI_API_KEY);
    if (geminiKey && (agent === 'gemini' || agent === 'auto')) {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const imgResp = await ai.models.generateContent({
          model: process.env.GEMINI_IMAGE_MODEL || 'gemini-2.0-flash-exp-image-generation',
          contents: `Create a clean, vibrant, classroom-friendly educational illustration (no messy text clutter) visually depicting: ${concept.slice(0, 260)}`,
          config: {
            responseModalities: ['IMAGE'],
          },
        });

        const parts = imgResp.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
          const inline = (part as { inlineData?: { data?: string; mimeType?: string } })
            .inlineData;
          if (inline?.data && inline.mimeType?.startsWith('image/')) {
            return NextResponse.json({
              imageUrl: `data:${inline.mimeType};base64,${inline.data}`,
              generator: 'Gemini Image AI',
            });
          }
        }
      } catch {
        // Fall through cleanly to AI vector illustration synthesis
      }
    }

    // 2. Reliable AI-crafted bespoke SVG educational illustration using active LLM
    const provider = resolveAiProvider(agent as AiAgentChoice);
    if (provider) {
      try {
        const svgPrompt = `Design a crisp, high-contrast educational illustration as valid SVG code depicting this quiz concept:
"${concept.slice(0, 320)}"

Requirements:
- Exact root tag: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"> ... </svg>
- Include rich gradients, clean geometric/vector shapes, symbolic diagrams or scene elements directly related to "${concept.slice(0, 120)}".
- Keep it visually appealing on dark/light quiz backgrounds, with minimal short labels if helpful (NEVER reveal the quiz answer).
- Output ONLY the raw <svg>...</svg> markup with no markdown fences and NO scripts.`;

        const rawOutput = await callProviderText(provider, svgPrompt, {
          jsonMode: false,
          temperature: 0.7,
          systemInstruction:
            'You are a master SVG educational illustrator. Output clean, self-contained <svg> markup only.',
        });

        const safeSvg = sanitizeSvg(rawOutput);
        if (safeSvg) {
          const b64 = Buffer.from(safeSvg, 'utf8').toString('base64');
          return NextResponse.json({
            imageUrl: `data:image/svg+xml;base64,${b64}`,
            generator: `${provider.displayLabel} AI Illustration`,
          });
        }
      } catch {
        // Fall through to deterministic SVG visual
      }
    }

    // 3. Deterministic fallback SVG so UI never breaks
    const fallbackSvg = buildFallbackConceptSvg(questionText || topic || customPrompt);
    const b64 = Buffer.from(fallbackSvg, 'utf8').toString('base64');
    return NextResponse.json({
      imageUrl: `data:image/svg+xml;base64,${b64}`,
      generator: 'QuizPulse Visual AI',
    });
  } catch (err) {
    console.error('AI image generation error:', err);
    return NextResponse.json(
      { error: 'Failed to generate AI image.' },
      { status: 500 }
    );
  }
}
