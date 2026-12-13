import Papa from 'papaparse';
import JSZip from 'jszip';
import { PDFParse } from 'pdf-parse';
import { parseOfficeAsync } from 'officeparser';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { v4 as uuidv4 } from 'uuid';
import type { OptionColor, QuizQuestionDTO } from '@/types/quiz';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

export type SupportedFileType =
  | 'pdf'
  | 'pptx'
  | 'ppt'
  | 'xlsx'
  | 'csv'
  | 'txt'
  | 'md'
  | 'image';

export interface ParsedDocumentResult {
  filename: string;
  fileType: SupportedFileType;
  charCount: number;
  pageCount?: number;
  slideCount?: number;
  rowCount?: number;
  sheetCount?: number;
  extractedText: string;
  imageDataUrl?: string;
  directQuestions?: QuizQuestionDTO[];
  detectedQuestionCount?: number;
}

function isRealKey(val?: string): boolean {
  return Boolean(val && val.trim() && !val.trim().startsWith('your-'));
}

function assertValidMagicBytes(ext: string, buffer: Buffer): string | undefined {
  if (buffer.byteLength < 8) {
    throw new Error(`Invalid or empty .${ext} file.`);
  }

  if (ext === 'pdf') {
    const header = buffer.subarray(0, 1024).toString('ascii');
    if (!header.includes('%PDF-')) {
      throw new Error(
        'Invalid PDF file: missing %PDF- header. Please upload a real, uncorrupted PDF document.'
      );
    }
    return undefined;
  }

  if (ext === 'pptx' || ext === 'xlsx') {
    if (
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b ||
      buffer[2] !== 0x03 ||
      buffer[3] !== 0x04
    ) {
      throw new Error(
        `Invalid .${ext} file: corrupted archive header. Please upload a valid .${ext} file.`
      );
    }
    return undefined;
  }

  if (ext === 'ppt') {
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const matchesOle = ole.every((b, idx) => buffer[idx] === b);
    if (!matchesOle) {
      throw new Error(
        'Invalid .ppt file: file header does not match a valid PowerPoint presentation.'
      );
    }
    return undefined;
  }

  if (ext === 'png') {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (!png.every((b, idx) => buffer[idx] === b)) {
      throw new Error('Invalid PNG image file.');
    }
    return 'image/png';
  }

  if (ext === 'jpg' || ext === 'jpeg') {
    if (buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      throw new Error('Invalid JPEG image file.');
    }
    return 'image/jpeg';
  }

  if (ext === 'webp') {
    const riff = buffer.subarray(0, 4).toString('ascii') === 'RIFF';
    const webp = buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!riff || !webp) {
      throw new Error('Invalid WebP image file.');
    }
    return 'image/webp';
  }

  return undefined;
}

function assertReadableTextContent(text: string, label: string): void {
  if (text.includes('\u0000')) {
    throw new Error(
      `Invalid ${label} file: contains binary/non-text bytes instead of readable text.`
    );
  }

  const trimmed = text.trim();
  const minChars = label === 'XLSX' || label === 'CSV' ? 18 : 30;
  if (trimmed.length < minChars) {
    throw new Error(
      `Invalid ${label} file: extracted text is too short (${trimmed.length} chars) to build quiz questions.`
    );
  }

  const words = trimmed
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9\u00C0-\u024F]{1,}/.test(w));
  const minWords = label === 'XLSX' || label === 'CSV' ? 4 : 7;
  if (words.length < minWords) {
    throw new Error(
      `Invalid ${label} file: could not recognize enough readable words or questions.`
    );
  }

  const alnumCount = (
    trimmed.match(/[a-zA-Z0-9\u00C0-\u024F\s.,?!:;'"()\-/%|+*=[\]{}#&_]/g) || []
  ).length;
  const ratio = alnumCount / trimmed.length;
  if (ratio < 0.5) {
    throw new Error(
      `Invalid ${label} file: text appears corrupted or unreadable.`
    );
  }
}

function countExplicitQuestionsInText(text: string): number | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Explicit Question N / Q1. / Q.1 / Q1: / Q1) markers
  const qTagNums = new Set<number>();
  for (const line of lines) {
    const m = line.match(/^(?:Question|Ques|Q)\.?\s*#?(\d{1,4})\b[.):\-\s]/i);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 1000) qTagNums.add(n);
    }
  }
  if (qTagNums.size >= 1) {
    return Math.min(1000, qTagNums.size);
  }

  // 2. Numbered lines "1. What is ...?" or numbered lines followed by MCQ options a)/b)/A./B.
  const numberedLineIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\d{1,4}[.)]\s+\S/.test(lines[i])) {
      numberedLineIndices.push(i);
    }
  }

  if (numberedLineIndices.length >= 2) {
    let questionSignals = 0;
    for (const idx of numberedLineIndices) {
      const line = lines[idx];
      const nextLine = lines[idx + 1] || '';
      const hasQuestionMark = line.includes('?');
      const hasOptionAfter = /^(?:[A-Da-d][.)]|\([A-Da-d]\)|Options?:)/i.test(
        nextLine
      );
      if (hasQuestionMark || hasOptionAfter) {
        questionSignals += 1;
      }
    }
    if (questionSignals >= Math.max(1, Math.floor(numberedLineIndices.length * 0.4))) {
      return Math.min(1000, numberedLineIndices.length);
    }
  }

  return undefined;
}

