import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { CreateTaskRequestSchema } from './src/shared/schemas.ts';
import {
  centralizedErrorHandler,
  createRateLimiter,
  securityHeaders,
} from './server/middleware/security.ts';
import { validateRepositoryUrl } from './server/security/guards.ts';
import { SAMPLE_REPOSITORY_PRESETS } from './server/services/sampleRepos.ts';
import { taskStore } from './server/services/taskStore.ts';

const PORT = Number(process.env.PORT) || 3000;

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '512kb' }));

  const readLimiter = createRateLimiter({ maxRequests: 180, windowMs: 60_000 });
  const writeLimiter = createRateLimiter({ maxRequests: 25, windowMs: 60_000 });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/presets', readLimiter, (_req, res) => {
    res.json({ presets: SAMPLE_REPOSITORY_PRESETS });
  });

  app.get('/api/tasks', readLimiter, async (_req, res, next) => {
    try {
      const tasks = await taskStore.list();
      res.json({ tasks });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/tasks/:id', readLimiter, async (req, res, next) => {
    try {
      const task = await taskStore.get(req.params.id);
      if (!task) {
        res.status(404).json({ error: 'Task package not found.', code: 'NOT_FOUND' });
        return;
      }
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tasks', writeLimiter, async (req, res, next) => {
    try {
      const parsed = CreateTaskRequestSchema.parse(req.body);
      const validatedUrl = validateRepositoryUrl(parsed.repoUrl);
      const task = await taskStore.create({
        repoUrl: validatedUrl.normalizedUrl,
        branch: parsed.branch,
        featureFocus: parsed.featureFocus,
        autoStart: parsed.autoStart,
      });
      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tasks/:id/run', writeLimiter, async (req, res, next) => {
    try {
      const existing = await taskStore.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Task package not found.', code: 'NOT_FOUND' });
        return;
      }
      void taskStore.runPipeline(existing.id);
      res.status(202).json({
        accepted: true,
        taskId: existing.id,
        status: 'in-progress',
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tasks/:id/revalidate', writeLimiter, async (req, res, next) => {
    try {
      const existing = await taskStore.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Task package not found.', code: 'NOT_FOUND' });
        return;
      }
      const updated = await taskStore.revalidateExisting(existing.id);
      res.json({ task: updated });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/tasks/:id', writeLimiter, async (req, res, next) => {
    try {
      const deleted = await taskStore.delete(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Task package not found.', code: 'NOT_FOUND' });
        return;
      }
      res.status(200).json({ deleted: true, id: req.params.id });
    } catch (err) {
      next(err);
    }
  });

  app.use(centralizedErrorHandler);
  return app;
}

async function startServer() {
  const app = createApp();

  // Warm up sample repositories & initial store asynchronously
  await taskStore.init();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Coding Task Factory listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(process.cwd(), 'server.ts');

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
