'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { v4 as uuidv4 } from 'uuid';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Copy,
  Crop,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Info,
  Loader2,
  Palette,
  Play,
  Plus,
  Save,
  Settings,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { DEFAULT_QUESTION_IMAGES } from '@/lib/defaultMedia';
import { ShapeIcon } from '@/components/ShapeIcon';
import { AIQuizModal } from '@/components/AIQuizModal';
import {
  CreatorAiChatbot,
  type AiChatMessage,
} from '@/components/CreatorAiChatbot';
import { StageBackground3D } from '@/components/StageBackground3D';
import {
  OPTION_STYLE_MAP,
  STAGE_THEMES,
  type OptionColor,
  type PointMultiplier,
  type QuestionTimeLimit,
  type QuestionType,
  type QuizQuestionDTO,
} from '@/types/quiz';

function createBlankQuestion(type: QuestionType = 'multiple_choice'): QuizQuestionDTO {
  if (type === 'true_false') {
    return {
      id: uuidv4(),
      type: 'true_false',
      prompt: '',
      timeLimit: 20,
      pointsMultiplier: 1,
      explanation: '',
      multiSelect: false,
      options: [
        { id: uuidv4(), text: 'True', color: 'blue', isCorrect: true },
        { id: uuidv4(), text: 'False', color: 'red', isCorrect: false },
      ],
    };
  }

  return {
    id: uuidv4(),
    type: 'multiple_choice',
    prompt: '',
    timeLimit: 20,
    pointsMultiplier: 1,
    explanation: '',
    multiSelect: false,
    options: [
      { id: uuidv4(), text: '', color: 'red', isCorrect: true },
      { id: uuidv4(), text: '', color: 'blue', isCorrect: false },
      { id: uuidv4(), text: '', color: 'yellow', isCorrect: false },
      { id: uuidv4(), text: '', color: 'green', isCorrect: false },
    ],
  };
}

function buildTemplateQuiz(slug: string): {
  title: string;
  category: string;
  coverColor: string;
  questions: QuizQuestionDTO[];
} {
  const mkMcq = (
    prompt: string,
    opts: [string, string, string, string],
    correctIdx: number
  ): QuizQuestionDTO => ({
    id: uuidv4(),
    type: 'multiple_choice',
    prompt,
    timeLimit: 20,
    pointsMultiplier: 1,
    explanation: '',
    multiSelect: false,
    generatedBy: 'Template',
    options: (['red', 'blue', 'yellow', 'green'] as OptionColor[]).map(
      (color, idx) => ({
        id: uuidv4(),
        text: opts[idx],
        color,
        isCorrect: idx === correctIdx,
      })
    ),
  });

  if (slug === 'cs-programming') {
    return {
      title: 'Data Structures & Web Dev Trivia',
      category: 'Technology',
      coverColor: '#46178F',
      questions: [
        mkMcq(
          'Which HTTP status code indicates a resource was successfully created?',
          ['200 OK', '201 Created', '204 No Content', '401 Unauthorized'],
          1
        ),
        mkMcq(
          'What is the average time complexity of binary search on a sorted array?',
          ['O(n)', 'O(log n)', 'O(n log n)', 'O(1)'],
          1
        ),
        mkMcq(
          'Which data structure strictly follows LIFO ordering?',
          ['Queue', 'Hash Table', 'Stack', 'Binary Tree'],
          2
        ),
      ],
    };
  }

  if (slug === 'world-geography') {
    return {
      title: 'World Capitals & Landmarks',
      category: 'Geography',
      coverColor: '#26890C',
      questions: [
        mkMcq(
          'What is the capital city of Australia?',
          ['Sydney', 'Melbourne', 'Canberra', 'Perth'],
          2
        ),
        mkMcq(
          'Which river is the longest river in South America?',
          ['Orinoco', 'Amazon', 'Parana', 'Nile'],
          1
        ),
        mkMcq(
          'Mount Fuji is located in which island country?',
          ['South Korea', 'Japan', 'Philippines', 'Indonesia'],
          1
        ),
      ],
    };
  }

  return {
    title: 'General Science & Physics Sprint',
    category: 'Science',
    coverColor: '#1368CE',
    questions: [
      mkMcq(
        'What is the chemical symbol for Gold on the periodic table?',
        ['Ag', 'Fe', 'Au', 'Gd'],
        2
      ),
      mkMcq(
        'Which planet in our solar system has the most prominent ring system?',
        ['Mars', 'Saturn', 'Venus', 'Mercury'],
        1
      ),
      mkMcq(
        'What SI unit is used to measure electrical resistance?',
        ['Watt', 'Volt', 'Ohm', 'Ampere'],
        2
      ),
    ],
  };
}