async function verifyDocumentHasQuestionsOrStudyContent(
  filename: string,
  fileType: string,
  text: string
): Promise<{ detectedQuestionCount?: number }> {
  const sample =
    text.length > 6000
      ? `${text.slice(0, 3000)}\n...\n${text.slice(-3000)}`
      : text;

  const checkPrompt = `You are a strict document validator for an educational quiz platform.
Inspect this extracted ${fileType.toUpperCase()} content from "${filename}" and decide if it contains valid quiz questions OR educational/study/technical/academic content suitable for generating quiz questions.

MUST REJECT (isValid: false) ONLY if the file is clearly non-educational personal/transactional/corrupt data such as:
- An invoice, receipt, bill, bank statement, tax form, salary slip, ticket, boarding pass, or order confirmation
- A resume / CV / job application / cover letter / ID card / certificate
- Expense logs, personal budget, attendance register, phonebook, or random meaningless ID/number lists
- Code error logs, stack traces, binary/garbled text, lorem ipsum, or legal/cookie boilerplate
- Empty headers/slide numbers only

MUST ACCEPT (isValid: true) if it contains:
- Quiz questions, MCQs, True/False items, fill-in-the-blanks, or Q&A rows (including Excel/CSV tables or question banks)
- Lecture notes, textbook chapters, study guides, slides, flashcard/vocabulary tables, math/science problems, formulas, or informative topic datasets.

Also determine if this content already contains an EXPLICIT fixed list of questions (as opposed to general prose study notes). If yes, set "detectedQuestionCount" to the exact integer number of questions present; otherwise set it to null.

Extracted content sample:
"""
${sample}
"""

Return ONLY valid JSON:
{
  "isValid": true,
  "category": "quiz_or_study",
  "detectedQuestionCount": null,
  "reason": "Short 1-sentence explanation"
}`;

  const geminiKey = isRealKey(process.env.GEMINI_API_KEY)
    ? process.env.GEMINI_API_KEY!.trim()
    : '';
  const groqKey = isRealKey(process.env.GROQ_API_KEY)
    ? process.env.GROQ_API_KEY!.trim()
    : '';
  const openaiKey = isRealKey(process.env.OPENAI_API_KEY)
    ? process.env.OPENAI_API_KEY!.trim()
    : '';

  const providers: Array<() => Promise<string>> = [];
  if (geminiKey) {
    providers.push(async () => {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const res = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        contents: checkPrompt,
        config: { responseMimeType: 'application/json', temperature: 0 },
      });
      return res.text || '';
    });
  }
  if (groqKey) {
    providers.push(async () => {
      const groq = new OpenAI({
        apiKey: groqKey,
        baseURL: 'https://api.groq.com/openai/v1',
      });
      const res = await groq.chat.completions.create({
        model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        messages: [{ role: 'user', content: checkPrompt }],
        response_format: { type: 'json_object' },
        temperature: 0,
      });
      return res.choices[0]?.message?.content || '';
    });
  }
  if (openaiKey) {
    providers.push(async () => {
      const openai = new OpenAI({ apiKey: openaiKey });
      const res = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: checkPrompt }],
        response_format: { type: 'json_object' },
        temperature: 0,
      });
      return res.choices[0]?.message?.content || '';
    });
  }

  if (providers.length === 0) {
    return {};
  }

  let verdict: {
    isValid?: boolean | string;
    detectedQuestionCount?: number | null;
    reason?: string;
  } | null = null;

  for (const runProvider of providers) {
    try {
      const raw = await runProvider();
      const cleaned = raw
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      verdict = JSON.parse(cleaned) as {
        isValid?: boolean | string;
        detectedQuestionCount?: number | null;
        reason?: string;
      };
      break;
    } catch {
      // Try next configured provider before failing
    }
  }

  if (!verdict) {
    throw new Error(
      `Invalid ${fileType.toUpperCase()} file ("${filename}"): Could not verify that this file contains valid study material or quiz questions.`
    );
  }

  if (verdict.isValid !== true) {
    throw new Error(
      `Invalid ${fileType.toUpperCase()} file ("${filename}"): ${
        verdict.reason ||
        'Does not contain valid quiz questions or educational study material.'
      }`
    );
  }

  const aiCount =
    typeof verdict.detectedQuestionCount === 'number' &&
    Number.isFinite(verdict.detectedQuestionCount) &&
    verdict.detectedQuestionCount >= 1
      ? Math.min(1000, Math.round(verdict.detectedQuestionCount))
      : undefined;

  return { detectedQuestionCount: aiCount };
}

