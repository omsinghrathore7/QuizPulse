'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Edit3,
  Image as ImageIcon,
  Loader2,
  Send,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { AiAgentId } from '@/components/AIQuizModal';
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
  const [input, setInput] = useState('');
  const [scope, setScope] = useState<'selected' | 'all'>('selected');
  const [agent, setAgent] = useState<AiAgentId>('gemini');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  async function submitPrompt(promptOverride?: string) {
    const instruction = (promptOverride ?? input).trim();
    if (!instruction || sending) return;

    setError('');
    const targetQNum = activeIndex + 1;

    // If user is modifying an earlier sent prompt, update that bubble in-place + truncate downstream or mark edited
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

  return (
    <div className="flex h-full min-h-0 flex-col">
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
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#46178F] to-[#1368CE] px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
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
          <div className="rounded-2xl border border-purple-100 bg-purple-50/70 p-3.5 text-xs text-slate-700">
            <div className="mb-1.5 flex items-center gap-1.5 font-extrabold text-kahoot-purple">
              <Bot className="h-4 w-4" />
              <span>AI Question Modification Chat</span>
            </div>
            <p className="leading-relaxed text-slate-600">
              Send any prompt to rewrite <strong>Q{activeIndex + 1}</strong> or your entire quiz, change difficulty, translate, or add questions. After sending a prompt, click <strong>Modify Prompt</strong> on any sent bubble to tweak and re-run it.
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
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-purple-200">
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
                  className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-kahoot-purple hover:bg-purple-50"
                >
                  <Edit3 className="h-3 w-3" />
                  <span>Modify Prompt</span>
                </button>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-2 rounded-2xl border border-purple-200 bg-purple-50 px-3 py-2 text-xs font-bold text-kahoot-purple">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Applying your prompt...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick Prompt Suggestions */}
      <div className="flex flex-wrap gap-1.5 border-t border-slate-100 py-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending}
            onClick={() => submitPrompt(q)}
            className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 transition hover:border-kahoot-purple hover:bg-purple-50 hover:text-kahoot-purple disabled:opacity-50"
          >
            <Wand2 className="mr-1 inline h-2.5 w-2.5" />
            {q}
          </button>
        ))}
      </div>

      {/* Prompt Composer / Edit Banner */}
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
    </div>
  );
}
