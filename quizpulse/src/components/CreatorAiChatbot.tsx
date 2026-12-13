'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bot,
  Check,
  Copy,
  Edit3,
  Eraser,
  Eye,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Paperclip,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { AiAgentId } from '@/components/AIQuizModal';
import {
  clearRagConversationMessages,
  createRagConversation,
  deleteRagConversation,
  fetchRagConversation,
  fetchRagConversations,
  fetchRagDocumentDetail,
  fetchRagDocuments,
  removeRagDocument,
  renameRagConversation,
  streamRagChat,
  uploadRagDocuments,
  type RagChunkPreview,
  type RagConversationSummary,
  type RagDocumentDetail,
  type RagDocumentSummary,
  type RagMessageItem,
} from '@/lib/ragClient';
import type { QuizQuestionDTO } from '@/types/quiz';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  scope?: 'selected' | 'all';
  targetQuestionNumber?: number;
  providerBadge?: string;
}

interface CreatorAiChatbotProps {
  questions: QuizQuestionDTO[];
  activeIndex: number;
  quizTitle: string;
  messages: AiChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<AiChatMessage[]>>;
  onApplyModification: (
    operation: 'replace_selected' | 'replace_all' | 'append',
    updatedQuestions: QuizQuestionDTO[]
  ) => void;
  onGenerateAiImageForActive: (customPrompt?: string) => Promise<void>;
  generatingImage?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
}

const COPILOT_QUICK_PROMPTS = [
  'Make this question slightly harder with tricky distractors',
  'Rewrite as a real-world practical scenario',
  'Simplify wording and shorten all answer options',
  'Add 1 related bonus question',
];

const GENERAL_STARTER_PROMPTS = [
  'Explain dynamic programming with a short Python example',
  'Write a clean SQL query to find top 3 scores per class',
  'Solve the quadratic equation 2x² - 5x - 3 = 0 step-by-step',
  'Give me 5 creative warm-up ideas for a science quiz',
];

