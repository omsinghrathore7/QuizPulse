import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  ensureAtlasVectorIndex,
  RagChunk,
  VECTOR_SEARCH_INDEX_NAME,
} from '../models/RagChunk';

export interface RetrievedRagChunk {
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  score: number;
  text: string;
}

export interface RetrievalResult {
  chunks: RetrievedRagChunk[];
  searchEngine: 'atlas_vector_search' | 'cosine_vector_search' | 'cache';
  totalUserChunks: number;
}

const RAG_AI_PORT = parseInt(process.env.RAG_AI_PORT || '8001', 10);

export function getAiServiceBaseUrl(): string {
  const explicit = process.env.RAG_AI_SERVICE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  return `http://127.0.0.1:${RAG_AI_PORT}`;
}

let aiChild: ChildProcess | null = null;
let startPromise: Promise<boolean> | null = null;
let exitHookBound = false;

function resolvePythonExecutable(aiDir: string): string {
  if (process.env.PYTHON_BIN?.trim()) {
    return process.env.PYTHON_BIN.trim();
  }
  const winVenv = path.join(aiDir, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenv)) return winVenv;

  const unixVenv = path.join(aiDir, '.venv', 'bin', 'python');
  if (fs.existsSync(unixVenv)) return unixVenv;

  return process.platform === 'win32' ? 'python' : 'python3';
}

export async function isAiServiceHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${getAiServiceBaseUrl()}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Ensures the Python FastAPI RAG microservice is running (spawning a supervised
 * child process locally or in single-container production if not started externally).
 */