async function extractAndValidatePhoto(
  filename: string,
  buffer: Buffer,
  mimeType: string
): Promise<{
  extractedText: string;
  imageDataUrl: string;
  detectedQuestionCount?: number;
}> {
  const geminiKey = isRealKey(process.env.GEMINI_API_KEY)
    ? process.env.GEMINI_API_KEY!.trim()
    : '';
  if (!geminiKey) {
    throw new Error(
      'GEMINI_API_KEY is required to read study material or questions from photos.'
    );
  }

  const base64 = buffer.toString('base64');
  const ai = new GoogleGenAI({ apiKey: geminiKey });

  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    contents: [
      {
        inlineData: {
          mimeType,
          data: base64,
        },
      },
      {
        text: `Inspect this uploaded photo ("${filename}").
1. Determine if the photo contains valid study material, textbook/notebook pages, presentation slides, educational diagrams/charts, or printed/handwritten quiz questions.
2. Reject (isValid: false) if the photo is blank, blurry/unreadable, a selfie/meme/random unrelated photo, or an invoice/receipt/ID card with no study content.
3. If valid, transcribe ALL readable text, questions, options, formulas, and key diagram facts in clean detail so quiz questions can be generated strictly from it.
4. If the photo contains an explicit fixed list of questions, set "detectedQuestionCount" to that integer count; otherwise set it to null.

Return ONLY valid JSON:
{
  "isValid": true,
  "reason": "Short reason",
  "detectedQuestionCount": null,
  "extractedText": "Full transcribed study material / questions from the photo"
}`,
      },
    ],
    config: {
      responseMimeType: 'application/json',
      temperature: 0.1,
    },
  });

  const raw = (response.text || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(raw) as {
    isValid?: boolean;
    reason?: string;
    detectedQuestionCount?: number | null;
    extractedText?: string;
  };

  if (parsed.isValid !== true) {
    throw new Error(
      `Invalid study photo ("${filename}"): ${
        parsed.reason ||
        'No readable educational notes, diagrams, or quiz questions detected.'
      }`
    );
  }

  const text = (parsed.extractedText || '').trim();
  if (text.length < 20) {
    throw new Error(
      `Invalid study photo ("${filename}"): could not extract enough readable text. Try a clearer photo.`
    );
  }

  const previewUrl =
    buffer.byteLength <= 450 * 1024
      ? `data:${mimeType};base64,${base64}`
      : '';

  const detectedQuestionCount =
    typeof parsed.detectedQuestionCount === 'number' &&
    Number.isFinite(parsed.detectedQuestionCount) &&
    parsed.detectedQuestionCount >= 1
      ? Math.min(1000, Math.round(parsed.detectedQuestionCount))
      : countExplicitQuestionsInText(text);

  return { extractedText: text, imageDataUrl: previewUrl, detectedQuestionCount };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code)));
}

function extractDrawingMlText(xml: string): string {
  const matches = xml.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || [];
  const parts = matches
    .map((m) => decodeXmlEntities(m.replace(/<\/?a:t[^>]*>/g, '')).trim())
    .filter(Boolean);
  return parts.join(' ');
}

