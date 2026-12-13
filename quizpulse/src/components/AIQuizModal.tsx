'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Clock,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Square,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type { QuizQuestionDTO } from '@/types/quiz';

interface ParsedFileChip {
  id: string;
  filename: string;
  fileType: string;
  sizeBytes: number;
  charCount: number;
  pageCount?: number;
  slideCount?: number;
  rowCount?: number;
  sheetCount?: number;
  imageDataUrl?: string;
  directQuestions?: QuizQuestionDTO[];
  detectedQuestionCount?: number;
}

export type AiAgentId = 'gemini' | 'grok' | 'openai' | 'claude' | 'auto';
export type InputTab = 'text' | 'file' | 'url';
export type QuestionStyleType =
  | 'Conceptual'
  | 'Scenario-Based'
  | 'Numerical/Code Output'
  | 'Exam-Style'
  | 'Rapid-Fire';

interface AIQuizModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFocus?: 'topic' | 'pdf' | 'wikipedia' | 'slides';
  initialTopic?: string;
  onBatchQuestions: (
    questions: QuizQuestionDTO[],
    isFirstBatch: boolean,
    mode: 'append' | 'replace',
    meta?: {
      topic?: string;
      agentLabel?: string;
      promptUsed?: string;
      autoGenerateImages?: boolean;
    }
  ) => void;
}

const STANDARD_PRESETS = [10, 25, 50, 100] as const;
const BULK_PRESETS = [500, 1000] as const;

const QUESTION_STYLES: QuestionStyleType[] = [
  'Conceptual',
  'Scenario-Based',
  'Numerical/Code Output',
  'Exam-Style',
  'Rapid-Fire',
];

const AGENT_OPTIONS: Array<{ id: AiAgentId; label: string; badge: string }> = [
  { id: 'gemini', label: 'Google Gemini (Gemini 2.5 Flash / Pro)', badge: 'Gemini' },
  { id: 'grok', label: 'xAI Grok (Grok-3)', badge: 'Grok' },
  { id: 'openai', label: 'OpenAI ChatGPT (GPT-4o)', badge: 'ChatGPT' },
  { id: 'claude', label: 'Anthropic Claude (Claude 3.7 Sonnet)', badge: 'Claude' },
  { id: 'auto', label: 'Custom / Default API (Auto)', badge: 'Default' },
];

