import express, { NextFunction, Request, Response } from 'express';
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
import { RagDocument } from '../models/RagDocument';
import {
  ensureFastApiAiService,
  getAiServiceBaseUrl,
  invalidateUserRagCache,
  retrieveRelevantChunks,
} from './ragService';

interface AuthedRequest extends Request {
  ragUser?: AuthTokenPayload;
}

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt'] as const;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const lower = (file.originalname || '').toLowerCase().trim();
    const ok = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!ok) {
      cb(new Error('Unsupported file format. Only PDF, DOCX, and TXT files are allowed.'));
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

const chatStreamSchema = z.object({
  query: z.string().trim().min(1).max(4000),
  conversationId: z.string().trim().optional(),
  documentIds: z.array(z.string().trim()).max(50).optional().default([]),
});

export function createRagRouter(): express.Router {
  const router = express.Router();
  router.use(express.json({ limit: '2mb' }));

  // Health & stack readiness endpoint
  router.get('/health', async (_req: Request, res: Response) => {
    const aiHealthy = await ensureFastApiAiService();
    res.json({
      ok: true,
      expressBackend: true,
      pythonAiService: aiHealthy,
      aiServiceUrl: getAiServiceBaseUrl(),
    });
  });

  // All document & chat endpoints require authenticated session
  router.use(requireExpressAuth);

  // List user's uploaded RAG documents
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

  // View specific document metadata, extracted preview, and chunks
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

  // Upload & ingest PDF, DOCX, or TXT via Python FastAPI AI service -> MongoDB vectors
  router.post(
    '/documents/upload',
    (req: Request, res: Response, next: NextFunction) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'File exceeds the 20 MB maximum size limit.' });
            return;
          }
          res.status(400).json({ error: err.message });
          return;
        }
        if (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Invalid upload request.',
          });
          return;
        }
        next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      try {
        const file = (req as AuthedRequest & { file?: Express.Multer.File }).file;
        if (!file) {
          res.status(400).json({ error: 'Please select a PDF, DOCX, or TXT file.' });
          return;
        }

        const aiReady = await ensureFastApiAiService();
        if (!aiReady) {
          res.status(503).json({
            error: 'Python RAG AI service is starting or unavailable. Please try again in a moment.',
          });
          return;
        }

        await connectDB();

        // Forward uploaded buffer to Python FastAPI /ingest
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
          fileType?: 'pdf' | 'docx' | 'txt';
          sizeBytes?: number;
          pageCount?: number;
          chunkCount?: number;
          totalChars?: number;
          vectorDimensions?: number;
          previewText?: string;
          chunks?: Array<{
            chunkIndex: number;
            pageNumber: number;
            text: string;
            embedding: number[];
          }>;
        };

        if (!aiResp.ok) {
          res.status(aiResp.status >= 400 ? aiResp.status : 502).json({
            error: aiPayload.detail || 'Document ingestion failed in AI service.',
          });
          return;
        }

        const doc = await RagDocument.create({
          ownerId: req.ragUser!.userId,
          filename: aiPayload.filename || file.originalname,
          fileType: aiPayload.fileType || 'txt',
          sizeBytes: aiPayload.sizeBytes || file.size,
          pageCount: aiPayload.pageCount || 1,
          chunkCount: aiPayload.chunkCount || 0,
          totalChars: aiPayload.totalChars || 0,
          vectorDimensions: aiPayload.vectorDimensions || 768,
          previewText: aiPayload.previewText || '',
          status: 'ready',
        });

        const chunkDocs = (aiPayload.chunks || []).map((c) => ({
          documentId: String(doc._id),
          ownerId: req.ragUser!.userId,
          documentName: doc.filename,
          chunkIndex: c.chunkIndex,
          pageNumber: c.pageNumber,
          text: c.text,
          embedding: c.embedding,
        }));

        if (chunkDocs.length > 0) {
          await RagChunk.insertMany(chunkDocs, { ordered: false });
        }
        await ensureAtlasVectorIndex();
        invalidateUserRagCache(req.ragUser!.userId);

        res.status(201).json({
          document: {
            _id: doc._id,
            filename: doc.filename,
            fileType: doc.fileType,
            sizeBytes: doc.sizeBytes,
            pageCount: doc.pageCount,
            chunkCount: doc.chunkCount,
            totalChars: doc.totalChars,
            vectorDimensions: doc.vectorDimensions,
            status: doc.status,
            createdAt: doc.createdAt,
          },
        });
      } catch (err) {
        console.error('RAG upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Document upload failed.',
        });
      }
    }
  );

  // Delete document and its vector chunks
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

  // List user's RAG conversations
  router.get('/conversations', async (req: AuthedRequest, res: Response) => {
    try {
      await connectDB();
      const conversations = await RagConversation.find({
        ownerId: req.ragUser!.userId,
      })
        .select('title documentIds createdAt updatedAt messages')
        .sort({ updatedAt: -1 })
        .limit(40)
        .lean();

      const summary = conversations.map((c) => ({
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

  // Create a new conversation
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
        title: parsed.data.title || 'New Document Chat',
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

  // Get full conversation messages & cited sources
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

  // Clear messages in a conversation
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

  // Delete an entire conversation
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

  // Streaming RAG Chat endpoint (SSE over Express -> FastAPI -> Gemini)
  router.post('/chat/stream', async (req: AuthedRequest, res: Response) => {
    const parsed = chatStreamSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid chat prompt.',
      });
      return;
    }

    const { query, conversationId, documentIds } = parsed.data;
    const ownerId = req.ragUser!.userId;

    try {
      await connectDB();

      let convo = conversationId
        ? await RagConversation.findOne({ _id: conversationId, ownerId })
        : null;

      if (!convo) {
        convo = await RagConversation.create({
          ownerId,
          title: query.slice(0, 60),
          documentIds,
          messages: [],
        });
      } else if (convo.messages.length === 0 && convo.title === 'New Document Chat') {
        convo.title = query.slice(0, 60);
      }

      const historySnapshot = convo.messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      // Save user message immediately
      const userMsgId = uuidv4();
      convo.messages.push({
        id: userMsgId,
        role: 'user',
        content: query,
        sources: [],
        createdAt: new Date(),
      });
      await convo.save();

      // Switch response to SSE right away so typing indicator & metadata stream smoothly
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeSse = (payload: Record<string, unknown>) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      };

      // Step 1: Retrieve relevant semantic chunks via Atlas Vector Search / Cosine Vector Search
      const retrieval = await retrieveRelevantChunks({
        ownerId,
        query,
        documentIds,
        topK: 5,
      });

      const sources: IRagSourceCitation[] = retrieval.chunks.map((c) => ({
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
        searchEngine: retrieval.searchEngine,
        totalUserChunks: retrieval.totalUserChunks,
        sources,
      });

      // If the user has not uploaded any documents or nothing relevant passed threshold
      if (retrieval.totalUserChunks === 0 || retrieval.chunks.length === 0) {
        const unavailableText =
          retrieval.totalUserChunks === 0
            ? 'No documents are uploaded yet. Upload a PDF, DOCX, or TXT file above so I can answer grounded questions from your material.'
            : 'I could not find this information in your uploaded documents. Try rephrasing your question or uploading a document that covers this topic.';

        writeSse({ type: 'token', text: unavailableText });
        writeSse({ type: 'done', model: 'grounded-guard' });

        convo.messages.push({
          id: uuidv4(),
          role: 'assistant',
          content: unavailableText,
          model: 'grounded-guard',
          sources: [],
          createdAt: new Date(),
        });
        await convo.save();
        res.end();
        return;
      }

      // Step 2: Stream grounded Gemini response via Python FastAPI /chat/stream
      const aiResp = await fetch(`${getAiServiceBaseUrl()}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          retrievedChunks: retrieval.chunks,
          chatHistory: historySnapshot,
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
      let usedModel = 'gemini-2.5-flash';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const evt of events) {
          const line = evt
            .split('\n')
            .find((l) => l.startsWith('data:'));
          if (!line) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const parsedEvt = JSON.parse(jsonStr) as {
              type: string;
              text?: string;
              model?: string;
              error?: string;
            };
            if (parsedEvt.type === 'token' && parsedEvt.text) {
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
          sources,
          createdAt: new Date(),
        });
        await convo.save();
      }

      writeSse({ type: 'done', model: usedModel });
      res.end();
    } catch (err) {
      console.error('RAG chat stream error:', err);
      const message =
        err instanceof Error ? err.message : 'RAG chat failed unexpectedly.';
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
