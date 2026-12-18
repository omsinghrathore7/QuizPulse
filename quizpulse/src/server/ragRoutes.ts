import express, { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import {
  extractTokenFromCookieHeader,
  verifyAuthToken,
  type AuthTokenPayload,
} from '../lib/jwt';
import { connectDB } from '../lib/mongodb';
import { ensureAtlasVectorIndex, RagChunk } from '../models/RagChunk';
import {
  RagConversation,
  type IRagSourceCitation,
} from '../models/RagConversation';
import {
  RagDocument,
  type RagSupportedFileType,
} from '../models/RagDocument';
import {
  ensureFastApiAiService,
  getAiServiceBaseUrl,
  invalidateUserRagCache,
  retrieveRelevantChunks,
} from './ragService';

interface AuthedRequest extends Request {
  ragUser?: AuthTokenPayload;
}

const ALLOWED_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.txt',
  '.md',
  '.json',
  '.log',
  '.rtf',
  '.csv',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
] as const;

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    const lower = (file.originalname || '').toLowerCase().trim();
    const ok = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!ok) {
      cb(
        new Error(
          'Unsupported format. Allowed: PDF, DOC, DOCX, TXT, MD, CSV, XLS, XLSX, PPT, PPTX, JPG, PNG, WEBP.'
        )
      );
      return;
    }
    cb(null, true);
  },
});

async function requireExpressAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    let token = extractTokenFromCookieHeader(req.headers.cookie);
    if (!token) {
      const authHeader = req.headers.authorization || '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        token = authHeader.slice(7).trim();
      }
    }
    if (!token) {
      res.status(401).json({
        error: 'Authentication required. Please sign in with your email OTP.',
      });
      return;
    }

    const payload = await verifyAuthToken(token);
    if (!payload) {
      res.status(401).json({
        error: 'Session expired or invalid. Please sign in again.',
      });
      return;
    }

    req.ragUser = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  documentIds: z.array(z.string().trim()).max(50).optional(),
});

const renameConversationSchema = z.object({
  title: z.string().trim().min(1).max(140),
});

const chatStreamSchema = z.object({
  query: z.string().trim().max(4000).optional().default(''),
  conversationId: z.string().trim().optional(),
  documentIds: z.array(z.string().trim()).max(50).optional().default([]),
  regenerate: z.boolean().optional().default(false),
});

async function ingestSingleFileToMongo(
  ownerId: string,
  file: Express.Multer.File
) {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(file.buffer)], {
    type: file.mimetype || 'application/octet-stream',
  });
  form.append('file', blob, file.originalname);

  const aiResp = await fetch(`${getAiServiceBaseUrl()}/ingest`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(120_000),
  });

  const aiPayload = (await aiResp.json().catch(() => ({}))) as {
    detail?: string;
    filename?: string;
    fileType?: RagSupportedFileType;
    sizeBytes?: number;
    pageCount?: number;
    chunkCount?: number;
    totalChars?: number;
    vectorDimensions?: number;
    previewText?: string;
    previewImageDataUrl?: string;
    chunks?: Array<{
      chunkIndex: number;
      pageNumber: number;
      text: string;
      embedding: number[];
    }>;
  };

  if (!aiResp.ok) {
    throw new Error(aiPayload.detail || `Failed to ingest ${file.originalname}.`);
  }

  const doc = await RagDocument.create({
    ownerId,
    filename: aiPayload.filename || file.originalname,
    fileType: aiPayload.fileType || 'txt',
    sizeBytes: aiPayload.sizeBytes || file.size,
    pageCount: aiPayload.pageCount || 1,
    chunkCount: aiPayload.chunkCount || 0,
    totalChars: aiPayload.totalChars || 0,
    vectorDimensions: aiPayload.vectorDimensions || 768,
    previewText: aiPayload.previewText || '',
    previewImageDataUrl: aiPayload.previewImageDataUrl || '',
    status: 'ready',
  });

  const chunkDocs = (aiPayload.chunks || []).map((c) => ({
    documentId: String(doc._id),
    ownerId,
    documentName: doc.filename,
    chunkIndex: c.chunkIndex,
    pageNumber: c.pageNumber,
    text: c.text,
    embedding: c.embedding,
  }));

  if (chunkDocs.length > 0) {
    await RagChunk.insertMany(chunkDocs, { ordered: false });
  }

  return {
    _id: doc._id,
    filename: doc.filename,
    fileType: doc.fileType,
    sizeBytes: doc.sizeBytes,
    pageCount: doc.pageCount,
    chunkCount: doc.chunkCount,
    totalChars: doc.totalChars,
    vectorDimensions: doc.vectorDimensions,
    previewImageDataUrl: doc.previewImageDataUrl,
    status: doc.status,
    createdAt: doc.createdAt,
  };
}