function CodeBlockRenderer({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const rawCode = String(children || '').replace(/\n$/, '');
  const match = /language-([a-zA-Z0-9_-]+)/.exec(className || '');
  const isBlock = Boolean(match) || rawCode.includes('\n');

  if (!isBlock) {
    return (
      <code className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[11px] font-semibold text-slate-900">
        {children}
      </code>
    );
  }

  const langLabel = match?.[1] || 'code';

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-700 bg-slate-950 text-slate-100 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300">
        <span>{langLabel}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(rawCode);
            setCopiedCode(true);
            setTimeout(() => setCopiedCode(false), 1600);
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-200 hover:bg-slate-800"
        >
          {copiedCode ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed">
        <code>{rawCode}</code>
      </pre>
    </div>
  );
}

export function CreatorAiChatbot({
  questions,
  activeIndex,
  quizTitle,
  messages,
  onMessagesChange,
  onApplyModification,
  onGenerateAiImageForActive,
  generatingImage = false,
  isExpanded = false,
  onToggleExpand,
}: CreatorAiChatbotProps) {
  const [chatMode, setChatMode] = useState<'rag' | 'copilot'>('rag');

  // --- Quiz Copilot State (preserved intact) ---
  const [input, setInput] = useState('');
  const [scope, setScope] = useState<'selected' | 'all'>('selected');
  const [agent, setAgent] = useState<AiAgentId>('gemini');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // --- ChatGPT-Style Smart AI + Optional RAG State ---
  const [docs, setDocs] = useState<RagDocumentSummary[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<{
    document: RagDocumentDetail;
    chunks: RagChunkPreview[];
  } | null>(null);
  const [loadingDocPreview, setLoadingDocPreview] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [conversations, setConversations] = useState<RagConversationSummary[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string>('');
  const [renamingConvoId, setRenamingConvoId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [assistantMessages, setAssistantMessages] = useState<RagMessageItem[]>([]);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantStreaming, setAssistantStreaming] = useState(false);
  const [assistantError, setAssistantError] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});

  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadWorkspace = useCallback(async () => {
    setDocsLoading(true);
    try {
      const [loadedDocs, loadedConvos] = await Promise.all([
        fetchRagDocuments(),
        fetchRagConversations(historySearch),
      ]);
      setDocs(loadedDocs);
      setConversations(loadedConvos);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not load assistant workspace.'
      );
    } finally {
      setDocsLoading(false);
    }
  }, [historySearch]);

  useEffect(() => {
    if (chatMode === 'rag') {
      void loadWorkspace();
    }
  }, [chatMode, loadWorkspace]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, assistantMessages, sending, assistantStreaming]);

  // --- Quiz Copilot Submit ---
  async function submitCopilotPrompt(promptOverride?: string) {
    const instruction = (promptOverride ?? input).trim();
    if (!instruction || sending) return;

    setError('');
    const targetQNum = activeIndex + 1;

    if (editingMsgId) {
      onMessagesChange((prev) =>
        prev.map((m) =>
          m.id === editingMsgId
            ? {
                ...m,
                content: instruction,
                scope,
                targetQuestionNumber: scope === 'selected' ? targetQNum : undefined,
              }
            : m
        )
      );
    } else {
      onMessagesChange((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: 'user',
          content: instruction,
          scope,
          targetQuestionNumber: scope === 'selected' ? targetQNum : undefined,
        },
      ]);
    }

    setInput('');
    const wasModified = Boolean(editingMsgId);
    setEditingMsgId(null);
    setSending(true);

    try {
      const res = await fetch('/api/ai/modify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          instruction,
          scope,
          selectedIndex: activeIndex,
          agent,
          questions,
          chatHistory: messages.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI modification request failed.');

      onApplyModification(data.operation, data.updatedQuestions || []);

      onMessagesChange((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `${wasModified ? '[Re-run with modified prompt] ' : ''}${data.assistantReply || 'Question updated!'}`,
          providerBadge: data.provider || 'AI',
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply AI prompt.');
    } finally {
      setSending(false);
    }
  }

  // --- Multi-Format Document Upload & Management ---
  async function handleFileAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setAssistantError('');
    setUploadingDoc(true);
    try {
      const added = await uploadRagDocuments(files);
      setDocs((prev) => [...added, ...prev]);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'File upload failed.'
      );
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleViewDocument(id: string) {
    setLoadingDocPreview(true);
    setAssistantError('');
    try {
      const detail = await fetchRagDocumentDetail(id);
      setViewingDoc(detail);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not view file.'
      );
    } finally {
      setLoadingDocPreview(false);
    }
  }

  async function handleDeleteDocument(id: string) {
    setAssistantError('');
    try {
      await removeRagDocument(id);
      setDocs((prev) => prev.filter((d) => d._id !== id));
      setSelectedDocIds((prev) => prev.filter((x) => x !== id));
      if (viewingDoc?.document._id === id) setViewingDoc(null);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not delete file.'
      );
    }
  }

  // --- Conversation History Management ---
  async function handleSelectConversation(id: string) {
    setActiveConvoId(id);
    setAssistantError('');
    setHistoryOpen(false);
    if (!id) {
      setAssistantMessages([]);
      return;
    }
    try {
      const detail = await fetchRagConversation(id);
      setAssistantMessages(detail.messages || []);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Failed to load conversation.'
      );
    }
  }

  async function handleNewChat() {
    setAssistantError('');
    abortRef.current?.abort();
    setAssistantStreaming(false);
    setHistoryOpen(false);
    try {
      const created = await createRagConversation('New Chat', selectedDocIds);
      setConversations((prev) => [
        {
          _id: created._id,
          title: created.title,
          documentIds: created.documentIds || [],
          messageCount: 0,
          updatedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setActiveConvoId(created._id);
      setAssistantMessages([]);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not start new chat.'
      );
    }
  }

  async function handleRenameSubmit(id: string) {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingConvoId(null);
      return;
    }
    try {
      const updated = await renameRagConversation(id, trimmed);
      setConversations((prev) =>
        prev.map((c) => (c._id === id ? { ...c, title: updated.title } : c))
      );
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Rename failed.'
      );
    } finally {
      setRenamingConvoId(null);
    }
  }

  async function handleClearChat() {
    setAssistantError('');
    if (!activeConvoId) {
      setAssistantMessages([]);
      return;
    }
    try {
      await clearRagConversationMessages(activeConvoId);
      setAssistantMessages([]);
      setConversations((prev) =>
        prev.map((c) => (c._id === activeConvoId ? { ...c, messageCount: 0 } : c))
      );
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not clear chat.'
      );
    }
  }

  async function handleDeleteConversation(targetId: string) {
    setAssistantError('');
    try {
      await deleteRagConversation(targetId);
      const remaining = conversations.filter((c) => c._id !== targetId);
      setConversations(remaining);
      if (activeConvoId === targetId) {
        if (remaining.length > 0) {
          setActiveConvoId(remaining[0]._id);
          const detail = await fetchRagConversation(remaining[0]._id);
          setAssistantMessages(detail.messages || []);
        } else {
          setActiveConvoId('');
          setAssistantMessages([]);
        }
      }
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : 'Could not delete chat.'
      );
    }
  }

  async function runAssistantStream(params: {
    promptText: string;
    regenerate?: boolean;
  }) {
    if (assistantStreaming) return;
    setAssistantError('');

    const tempAiId = `a-smart-${Date.now() + 1}`;
    if (params.regenerate) {
      setAssistantMessages((prev) => {
        const copy = [...prev];
        while (copy.length > 0 && copy[copy.length - 1].role === 'assistant') {
          copy.pop();
        }
        return [
          ...copy,
          { id: tempAiId, role: 'assistant', content: '', sources: [] },
        ];
      });
    } else {
      const tempUserId = `u-smart-${Date.now()}`;
      setAssistantMessages((prev) => [
        ...prev,
        { id: tempUserId, role: 'user', content: params.promptText },
        { id: tempAiId, role: 'assistant', content: '', sources: [] },
      ]);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setAssistantStreaming(true);

    try {
      await streamRagChat({
        query: params.promptText,
        conversationId: activeConvoId || undefined,
        documentIds: selectedDocIds,
        regenerate: params.regenerate,
        signal: controller.signal,
        onMeta: (meta) => {
          setActiveConvoId(meta.conversationId);
          setConversations((prev) => {
            const exists = prev.some((c) => c._id === meta.conversationId);
            if (exists) {
              return prev.map((c) =>
                c._id === meta.conversationId
                  ? {
                      ...c,
                      title: meta.conversationTitle,
                      messageCount: c.messageCount + (params.regenerate ? 0 : 2),
                    }
                  : c
              );
            }
            return [
              {
                _id: meta.conversationId,
                title: meta.conversationTitle,
                documentIds: selectedDocIds,
                messageCount: 2,
                updatedAt: new Date().toISOString(),
              },
              ...prev,
            ];
          });

          setAssistantMessages((prev) =>
            prev.map((m) =>
              m.id === tempAiId
                ? {
                    ...m,
                    sources: meta.sources,
                    searchEngine: meta.searchEngine,
                  }
                : m
            )
          );
        },
        onMode: (mode) => {
          setAssistantMessages((prev) =>
            prev.map((m) => (m.id === tempAiId ? { ...m, mode } : m))
          );
        },
        onToken: (chunk) => {
          setAssistantMessages((prev) =>
            prev.map((m) =>
              m.id === tempAiId ? { ...m, content: m.content + chunk } : m
            )
          );
        },
        onDone: (model, mode) => {
          setAssistantMessages((prev) =>
            prev.map((m) =>
              m.id === tempAiId
                ? { ...m, model, ...(mode ? { mode } : {}) }
                : m
            )
          );
        },
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setAssistantError(
          err instanceof Error ? err.message : 'Streaming failed.'
        );
        setAssistantMessages((prev) =>
          prev.filter((m) => !(m.id === tempAiId && !m.content))
        );
      }
    } finally {
      setAssistantStreaming(false);
      abortRef.current = null;
    }
  }

  function handleSendAssistant(e?: React.FormEvent, overridePrompt?: string) {
    if (e) e.preventDefault();
    const promptText = (overridePrompt ?? assistantInput).trim();
    if (!promptText || assistantStreaming) return;
    if (!overridePrompt) setAssistantInput('');
    void runAssistantStream({ promptText });
  }

  function handleRegenerateLast() {
    if (assistantStreaming || !activeConvoId) return;
    const lastUser = [...assistantMessages]
      .reverse()
      .find((m) => m.role === 'user');
    if (!lastUser) return;
    void runAssistantStream({
      promptText: lastUser.content,
      regenerate: true,
    });
  }

  const lastAssistantIdx = (() => {
    for (let i = assistantMessages.length - 1; i >= 0; i--) {
      if (assistantMessages[i].role === 'assistant') return i;
    }
    return -1;
  })();

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top Mode Switcher + Expand Toggle */}
      <div className="mb-2 flex shrink-0 items-center gap-1.5">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-extrabold">
          <button
            type="button"
            onClick={() => setChatMode('rag')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
              chatMode === 'rag'
                ? 'bg-white text-kahoot-purple shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Assistant</span>
          </button>
          <button
            type="button"
            onClick={() => setChatMode('copilot')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
              chatMode === 'copilot'
                ? 'bg-white text-kahoot-purple shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>Quiz Copilot</span>
          </button>
        </div>

        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            title={isExpanded ? 'Compact sidebar' : 'Expand wide view'}
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 lg:inline-flex"
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {chatMode === 'copilot' ? (
        <>
          {/* QUIZ COPILOT (Preserved Intact) */}
          <div className="space-y-2 border-b border-slate-100 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] font-extrabold">
                <button
                  type="button"
                  onClick={() => setScope('selected')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    scope === 'selected'
                      ? 'bg-white text-kahoot-purple shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Q{activeIndex + 1} Only
                </button>
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    scope === 'all'
                      ? 'bg-white text-kahoot-purple shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  All ({questions.length})
                </button>
              </div>

              <select
                value={agent}
                onChange={(e) => setAgent(e.target.value as AiAgentId)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 focus:border-kahoot-purple focus:outline-none"
              >
                <option value="gemini">Gemini</option>
                <option value="grok">Grok</option>
                <option value="openai">ChatGPT</option>
                <option value="claude">Claude</option>
                <option value="auto">Auto</option>
              </select>
            </div>

            <button
              type="button"
              disabled={generatingImage}
              onClick={() =>
                onGenerateAiImageForActive(
                  questions[activeIndex]?.prompt || quizTitle || 'Quiz visual'
                )
              }
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0F4C81] to-[#0D9488] px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
            >
              {generatingImage ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <span>
                {generatingImage
                  ? 'Generating AI Image...'
                  : `Auto AI Image for Q${activeIndex + 1}`}
              </span>
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1">
            {messages.length === 0 ? (
              <div className="rounded-2xl border border-cyan-100 bg-cyan-50/60 p-3.5 text-xs text-slate-700">
                <div className="mb-1.5 flex items-center gap-1.5 font-extrabold text-kahoot-purple">
                  <Bot className="h-4 w-4" />
                  <span>AI Question Modification Chat</span>
                </div>
                <p className="leading-relaxed text-slate-600">
                  Send any prompt to rewrite <strong>Q{activeIndex + 1}</strong> or
                  your entire quiz. Click <strong>Modify Prompt</strong> on any sent
                  bubble to edit and re-run it.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-sm ${
                      msg.role === 'user'
                        ? 'bg-kahoot-purple text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {msg.role === 'assistant' && msg.providerBadge && (
                      <div className="mb-1 flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-kahoot-purple">
                        <Sparkles className="h-3 w-3" />
                        <span>{msg.providerBadge}</span>
                      </div>
                    )}
                    {msg.role === 'user' && (
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-cyan-100">
                        {msg.scope === 'all'
                          ? 'All Questions'
                          : `Question #${msg.targetQuestionNumber || activeIndex + 1}`}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  </div>

                  {msg.role === 'user' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setInput(msg.content);
                        if (msg.scope) setScope(msg.scope);
                      }}
                      className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-kahoot-purple hover:bg-slate-100"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Modify Prompt</span>
                    </button>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-center gap-2 rounded-2xl border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-bold text-kahoot-purple">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Applying your prompt...</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-slate-100 py-2">
            {COPILOT_QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => submitCopilotPrompt(q)}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 transition hover:border-kahoot-purple hover:bg-slate-50 hover:text-kahoot-purple disabled:opacity-50"
              >
                <Wand2 className="mr-1 inline h-2.5 w-2.5" />
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitCopilotPrompt();
            }}
            className="space-y-1.5 pt-1"
          >
            {editingMsgId && (
              <div className="flex items-center justify-between rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                <span className="flex items-center gap-1">
                  <Edit3 className="h-3 w-3" />
                  Editing sent prompt
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMsgId(null);
                    setInput('');
                  }}
                  className="rounded p-0.5 hover:bg-amber-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {error && (
              <p className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600">
                {error}
              </p>
            )}

            <div className="flex items-end gap-1.5 rounded-2xl border border-slate-300 bg-white p-1.5 focus-within:border-kahoot-purple">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitCopilotPrompt();
                  }
                }}
                placeholder={
                  scope === 'selected'
                    ? `Prompt to modify Question ${activeIndex + 1}...`
                    : 'Prompt to modify entire quiz...'
                }
                className="max-h-24 flex-1 resize-none bg-transparent px-1.5 py-1 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                title={editingMsgId ? 'Apply modified prompt' : 'Send prompt'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-kahoot-purple text-white shadow-sm transition hover:bg-kahoot-darkPurple disabled:opacity-50"
              >
                {editingMsgId ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </form>
        </>
      ) : (
        <>
          {/* CHATGPT-STYLE AI + OPTIONAL RAG TOP ACTION BAR */}
          <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-slate-100 pb-2">
            <button
              type="button"
              onClick={() => void handleNewChat()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-kahoot-purple px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-kahoot-darkPurple"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>New Chat</span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  historyOpen
                    ? 'border-kahoot-purple bg-cyan-50 text-kahoot-purple'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>History ({conversations.length})</span>
              </button>

              {assistantMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearChat()}
                  title="Clear current chat messages"
                  className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                >
                  <Eraser className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* CHAT HISTORY SIDEBAR VIEW (Toggleable with Search, Rename, Delete, Resume) */}
          {historyOpen ? (
            <div className="flex min-h-0 flex-1 flex-col py-2.5">
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search conversation history..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-kahoot-purple focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                {conversations.length === 0 ? (
                  <p className="py-8 text-center text-xs font-medium text-slate-500">
                    No previous chats yet. Start typing below to create one automatically.
                  </p>
                ) : (
                  conversations.map((c) => {
                    const isActive = c._id === activeConvoId;
                    const isRenaming = renamingConvoId === c._id;
                    return (
                      <div
                        key={c._id}
                        className={`group flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-xs transition ${
                          isActive
                            ? 'border-kahoot-purple bg-cyan-50/70 font-bold text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleRenameSubmit(c._id);
                            }}
                            className="flex flex-1 items-center gap-1"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              className="min-w-0 flex-1 rounded border border-kahoot-purple bg-white px-1.5 py-0.5 text-xs font-semibold focus:outline-none"
                            />
                            <button
                              type="submit"
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleSelectConversation(c._id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate font-bold">{c.title}</div>
                              <div className="text-[10px] font-medium text-slate-400">
                                {c.messageCount} messages
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingConvoId(c._id);
                                setRenameDraft(c.title);
                              }}
                              title="Rename conversation"
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-kahoot-purple"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteConversation(c._id)}
                              title="Delete conversation"
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <>
              {/* OPTIONAL ATTACHED DOCUMENTS BAR (Only shown cleanly when files exist or uploading) */}
              {(docs.length > 0 || uploadingDoc || docsLoading) && (
                <div className="shrink-0 space-y-1 border-b border-slate-100 py-2">
                  {uploadingDoc && (
                    <div className="flex items-center gap-1.5 rounded-lg bg-cyan-50 px-2.5 py-1 text-[11px] font-bold text-kahoot-purple">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Extracting &amp; vectorizing attached file(s)...</span>
                    </div>
                  )}
                  {docs.length > 0 && (
                    <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
                      {docs.map((doc) => {
                        const selected = selectedDocIds.includes(doc._id);
                        return (
                          <div
                            key={doc._id}
                            className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] transition ${
                              selected
                                ? 'border-kahoot-purple bg-cyan-50 font-bold text-slate-900'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedDocIds((prev) =>
                                  prev.includes(doc._id)
                                    ? prev.filter((x) => x !== doc._id)
                                    : [...prev, doc._id]
                                )
                              }
                              title="Toggle RAG scope filter"
                              className="flex min-w-0 items-center gap-1"
                            >
                              <FileText className="h-3 w-3 shrink-0 text-kahoot-purple" />
                              <span className="max-w-[110px] truncate">
                                {doc.filename}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={loadingDocPreview}
                              onClick={() => void handleViewDocument(doc._id)}
                              title="View file preview & chunks"
                              className="rounded p-0.5 text-slate-500 hover:text-kahoot-purple"
                            >
                              <Eye className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDocument(doc._id)}
                              title="Remove file"
                              className="rounded p-0.5 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* STREAMING CHATGPT-STYLE CONVERSATION FEED */}
              <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1">
                {assistantMessages.length === 0 ? (
                  <div className="space-y-3">
                    <div className="rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-50/80 to-slate-50 p-3.5 text-xs text-slate-700">
                      <div className="mb-1 flex items-center gap-1.5 font-black text-kahoot-purple">
                        <Bot className="h-4 w-4" />
                        <span>QuizPulse AI Assistant</span>
                      </div>
                      <p className="leading-relaxed text-slate-600">
                        Ask anything — coding, math, explanations, or live questions immediately. Uploading PDF, Word, Excel, PowerPoint, CSV, or images is completely optional.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Try asking right away
                      </div>
                      {GENERAL_STARTER_PROMPTS.map((starter) => (
                        <button
                          key={starter}
                          type="button"
                          onClick={() => handleSendAssistant(undefined, starter)}
                          className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-[11px] font-semibold text-slate-700 transition hover:border-kahoot-purple hover:bg-slate-50"
                        >
                          {starter}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  assistantMessages.map((msg, msgIdx) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[95%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                          msg.role === 'user'
                            ? 'bg-kahoot-purple text-white'
                            : 'w-full border border-slate-200 bg-white text-slate-800'
                        }`}
                      >
                        {msg.role === 'assistant' && msg.mode && msg.content && (
                          <div className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-600">
                            {msg.mode === 'rag' ? (
                              <>
                                <FileText className="h-2.5 w-2.5 text-kahoot-purple" />
                                <span className="text-kahoot-purple">
                                  Smart RAG
                                </span>
                              </>
                            ) : msg.mode === 'web' ? (
                              <>
                                <Globe className="h-2.5 w-2.5 text-emerald-600" />
                                <span className="text-emerald-700">
                                  Web Search
                                </span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-2.5 w-2.5 text-sky-600" />
                                <span>General AI</span>
                              </>
                            )}
                          </div>
                        )}

                        {msg.role === 'assistant' &&
                        !msg.content &&
                        assistantStreaming ? (
                          <div className="flex items-center gap-1.5 py-1 text-kahoot-purple">
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.2s]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.1s]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" />
                            <span className="ml-1 text-[10px] font-bold text-slate-500">
                              Thinking...
                            </span>
                          </div>
                        ) : msg.role === 'user' ? (
                          <p className="whitespace-pre-wrap break-words">
                            {msg.content}
                          </p>
                        ) : (
                          <div className="prose prose-xs max-w-none break-words text-xs leading-relaxed text-slate-800 prose-p:my-1.5 prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-headings:my-2 prose-headings:text-slate-900">
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                code: ({ className, children }) => (
                                  <CodeBlockRenderer className={className}>
                                    {children}
                                  </CodeBlockRenderer>
                                ),
                              }}
                            >
                              {msg.content}
                            </ReactMarkdown>
                          </div>
                        )}

                        {/* Document Sources Accordion */}
                        {msg.role === 'assistant' &&
                          msg.sources &&
                          msg.sources.length > 0 && (
                            <div className="mt-2 border-t border-slate-100 pt-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCitations((prev) => ({
                                    ...prev,
                                    [msg.id]: !prev[msg.id],
                                  }))
                                }
                                className="flex w-full items-center justify-between text-[10px] font-extrabold text-kahoot-purple hover:underline"
                              >
                                <span>
                                  Sources ({msg.sources.length})
                                  {msg.searchEngine === 'atlas_vector_search'
                                    ? ' • Atlas Vector'
                                    : ''}
                                </span>
                                <span>
                                  {expandedCitations[msg.id] ? 'Hide' : 'View'}
                                </span>
                              </button>

                              {expandedCitations[msg.id] && (
                                <div className="mt-1.5 space-y-1">
                                  {msg.sources.map((src, idx) => (
                                    <div
                                      key={`${src.documentName}-${src.chunkIndex}-${idx}`}
                                      className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-[10px]"
                                    >
                                      <div className="flex items-center justify-between font-bold text-slate-800">
                                        <span className="truncate">
                                          {src.documentName} (p.{src.pageNumber},
                                          #{src.chunkIndex + 1})
                                        </span>
                                        <span className="ml-1 shrink-0 text-emerald-700">
                                          {Math.round(src.score * 100)}%
                                        </span>
                                      </div>
                                      <p className="mt-0.5 line-clamp-2 text-slate-500">
                                        {src.excerpt}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                      </div>

                      {/* Copy & Regenerate Message Controls */}
                      {msg.role === 'assistant' && msg.content && (
                        <div className="mt-1 flex items-center gap-2 px-1">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(msg.content);
                              setCopiedMsgId(msg.id);
                              setTimeout(() => setCopiedMsgId(null), 1600);
                            }}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>

                          {msgIdx === lastAssistantIdx && !assistantStreaming && (
                            <button
                              type="button"
                              onClick={handleRegenerateLast}
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-slate-100 hover:text-kahoot-purple"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Regenerate</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>

              {/* ChatGPT Composer with Universal Paperclip Attachment */}
              <form
                onSubmit={(e) => handleSendAssistant(e)}
                className="shrink-0 space-y-1.5 pt-1"
              >
                {assistantError && (
                  <p className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600">
                    {assistantError}
                  </p>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.txt,.md,.json,.csv,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp"
                  disabled={uploadingDoc}
                  onChange={handleFileAttach}
                  className="hidden"
                />

                <div className="flex items-end gap-1 rounded-2xl border border-slate-300 bg-white p-1.5 shadow-sm focus-within:border-kahoot-purple">
                  <button
                    type="button"
                    disabled={uploadingDoc}
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach files (PDF, Word, Excel, PowerPoint, CSV, TXT, Images)"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-kahoot-purple disabled:opacity-50"
                  >
                    {uploadingDoc ? (
                      <Loader2 className="h-4 w-4 animate-spin text-kahoot-purple" />
                    ) : (
                      <Paperclip className="h-4 w-4" />
                    )}
                  </button>

                  <textarea
                    rows={2}
                    value={assistantInput}
                    onChange={(e) => setAssistantInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendAssistant();
                      }
                    }}
                    placeholder={
                      selectedDocIds.length > 0
                        ? `Ask about ${selectedDocIds.length} selected file(s) or anything...`
                        : 'Message QuizPulse AI (or attach files)...'
                    }
                    className="max-h-28 flex-1 resize-none bg-transparent px-1 py-1 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
                  />

                  {assistantStreaming ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      title="Stop generating"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!assistantInput.trim()}
                      title="Send message"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-kahoot-purple text-white shadow-sm transition hover:bg-kahoot-darkPurple disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>

              {/* View Uploaded Document / Image Modal */}
              {viewingDoc && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
                  <div className="flex max-h-[84vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-2xl">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-black text-slate-900">
                          {viewingDoc.document.filename}
                        </h3>
                        <p className="text-xs font-semibold text-slate-500">
                          {viewingDoc.document.fileType.toUpperCase()} •{' '}
                          {viewingDoc.document.pageCount} page(s)/slide(s) •{' '}
                          {viewingDoc.document.chunkCount} vector chunks
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewingDoc(null)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>

                    <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
                      {viewingDoc.document.previewImageDataUrl && (
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={viewingDoc.document.previewImageDataUrl}
                            alt={viewingDoc.document.filename}
                            className="mx-auto max-h-64 rounded-lg object-contain"
                          />
                        </div>
                      )}

                      {viewingDoc.chunks.map((c) => (
                        <div
                          key={c.chunkIndex}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                        >
                          <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-kahoot-purple">
                            Page/Slide {c.pageNumber} • Chunk #{c.chunkIndex + 1}
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed text-slate-700">
                            {c.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