async function parsePptxBuffer(buffer: Buffer): Promise<{
  text: string;
  slideCount: number;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return numA - numB;
    });

  if (slidePaths.length === 0) {
    throw new Error(
      'Invalid .pptx file: no PowerPoint slides found inside the presentation.'
    );
  }

  const sections: string[] = [];
  for (const slidePath of slidePaths) {
    const slideNum = slidePath.match(/slide(\d+)\.xml/i)?.[1] || '?';
    const slideXml = await zip.files[slidePath].async('string');
    const slideText = extractDrawingMlText(slideXml);

    let notesText = '';
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    if (zip.files[notesPath]) {
      const notesXml = await zip.files[notesPath].async('string');
      notesText = extractDrawingMlText(notesXml);
    }

    const lines = [`--- Slide ${slideNum} ---`];
    if (slideText) lines.push(slideText);
    if (notesText) lines.push(`[Speaker Notes]: ${notesText}`);
    if (slideText || notesText) {
      sections.push(lines.join('\n'));
    }
  }

  return {
    text: sections.join('\n\n'),
    slideCount: slidePaths.length,
  };
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function findZipEntryCaseInsensitive(
  zip: JSZip,
  targetPath: string
): JSZip.JSZipObject | undefined {
  const normalized = targetPath.replace(/^\/+/, '').toLowerCase();
  const key = Object.keys(zip.files).find((k) => k.toLowerCase() === normalized);
  return key ? zip.files[key] : undefined;
}

function normalizeColHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

const KNOWN_QA_HEADER_NAMES = new Set([
  'question',
  'questions',
  'questiontext',
  'prompt',
  'q',
  'quizquestion',
  'ques',
  'option1',
  'optiona',
  'opta',
  'opt1',
  'choice1',
  'choicea',
  'a',
  'option2',
  'optionb',
  'optb',
  'opt2',
  'choice2',
  'choiceb',
  'b',
  'correct',
  'answer',
  'ans',
  'correctanswer',
  'correctoption',
  'rightanswer',
  'key',
]);