export function createRagRouter(): express.Router {
  const router = express.Router();
  router.use(express.json({ limit: '2mb' }));

  // Health & stack readiness
  router.get('/health', async (_req: Request, res: Response) => {
    const aiHealthy = await ensureFastApiAiService();
    res.json({
      ok: true,
      expressBackend: true,
      pythonAiService: aiHealthy,
      aiServiceUrl: getAiServiceBaseUrl(),
    });
  });

  router.use(requireExpressAuth);

  router.param('id', (_req, res, next, val: string) => {
    if (!mongoose.Types.ObjectId.isValid(val)) {
      res.status(400).json({ error: 'Invalid resource ID format.' });
      return;
    }
    next();
  });

  // List user's uploaded files
  router.get('/documents', async (req: AuthedRequest, res: Response) => {
    try {
      await connectDB();
      const docs = await RagDocument.find({ ownerId: req.ragUser!.userId })
        .select('-previewText')
        .sort({ createdAt: -1 })
        .lean();
      res.json({ documents: docs });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list documents.',
      });
    }
  });

  // View file metadata, preview image (if JPG/PNG), and extracted chunks
  router.get('/documents/:id', async (req: AuthedRequest, res: Response) => {
    try {
      await connectDB();
      const doc = await RagDocument.findOne({
        _id: req.params.id,
        ownerId: req.ragUser!.userId,
      }).lean();
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      const chunks = await RagChunk.find({
        documentId: String(doc._id),
        ownerId: req.ragUser!.userId,
      })
        .select('chunkIndex pageNumber text')
        .sort({ chunkIndex: 1 })
        .limit(80)
        .lean();

      res.json({ document: doc, chunks });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load document.',
      });
    }
  });

  // Universal Single or Multi-File Upload & Ingestion
  router.post(
    '/documents/upload',
    (req: Request, res: Response, next: NextFunction) => {
      upload.fields([
        { name: 'file', maxCount: 1 },
        { name: 'files', maxCount: 10 },
      ])(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
              error: 'One or more files exceed the 20 MB maximum size limit.',
            });
            return;
          }
          res.status(400).json({ error: err.message });
          return;
        }
        if (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Invalid file upload.',
          });
          return;
        }
        next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      try {
        const filesMap = (
          req as AuthedRequest & {
            files?: Record<string, Express.Multer.File[]>;
          }
        ).files;
        const incomingFiles = [
          ...(filesMap?.file || []),
          ...(filesMap?.files || []),
        ];

        if (incomingFiles.length === 0) {
          res.status(400).json({ error: 'Please select at least one file to upload.' });
          return;
        }

        const aiReady = await ensureFastApiAiService();
        if (!aiReady) {
          res.status(503).json({
            error:
              'Python AI service is starting or unavailable. Please try again in a moment.',
          });
          return;
        }

        await connectDB();

        const createdDocs = await Promise.all(
          incomingFiles.map((f) =>
            ingestSingleFileToMongo(req.ragUser!.userId, f)
          )
        );

        await ensureAtlasVectorIndex();
        invalidateUserRagCache(req.ragUser!.userId);

        res.status(201).json({
          document: createdDocs[0],
          documents: createdDocs,
        });
      } catch (err) {
        console.error('Universal upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'File upload failed.',
        });
      }
    }
  );

  // Delete uploaded document & vector chunks
  router.delete('/documents/:id', async (req: AuthedRequest, res: Response) => {
    try {
      await connectDB();
      const deleted = await RagDocument.findOneAndDelete({
        _id: req.params.id,
        ownerId: req.ragUser!.userId,
      });
      if (!deleted) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      await RagChunk.deleteMany({
        documentId: String(deleted._id),
        ownerId: req.ragUser!.userId,
      });
      invalidateUserRagCache(req.ragUser!.userId);

      res.json({ deleted: true, id: req.params.id });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete document.',
      });
    }
  });

  // List saved conversations (supports ?q= search filter)
  router.get('/conversations', async (req: AuthedRequest, res: Response) => {
    try {
      await connectDB();
      const q = String(req.query.q || '').trim().toLowerCase();
      const conversations = await RagConversation.find({
        ownerId: req.ragUser!.userId,
      })
        .select('title documentIds createdAt updatedAt messages')
        .sort({ updatedAt: -1 })
        .limit(60)
        .lean();

      const filtered = q
        ? conversations.filter(
            (c) =>
              c.title.toLowerCase().includes(q) ||
              (c.messages || []).some((m) =>
                m.content.toLowerCase().includes(q)
              )
          )
        : conversations;

      const summary = filtered.map((c) => ({
        _id: c._id,
        title: c.title,
        documentIds: c.documentIds || [],
        messageCount: c.messages?.length || 0,
        updatedAt: c.updatedAt,
      }));
      res.json({ conversations: summary });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Failed to load conversations.',
      });
    }
  });

  // Start New Chat
  router.post('/conversations', async (req: AuthedRequest, res: Response) => {
    try {
      const parsed = createConversationSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message });
        return;
      }
      await connectDB();
      const convo = await RagConversation.create({
        ownerId: req.ragUser!.userId,
        title: parsed.data.title || 'New Chat',
        documentIds: parsed.data.documentIds || [],
        messages: [],
      });
      res.status(201).json({ conversation: convo });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Failed to create conversation.',
      });
    }
  });

  // Rename Chat
  router.patch('/conversations/:id', async (req: AuthedRequest, res: Response) => {
    try {
      const parsed = renameConversationSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Valid title required.',
        });
        return;
      }
      await connectDB();
      const updated = await RagConversation.findOneAndUpdate(
        { _id: req.params.id, ownerId: req.ragUser!.userId },
        { $set: { title: parsed.data.title } },
        { new: true }
      ).lean();
      if (!updated) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      res.json({ conversation: updated });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Failed to rename conversation.',
      });
    }
  });

  // Resume Conversation
  router.get('/conversations/:id', async (req: AuthedRequest, res: Response) => {
    try {
      await connectDB();
      const convo = await RagConversation.findOne({
        _id: req.params.id,
        ownerId: req.ragUser!.userId,
      }).lean();
      if (!convo) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      res.json({ conversation: convo });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load conversation.',
      });
    }
  });

  // Clear Messages inside Conversation
  router.delete(
    '/conversations/:id/messages',
    async (req: AuthedRequest, res: Response) => {
      try {
        await connectDB();
        const updated = await RagConversation.findOneAndUpdate(
          { _id: req.params.id, ownerId: req.ragUser!.userId },
          { $set: { messages: [] } },
          { new: true }
        ).lean();
        if (!updated) {
          res.status(404).json({ error: 'Conversation not found.' });
          return;
        }
        res.json({ cleared: true, conversation: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to clear chat.',
        });
      }
    }
  );

  // Delete Conversation
  router.delete(
    '/conversations/:id',
    async (req: AuthedRequest, res: Response) => {
      try {
        await connectDB();
        const deleted = await RagConversation.findOneAndDelete({
          _id: req.params.id,
          ownerId: req.ragUser!.userId,
        });
        if (!deleted) {
          res.status(404).json({ error: 'Conversation not found.' });
          return;
        }
        res.json({ deleted: true, id: req.params.id });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error ? err.message : 'Failed to delete conversation.',
        });
      }
    }
  );

  // Streaming ChatGPT + Smart RAG Endpoint (Works WITH or WITHOUT Uploaded Documents!)
  router.post('/chat/stream', async (req: AuthedRequest, res: Response) => {
    const parsed = chatStreamSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid chat request.',
      });
      return;
    }

    const { query, conversationId, documentIds, regenerate } = parsed.data;
    const ownerId = req.ragUser!.userId;

    try {
      await connectDB();

      const aiReady = await ensureFastApiAiService();
      if (!aiReady) {
        res.status(503).json({
          error: 'Python AI service is warming up. Please try again in a moment.',
        });
        return;
      }

      let convo =
        conversationId && mongoose.Types.ObjectId.isValid(conversationId)
          ? await RagConversation.findOne({ _id: conversationId, ownerId })
          : null;

      let effectiveQuery = query;

      if (regenerate && convo) {
        // Remove trailing assistant message if present and re-run last user prompt
        while (
          convo.messages.length > 0 &&
          convo.messages[convo.messages.length - 1].role === 'assistant'
        ) {
          convo.messages.pop();
        }
        const lastUserMsg = [...convo.messages]
          .reverse()
          .find((m) => m.role === 'user');
        if (!effectiveQuery && lastUserMsg) {
          effectiveQuery = lastUserMsg.content;
        }
      }

      if (!effectiveQuery) {
        res.status(400).json({ error: 'Please enter a message or question.' });
        return;
      }

      const autoTitle =
        effectiveQuery.replace(/\s+/g, ' ').trim().slice(0, 56) || 'New Chat';

      if (!convo) {
        convo = await RagConversation.create({
          ownerId,
          title: autoTitle,
          documentIds,
          messages: [],
        });
      } else if (
        convo.messages.length === 0 &&
        (convo.title === 'New Chat' || convo.title === 'New Document Chat')
      ) {
        convo.title = autoTitle;
      }

      const historySnapshot = convo.messages
        .slice(regenerate ? -9 : -8)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      if (!regenerate) {
        convo.messages.push({
          id: uuidv4(),
          role: 'user',
          content: effectiveQuery,
          sources: [],
          createdAt: new Date(),
        });
      }
      await convo.save();

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeSse = (payload: Record<string, unknown>) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      };

      // Check uploaded user documents (completely optional!)
      const userDocs = await RagDocument.find({ ownerId })
        .select('_id filename')
        .lean();
      const hasDocuments = userDocs.length > 0;

      let retrievedChunks: Awaited<ReturnType<typeof retrieveRelevantChunks>>['chunks'] = [];
      let searchEngine = 'none';
      if (hasDocuments) {
        const retrieval = await retrieveRelevantChunks({
          ownerId,
          query: effectiveQuery,
          documentIds,
          topK: 5,
        });
        retrievedChunks = retrieval.chunks;
        searchEngine = retrieval.searchEngine;
      }

      const sources: IRagSourceCitation[] = retrievedChunks.map((c) => ({
        documentId: c.documentId,
        documentName: c.documentName,
        chunkIndex: c.chunkIndex,
        pageNumber: c.pageNumber,
        score: Number(c.score.toFixed(3)),
        excerpt: c.text.slice(0, 220),
      }));

      writeSse({
        type: 'meta',
        conversationId: String(convo._id),
        conversationTitle: convo.title,
        searchEngine,
        totalUserChunks: hasDocuments ? retrievedChunks.length : 0,
        sources,
      });

      // Stream response from Python FastAPI (automatically routes General AI vs RAG Hybrid vs Web Search!)
      const aiResp = await fetch(`${getAiServiceBaseUrl()}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: effectiveQuery,
          retrievedChunks,
          chatHistory: historySnapshot,
          hasDocuments,
          documentNames: userDocs.map((d) => d.filename),
        }),
      });

      if (!aiResp.ok || !aiResp.body) {
        const errTxt = await aiResp.text().catch(() => 'AI stream failed.');
        writeSse({ type: 'error', error: errTxt });
        res.end();
        return;
      }

      const reader = aiResp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let assembledAnswer = '';
      let usedModel = 'gemini-3.5-flash-lite';
      let activeMode: 'general' | 'rag' | 'web' =
        sources.length > 0 ? 'rag' : 'general';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const evt of events) {
          const line = evt.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const parsedEvt = JSON.parse(jsonStr) as {
              type: string;
              mode?: 'general' | 'rag' | 'web';
              text?: string;
              model?: string;
              error?: string;
            };
            if (parsedEvt.type === 'mode' && parsedEvt.mode) {
              activeMode = parsedEvt.mode;
              writeSse({ type: 'mode', mode: activeMode });
            } else if (parsedEvt.type === 'token' && parsedEvt.text) {
              assembledAnswer += parsedEvt.text;
              writeSse({ type: 'token', text: parsedEvt.text });
            } else if (parsedEvt.type === 'done') {
              usedModel = parsedEvt.model || usedModel;
            } else if (parsedEvt.type === 'error') {
              writeSse({
                type: 'error',
                error: parsedEvt.error || 'Streaming generation error.',
              });
            }
          } catch {
            // Skip malformed SSE line
          }
        }
      }

      if (assembledAnswer.trim()) {
        convo.messages.push({
          id: uuidv4(),
          role: 'assistant',
          content: assembledAnswer,
          model: usedModel,
          mode: activeMode,
          sources: activeMode === 'rag' ? sources : [],
          createdAt: new Date(),
        });
        await convo.save();
      }

      writeSse({ type: 'done', model: usedModel, mode: activeMode });
      res.end();
    } catch (err) {
      console.error('Smart AI chat stream error:', err);
      const message =
        err instanceof Error ? err.message : 'Chat stream failed unexpectedly.';
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      } else {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
    }
  });

  return router;
}
