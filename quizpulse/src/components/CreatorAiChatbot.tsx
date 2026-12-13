'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Edit3,
  Eraser,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { AiAgentId } from '@/components/AIQuizModal';
import {
  clearRagConversationMessages,
  createRagConversation,
  deleteRagConversation,
  deleteRagDocument,
  fetchRagConversation,
  fetchRagConversations,
  fetchRagDocumentDetail,
  fetchRagDocuments,
  streamRagChat,
  uploadRagDocument,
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
}

const QUICK_PROMPTS = [
  'Make this question slightly harder with tricky distractors',
  'Rewrite as a real-world practical scenario',
  'Simplify wording and shorten all answer options',
  'Add 1 related bonus question',
];

export function CreatorAiChatbot({
  questions,
  activeIndex,
  quizTitle,
  messages,
  onMessagesChange,
  onApplyModification,
  onGenerateAiImageForActive,
  generatingImage = false,
}: CreatorAiChatbotProps) {
  const [chatMode, setChatMode] = useState<'copilot' | 'rag'>('rag');

  // --- Existing Quiz Modification Copilot State ---
  const [input, setInput] = useState('');
  const [scope, setScope] = useState<'selected' | 'all'>('selected');
  const [agent, setAgent] = useState<AiAgentId>('gemini');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // --- RAG Document & Conversation State ---
  const [docs, setDocs] = useState<RagDocumentSummary[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<{
    document: RagDocumentDetail;
    chunks: RagChunkPreview[];
  } | null>(null);
  const [loadingDocPreview, setLoadingDocPreview] = useState(false);

  const [conversations, setConversations] = useState<RagConversationSummary[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string>('');
  const [ragMessages, setRagMessages] = useState<RagMessageItem[]>([]);
  const [ragInput, setRagInput] = useState('');
  const [ragStreaming, setRagStreaming] = useState(false);
  const [ragError, setRagError] = useState('');
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});

  const endRef = useRef<HTMLDivElement | null>(null);
  const ragFileInputRef = useRef<HTMLInputElement | null>(null);
  const ragAbortRef = useRef<AbortController | null>(null);

  const loadRagWorkspace = useCallback(async () => {
    setDocsLoading(true);
    try {
      const [loadedDocs, loadedConvos] = await Promise.all([
        fetchRagDocuments(),
        fetchRagConversations(),
      ]);
      setDocs(loadedDocs);
      setConversations(loadedConvos);
      if (loadedConvos.length > 0 && !activeConvoId) {
        const latest = loadedConvos[0];
        setActiveConvoId(latest._id);
        const detail = await fetchRagConversation(latest._id);
        setRagMessages(detail.messages || []);
      }
    } catch (err) {
      setRagError(
        err instanceof Error ? err.message : 'Unable to load RAG workspace.'
      );
    } finally {
      setDocsLoading(false);
    }
  }, [activeConvoId]);

  useEffect(() => {
    if (chatMode === 'rag') {
      void loadRagWorkspace();
    }
  }, [chatMode, loadRagWorkspace]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, ragMessages, sending, ragStreaming]);

  // --- Quiz Copilot Submit (preserved intact) ---
  async function submitPrompt(promptOverride?: string) {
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
    const wasModifyingSentPrompt = Boolean(editingMsgId);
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
      if (!res.ok) {
        throw new Error(data.error || 'AI modification request failed.');
      }

      onApplyModification(data.operation, data.updatedQuestions || []);

      onMessagesChange((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: `${wasModifyingSentPrompt ? '[Re-run with modified prompt] ' : ''}${data.assistantReply || 'Question updated!'}`,
          providerBadge: data.provider || 'AI',
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply AI prompt.');
    } finally {
      setSending(false);
    }
  }

  // --- RAG Document Handlers ---
  async function handleRagUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx') && !lower.endsWith('.txt')) {
      setRagError('Only PDF, DOCX, and TXT files are supported for RAG indexing.');
      return;
    }

    setRagError('');
    setUploadingDoc(true);
    try {
      const created = await uploadRagDocument(file);
      setDocs((prev) => [created, ...prev]);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleViewDocument(id: string) {
    setLoadingDocPreview(true);
    setRagError('');
    try {
      const detail = await fetchRagDocumentDetail(id);
      setViewingDoc(detail);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'Could not view document.');
    } finally {
      setLoadingDocPreview(false);
    }
  }

  async function handleDeleteDocument(id: string) {
    setRagError('');
    try {
      await deleteRagDocument(id);
      setDocs((prev) => prev.filter((d) => d._id !== id));
      setSelectedDocIds((prev) => prev.filter((x) => x !== id));
      if (viewingDoc?.document._id === id) setViewingDoc(null);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'Could not delete document.');
    }
  }

  // --- RAG Conversation Handlers ---
  async function handleSelectConversation(id: string) {
    setActiveConvoId(id);
    setRagError('');
    if (!id) {
      setRagMessages([]);
      return;
    }
    try {
      const detail = await fetchRagConversation(id);
      setRagMessages(detail.messages || []);
    } catch (err) {
      setRagError(
        err instanceof Error ? err.message : 'Failed to switch conversation.'
      );
    }
  }

  async function handleNewConversation() {
    setRagError('');
    try {
      const created = await createRagConversation(
        'New Document Chat',
        selectedDocIds
      );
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
      setRagMessages([]);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'Could not start new chat.');
    }
  }

  async function handleClearChat() {
    setRagError('');
    if (!activeConvoId) {
      setRagMessages([]);
      return;
    }
    try {
      await clearRagConversationMessages(activeConvoId);
      setRagMessages([]);
      setConversations((prev) =>
        prev.map((c) => (c._id === activeConvoId ? { ...c, messageCount: 0 } : c))
      );
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'Could not clear chat.');
    }
  }

  async function handleDeleteConversation() {
    if (!activeConvoId) return;
    setRagError('');
    try {
      const deletingId = activeConvoId;
      await deleteRagConversation(deletingId);
      const nextList = conversations.filter((c) => c._id !== deletingId);
      setConversations(nextList);
      if (nextList.length > 0) {
        setActiveConvoId(nextList[0]._id);
        const detail = await fetchRagConversation(nextList[0]._id);
        setRagMessages(detail.messages || []);
      } else {
        setActiveConvoId('');
        setRagMessages([]);
      }
    } catch (err) {
      setRagError(
        err instanceof Error ? err.message : 'Could not delete conversation.'
      );
    }
  }

  async function submitRagQuery(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const promptText = ragInput.trim();
    if (!promptText || ragStreaming) return;

    setRagError('');
    setRagInput('');

    const tempUserId = `u-rag-${Date.now()}`;
    const tempAiId = `a-rag-${Date.now() + 1}`;
    setRagMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'user', content: promptText },
      { id: tempAiId, role: 'assistant', content: '', sources: [] },
    ]);

    const controller = new AbortController();
    ragAbortRef.current = controller;
    setRagStreaming(true);

    try {
      await streamRagChat({
        query: promptText,
        conversationId: activeConvoId || undefined,
        documentIds: selectedDocIds,
        signal: controller.signal,
        onMeta: (meta) => {
          if (!activeConvoId || activeConvoId !== meta.conversationId) {
            setActiveConvoId(meta.conversationId);
            setConversations((prev) => {
              const exists = prev.some((c) => c._id === meta.conversationId);
              if (exists) {
                return prev.map((c) =>
                  c._id === meta.conversationId
                    ? { ...c, title: meta.conversationTitle }
                    : c
                );
              }
              return [
                {
                  _id: meta.conversationId,
                  title: meta.conversationTitle,
                  documentIds: selectedDocIds,
                  messageCount: 1,
                  updatedAt: new Date().toISOString(),
                },
                ...prev,
              ];
            });
          }

          setRagMessages((prev) =>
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
        onToken: (chunk) => {
          setRagMessages((prev) =>
            prev.map((m) =>
              m.id === tempAiId ? { ...m, content: m.content + chunk } : m
            )
          );
        },
        onDone: (model) => {
          setRagMessages((prev) =>
            prev.map((m) => (m.id === tempAiId ? { ...m, model } : m))
          );
        },
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        const msg =
          err instanceof Error ? err.message : 'Streaming RAG chat failed.';
        setRagError(msg);
        setRagMessages((prev) =>
          prev.filter((m) => !(m.id === tempAiId && !m.content))
        );
      }
    } finally {
      setRagStreaming(false);
      ragAbortRef.current = null;
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Mode Switcher Preserving Existing Compact Drawer Header */}
      <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-extrabold">
        <button
          type="button"
          onClick={() => setChatMode('rag')}
          className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
            chatMode === 'rag'
              ? 'bg-white text-kahoot-purple shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Doc RAG Chat</span>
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

      {chatMode === 'copilot' ? (
        <>
          {/* Scope & Model Bar */}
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

          {/* Chat Messages Feed */}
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
                  bubble to tweak and re-run it.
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
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => submitPrompt(q)}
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
              void submitPrompt();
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
                    void submitPrompt();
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
          {/* RAG Conversation History Controls */}
          <div className="space-y-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-1">
              <select
                aria-label="Select conversation"
                value={activeConvoId}
                onChange={(e) => void handleSelectConversation(e.target.value)}
                className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700 focus:border-kahoot-purple focus:outline-none"
              >
                <option value="">
                  {conversations.length === 0 ? 'Current New Chat' : 'Select Chat...'}
                </option>
                {conversations.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleNewConversation}
                title="New conversation"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-kahoot-purple" />
              </button>

              <button
                type="button"
                onClick={handleClearChat}
                title="Clear messages"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
              >
                <Eraser className="h-3.5 w-3.5" />
              </button>

              {activeConvoId && (
                <button
                  type="button"
                  onClick={handleDeleteConversation}
                  title="Delete conversation"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Document Upload & Management Strip */}
            <input
              ref={ragFileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              disabled={uploadingDoc}
              onChange={handleRagUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingDoc}
              onClick={() => ragFileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-kahoot-purple/40 bg-slate-50 px-3 py-1.5 text-[11px] font-extrabold text-kahoot-purple transition hover:bg-slate-100 disabled:opacity-60"
            >
              {uploadingDoc ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>
                {uploadingDoc
                  ? 'Extracting, Chunking & Indexing...'
                  : 'Upload PDF, DOCX, or TXT'}
              </span>
            </button>

            {docsLoading ? (
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Loading indexed documents...</span>
              </div>
            ) : docs.length > 0 ? (
              <div className="max-h-24 space-y-1 overflow-y-auto pr-0.5">
                {docs.map((doc) => {
                  const selected = selectedDocIds.includes(doc._id);
                  return (
                    <div
                      key={doc._id}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1 text-[10px] transition ${
                        selected
                          ? 'border-kahoot-purple bg-cyan-50/70 font-bold text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700'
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
                        title="Toggle filter to search only selected docs"
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <FileText className="h-3 w-3 shrink-0 text-kahoot-purple" />
                        <span className="truncate font-bold">{doc.filename}</span>
                        <span className="shrink-0 rounded bg-slate-100 px-1 text-[9px] font-semibold text-slate-500">
                          {doc.chunkCount}c
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingDocPreview}
                        onClick={() => void handleViewDocument(doc._id)}
                        title="View extracted text & chunks"
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-kahoot-purple"
                      >
                        <Eye className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDocument(doc._id)}
                        title="Delete document & vectors"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[10px] font-medium text-slate-500">
                No documents indexed yet. Upload PDF, DOCX, or TXT to ask grounded questions.
              </p>
            )}
          </div>

          {/* Streaming RAG Chat Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1">
            {ragMessages.length === 0 ? (
              <div className="rounded-2xl border border-cyan-100 bg-cyan-50/60 p-3.5 text-xs text-slate-700">
                <div className="mb-1.5 flex items-center gap-1.5 font-extrabold text-kahoot-purple">
                  <Bot className="h-4 w-4" />
                  <span>Grounded Document RAG Assistant</span>
                </div>
                <p className="leading-relaxed text-slate-600">
                  Answers strictly from your uploaded documents using MongoDB Vector Search &amp; Gemini streaming, with page/chunk citations.
                </p>
              </div>
            ) : (
              ragMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[94%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-sm ${
                      msg.role === 'user'
                        ? 'bg-kahoot-purple text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {msg.role === 'assistant' && !msg.content && ragStreaming ? (
                      <div className="flex items-center gap-1.5 py-1 text-kahoot-purple">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.2s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.1s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" />
                        <span className="ml-1 text-[10px] font-bold text-slate-500">
                          Retrieving &amp; answering...
                        </span>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    )}

                    {/* Cited Document Sources */}
                    {msg.role === 'assistant' &&
                      msg.sources &&
                      msg.sources.length > 0 && (
                        <div className="mt-2 border-t border-slate-200/80 pt-1.5">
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
                              Sources ({msg.sources.length}){' '}
                              {msg.searchEngine === 'atlas_vector_search'
                                ? '• Atlas Vector'
                                : msg.searchEngine === 'cache'
                                ? '• Cached'
                                : ''}
                            </span>
                            <span>{expandedCitations[msg.id] ? 'Hide' : 'Show'}</span>
                          </button>

                          {expandedCitations[msg.id] && (
                            <div className="mt-1.5 space-y-1">
                              {msg.sources.map((src, idx) => (
                                <div
                                  key={`${src.documentName}-${src.chunkIndex}-${idx}`}
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-[10px]"
                                >
                                  <div className="flex items-center justify-between font-bold text-slate-800">
                                    <span className="truncate">
                                      {src.documentName} (p.{src.pageNumber}, #
                                      {src.chunkIndex + 1})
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
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          {/* RAG Prompt Input */}
          <form onSubmit={submitRagQuery} className="space-y-1.5 pt-1">
            {ragError && (
              <p className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600">
                {ragError}
              </p>
            )}

            <div className="flex items-end gap-1.5 rounded-2xl border border-slate-300 bg-white p-1.5 focus-within:border-kahoot-purple">
              <textarea
                rows={2}
                value={ragInput}
                onChange={(e) => setRagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitRagQuery();
                  }
                }}
                placeholder={
                  selectedDocIds.length > 0
                    ? `Ask across ${selectedDocIds.length} selected doc(s)...`
                    : 'Ask anything from uploaded documents...'
                }
                className="max-h-24 flex-1 resize-none bg-transparent px-1.5 py-1 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              {ragStreaming ? (
                <button
                  type="button"
                  onClick={() => ragAbortRef.current?.abort()}
                  title="Stop streaming"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!ragInput.trim()}
                  title="Send RAG question"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-kahoot-purple text-white shadow-sm transition hover:bg-kahoot-darkPurple disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </form>

          {/* View Document Modal */}
          {viewingDoc && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="flex max-h-[82vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-black text-slate-900">
                      {viewingDoc.document.filename}
                    </h3>
                    <p className="text-xs font-semibold text-slate-500">
                      {viewingDoc.document.fileType.toUpperCase()} •{' '}
                      {viewingDoc.document.pageCount} page(s) •{' '}
                      {viewingDoc.document.chunkCount} vector chunks (
                      {viewingDoc.document.vectorDimensions}d)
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

                <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {viewingDoc.chunks.map((c) => (
                    <div
                      key={c.chunkIndex}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-kahoot-purple">
                        Page {c.pageNumber} • Chunk #{c.chunkIndex + 1}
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
    </div>
  );
}
