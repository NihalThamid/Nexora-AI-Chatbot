import 'dotenv/config';
import express, { type Express } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  corsMiddleware,
  globalErrorHandler,
  requestContextMiddleware,
  securityHeadersMiddleware,
  sendError,
  structuredLog,
} from './server/middleware.ts';
import { apiRouter } from './server/routes.ts';
import { v1Router } from './server/v1-routes.ts';

const PORT = Number(process.env.PORT || 3000);

export interface CreateAppOptions {
  withFrontend?: boolean;
}

export async function createApp(options: CreateAppOptions = {}): Promise<Express> {
  const withFrontend = options.withFrontend ?? process.env.NODE_ENV !== 'test';
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);
  app.use(requestContextMiddleware);
  app.use(corsMiddleware);
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Lightweight Cloud Run liveness probe
  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // Explicit 405 JSON response so POST / gives a helpful hint instead of HTML "Cannot POST /"
  app.post('/', (_req, res) => {
    sendError(
      res,
      405,
      'POST to the root URL is not supported. Use POST /api/v1/chat or POST /api/v1/wordpress/chat.',
      'METHOD_NOT_ALLOWED'
    );
  });

  // Versioned production REST API
  app.use('/api/v1', v1Router);

  // Existing dashboard API routes (preserved for preview; can be disabled in public API-only Cloud Run deployments)
  if (process.env.NEXORA_DISABLE_LEGACY_API === 'true') {
    app.use('/api', (_req, res) => {
      sendError(
        res,
        403,
        'Legacy unauthenticated /api routes are disabled. Use authenticated /api/v1/* endpoints.',
        'LEGACY_API_DISABLED'
      );
    });
  } else {
    app.use('/api', apiRouter);
  }

  if (withFrontend) {
    const distPath = path.resolve(process.cwd(), 'dist');
    const distIndex = path.join(distPath, 'index.html');
    const isProd =
      process.env.NODE_ENV === 'production' ||
      (process.argv[1]?.replace(/\\/g, '/').endsWith('dist/server.js') ?? false);

    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else if (fs.existsSync(distIndex)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(distIndex);
      });
    } else {
      app.get('/', (_req, res) => {
        res.status(200).send('Nexora AI Chatbot API is running.');
      });
    }
  }

  app.use(globalErrorHandler);
  return app;
}

async function startServer() {
  // Dedicated Cloud Run backend must not serve the dashboard SPA. Keep the existing
  // combined dashboard/API behavior as the default for current deployments.
  const apiOnly = process.env.NEXORA_API_ONLY === 'true';
  const app = await createApp({ withFrontend: !apiOnly });
  const server = app.listen(PORT, '0.0.0.0', () => {
    structuredLog('INFO', 'server_started', {
      port: PORT,
      host: '0.0.0.0',
      env: process.env.NODE_ENV || 'development',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const shutdown = (signal: string) => {
    structuredLog('INFO', 'server_shutdown_initiated', { signal });
    server.close(async () => {
      try {
        const { isPostgresConfigured, pool } = await import('./src/db/index.ts');
        if (isPostgresConfigured()) {
          await pool.end();
        }
      } catch (err) {
        structuredLog('ERROR', 'pg_pool_close_error', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
      structuredLog('INFO', 'server_shutdown_complete', { signal });
      process.exit(0);
    });
    setTimeout(() => {
      structuredLog('ERROR', 'server_shutdown_forced', { signal });
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

const currentFile = fileURLToPath(import.meta.url);
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entryFile === currentFile) {
  startServer().catch((err) => {
    structuredLog('ERROR', 'server_start_failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}