export function AIQuizModal({
  isOpen,
  onClose,
  initialFocus = 'topic',
  initialTopic = '',
  onBatchQuestions,
}: AIQuizModalProps) {
  const [inputTab, setInputTab] = useState<InputTab>('text');
  const [topic, setTopic] = useState(initialTopic);
  const [sourceUrl, setSourceUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [agent, setAgent] = useState<AiAgentId>('gemini');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [questionStyle, setQuestionStyle] =
    useState<QuestionStyleType>('Conceptual');
  const [count, setCount] = useState<number>(10);
  const [bulkMode, setBulkMode] = useState(false);

  const [includeTrueFalse, setIncludeTrueFalse] = useState(true);
  const [autoExplanations, setAutoExplanations] = useState(true);
  const [includeMultiSelect, setIncludeMultiSelect] = useState(false);
  const [autoGenerateImages, setAutoGenerateImages] = useState(false);
  const [promptEditorOpen, setPromptEditorOpen] = useState(false);
  const [promptEdited, setPromptEdited] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');

  const [parsingPhoto, setParsingPhoto] = useState(false);
  const [parsingDoc, setParsingDoc] = useState(false);
  const [uploadedChips, setUploadedChips] = useState<ParsedFileChip[]>([]);

  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialTopic) setTopic(initialTopic);
    if (initialFocus === 'pdf' || initialFocus === 'slides') {
      setInputTab('file');
    } else if (initialFocus === 'wikipedia') {
      setInputTab('url');
    } else {
      setInputTab('text');
    }
  }, [isOpen, initialTopic, initialFocus]);

  const defaultPromptTemplate = `Create ${count} ${difficulty}-level ${questionStyle} quiz questions${topic.trim() ? ` on "${topic.trim()}"` : ''}. Keep stems clear, distractors plausible, and align options strictly to educational accuracy.${autoExplanations ? ' Include concise 1-sentence explanations.' : ''}${includeMultiSelect ? ' Include multi-select questions where appropriate.' : ''}`;

  useEffect(() => {
    if (!promptEdited) {
      setCustomPrompt(defaultPromptTemplate);
    }
  }, [defaultPromptTemplate, promptEdited]);

  if (!isOpen) return null;

  const detectedTotal = uploadedChips.reduce(
    (sum, chip) => sum + (chip.detectedQuestionCount || 0),
    0
  );
  const maxAllowedCount =
    detectedTotal > 0 ? Math.min(1000, detectedTotal) : 1000;
  const sliderMax = bulkMode
    ? maxAllowedCount
    : Math.min(100, maxAllowedCount);

  const estimatedSeconds = Math.max(3, Math.ceil(count / 25) * 4);
  const estimatedTimeLabel =
    estimatedSeconds >= 60
      ? `~${Math.ceil(estimatedSeconds / 60)}m for ${count} Qs`
      : `~${estimatedSeconds}s for ${count} Qs`;

  function clampCount(val: number, maxCap = maxAllowedCount): number {
    if (!Number.isFinite(val)) return Math.min(10, maxCap);
    return Math.min(maxCap, Math.max(1, Math.round(val)));
  }

  async function processUploadedFile(file: File, kind: 'photo' | 'doc') {
    setError('');
    if (file.size > 20 * 1024 * 1024) {
      setError('File exceeds the 20 MB maximum upload limit.');
      return;
    }

    const setBusy = kind === 'photo' ? setParsingPhoto : setParsingDoc;
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('mode', 'ai-quiz');

      const res = await fetch('/api/ai/parse-file', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to validate and extract document.');
      }

      const chip: ParsedFileChip = {
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        filename: data.filename,
        fileType: data.fileType,
        sizeBytes: file.size,
        charCount: data.charCount,
        pageCount: data.pageCount,
        slideCount: data.slideCount,
        rowCount: data.rowCount,
        sheetCount: data.sheetCount,
        imageDataUrl: data.imageDataUrl,
        directQuestions: data.directQuestions,
        detectedQuestionCount: data.detectedQuestionCount,
      };

      const nextChips = [...uploadedChips, chip];
      setUploadedChips(nextChips);

      const nextDetectedTotal = nextChips.reduce(
        (sum, c) => sum + (c.detectedQuestionCount || 0),
        0
      );
      if (nextDetectedTotal > 0) {
        if (nextDetectedTotal > 100) setBulkMode(true);
        setCount(Math.min(1000, nextDetectedTotal));
      }

      setNotes((prev) =>
        (prev ? `${prev}\n\n${data.extractedText}` : data.extractedText).slice(
          0,
          300000
        )
      );

      if (!topic.trim()) {
        setTopic(file.name.replace(/\.[^/.]+$/, ''));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to parse uploaded file.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadedFile(file, 'photo');
  }

  async function handleDocumentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadedFile(file, 'doc');
  }

  function handleRemoveChip(chipId: string) {
    const remaining = uploadedChips.filter((c) => c.id !== chipId);
    setUploadedChips(remaining);
    const nextDetected = remaining.reduce(
      (sum, c) => sum + (c.detectedQuestionCount || 0),
      0
    );
    if (nextDetected > 0) {
      setCount(Math.min(1000, nextDetected));
    }
  }

  function handleDirectCsvImport(questions: QuizQuestionDTO[]) {
    if (!questions.length) return;
    onBatchQuestions(questions, true, 'append', {
      topic: topic.trim() || undefined,
      agentLabel: 'Imported Sheet',
    });
    onClose();
  }

  function handleStopGeneration() {
    abortRef.current?.abort();
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const targetCount = clampCount(count);
    setCount(targetCount);

    if (!topic.trim() && !notes.trim() && !sourceUrl.trim()) {
      setError(
        'Please enter a topic, paste a Wikipedia/article URL, or upload study material.'
      );
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const selectedAgentInfo = AGENT_OPTIONS.find((a) => a.id === agent);
    setLoading(true);
    setProgressPct(2);
    setProgressText(
      targetCount > 25
        ? `Preparing ${Math.ceil(targetCount / 25)} batches with ${selectedAgentInfo?.badge || 'AI'}...`
        : `Generating ${targetCount} questions with ${selectedAgentInfo?.badge || 'AI'}...`
    );

    try {
      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          topic,
          notes,
          sourceUrl,
          customPrompt: promptEdited ? customPrompt : '',
          agent,
          difficulty,
          questionStyle,
          count: targetCount,
          includeTrueFalse,
          autoExplanations,
          includeMultiSelect,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'AI generation failed.');
      }

      if (!contentType.includes('ndjson') || !res.body) {
        const data = await res.json();
        onBatchQuestions(data.questions || [], true, 'append', {
          topic: topic.trim() || undefined,
          agentLabel: data.generatedBy || selectedAgentInfo?.badge,
          promptUsed: customPrompt.trim() || defaultPromptTemplate,
          autoGenerateImages,
        });
        onClose();
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let isFirstBatch = true;
      let totalReceived = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;

          const event = JSON.parse(line);
          if (event.type === 'start') {
            setProgressText(
              `[${event.provider || selectedAgentInfo?.badge}] Generating batch 1 of ${event.totalBatches} — 0/${event.totalRequested} ready...`
            );
          } else if (event.type === 'progress') {
            const batchQs: QuizQuestionDTO[] = event.questions || [];
            if (batchQs.length > 0) {
              onBatchQuestions(batchQs, isFirstBatch, 'append', {
                topic: topic.trim() || undefined,
                agentLabel: event.generatedBy || selectedAgentInfo?.badge,
                promptUsed: customPrompt.trim() || defaultPromptTemplate,
                autoGenerateImages,
              });
              isFirstBatch = false;
            }
            totalReceived = event.generatedSoFar;
            const pct = Math.min(
              100,
              Math.round((event.generatedSoFar / event.totalRequested) * 100)
            );
            setProgressPct(pct);
            setProgressText(
              `Generating batch ${event.batch} of ${event.totalBatches} — ${event.generatedSoFar}/${event.totalRequested} questions ready...`
            );
          } else if (event.type === 'error') {
            throw new Error(event.error || 'AI batch generation stopped.');
          } else if (event.type === 'done') {
            setProgressPct(100);
            setProgressText(
              `Completed! ${event.totalGenerated} questions ready in Creator.`
            );
          }
        }
      }

      if (totalReceived > 0) {
        onClose();
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setError('Generation stopped. Any completed batches were kept in your quiz.');
      } else {
        setError(err instanceof Error ? err.message : 'AI generation failed');
      }
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-kahoot-purple px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-yellow-300" />
            <h2 className="text-lg font-extrabold">AI Quiz Builder</h2>
          </div>
          <button
            onClick={() => {
              if (loading) handleStopGeneration();
              onClose();
            }}
            className="rounded-lg p-1 text-white/80 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleGenerate} className="space-y-4 p-6">
          {/* AI Agent / Model Selector */}
          <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-3.5">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-kahoot-purple">
              <Bot className="h-3.5 w-3.5" />
              <span>AI Agent / Model Selector</span>
            </label>
            <select
              value={agent}
              disabled={loading}
              onChange={(e) => setAgent(e.target.value as AiAgentId)}
              className="w-full rounded-xl border border-purple-200 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:border-kahoot-purple focus:outline-none"
            >
              {AGENT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Clean Tabbed Input Modes */}
          <div>
            <div className="mb-3 flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setInputTab('text')}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                  inputTab === 'text'
                    ? 'bg-white text-kahoot-purple shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Text / Topic
              </button>
              <button
                type="button"
                onClick={() => setInputTab('file')}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                  inputTab === 'file'
                    ? 'bg-white text-kahoot-purple shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upload File (PDF, PPTX, XLSX, CSV, MD)
              </button>
              <button
                type="button"
                onClick={() => setInputTab('url')}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                  inputTab === 'url'
                    ? 'bg-white text-kahoot-purple shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                URL / Wikipedia
              </button>
            </div>

            {inputTab === 'text' && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-extrabold uppercase text-slate-500">
                    Quiz Title / Topic
                  </label>
                  <input
                    type="text"
                    value={topic}
                    disabled={loading}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g., Operating Systems, Organic Chemistry, World History..."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:border-kahoot-purple focus:outline-none focus:ring-2 focus:ring-kahoot-purple/20 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-extrabold uppercase text-slate-500">
                    Study Notes / Custom Prompt (Optional)
                  </label>
                  <textarea
                    rows={4}
                    value={notes}
                    disabled={loading}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Paste lecture notes, syllabus bullets, or key facts here..."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-kahoot-purple focus:outline-none focus:ring-2 focus:ring-kahoot-purple/20 disabled:bg-slate-50"
                  />
                </div>
              </div>
            )}

            {inputTab === 'file' && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-800">
                      Upload Document or Study Photo (up to 20 MB)
                    </div>
                    <p className="text-xs font-medium text-slate-500">
                      Supports PDF, PPT/PPTX, Excel .xlsx, CSV, TXT, MD, or study photos
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                      disabled={loading || parsingPhoto}
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={loading || parsingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-60"
                    >
                      {parsingPhoto ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5" />
                      )}
                      <span>{parsingPhoto ? 'Reading Photo...' : 'Add Photo'}</span>
                    </button>

                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".xlsx,.csv,.pdf,.ppt,.pptx,.txt,.md"
                      disabled={loading || parsingDoc}
                      onChange={handleDocumentUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={loading || parsingDoc}
                      onClick={() => docInputRef.current?.click()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-kahoot-purple px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-kahoot-darkPurple disabled:opacity-60"
                    >
                      {parsingDoc ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{parsingDoc ? 'Validating...' : 'Upload Document'}</span>
                    </button>
                  </div>
                </div>

                {uploadedChips.length > 0 && (
                  <div className="space-y-2">
                    {uploadedChips.map((chip) => (
                      <div key={chip.id} className="space-y-1.5">
                        <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs text-indigo-950">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {chip.imageDataUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={chip.imageDataUrl}
                                alt={chip.filename}
                                className="h-8 w-8 shrink-0 rounded-md object-cover ring-1 ring-indigo-300"
                              />
                            ) : (
                              <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
                            )}
                            <span className="truncate font-extrabold">
                              {chip.filename}
                            </span>
                            <span className="shrink-0 rounded bg-emerald-100 px-2 py-0.5 font-extrabold text-emerald-800">
                              ✓ Validated
                            </span>
                            <span className="shrink-0 rounded bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700">
                              {chip.charCount.toLocaleString()} chars
                              {chip.pageCount ? ` • ${chip.pageCount} pages` : ''}
                              {chip.slideCount ? ` • ${chip.slideCount} slides` : ''}
                              {chip.sheetCount ? ` • ${chip.sheetCount} sheets` : ''}
                              {chip.rowCount ? ` • ${chip.rowCount} rows` : ''}
                              {chip.detectedQuestionCount
                                ? ` • ${chip.detectedQuestionCount} Qs`
                                : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveChip(chip.id)}
                            className="ml-2 rounded p-0.5 text-indigo-500 hover:bg-indigo-100"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {chip.directQuestions && chip.directQuestions.length > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950">
                            <span className="font-bold">
                              Detected {chip.directQuestions.length} structured Q&amp;A
                              rows in {chip.filename}!
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleDirectCsvImport(chip.directQuestions!)
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-kahoot-green px-3 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#1f7209]"
                            >
                              <Zap className="h-3.5 w-3.5" />
                              <span>Import Directly (0 AI Tokens)</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {inputTab === 'url' && (
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <label className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-slate-600">
                  <Globe className="h-3.5 w-3.5 text-kahoot-blue" />
                  <span>Wikipedia or Article URL</span>
                </label>
                <input
                  type="url"
                  value={sourceUrl}
                  disabled={loading}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://en.wikipedia.org/wiki/Photosynthesis"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium focus:border-kahoot-purple focus:outline-none"
                />
                <p className="text-[11px] font-medium text-slate-500">
                  QuizPulse fetches the public article text and grounds every question directly in its content.
                </p>
              </div>
            )}
          </div>

          {/* Difficulty + Question Style Pills */}
          <div className="grid gap-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="mb-1.5 block text-sm font-bold text-slate-700">
                Difficulty
              </label>
              <select
                value={difficulty}
                disabled={loading}
                onChange={(e) =>
                  setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-kahoot-purple focus:outline-none"
              >
                <option value="easy">Easy (Introductory)</option>
                <option value="medium">Medium (Balanced)</option>
                <option value="hard">Hard (Challenging)</option>
              </select>
            </div>

            <div className="sm:col-span-8">
              <label className="mb-1.5 block text-sm font-bold text-slate-700">
                Question Style
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUESTION_STYLES.map((style) => (
                  <button
                    key={style}
                    type="button"
                    disabled={loading}
                    onClick={() => setQuestionStyle(style)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition ${
                      questionStyle === style
                        ? 'bg-kahoot-purple text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Question Count + Est Time Badge + Bulk Mode */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-sm font-bold text-slate-700">
                  Question Count (1–{maxAllowedCount.toLocaleString()})
                </label>
                <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2.5 py-0.5 text-[11px] font-extrabold text-kahoot-purple">
                  <Clock className="h-3 w-3" />
                  <span>{estimatedTimeLabel}</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                {detectedTotal === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextBulk = !bulkMode;
                      setBulkMode(nextBulk);
                      if (!nextBulk && count > 100) setCount(100);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition ${
                      bulkMode
                        ? 'bg-amber-300 text-slate-950'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Bulk Mode {bulkMode ? 'ON (up to 1,000)' : 'OFF'}
                  </button>
                )}
                <input
                  type="number"
                  min={1}
                  max={maxAllowedCount}
                  disabled={loading}
                  value={count}
                  onChange={(e) => {
                    const val = clampCount(Number(e.target.value));
                    if (val > 100) setBulkMode(true);
                    setCount(val);
                  }}
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-sm font-black text-kahoot-purple focus:border-kahoot-purple focus:outline-none"
                />
              </div>
            </div>

            <input
              type="range"
              min={1}
              max={sliderMax}
              disabled={loading}
              value={Math.min(count, sliderMax)}
              onChange={(e) => setCount(clampCount(Number(e.target.value)))}
              className="w-full accent-kahoot-purple"
            />

            {detectedTotal > 0 ? (
              <p className="mt-1.5 text-[11px] font-bold text-emerald-700">
                Auto-selected {detectedTotal} question{detectedTotal === 1 ? '' : 's'} found in uploaded file (max capped at {maxAllowedCount}).
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {STANDARD_PRESETS.filter((p) => p <= maxAllowedCount).map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={loading}
                      onClick={() => setCount(preset)}
                      className={`rounded-md px-2.5 py-1 text-xs font-extrabold transition ${
                        count === preset
                          ? 'bg-kahoot-purple text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset}
                    </button>
                  )
                )}
                {bulkMode &&
                  BULK_PRESETS.filter((p) => p <= maxAllowedCount).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={loading}
                        onClick={() => setCount(preset)}
                        className={`rounded-md px-2.5 py-1 text-xs font-extrabold transition ${
                          count === preset
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
              </div>
            )}
          </div>

          {/* Feature Toggles */}
          <div className="grid gap-2.5 rounded-xl bg-slate-50 px-4 py-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                disabled={loading}
                checked={includeTrueFalse}
                onChange={(e) => setIncludeTrueFalse(e.target.checked)}
                className="h-4 w-4 rounded accent-kahoot-purple"
              />
              <span>Include True/False questions</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                disabled={loading}
                checked={autoExplanations}
                onChange={(e) => setAutoExplanations(e.target.checked)}
                className="h-4 w-4 rounded accent-kahoot-purple"
              />
              <span>Auto-generate Explanations</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                disabled={loading}
                checked={includeMultiSelect}
                onChange={(e) => setIncludeMultiSelect(e.target.checked)}
                className="h-4 w-4 rounded accent-kahoot-purple"
              />
              <span>Include Multi-Select Questions</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-kahoot-purple">
              <input
                type="checkbox"
                disabled={loading}
                checked={autoGenerateImages}
                onChange={(e) => setAutoGenerateImages(e.target.checked)}
                className="h-4 w-4 rounded accent-kahoot-purple"
              />
              <span>Auto-generate AI Images</span>
            </label>
          </div>

          {/* Prompt Editing Feature */}
          <div className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between px-4 py-2.5">
              <button
                type="button"
                onClick={() => setPromptEditorOpen((v) => !v)}
                className="flex items-center gap-2 text-xs font-extrabold text-kahoot-purple hover:underline"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {promptEditorOpen
                    ? 'Hide AI Prompt Editor'
                    : 'Edit AI Prompt / Custom Instructions'}
                </span>
                {promptEdited && (
                  <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-black text-kahoot-purple">
                    Customized
                  </span>
                )}
              </button>

              {promptEditorOpen && promptEdited && (
                <button
                  type="button"
                  onClick={() => {
                    setPromptEdited(false);
                    setCustomPrompt(defaultPromptTemplate);
                  }}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-900 hover:underline"
                >
                  Reset to Default
                </button>
              )}
            </div>

            {promptEditorOpen && (
              <div className="border-t border-slate-100 p-4 pt-3">
                <textarea
                  rows={3}
                  disabled={loading}
                  value={customPrompt}
                  onChange={(e) => {
                    setPromptEdited(true);
                    setCustomPrompt(e.target.value);
                  }}
                  placeholder="Customize the AI generation prompt instructions (tone, exam pattern, language, focus areas)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/70 p-3 text-xs font-medium text-slate-800 focus:border-kahoot-purple focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>

          {loading && (
            <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50 p-4">
              <div className="flex items-center justify-between text-xs font-extrabold text-kahoot-purple">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{progressText}</span>
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-purple-200">
                <div
                  className="h-full rounded-full bg-kahoot-purple transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            {loading ? (
              <button
                type="button"
                onClick={handleStopGeneration}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-red-700"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop &amp; Keep Generated</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={parsingPhoto || parsingDoc}
                  className="inline-flex items-center gap-2 rounded-xl bg-kahoot-purple px-6 py-2.5 text-sm font-extrabold text-white shadow-btn-3d-sm transition hover:bg-kahoot-darkPurple disabled:opacity-60"
                >
                  <Wand2 className="h-4 w-4" />
                  <span>Generate Quiz</span>
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
