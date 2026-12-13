import { AsyncLocalStorage } from 'async_hooks';
if (typeof (globalThis as Record<string, unknown>).AsyncLocalStorage !== 'function') {
  (globalThis as Record<string, unknown>).AsyncLocalStorage = AsyncLocalStorage;
}

import http from 'http';
import { loadEnvConfig } from '@next/env';
import express from 'express';
import next from 'next';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { registerSocketHandlers } from './src/server/socketHandlers';
import { createRagRouter } from './src/server/ragRoutes';
import { ensureFastApiAiService } from './src/server/ragService';
import { connectDB, isAtlasUri } from './src/lib/mongodb';

loadEnvConfig(process.cwd());

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app
  .prepare()
  .then(async () => {
    try {
      await connectDB();
      const label = isAtlasUri(process.env.MONGODB_URI || '')
        ? 'MongoDB Atlas'
        : 'MongoDB';
      console.log(`> ${label} connected`);
    } catch (dbErr) {
      const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      console.warn(`> MongoDB connection deferred: ${msg}`);
    }

    const expressApp = express();
    const server = http.createServer(expressApp);

    const io = new SocketIOServer(server, {
      path: '/socket.io',
      cors: {
        origin: process.env.NEXT_PUBLIC_APP_URL || true,
        credentials: true,
      },
    });

    registerSocketHandlers(io);

    expressApp.get('/favicon.ico', (_req, res) => {
      res.redirect(308, '/icon.svg');
    });

    expressApp.get('/health', (_req, res) => {
      res.status(200).json({
        status: 'ok',
        service: 'quizpulse',
        dbReadyState: mongoose.connection.readyState,
      });
    });

    expressApp.use('/api/rag', createRagRouter());

    void ensureFastApiAiService();

    expressApp.all('*', (req, res) => {
      return handle(req, res);
    });

    server.listen(port, () => {
      console.log(`> QuizPulse ready on http://localhost:${port} (${dev ? 'dev' : 'prod'})`);
    });
  })
  .catch((err) => {
    console.error('Failed to start QuizPulse server:', err);
    process.exit(1);
  });