export function QuizCreatorStudio() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();

  const initialQuizId = searchParams.get('quizId');
  const fromAi = searchParams.get('fromAi') === '1';
  const templateSlug = searchParams.get('template');
  const creatorMode = searchParams.get('mode');

  const [quizId, setQuizId] = useState<string | null>(initialQuizId);
  const quizIdRef = useRef<string | null>(initialQuizId);

  const [title, setTitle] = useState(
    creatorMode === 'story'
      ? 'Interactive Story QuizPulse'
      : creatorMode === 'course'
      ? 'Course Module Assessment'
      : ''
  );
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('General');
  const [coverColor, setCoverColor] = useState('#0F4C81');
  const [themeId, setThemeId] = useState('royal-3d');
  const [customThemeUrl, setCustomThemeUrl] = useState('');

  const [questions, setQuestions] = useState<QuizQuestionDTO[]>([
    createBlankQuestion('multiple_choice'),
  ]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sidebarPage, setSidebarPage] = useState(0);

  const [rightTab, setRightTab] = useState<'themes' | 'properties' | 'ai_chat' | null>(
    'properties'
  );
  const [chatExpanded, setChatExpanded] = useState(false);
  const [aiChatMessages, setAiChatMessages] = useState<AiChatMessage[]>([]);
  const [generatingAiImage, setGeneratingAiImage] = useState(false);
  const [defaultMediaCategory, setDefaultMediaCategory] = useState<string>('All');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(searchParams.get('ai') === '1');
  const [defaultMediaOpen, setDefaultMediaOpen] = useState(false);
  const [mediaFitCover, setMediaFitCover] = useState(false);
  const [showMediaInfo, setShowMediaInfo] = useState(false);

  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [attachingPhoto, setAttachingPhoto] = useState(false);
  const [attachingDoc, setAttachingDoc] = useState(false);
  const [uploadingThemeBg, setUploadingThemeBg] = useState(false);
  const [saveToast, setSaveToast] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const questionPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const questionDocInputRef = useRef<HTMLInputElement | null>(null);
  const themeBgInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setRightTab(null);
    }
  }, []);

  useEffect(() => {
    quizIdRef.current = quizId;
  }, [quizId]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?next=/creator');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    async function init() {
      if (initialQuizId) {
        try {
          const res = await fetch(`/api/quizzes/${initialQuizId}`, {
            cache: 'no-store',
            credentials: 'include',
          });
          if (res.ok) {
            const data = await res.json();
            setTitle(data.quiz.title);
            setDescription(data.quiz.description || '');
            setCategory(data.quiz.category || 'General');
            setCoverColor(data.quiz.coverColor || '#46178F');
            setThemeId(data.quiz.themeId || 'royal-3d');
            setCustomThemeUrl(data.quiz.customThemeUrl || '');
            if (data.quiz.questions?.length) {
              setQuestions(data.quiz.questions);
            }
          }
        } catch {
          setError('Could not load quiz for editing.');
        }
      } else if (fromAi) {
        try {
          const raw = window.sessionStorage.getItem('quizpulse_ai_draft');
          if (raw) {
            const draft = JSON.parse(raw) as {
              title?: string;
              questions?: QuizQuestionDTO[];
            };
            if (draft.title) setTitle(draft.title);
            if (draft.questions?.length) setQuestions(draft.questions);
            window.sessionStorage.removeItem('quizpulse_ai_draft');
          }
        } catch {
          // Ignore malformed draft
        }
      } else if (templateSlug) {
        const tpl = buildTemplateQuiz(templateSlug);
        setTitle(tpl.title);
        setCategory(tpl.category);
        setCoverColor(tpl.coverColor);
        setQuestions(tpl.questions);
      }

      setLoading(false);
    }

    if (user) {
      void init();
    }
  }, [user, initialQuizId, fromAi, templateSlug]);

  const activeQuestion = questions[activeIndex] || questions[0];

  async function compressImageToDataUrl(file: File, maxDim = 1280): Promise<string> {
    const rawUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not read image file.'));
        el.src = rawUrl;
      });
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(rawUrl);
    }
  }

  async function handleGenerateAiImageForQuestion(
    targetIndex: number,
    customPrompt?: string
  ) {
    const targetQ = questions[targetIndex];
    if (!targetQ) return;
    setGeneratingAiImage(true);
    setError('');
    try {
      const res = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          questionText: targetQ.prompt,
          topic: title || category,
          customPrompt: customPrompt || '',
          agent: 'auto',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI image generation failed.');

      setQuestions((prev) =>
        prev.map((q, idx) =>
          idx === targetIndex ? { ...q, imageUrl: data.imageUrl } : q
        )
      );
      setSaveToast(`AI image added (${data.generator || 'AI'})`);
      setTimeout(() => setSaveToast(''), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI image.');
    } finally {
      setGeneratingAiImage(false);
    }
  }

  function handleApplyAiModification(
    operation: 'replace_selected' | 'replace_all' | 'append',
    updatedQuestions: QuizQuestionDTO[]
  ) {
    if (!updatedQuestions.length) return;
    setQuestions((prev) => {
      if (operation === 'replace_selected') {
        return prev.map((q, i) => (i === activeIndex ? updatedQuestions[0] : q));
      }
      if (operation === 'replace_all') {
        return updatedQuestions;
      }
      return [...prev, ...updatedQuestions];
    });
    if (operation === 'append') {
      setActiveIndex(questions.length);
    }
    setSaveToast('AI modification applied!');
    setTimeout(() => setSaveToast(''), 2400);
  }

  async function handleQuestionPhotoUpload(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setAttachingPhoto(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      updateActiveQuestion({ imageUrl: dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach photo.');
    } finally {
      setAttachingPhoto(false);
    }
  }

  async function handleQuestionDocumentUpload(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > 20 * 1024 * 1024) {
      setError('Document exceeds the 20 MB maximum size limit.');
      return;
    }
    setAttachingDoc(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('mode', 'attachment');

      const res = await fetch('/api/ai/parse-file', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to attach document.');
      updateActiveQuestion({
        documentName: data.filename,
        documentExcerpt: (data.extractedText || '').slice(0, 2500),
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to parse document.'
      );
    } finally {
      setAttachingDoc(false);
    }
  }

  async function handleCustomThemeUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingThemeBg(true);
    setError('');
    try {
      const dataUrl = await compressImageToDataUrl(file, 1600);
      setCustomThemeUrl(dataUrl);
      setSaveToast('Custom background applied!');
      setTimeout(() => setSaveToast(''), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load background.');
    } finally {
      setUploadingThemeBg(false);
    }
  }

  function updateActiveQuestion(patch: Partial<QuizQuestionDTO>) {
    setQuestions((prev) =>
      prev.map((q, idx) => (idx === activeIndex ? { ...q, ...patch } : q))
    );
  }

  function handleTypeChange(nextType: QuestionType) {
    if (!activeQuestion || activeQuestion.type === nextType) return;
    const template = createBlankQuestion(nextType);
    updateActiveQuestion({
      type: nextType,
      multiSelect: nextType === 'true_false' ? false : activeQuestion.multiSelect,
      options: template.options,
    });
  }

  function updateOption(
    optId: string,
    patch: { text?: string; isCorrect?: boolean }
  ) {
    if (!activeQuestion) return;
    const nextOptions = activeQuestion.options.map((opt) => {
      if (patch.isCorrect !== undefined) {
        if (activeQuestion.multiSelect && activeQuestion.type !== 'true_false') {
          if (opt.id !== optId) return opt;
          const toggled = { ...opt, isCorrect: !opt.isCorrect };
          return toggled;
        }
        return { ...opt, isCorrect: opt.id === optId };
      }
      return opt.id === optId ? { ...opt, ...patch } : opt;
    });

    // Guarantee at least 1 correct answer stays checked
    if (!nextOptions.some((o) => o.isCorrect)) {
      return;
    }

    updateActiveQuestion({ options: nextOptions });
  }

  function addQuestion(type: QuestionType = 'multiple_choice') {
    const next = createBlankQuestion(type);
    setQuestions((prev) => {
      const updated = [...prev, next];
      setActiveIndex(updated.length - 1);
      setSidebarPage(Math.floor((updated.length - 1) / 50));
      return updated;
    });
  }

  function duplicateQuestion(idx: number) {
    const source = questions[idx];
    if (!source) return;
    const copy: QuizQuestionDTO = {
      ...source,
      id: uuidv4(),
      options: source.options.map((o) => ({ ...o, id: uuidv4() })),
    };
    const updated = [...questions];
    updated.splice(idx + 1, 0, copy);
    setQuestions(updated);
    setActiveIndex(idx + 1);
  }

  function removeQuestion(idx: number) {
    if (questions.length <= 1) return;
    const updated = questions.filter((_, i) => i !== idx);
    setQuestions(updated);
    setActiveIndex(Math.max(0, Math.min(activeIndex, updated.length - 1)));
  }

  function moveQuestion(idx: number, direction: -1 | 1) {
    const target = idx + direction;
    if (target < 0 || target >= questions.length) return;
    const updated = [...questions];
    const [moved] = updated.splice(idx, 1);
    updated.splice(target, 0, moved);
    setQuestions(updated);
    setActiveIndex(target);
  }

  async function persistQuizToServer(
    customTitle?: string,
    customQs?: QuizQuestionDTO[]
  ): Promise<string | null> {
    const payloadTitle = (customTitle ?? title).trim() || 'Untitled QuizPulse';
    const payloadQuestions = customQs ?? questions;
    if (!title.trim() && customTitle) setTitle(customTitle);

    const existingId = quizIdRef.current;
    const endpoint = existingId ? `/api/quizzes/${existingId}` : '/api/quizzes';
    const method = existingId ? 'PUT' : 'POST';

    const res = await fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        title: payloadTitle.slice(0, 120),
        description: description.trim(),
        category: category.trim() || 'General',
        coverColor,
        themeId,
        customThemeUrl,
        questions: payloadQuestions,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save quiz.');
    }

    const savedId = data.quiz?._id as string | undefined;
    if (savedId && !existingId) {
      setQuizId(savedId);
      quizIdRef.current = savedId;
      window.history.replaceState(null, '', `/creator?quizId=${savedId}`);
    }
    return savedId || existingId;
  }

  async function handleSave() {
    setError('');
    setSaving(true);
    try {
      await persistQuizToServer();
      setSaveToast('Saved to MongoDB ✓');
      setTimeout(() => setSaveToast(''), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReadyToHost() {
    setError('');
    setLaunching(true);
    try {
      const savedId = await persistQuizToServer();
      if (!savedId) throw new Error('Could not save quiz before hosting.');
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ quizId: savedId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start session');
      router.push(`/host/${data.sessionId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to host game.');
      setLaunching(false);
    }
  }

  function handleBatchAiQuestions(
    batch: QuizQuestionDTO[],
    isFirstBatch: boolean,
    mode: 'append' | 'replace',
    meta?: {
      topic?: string;
      agentLabel?: string;
      promptUsed?: string;
      autoGenerateImages?: boolean;
    }
  ) {
    let nextQs: QuizQuestionDTO[] = [];
    setQuestions((prev) => {
      const hasOnlyEmptyStarter =
        prev.length === 1 &&
        !prev[0].prompt.trim() &&
        prev[0].options.every((o) => !o.text.trim() || o.text === 'True' || o.text === 'False');

      if (isFirstBatch && (mode === 'replace' || hasOnlyEmptyStarter)) {
        nextQs = batch;
      } else {
        nextQs = [...prev, ...batch];
      }
      return nextQs;
    });

    if (isFirstBatch) {
      setActiveIndex(0);
      setSidebarPage(0);
      if (!title.trim() && meta?.topic) {
        setTitle(meta.topic);
      }
      if (meta?.promptUsed) {
        setAiChatMessages((prev) => [
          ...prev,
          {
            id: `u-init-${Date.now()}`,
            role: 'user',
            content: meta.promptUsed || '',
            scope: 'all',
          },
          {
            id: `a-init-${Date.now() + 1}`,
            role: 'assistant',
            content: `Generated quiz questions${meta.topic ? ` on "${meta.topic}"` : ''}. Click "Modify Prompt" on your sent prompt above or type any instruction below to refine any question!`,
            providerBadge: meta.agentLabel || 'AI',
          },
        ]);
        setRightTab('ai_chat');
      }
    }

    if (meta?.autoGenerateImages && batch.length > 0) {
      void (async () => {
        for (const item of batch.slice(0, 15)) {
          try {
            const res = await fetch('/api/ai/generate-image', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                questionText: item.prompt,
                topic: meta.topic || title || 'Quiz illustration',
                agent: 'auto',
              }),
            });
            if (!res.ok) continue;
            const data = await res.json();
            if (data.imageUrl) {
              setQuestions((prev) =>
                prev.map((q) => (q.id === item.id ? { ...q, imageUrl: data.imageUrl } : q))
              );
            }
          } catch {
            // Continue next question
          }
        }
      })();
    }

    setSaveToast(`Loaded ${batch.length} AI questions — review & edit freely!`);
    setTimeout(() => setSaveToast(''), 3000);
  }

  if (authLoading || loading || !user) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F5F5F7]">
        <Loader2 className="h-9 w-9 animate-spin text-kahoot-purple" />
      </div>
    );
  }

  const PAGE_SIZE = 50;
  const totalPages = Math.max(1, Math.ceil(questions.length / PAGE_SIZE));
  const safePage = Math.min(sidebarPage, totalPages - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visibleSlides = questions.slice(pageStart, pageStart + PAGE_SIZE);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100">
      {/* TOP CREATOR BAR */}
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/home" className="flex shrink-0 items-center gap-1.5">
            <span className="text-xl font-black tracking-tight text-kahoot-purple">
              QuizPulse
            </span>
          </Link>

          <div className="flex min-w-0 items-center rounded-lg border border-slate-300 bg-white p-0.5 focus-within:border-kahoot-purple">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter quiz title..."
              className="w-36 truncate px-2.5 py-1 text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none sm:w-60"
            />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-700 hover:bg-slate-200"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>

          {saveToast && (
            <span className="hidden rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800 xl:inline-block">
              {saveToast}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/settings?tab=upgrade"
            className="hidden items-center gap-1.5 rounded-lg bg-[#16794F] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#126240] md:inline-flex"
          >
            <Star className="h-3.5 w-3.5 fill-white" />
            <span>Upgrade</span>
          </Link>

          <Link
            href="/home"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-50"
          >
            Exit
          </Link>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200 px-3.5 py-1.5 text-xs font-extrabold text-slate-800 transition hover:bg-slate-300 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={handleReadyToHost}
            disabled={launching}
            className="inline-flex items-center gap-1.5 rounded-lg bg-kahoot-green px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#1f7209] disabled:opacity-60"
          >
            {launching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>Ready to Host</span>
          </button>

          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            title="AI Quiz Assistant"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-100 text-kahoot-purple hover:bg-purple-200"
          >
            <Sparkles className="h-4 w-4" />
          </button>
        </div>
      </header>

      {error && (
        <div className="z-20 flex items-center justify-between border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* MAIN 3-PANE STUDIO */}
      <div className="flex min-h-0 flex-1">
        {/* LEFT QUESTION SLIDES SIDEBAR */}
        <aside className="flex w-48 shrink-0 flex-col border-r border-slate-200 bg-white sm:w-56">
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-b border-slate-100 px-2 py-1.5 text-[11px] font-bold text-slate-600">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setSidebarPage((p) => Math.max(0, p - 1))}
                className="rounded px-1.5 py-0.5 hover:bg-slate-100 disabled:opacity-40"
              >
                Prev
              </button>
              <span>
                {pageStart + 1}–{Math.min(questions.length, pageStart + PAGE_SIZE)} / {questions.length}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() =>
                  setSidebarPage((p) => Math.min(totalPages - 1, p + 1))
                }
                className="rounded px-1.5 py-0.5 hover:bg-slate-100 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}

          <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
            {visibleSlides.map((q, localIdx) => {
              const idx = pageStart + localIdx;
              const isActive = idx === activeIndex;
              return (
                <div
                  key={q.id}
                  onClick={() => setActiveIndex(idx)}
                  className={`group relative cursor-pointer rounded-xl border-2 p-2 transition ${
                    isActive
                      ? 'border-[#1368CE] bg-blue-50/50 shadow-sm'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between text-[11px] font-extrabold text-slate-700">
                    <span className="truncate">
                      {idx + 1} {q.type === 'true_false' ? 'True or false' : 'Quiz'}
                    </span>
                    <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px]">
                      {q.timeLimit}s
                    </span>
                  </div>

                  {/* Mini visual slide card */}
                  <div className="rounded-lg border border-slate-200 bg-white p-2">
                    <p className="truncate text-[11px] font-bold text-slate-800">
                      {q.prompt || 'Empty question...'}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <div className="grid flex-1 grid-cols-2 gap-1">
                        {q.options.slice(0, 4).map((o) => (
                          <span
                            key={o.id}
                            className={`h-1.5 rounded-full ${
                              o.isCorrect ? 'bg-kahoot-green' : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      {q.imageUrl && (
                        <ImageIcon className="h-3 w-3 text-kahoot-purple" />
                      )}
                    </div>
                  </div>

                  {q.generatedBy && (
                    <div className="mt-1 truncate text-[9px] font-extrabold text-kahoot-purple">
                      ✨ Generated by {q.generatedBy}
                    </div>
                  )}

                  {/* Slide controls: Delete, Duplicate, Move Up/Down */}
                  <div
                    className="mt-1.5 flex items-center justify-between border-t border-slate-200/60 pt-1 text-slate-400"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveQuestion(idx, -1)}
                        title="Move up"
                        className="rounded p-1 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === questions.length - 1}
                        onClick={() => moveQuestion(idx, 1)}
                        title="Move down"
                        className="rounded p-1 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => duplicateQuestion(idx)}
                        title="Duplicate slide"
                        className="rounded p-1 hover:bg-slate-200 hover:text-slate-700"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={questions.length <= 1}
                        onClick={() => removeQuestion(idx)}
                        title="Delete slide"
                        className="rounded p-1 hover:bg-red-100 hover:text-red-600 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2 border-t border-slate-200 bg-white p-3">
            <button
              type="button"
              onClick={() => addQuestion('multiple_choice')}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1368CE] py-2 text-xs font-extrabold text-white shadow-sm hover:bg-[#0f54a8]"
            >
              <Plus className="h-4 w-4" />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-kahoot-purple/40 bg-purple-50 py-2 text-xs font-extrabold text-kahoot-purple hover:bg-purple-100"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Create</span>
            </button>
          </div>
        </aside>

        {/* CENTER STAGE EDITOR */}
        <StageBackground3D
          themeId={themeId}
          customThemeUrl={customThemeUrl}
          phase="question"
          className="flex-1 overflow-y-auto p-4 sm:p-6"
        >
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-between gap-5">
            {/* Question Input */}
            <div className="rounded-2xl bg-white p-2 shadow-xl">
              <textarea
                rows={2}
                value={activeQuestion.prompt}
                onChange={(e) =>
                  updateActiveQuestion({ prompt: e.target.value })
                }
                placeholder="Start typing your question..."
                className="w-full resize-none rounded-xl px-4 py-2 text-center text-lg font-extrabold text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-2xl"
              />
            </div>

            {/* Central Media Dropzone (Image 1 match) */}
            <div className="mx-auto flex w-full max-w-md flex-col items-center justify-center">
              <input
                ref={questionPhotoInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                disabled={attachingPhoto}
                onChange={handleQuestionPhotoUpload}
                className="hidden"
              />
              <input
                ref={questionDocInputRef}
                type="file"
                accept=".xlsx,.pdf,.ppt,.pptx,.csv,.txt,.md"
                disabled={attachingDoc}
                onChange={handleQuestionDocumentUpload}
                className="hidden"
              />

              {activeQuestion.imageUrl ? (
                <div className="relative w-full overflow-hidden rounded-2xl bg-white/90 p-2 shadow-2xl">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeQuestion.imageUrl}
                    alt="Question media"
                    className={`mx-auto h-48 w-full rounded-xl ${
                      mediaFitCover ? 'object-cover' : 'object-contain'
                    }`}
                  />
                  {/* Floating bottom media toolbar matching Image 1 */}
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCustomThemeUrl(activeQuestion.imageUrl || '');
                        setSaveToast('Set as stage background!');
                        setTimeout(() => setSaveToast(''), 2000);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-extrabold text-slate-800 shadow ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <Star className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Use as background</span>
                    </button>
                    <button
                      type="button"
                      disabled={generatingAiImage}
                      onClick={() => handleGenerateAiImageForQuestion(activeIndex)}
                      title="Regenerate with AI Image"
                      className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#46178F] to-[#1368CE] px-2.5 py-1.5 text-xs font-extrabold text-white shadow hover:opacity-95 disabled:opacity-60"
                    >
                      {generatingAiImage ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      <span>AI Image</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaFitCover((v) => !v)}
                      title="Toggle crop / fit"
                      className="rounded-lg bg-white p-1.5 text-slate-700 shadow ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <Crop className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMediaInfo((v) => !v)}
                      title="Media info"
                      className="rounded-lg bg-white p-1.5 text-slate-700 shadow ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <Info className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateActiveQuestion({ imageUrl: '' })}
                      title="Delete media"
                      className="rounded-lg bg-white p-1.5 text-red-600 shadow ring-1 ring-slate-200 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {showMediaInfo && (
                    <p className="mt-2 text-center text-[11px] font-semibold text-slate-600">
                      Compressed HD visual attached directly to Question {activeIndex + 1}.
                    </p>
                  )}
                </div>
              ) : (
                <div className="w-full rounded-2xl border-2 border-dashed border-white/45 bg-white/15 p-6 text-center text-white backdrop-blur-md">
                  <ImageIcon className="mx-auto h-9 w-9 text-white/80" />
                  <p className="mt-2 text-sm font-black">
                    Find and insert media
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-purple-100">
                    Attach a diagram, photo, Excel/PDF snippet, or lecture slide
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      disabled={attachingPhoto}
                      onClick={() => questionPhotoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-slate-900 shadow hover:bg-purple-50 disabled:opacity-60"
                    >
                      {attachingPhoto ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 text-kahoot-purple" />
                      )}
                      <span>{attachingPhoto ? 'Attaching...' : 'Upload Photo'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDefaultMediaOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-300 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow hover:bg-amber-200"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Default Images ({DEFAULT_QUESTION_IMAGES.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={generatingAiImage}
                      onClick={() => handleGenerateAiImageForQuestion(activeIndex)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white shadow hover:opacity-95 disabled:opacity-60"
                    >
                      {generatingAiImage ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {generatingAiImage ? 'Generating AI...' : 'AI Generate Image'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={attachingDoc}
                      onClick={() => questionDocInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3.5 py-2 text-xs font-extrabold text-white backdrop-blur hover:bg-white/30 disabled:opacity-60"
                    >
                      {attachingDoc ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      <span>{attachingDoc ? 'Parsing...' : 'Attach Document'}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeQuestion.documentName && (
                <div className="mt-3 flex w-full items-center justify-between rounded-xl bg-white/95 px-3.5 py-2 text-xs text-slate-800 shadow">
                  <div className="flex min-w-0 items-center gap-2 font-bold">
                    <FileText className="h-4 w-4 shrink-0 text-[#1368CE]" />
                    <span className="truncate">{activeQuestion.documentName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveQuestion({ documentName: '', documentExcerpt: '' })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* 2x2 Color-Coded Answer Grid */}
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {activeQuestion.options.map((opt) => {
                  const style = OPTION_STYLE_MAP[opt.color as OptionColor];
                  return (
                    <div
                      key={opt.id}
                      className={`flex items-center gap-3 rounded-xl px-4 py-3.5 text-white shadow-lg transition ${style.bg}`}
                    >
                      <ShapeIcon color={opt.color} className="h-6 w-6 shrink-0" />
                      <input
                        type="text"
                        value={opt.text}
                        readOnly={activeQuestion.type === 'true_false'}
                        onChange={(e) =>
                          updateOption(opt.id, { text: e.target.value })
                        }
                        placeholder={`Add ${style.label.toLowerCase()} answer...`}
                        className="min-w-0 flex-1 bg-transparent text-sm font-extrabold text-white placeholder:text-white/75 focus:outline-none sm:text-base"
                      />
                      <button
                        type="button"
                        onClick={() => updateOption(opt.id, { isCorrect: true })}
                        title="Toggle correct answer"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-white transition ${
                          opt.isCorrect
                            ? 'bg-emerald-500 text-white shadow-md'
                            : 'bg-black/15 text-transparent hover:bg-white/20'
                        }`}
                      >
                        <Check className="h-5 w-5 stroke-[3]" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (activeQuestion.type === 'true_false') {
                      handleTypeChange('multiple_choice');
                    } else {
                      setRightTab('properties');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/75 px-4 py-1.5 text-xs font-extrabold text-white backdrop-blur hover:bg-slate-900"
                >
                  <Star className="h-3.5 w-3.5 fill-emerald-400 text-emerald-400" />
                  <span>
                    {activeQuestion.type === 'true_false'
                      ? 'Add more answers (Switch to 4 options)'
                      : 'Add more answers & properties'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </StageBackground3D>

        {/* RIGHT DRAWER (AI Chatbot / RAG, Themes & Properties — Responsive on Desktop, Tablet & Mobile) */}
        {rightTab && (
          <>
            <div
              onClick={() => setRightTab(null)}
              className="fixed inset-0 top-14 z-30 bg-slate-950/40 backdrop-blur-[1px] lg:hidden"
            />
            <aside
              className={`fixed inset-y-14 right-14 z-40 flex w-[min(23rem,calc(100vw-3.75rem))] shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white p-4 shadow-2xl transition-all duration-200 sm:right-16 lg:static lg:z-auto lg:shadow-none ${
                rightTab === 'ai_chat' && chatExpanded ? 'lg:w-[34rem]' : 'lg:w-80'
              }`}
            >
              <div className="mb-3 flex shrink-0 items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-sm font-black text-slate-900">
                  {rightTab === 'themes'
                    ? 'Lecture Hall Themes'
                    : rightTab === 'ai_chat'
                    ? 'AI RAG & Copilot Chat'
                    : 'Question Properties'}
                </span>
                <button
                  type="button"
                  onClick={() => setRightTab(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

            {rightTab === 'ai_chat' ? (
              <div className="min-h-0 flex-1">
                <CreatorAiChatbot
                  questions={questions}
                  activeIndex={activeIndex}
                  quizTitle={title}
                  messages={aiChatMessages}
                  onMessagesChange={setAiChatMessages}
                  onApplyModification={handleApplyAiModification}
                  onGenerateAiImageForActive={(promptTxt) =>
                    handleGenerateAiImageForQuestion(activeIndex, promptTxt)
                  }
                  generatingImage={generatingAiImage}
                  isExpanded={chatExpanded}
                  onToggleExpand={() => setChatExpanded((v) => !v)}
                />
              </div>
            ) : rightTab === 'themes' ? (
              <div className="flex-1 space-y-4 overflow-y-auto">
                <div>
                  <input
                    ref={themeBgInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    disabled={uploadingThemeBg}
                    onChange={handleCustomThemeUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingThemeBg}
                    onClick={() => themeBgInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-kahoot-purple/40 bg-purple-50 py-2.5 text-xs font-extrabold text-kahoot-purple hover:bg-purple-100"
                  >
                    <Upload className="h-4 w-4" />
                    <span>
                      {uploadingThemeBg
                        ? 'Uploading Background...'
                        : 'Upload Custom Background'}
                    </span>
                  </button>
                  {customThemeUrl && (
                    <button
                      type="button"
                      onClick={() => setCustomThemeUrl('')}
                      className="mt-1.5 w-full text-center text-[11px] font-bold text-red-600 hover:underline"
                    >
                      Remove custom background
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    2D Lecture Hall Themes
                  </div>
                  {STAGE_THEMES.map((preset) => {
                    const selected = !customThemeUrl && themeId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setCustomThemeUrl('');
                          setThemeId(preset.id);
                        }}
                        className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition ${
                          selected
                            ? 'border-kahoot-purple bg-purple-50 ring-2 ring-kahoot-purple/20'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <span
                          className="h-10 w-12 shrink-0 rounded-lg shadow-inner"
                          style={{ backgroundImage: preset.gradient }}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-black text-slate-900">
                            {preset.name}
                          </div>
                          <span className="text-[10px] font-bold text-kahoot-purple">
                            {preset.badge}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex-1 space-y-4 overflow-y-auto">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-slate-700">
                    Question type
                  </label>
                  <select
                    value={activeQuestion.type}
                    onChange={(e) =>
                      handleTypeChange(e.target.value as QuestionType)
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="multiple_choice">Quiz (4 choices)</option>
                    <option value="true_false">True or false</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-slate-700">
                    Time limit
                  </label>
                  <select
                    value={activeQuestion.timeLimit}
                    onChange={(e) =>
                      updateActiveQuestion({
                        timeLimit: Number(e.target.value) as QuestionTimeLimit,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value={10}>10 seconds</option>
                    <option value={20}>20 seconds</option>
                    <option value={30}>30 seconds</option>
                    <option value={60}>60 seconds</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-slate-700">
                    Points
                  </label>
                  <select
                    value={activeQuestion.pointsMultiplier}
                    onChange={(e) =>
                      updateActiveQuestion({
                        pointsMultiplier: Number(e.target.value) as PointMultiplier,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value={1}>Standard (1,000 pts)</option>
                    <option value={2}>Double Points (2,000 pts)</option>
                  </select>
                </div>

                {activeQuestion.type === 'multiple_choice' && (
                  <div>
                    <label className="mb-1.5 block text-xs font-extrabold text-slate-700">
                      Answer options
                    </label>
                    <select
                      value={activeQuestion.multiSelect ? 'multi' : 'single'}
                      onChange={(e) =>
                        updateActiveQuestion({
                          multiSelect: e.target.value === 'multi',
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                    >
                      <option value="single">Single select</option>
                      <option value="multi">Multi-select</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-slate-700">
                    Explanation (shown on reveal)
                  </label>
                  <textarea
                    rows={3}
                    value={activeQuestion.explanation || ''}
                    onChange={(e) =>
                      updateActiveQuestion({ explanation: e.target.value })
                    }
                    placeholder="Why is this the right answer?"
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-medium"
                  />
                </div>
              </div>
            )}
            </aside>
          </>
        )}

        {/* RIGHT ICON RAIL */}
        <div className="flex w-16 shrink-0 flex-col items-center justify-between border-l border-slate-200 bg-white py-4">
          <div className="space-y-4">
            <button
              type="button"
              onClick={() =>
                setRightTab((t) => (t === 'ai_chat' ? null : 'ai_chat'))
              }
              className={`relative flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10px] font-extrabold transition ${
                rightTab === 'ai_chat'
                  ? 'bg-purple-100 text-kahoot-purple shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Bot className="h-5 w-5" />
              <span>AI Chat</span>
              {aiChatMessages.length > 0 && (
                <span className="absolute top-1.5 right-2 h-2 w-2 rounded-full bg-emerald-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setRightTab((t) => (t === 'themes' ? null : 'themes'))
              }
              className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10px] font-extrabold transition ${
                rightTab === 'themes'
                  ? 'bg-purple-50 text-kahoot-purple'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Palette className="h-5 w-5" />
              <span>Themes</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setRightTab((t) => (t === 'properties' ? null : 'properties'))
              }
              className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10px] font-extrabold transition ${
                rightTab === 'properties'
                  ? 'bg-purple-50 text-kahoot-purple'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sliders className="h-5 w-5" />
              <span>Properties</span>
            </button>
          </div>

          <Link
            href="/home?section=help"
            className="flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10px] font-bold text-slate-500 hover:bg-slate-100"
          >
            <HelpCircle className="h-5 w-5" />
            <span>Help</span>
          </Link>
        </div>
      </div>

      {/* Quiz Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black text-slate-900">
                Quiz Settings
              </h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-extrabold uppercase text-slate-500">
                  Quiz Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-extrabold uppercase text-slate-500">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-extrabold uppercase text-slate-500">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-extrabold uppercase text-slate-500">
                    Cover Color
                  </label>
                  <input
                    type="color"
                    value={coverColor}
                    onChange={(e) => setCoverColor(e.target.value)}
                    className="h-10 w-full cursor-pointer rounded-xl border border-slate-300 p-1"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-xl bg-kahoot-purple px-5 py-2 text-xs font-extrabold text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Default Images Library Modal */}
      {defaultMediaOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Select Default Question Image
                </h3>
                <p className="text-xs font-medium text-slate-500">
                  Choose any curated classroom illustration to display with Question {activeIndex + 1}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDefaultMediaOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {['All', ...Array.from(new Set(DEFAULT_QUESTION_IMAGES.map((i) => i.category)))].map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDefaultMediaCategory(cat)}
                    className={`rounded-full px-3 py-1 text-[11px] font-extrabold transition ${
                      defaultMediaCategory === cat
                        ? 'bg-kahoot-purple text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                )
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
              {DEFAULT_QUESTION_IMAGES.filter(
                (img) =>
                  defaultMediaCategory === 'All' ||
                  img.category === defaultMediaCategory
              ).map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => {
                    updateActiveQuestion({ imageUrl: img.url });
                    setDefaultMediaOpen(false);
                    setSaveToast(`Attached "${img.label}"`);
                    setTimeout(() => setSaveToast(''), 2000);
                  }}
                  className="group overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 text-left transition hover:border-kahoot-purple hover:shadow-md"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.label}
                    className="h-32 w-full object-cover transition group-hover:scale-105"
                  />
                  <div className="flex items-center justify-between bg-white px-3.5 py-2.5">
                    <span className="text-xs font-extrabold text-slate-900">
                      {img.label}
                    </span>
                    <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-kahoot-purple">
                      {img.category}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* AI Quiz Modal */}
      <AIQuizModal
        isOpen={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onBatchQuestions={handleBatchAiQuestions}
      />
    </div>
  );
}