async function parseXlsxBuffer(buffer: Buffer): Promise<{
  rows: Record<string, unknown>[];
  serializedText: string;
  sheetCount: number;
}> {
  const zip = await JSZip.loadAsync(buffer);
  let sheetPaths = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/[^/]+\.xml$/i.test(p))
    .sort((a, b) => {
      const numA = parseInt(a.match(/(\d+)\.xml$/i)?.[1] || '0', 10);
      const numB = parseInt(b.match(/(\d+)\.xml$/i)?.[1] || '0', 10);
      return numA - numB || a.localeCompare(b);
    });

  if (sheetPaths.length === 0) {
    throw new Error(
      'Invalid .xlsx file: no Excel worksheets found inside the workbook.'
    );
  }

  // Parse shared strings table if present (strip phonetic <rPh> tags first)
  const sharedStrings: string[] = [];
  const sharedFile = findZipEntryCaseInsensitive(zip, 'xl/sharedStrings.xml');
  if (sharedFile) {
    const ssXml = await sharedFile.async('string');
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const withoutPhonetic = si.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '');
      const tMatches = withoutPhonetic.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      const joined = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<\/?t[^>]*>/g, '')))
        .join('');
      sharedStrings.push(joined);
    }
  }

  // Parse sheet display names + rels ordering if workbook.xml exists
  const sheetNamesByPath = new Map<string, string>();
  const orderedPaths: string[] = [];
  const wbFile = findZipEntryCaseInsensitive(zip, 'xl/workbook.xml');
  const relsFile = findZipEntryCaseInsensitive(zip, 'xl/_rels/workbook.xml.rels');
  if (wbFile) {
    const relTargetById = new Map<string, string>();
    if (relsFile) {
      const relsXml = await relsFile.async('string');
      const relTags = relsXml.match(/<Relationship\b[^>]*>/gi) || [];
      for (const tag of relTags) {
        const idMatch = tag.match(/\bId="([^"]+)"/i);
        const targetMatch = tag.match(/\bTarget="([^"]+)"/i);
        if (idMatch && targetMatch) {
          let target = targetMatch[1].replace(/^\/+/, '');
          if (!target.toLowerCase().startsWith('xl/')) {
            target = `xl/${target}`;
          }
          relTargetById.set(idMatch[1], target);
        }
      }
    }

    const wbXml = await wbFile.async('string');
    const sheetTags = wbXml.match(/<sheet\b[^>]*>/gi) || [];
    for (const tag of sheetTags) {
      const nameMatch = tag.match(/\bname="([^"]+)"/i);
      const ridMatch = tag.match(/\b(?:r:)?id="([^"]+)"/i);
      const sheetName = nameMatch ? decodeXmlEntities(nameMatch[1]) : undefined;
      const target = ridMatch ? relTargetById.get(ridMatch[1]) : undefined;
      if (target) {
        const actualKey = Object.keys(zip.files).find(
          (k) => k.toLowerCase() === target.toLowerCase()
        );
        if (actualKey) {
          orderedPaths.push(actualKey);
          if (sheetName) sheetNamesByPath.set(actualKey, sheetName);
        }
      }
    }
  }

  if (orderedPaths.length > 0) {
    const remaining = sheetPaths.filter((p) => !orderedPaths.includes(p));
    sheetPaths = [...orderedPaths, ...remaining];
  }

  const allRowObjects: Record<string, unknown>[] = [];
  const serializedSections: string[] = [];

  for (let sIdx = 0; sIdx < sheetPaths.length; sIdx++) {
    const sheetPath = sheetPaths[sIdx];
    const sheetXml = await zip.files[sheetPath].async('string');
    const sheetName = sheetNamesByPath.get(sheetPath) || `Sheet${sIdx + 1}`;
    const rowMatches = sheetXml.match(/<row\b[^>]*\/>|<row\b[^>]*>[\s\S]*?<\/row>/g) || [];
    const matrix: string[][] = [];

    for (const rowXml of rowMatches) {
      if (rowXml.endsWith('/>')) continue;
      // Match both self-closing <c .../> and <c ...>...</c> so empty styled cells never swallow adjacent cells
      const cellMatches =
        rowXml.match(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g) || [];
      const rowCells: string[] = [];
      let fallbackCol = 0;

      for (const cellXml of cellMatches) {
        const refMatch = cellXml.match(/\br="([A-Z]+)\d+"/i);
        const colIdx = refMatch
          ? colLettersToIndex(refMatch[1].toUpperCase())
          : fallbackCol;
        fallbackCol = colIdx + 1;

        if (cellXml.endsWith('/>')) {
          rowCells[colIdx] = '';
          continue;
        }

        const typeMatch = cellXml.match(/\bt="([^"]+)"/i);
        const cellType = typeMatch ? typeMatch[1] : '';

        let val = '';
        if (cellType === 'inlineStr') {
          const withoutPhonetic = cellXml.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '');
          const tParts = withoutPhonetic.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
          val = tParts
            .map((t) => decodeXmlEntities(t.replace(/<\/?t[^>]*>/g, '')))
            .join('');
        } else {
          const vMatch = cellXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
          if (cellType === 's') {
            val = sharedStrings[parseInt(rawVal, 10)] ?? '';
          } else if (cellType === 'b') {
            val = rawVal === '1' ? 'TRUE' : 'FALSE';
          } else {
            val = rawVal;
          }
        }

        rowCells[colIdx] = val.trim();
      }

      if (rowCells.some((c) => c && c.length > 0)) {
        // Fill any sparse holes explicitly so array iteration never skips columns
        const dense: string[] = [];
        for (let i = 0; i < rowCells.length; i++) {
          dense.push((rowCells[i] || '').trim());
        }
        matrix.push(dense);
      }
    }

    if (matrix.length === 0) continue;

    // Detect best header row in top rows (handles optional sheet title banner in row 0, or headerless Q&A sheets)
    let headerRowIdx = -1;
    const scanLimit = Math.min(5, matrix.length);
    for (let r = 0; r < scanLimit; r++) {
      const nonEmpty = matrix[r].filter(Boolean);
      const matchesQaHeader = nonEmpty.some((cell) =>
        KNOWN_QA_HEADER_NAMES.has(normalizeColHeader(cell))
      );
      if (matchesQaHeader) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx === -1) {
      // Check if row 0 looks like concise header labels (multiple short non-question columns) vs direct data
      const row0 = matrix[0].filter(Boolean);
      const looksLikeHeaderlessQuestionRow =
        row0.some((c) => c.includes('?') || /^\s*(?:Q\.?\s*\d+|\d+[.)])\s+/i.test(c)) ||
        matrix.length === 1;
      if (!looksLikeHeaderlessQuestionRow && row0.length >= 2 && row0.every((c) => c.length <= 45)) {
        headerRowIdx = 0;
      }
    }

    const colWidth = Math.max(...matrix.map((r) => r.length));
    const headers: string[] = [];
    for (let c = 0; c < colWidth; c++) {
      const rawHeader =
        headerRowIdx >= 0 ? (matrix[headerRowIdx][c] || '').trim() : '';
      headers.push(rawHeader || `Column${c + 1}`);
    }

    const startDataIdx = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
    const lines: string[] = [`--- Excel Sheet: ${sheetName} ---`];

    for (let r = startDataIdx; r < matrix.length && allRowObjects.length < 2000; r++) {
      const rowArr = matrix[r];
      const obj: Record<string, unknown> = {};
      const pairs: string[] = [];

      for (let c = 0; c < colWidth; c++) {
        const key = headers[c] || `Column${c + 1}`;
        const cellVal = (rowArr[c] || '').trim();
        obj[key] = cellVal;
        if (cellVal) {
          pairs.push(`${key}: ${cellVal}`);
        }
      }

      if (pairs.length > 0) {
        allRowObjects.push(obj);
        lines.push(`Row ${allRowObjects.length}: ${pairs.join(' | ')}`);
      }
    }

    // Edge case: 1-row sheet with data only
    if (allRowObjects.length === 0 && matrix.length > 0) {
      for (const rowArr of matrix) {
        const obj: Record<string, unknown> = {};
        const pairs: string[] = [];
        for (let c = 0; c < colWidth; c++) {
          const key = `Column${c + 1}`;
          const cellVal = (rowArr[c] || '').trim();
          obj[key] = cellVal;
          if (cellVal) pairs.push(`${key}: ${cellVal}`);
        }
        if (pairs.length > 0) {
          allRowObjects.push(obj);
          lines.push(`Row ${allRowObjects.length}: ${pairs.join(' | ')}`);
        }
      }
    }

    if (lines.length > 1) {
      serializedSections.push(lines.join('\n'));
    }
  }

  if (allRowObjects.length === 0) {
    throw new Error('Invalid .xlsx file: Excel workbook contains no readable data rows.');
  }

  return {
    rows: allRowObjects,
    serializedText: serializedSections.join('\n\n'),
    sheetCount: sheetPaths.length,
  };
}

