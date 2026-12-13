export interface RagDocumentSummary {
  _id: string;
  filename: string;
  fileType: string;
  sizeBytes: number;
  pageCount: number;
  chunkCount: number;
  totalChars: number;
  vectorDimensions: number;
  previewImageDataUrl?: string;
  status: string;
  createdAt: string;
}

export interface RagDocumentDetail extends RagDocumentSummary {
  previewText: string;
  previewImageDataUrl?: string;
}

export interface RagChunkPreview {
  chunkIndex: number;
  pageNumber: number;
  text: string;
}

export interface RagSourceCitation {
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  score: number;
  excerpt: string;
}

export interface RagMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  mode?: 'general' | 'rag' | 'web';
  searchEngine?: string;
  sources?: RagSourceCitation[];
  createdAt?: string;
}

export interface RagConversationSummary {
  _id: string;
  title: string;
  documentIds: string[];
  messageCount: number;
  updatedAt: string;
}

export interface RagConversationDetail {
  _id: string;
  title: string;
  documentIds: string[];
  messages: RagMessageItem[];
}

export async function fetchRagDocuments(): Promise<RagDocumentSummary[]> {
  const res = await fetch('/api/rag/documents', { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load files.');
  return data.documents || [];
}

export async function fetchRagDocumentDetail(
  id: string
): Promise<{ document: RagDocumentDetail; chunks: RagChunkPreview[] }> {
  const res = await fetch(`/api/rag/documents/${encodeURIComponent(id)}`, {
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load document preview.');
  return data;
}

export async function uploadRagDocuments(
  files: File[]
): Promise<RagDocumentSummary[]> {
  const form = new FormData();
  for (const f of files) {
    form.append('files', f);
  }
  const res = await fetch('/api/rag/documents/upload', {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to upload file(s).');
  return data.documents || (data.document ? [data.document] : []);
}

export async function deleteRagDocument(id: string): Promise<void> {
  const res = await fetch(`/api/rag/documents/${encodeURIComponent(id)}`, {
    credentials: 'include',
  });
  void res;
}

export async function removeRagDocument(id: string): Promise<void> {
  const res = await fetch(`/api/rag/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to delete document.');
}

export async function fetchRagConversations(
  searchQuery?: string
): Promise<RagConversationSummary[]> {
  const qs = searchQuery?.trim()
    ? `?q=${encodeURIComponent(searchQuery.trim())}`
    : '';
  const res = await fetch(`/api/rag/conversations${qs}`, {
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load conversations.');
  return data.conversations || [];
}

export async function createRagConversation(
  title?: string,
  documentIds?: string[]
): Promise<RagConversationDetail> {
  const res = await fetch('/api/rag/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ title, documentIds }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create conversation.');
  return data.conversation;
}

export async function renameRagConversation(
  id: string,
  title: string
): Promise<RagConversationSummary> {
  const res = await fetch(`/api/rag/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ title }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to rename conversation.');
  return data.conversation;
}

export async function fetchRagConversation(
  id: string
): Promise<RagConversationDetail> {
  const res = await fetch(`/api/rag/conversations/${encodeURIComponent(id)}`, {
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load conversation.');
  return data.conversation;
}

export async function clearRagConversationMessages(id: string): Promise<void> {
  const res = await fetch(
    `/api/rag/conversations/${encodeURIComponent(id)}/messages`,
    {
      method: 'DELETE',
      credentials: 'include',
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to clear chat.');
}

export async function deleteRagConversation(id: string): Promise<void> {
  const res = await fetch(`/api/rag/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to delete conversation.');
}

export async function streamRagChat(params: {
  query: string;
  conversationId?: string;
  documentIds: string[];
  regenerate?: boolean;
  signal?: AbortSignal;
  onMeta: (meta: {
    conversationId: string;
    conversationTitle: string;
    searchEngine: string;
    sources: RagSourceCitation[];
  }) => void;
  onMode?: (mode: 'general' | 'rag' | 'web') => void;
  onToken: (text: string) => void;
  onDone: (model: string, mode?: 'general' | 'rag' | 'web') => void;
}): Promise<void> {
  const res = await fetch('/api/rag/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    signal: params.signal,
    body: JSON.stringify({
      query: params.query,
      conversationId: params.conversationId,
      documentIds: params.documentIds,
      regenerate: Boolean(params.regenerate),
    }),
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.error || 'Failed to start AI stream.');
  }
  if (!res.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const line = block.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      const evt = JSON.parse(jsonStr) as {
        type: string;
        conversationId?: string;
        conversationTitle?: string;
        searchEngine?: string;
        sources?: RagSourceCitation[];
        mode?: 'general' | 'rag' | 'web';
        text?: string;
        model?: string;
        error?: string;
      };

      if (evt.type === 'meta' && evt.conversationId) {
        params.onMeta({
          conversationId: evt.conversationId,
          conversationTitle: evt.conversationTitle || 'New Chat',
          searchEngine: evt.searchEngine || 'none',
          sources: evt.sources || [],
        });
      } else if (evt.type === 'mode' && evt.mode) {
        params.onMode?.(evt.mode);
      } else if (evt.type === 'token' && evt.text) {
        params.onToken(evt.text);
      } else if (evt.type === 'error') {
        throw new Error(evt.error || 'AI generation failed.');
      } else if (evt.type === 'done') {
        params.onDone(evt.model || 'gemini-3.5-flash-lite', evt.mode);
      }
    }
  }
}