export async function ensureFastApiAiService(): Promise<boolean> {
  if (await isAiServiceHealthy()) return true;
  if (process.env.RAG_AI_SERVICE_URL?.trim()) {
    return false;
  }

  if (startPromise) return startPromise;

  startPromise = (async () => {
    const aiDir = path.join(process.cwd(), 'ai_service');
    const mainPy = path.join(aiDir, 'main.py');
    if (!fs.existsSync(mainPy)) {
      console.warn('> RAG AI service directory not found at', aiDir);
      return false;
    }

    const pythonExe = resolvePythonExecutable(aiDir);
    if (!aiChild || aiChild.killed) {
      console.log(`> Starting Python FastAPI RAG service on port ${RAG_AI_PORT}...`);
      aiChild = spawn(
        pythonExe,
        ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(RAG_AI_PORT)],
        {
          cwd: aiDir,
          env: {
            ...process.env,
            PYTHONUNBUFFERED: '1',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );

      aiChild.stdout?.on('data', (d: Buffer) => {
        const line = d.toString().trim();
        if (line) console.log(`[rag-ai] ${line}`);
      });
      aiChild.stderr?.on('data', (d: Buffer) => {
        const line = d.toString().trim();
        if (line && !line.includes('INFO:')) {
          console.warn(`[rag-ai] ${line}`);
        }
      });
      aiChild.on('exit', (code) => {
        console.warn(`> Python RAG AI service exited with code ${code}`);
        aiChild = null;
      });

      if (!exitHookBound) {
        exitHookBound = true;
        const cleanup = () => {
          if (aiChild && !aiChild.killed) {
            aiChild.kill('SIGTERM');
          }
        };
        process.once('SIGINT', cleanup);
        process.once('SIGTERM', cleanup);
        process.once('exit', cleanup);
      }
    }

    for (let i = 0; i < 20; i++) {
      if (await isAiServiceHealthy()) {
        console.log('> Python FastAPI RAG service healthy');
        return true;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    return false;
  })();

  try {
    return await startPromise;
  } finally {
    startPromise = null;
  }
}

interface CacheEntry {
  expiresAt: number;
  result: RetrievalResult;
}

const RETRIEVAL_CACHE = new Map<string, CacheEntry>();
const RETRIEVAL_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 180;

export function invalidateUserRagCache(ownerId: string): void {
  const prefix = `${ownerId}:`;
  for (const key of Array.from(RETRIEVAL_CACHE.keys())) {
    if (key.startsWith(prefix)) {
      RETRIEVAL_CACHE.delete(key);
    }
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-12 ? dot / denom : 0;
}

function lexicalOverlapBoost(query: string, text: string): number {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return 0;
  const hay = text.toLowerCase();
  let hits = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) hits++;
  }
  return Math.min(0.12, (hits / tokens.length) * 0.12);
}

export async function embedQueryText(text: string): Promise<number[]> {
  const ready = await ensureFastApiAiService();
  if (!ready) {
    throw new Error('Python RAG AI service is currently unavailable.');
  }

  const res = await fetch(`${getAiServiceBaseUrl()}/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, task_type: 'RETRIEVAL_QUERY' }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Failed to embed query via FastAPI AI service.');
  }
  const data = (await res.json()) as { embedding: number[] };
  return data.embedding || [];
}

/**
 * Retrieves top-K semantically matching chunks for a user's query using:
 * 1) Query result TTL cache
 * 2) MongoDB Atlas $vectorSearch aggregation (when supported on cluster)
 * 3) Cosine similarity + lexical hybrid fallback on standard/Railway MongoDB
 */
export async function retrieveRelevantChunks(params: {
  ownerId: string;
  query: string;
  documentIds?: string[];
  topK?: number;
}): Promise<RetrievalResult> {
  const { ownerId, query } = params;
  const topK = params.topK ?? 5;
  const docIds = (params.documentIds || []).filter(Boolean).sort();
  const cacheKey = `${ownerId}:${docIds.join(',')}:${query.trim().toLowerCase()}`;

  const cached = RETRIEVAL_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.result, searchEngine: 'cache' };
  }

  const countFilter: Record<string, unknown> = { ownerId };
  if (docIds.length > 0) {
    countFilter.documentId = { $in: docIds };
  }
  const totalUserChunks = await RagChunk.countDocuments(countFilter);
  if (totalUserChunks === 0) {
    return {
      chunks: [],
      searchEngine: 'cosine_vector_search',
      totalUserChunks: 0,
    };
  }

  const queryVector = await embedQueryText(query);
  await ensureAtlasVectorIndex();

  let retrieved: RetrievedRagChunk[] = [];
  let searchEngine: RetrievalResult['searchEngine'] = 'cosine_vector_search';

  // Primary path: MongoDB Atlas $vectorSearch
  try {
    const vectorFilter: Record<string, unknown> = { ownerId };
    if (docIds.length > 0) {
      vectorFilter.documentId = { $in: docIds };
    }

    const atlasHits = await RagChunk.aggregate([
      {
        $vectorSearch: {
          index: VECTOR_SEARCH_INDEX_NAME,
          path: 'embedding',
          queryVector,
          numCandidates: Math.max(50, topK * 12),
          limit: topK,
          filter: vectorFilter,
        },
      },
      {
        $project: {
          _id: 0,
          documentId: 1,
          documentName: 1,
          chunkIndex: 1,
          pageNumber: 1,
          text: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ]);

    if (Array.isArray(atlasHits) && atlasHits.length > 0) {
      retrieved = atlasHits.map((h) => ({
        documentId: String(h.documentId || ''),
        documentName: String(h.documentName || 'Document'),
        chunkIndex: Number(h.chunkIndex || 0),
        pageNumber: Number(h.pageNumber || 1),
        score: Number(h.score || 0),
        text: String(h.text || ''),
      }));
      searchEngine = 'atlas_vector_search';
    }
  } catch {
    // Non-Atlas MongoDB (e.g. Railway Community MongoDB) or index not yet created
  }

  // Fallback path: exact vector cosine similarity over owner's stored MongoDB embeddings
  if (retrieved.length === 0) {
    const candidateChunks = await RagChunk.find(countFilter)
      .select('documentId documentName chunkIndex pageNumber text embedding')
      .limit(1200)
      .lean();

    const scored = candidateChunks
      .map((chunk) => {
        const vecSim = cosineSimilarity(queryVector, chunk.embedding || []);
        const boost = lexicalOverlapBoost(query, chunk.text || '');
        return {
          documentId: String(chunk.documentId),
          documentName: String(chunk.documentName),
          chunkIndex: Number(chunk.chunkIndex || 0),
          pageNumber: Number(chunk.pageNumber || 1),
          score: Math.min(1, vecSim + boost),
          text: String(chunk.text),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    retrieved = scored;
    searchEngine = 'cosine_vector_search';
  }

  // Strict semantic relevance threshold to block hallucination on unrelated queries
  const filtered = retrieved.filter((c) => c.score >= 0.34);
  const result: RetrievalResult = {
    chunks: filtered,
    searchEngine,
    totalUserChunks,
  };

  if (RETRIEVAL_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = RETRIEVAL_CACHE.keys().next().value;
    if (oldestKey) RETRIEVAL_CACHE.delete(oldestKey);
  }
  RETRIEVAL_CACHE.set(cacheKey, {
    expiresAt: Date.now() + RETRIEVAL_TTL_MS,
    result,
  });

  return result;
}