const COLOR_ORDER: OptionColor[] = ['red', 'blue', 'yellow', 'green'];

function findColumn(
  row: Record<string, unknown>,
  normalizedCandidates: string[]
): string | undefined {
  const keys = Object.keys(row);
  for (const cand of normalizedCandidates) {
    const found = keys.find((k) => normalizeColHeader(k) === cand);
    if (found) return found;
  }
  return undefined;
}

function tryExtractDirectCsvQuestions(
  rows: Record<string, unknown>[]
): QuizQuestionDTO[] | undefined {
  if (rows.length === 0) return undefined;
  const sample = rows[0];

  const promptKey = findColumn(sample, [
    'question',
    'questions',
    'questiontext',
    'prompt',
    'q',
    'quizquestion',
    'ques',
    'statement',
  ]);
  const optAKey = findColumn(sample, [
    'option1',
    'optiona',
    'opta',
    'opt1',
    'choice1',
    'choicea',
    'ansa',
    'answera',
    'a',
  ]);
  const optBKey = findColumn(sample, [
    'option2',
    'optionb',
    'optb',
    'opt2',
    'choice2',
    'choiceb',
    'ansb',
    'answerb',
    'b',
  ]);
  const optCKey = findColumn(sample, [
    'option3',
    'optionc',
    'optc',
    'opt3',
    'choice3',
    'choicec',
    'ansc',
    'answerc',
    'c',
  ]);
  const optDKey = findColumn(sample, [
    'option4',
    'optiond',
    'optd',
    'opt4',
    'choice4',
    'choiced',
    'ansd',
    'answerd',
    'd',
  ]);
  const correctKey = findColumn(sample, [
    'correct',
    'answer',
    'ans',
    'correctanswer',
    'correctoption',
    'rightanswer',
    'key',
    'solution',
  ]);
  const explanationKey = findColumn(sample, ['explanation', 'reason', 'notes', 'hint']);
  const timeKey = findColumn(sample, ['timelimit', 'time', 'seconds']);

  // Must at least have a question column + either 2+ option columns or a True/False answer column
  if (!promptKey || !correctKey) {
    return undefined;
  }
  const hasMcqOptions = Boolean(optAKey && optBKey);

  const questions: QuizQuestionDTO[] = [];
  for (const row of rows.slice(0, 1000)) {
    const prompt = String(row[promptKey] ?? '').trim();
    if (prompt.length < 2) continue;

    let rawOpts: string[] = [];
    if (hasMcqOptions) {
      rawOpts = [
        String(row[optAKey!] ?? '').trim(),
        String(row[optBKey!] ?? '').trim(),
        optCKey ? String(row[optCKey] ?? '').trim() : '',
        optDKey ? String(row[optDKey] ?? '').trim() : '',
      ].filter(Boolean);
    }

    const rawCorrect = String(row[correctKey] ?? '').trim();
    const correctLower = rawCorrect.toLowerCase();

    // Handle True/False table with Question + Answer only
    if (rawOpts.length < 2 && (correctLower === 'true' || correctLower === 'false')) {
      rawOpts = ['True', 'False'];
    }

    if (rawOpts.length < 2) continue;

    let correctIdx = -1;
    const optNumMatch = correctLower.match(/^(?:option|choice|opt)?\s*([1-4])[).:\s]*$/i);
    const optLetterMatch = correctLower.match(/^(?:option|choice|opt)?\s*([a-d])[).:\s]*$/i);
    if (optNumMatch) {
      correctIdx = Number(optNumMatch[1]) - 1;
    } else if (optLetterMatch) {
      correctIdx = optLetterMatch[1].charCodeAt(0) - 97;
    } else {
      correctIdx = rawOpts.findIndex((o) => o.toLowerCase() === correctLower);
      if (correctIdx === -1 && correctLower.length >= 2) {
        correctIdx = rawOpts.findIndex((o) =>
          o.toLowerCase().includes(correctLower)
        );
      }
    }

    if (correctIdx < 0 || correctIdx >= rawOpts.length) {
      correctIdx = 0;
    }

    const isTrueFalse = rawOpts.length === 2;
    const rawTime = timeKey ? Number(row[timeKey]) : 20;
    const timeLimit = ([10, 20, 30, 60] as const).includes(
      rawTime as 10 | 20 | 30 | 60
    )
      ? (rawTime as 10 | 20 | 30 | 60)
      : 20;

    questions.push({
      id: uuidv4(),
      type: isTrueFalse ? 'true_false' : 'multiple_choice',
      prompt: prompt.slice(0, 380),
      timeLimit,
      pointsMultiplier: 1,
      explanation: explanationKey
        ? String(row[explanationKey] ?? '').trim().slice(0, 580)
        : '',
      options: rawOpts.slice(0, 4).map((text, idx) => ({
        id: uuidv4(),
        text: text.slice(0, 200),
        color: isTrueFalse ? (idx === 0 ? 'blue' : 'red') : COLOR_ORDER[idx],
        isCorrect: idx === correctIdx,
      })),
    });
  }

  return questions.length > 0 ? questions : undefined;
}

export async function parseUploadedDocument(
  filename: string,
  buffer: Buffer,
  opts?: { skipRelevanceCheck?: boolean }
): Promise<ParsedDocumentResult> {
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 20 MB size limit.');
  }

  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const imageMime = assertValidMagicBytes(ext, buffer);

  if (imageMime) {
    const { extractedText, imageDataUrl, detectedQuestionCount } =
      await extractAndValidatePhoto(filename, buffer, imageMime);
    return {
      filename,
      fileType: 'image',
      charCount: extractedText.length,
      extractedText,
      imageDataUrl: imageDataUrl || undefined,
      detectedQuestionCount,
    };
  }

  if (ext === 'pdf') {
    const parser = new PDFParse({ data: buffer });
    try {
      const pdf = await parser.getText();
      const extractedText = (pdf.text || '').replace(/\r\n/g, '\n').trim();
      if (!extractedText) {
        throw new Error(
          'Invalid PDF: could not extract text (this PDF may be empty or scanned images only — upload photos instead if it is an image scan).'
        );
      }
      assertReadableTextContent(extractedText, 'PDF');
      let aiDetected: number | undefined;
      if (!opts?.skipRelevanceCheck) {
        const res = await verifyDocumentHasQuestionsOrStudyContent(
          filename,
          'pdf',
          extractedText
        );
        aiDetected = res.detectedQuestionCount;
      }
      const heuristicCount = countExplicitQuestionsInText(extractedText);
      const detectedQuestionCount =
        heuristicCount !== undefined &&
        (extractedText.length > 6000 || !aiDetected || heuristicCount >= aiDetected)
          ? heuristicCount
          : aiDetected;

      return {
        filename,
        fileType: 'pdf',
        charCount: extractedText.length,
        pageCount: pdf.total || pdf.pages?.length || 1,
        extractedText,
        detectedQuestionCount,
      };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  if (ext === 'pptx') {
    const { text, slideCount } = await parsePptxBuffer(buffer);
    assertReadableTextContent(text, 'PPTX');
    let aiDetected: number | undefined;
    if (!opts?.skipRelevanceCheck) {
      const res = await verifyDocumentHasQuestionsOrStudyContent(filename, 'pptx', text);
      aiDetected = res.detectedQuestionCount;
    }
    const heuristicCount = countExplicitQuestionsInText(text);
    const detectedQuestionCount = heuristicCount ?? aiDetected;
    return {
      filename,
      fileType: 'pptx',
      charCount: text.length,
      slideCount,
      extractedText: text,
      detectedQuestionCount,
    };
  }

  if (ext === 'ppt') {
    const rawText = await parseOfficeAsync(buffer);
    const extractedText = (rawText || '').trim();
    assertReadableTextContent(extractedText, 'PPT');
    let aiDetected: number | undefined;
    if (!opts?.skipRelevanceCheck) {
      const res = await verifyDocumentHasQuestionsOrStudyContent(
        filename,
        'ppt',
        extractedText
      );
      aiDetected = res.detectedQuestionCount;
    }
    const heuristicCount = countExplicitQuestionsInText(extractedText);
    const detectedQuestionCount = heuristicCount ?? aiDetected;
    return {
      filename,
      fileType: 'ppt',
      charCount: extractedText.length,
      extractedText,
      detectedQuestionCount,
    };
  }

  if (ext === 'xlsx') {
    const { rows, serializedText, sheetCount } = await parseXlsxBuffer(buffer);
    assertReadableTextContent(serializedText, 'XLSX');

    const directQuestions = tryExtractDirectCsvQuestions(rows);
    let aiDetected: number | undefined;
    if (!directQuestions && !opts?.skipRelevanceCheck) {
      const res = await verifyDocumentHasQuestionsOrStudyContent(
        filename,
        'xlsx',
        serializedText
      );
      aiDetected = res.detectedQuestionCount;
    }

    const heuristicCount = countExplicitQuestionsInText(serializedText);
    const detectedQuestionCount = directQuestions?.length
      ? directQuestions.length
      : heuristicCount ?? aiDetected;

    return {
      filename,
      fileType: 'xlsx',
      charCount: serializedText.length,
      rowCount: rows.length,
      sheetCount,
      extractedText: serializedText,
      directQuestions,
      detectedQuestionCount,
    };
  }

  if (ext === 'csv') {
    const csvText = buffer.toString('utf-8');
    if (csvText.includes('\u0000')) {
      throw new Error('Invalid CSV file: file contains binary data.');
    }

    const parsed = Papa.parse<Record<string, unknown>>(csvText, {
      header: true,
      skipEmptyLines: true,
    });

    const rows = parsed.data || [];
    if (rows.length === 0) {
      throw new Error('Invalid CSV file: no data rows found.');
    }

    const directQuestions = tryExtractDirectCsvQuestions(rows);
    const serialized = rows
      .slice(0, 2000)
      .map((row, idx) => {
        const pairs = Object.entries(row)
          .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
          .map(([k, v]) => `${k.trim()}: ${String(v).trim()}`);
        return `Row ${idx + 1}: ${pairs.join(' | ')}`;
      })
      .join('\n');

    assertReadableTextContent(serialized, 'CSV');
    let aiDetected: number | undefined;
    if (!directQuestions && !opts?.skipRelevanceCheck) {
      const res = await verifyDocumentHasQuestionsOrStudyContent(
        filename,
        'csv',
        serialized
      );
      aiDetected = res.detectedQuestionCount;
    }

    const heuristicCount = countExplicitQuestionsInText(serialized);
    const detectedQuestionCount = directQuestions?.length
      ? directQuestions.length
      : heuristicCount ?? aiDetected;

    return {
      filename,
      fileType: 'csv',
      charCount: serialized.length,
      rowCount: rows.length,
      extractedText: serialized,
      directQuestions,
      detectedQuestionCount,
    };
  }

  if (ext === 'txt' || ext === 'md') {
    const extractedText = buffer.toString('utf-8').trim();
    assertReadableTextContent(extractedText, ext.toUpperCase());
    let aiDetected: number | undefined;
    if (!opts?.skipRelevanceCheck) {
      const res = await verifyDocumentHasQuestionsOrStudyContent(
        filename,
        ext,
        extractedText
      );
      aiDetected = res.detectedQuestionCount;
    }
    const heuristicCount = countExplicitQuestionsInText(extractedText);
    const detectedQuestionCount =
      heuristicCount !== undefined &&
      (extractedText.length > 6000 || !aiDetected || heuristicCount >= aiDetected)
        ? heuristicCount
        : aiDetected;

    return {
      filename,
      fileType: ext,
      charCount: extractedText.length,
      extractedText,
      detectedQuestionCount,
    };
  }

  throw new Error(
    'Unsupported file format. Upload .png, .jpg, .jpeg, .webp, .xlsx, .csv, .pdf, .ppt, .pptx, .txt, or .md.'
  );
}
