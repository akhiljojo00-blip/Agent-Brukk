import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { z } from 'zod';
import { runAgentLoop } from './core/loop.js';
import { discoverSkills } from './core/skills.js';
import {
  GuardrailError,
  getWorkspaceRoot,
  listWorkspaceTree,
  setWorkspaceRoot,
} from './guardrails/workspace.js';
import {
  deleteProviderCredential,
  getProviderCredentialMeta,
  setProviderCredential,
} from './keystore.js';
import {
  MODEL_CATALOG,
  PROVIDERS,
  type ProviderId,
  isProviderId,
  validateProviderCredential,
} from './providers.js';
import { smartRouter } from './router.js';
import { listRecentTraces, readTraceById } from './telemetry/tracer.js';
import { getActivePlan } from './tools/planStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST_DIR = path.resolve(__dirname, '..', '..', 'web', 'dist');

const app = express();
const PORT = Number(process.env.PORT ?? 3002);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACCESS_TOKEN =
  (process.env.BRUKK_ACCESS_TOKEN || process.env.CINDER_ACCESS_TOKEN)?.trim() || '';

function tokensMatch(expected: string, provided: string): boolean {
  const a = crypto.createHash('sha256').update(expected).digest();
  const b = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(a, b);
}

app.disable('x-powered-by');
app.use(
  cors({
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    methods: ['GET', 'POST', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-brukk-token', 'x-cinder-token'],
  }),
);
app.use(express.json({ limit: '1mb' }));

if (ACCESS_TOKEN) {
  app.use('/api', (req, res, next) => {
    const authHeader = req.headers.authorization;
    const bearer =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const brukkToken =
      typeof req.headers['x-brukk-token'] === 'string'
        ? req.headers['x-brukk-token'].trim()
        : '';
    const cinderToken =
      typeof req.headers['x-cinder-token'] === 'string'
        ? req.headers['x-cinder-token'].trim()
        : '';
    const candidate = bearer || brukkToken || cinderToken;

    if (!candidate || !tokensMatch(ACCESS_TOKEN, candidate)) {
      res.status(401).json({
        error: 'Unauthorized: valid Agent Brukk access token required.',
        authRequired: true,
      });
      return;
    }
    next();
  });
}

const SaveKeySchema = z.object({
  credential: z.string().trim().min(1, 'Credential is required').max(2048, 'Credential is too long'),
});

const TestChatSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required').max(32000, 'Prompt exceeds 32,000 characters'),
  role: z.enum(['architect', 'code', 'fast']).default('code'),
  requireTools: z.boolean().default(false),
});

const WorkspaceSchema = z.object({
  path: z.string().trim().min(1, 'Workspace path is required').max(1024),
});

const AgentRunSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required').max(32000),
  mode: z.enum(['plan', 'build']).default('plan'),
  maxSteps: z.number().int().min(1).max(30).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(16000),
      }),
    )
    .max(20)
    .optional(),
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'agent-brukk-server', timestamp: new Date().toISOString() });
});

app.get('/api/workspace', (_req, res) => {
  res.json({
    root: getWorkspaceRoot(),
    tree: listWorkspaceTree(3),
    plan: getActivePlan(),
  });
});

app.post('/api/workspace', (req, res) => {
  const parsed = WorkspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid workspace path' });
    return;
  }

  try {
    const root = setWorkspaceRoot(parsed.data.path);
    res.json({
      root,
      tree: listWorkspaceTree(3),
      plan: getActivePlan(),
    });
  } catch (err: unknown) {
    const status = err instanceof GuardrailError ? 400 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to set workspace' });
  }
});

app.get('/api/workspace/tree', (_req, res) => {
  res.json({
    root: getWorkspaceRoot(),
    tree: listWorkspaceTree(3),
  });
});

app.get('/api/plan', (_req, res) => {
  res.json({ plan: getActivePlan() });
});

app.get('/api/skills', (_req, res) => {
  res.json({ skills: discoverSkills() });
});

app.get('/api/traces', (_req, res) => {
  res.json({ traces: listRecentTraces(25) });
});

app.get('/api/traces/:runId', (req, res) => {
  try {
    const spans = readTraceById(req.params.runId);
    if (!spans) {
      res.status(404).json({ error: `Trace "${req.params.runId}" not found.` });
      return;
    }
    res.json({ runId: req.params.runId, spans });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid runId' });
  }
});

app.post('/api/agent/run', async (req, res) => {
  const parsed = AgentRunSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid agent request' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const emit = (event: unknown) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await runAgentLoop(
      {
        prompt: parsed.data.prompt,
        mode: parsed.data.mode,
        maxSteps: parsed.data.maxSteps,
        history: parsed.data.history,
        signal: abortController.signal,
      },
      emit,
    );
  } catch (err: unknown) {
    emit({
      type: 'error',
      error: err instanceof Error ? err.message : 'Agent loop failed',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.get('/api/providers', (_req, res) => {
  const cooldowns = smartRouter.getCooldowns();
  const cooldownMap = new Map(cooldowns.map((c) => [c.key, c]));

  const providers = (Object.keys(PROVIDERS) as ProviderId[]).map((id) => {
    const def = PROVIDERS[id];
    const meta = getProviderCredentialMeta(id);
    const models = MODEL_CATALOG.filter((m) => m.providerId === id).map((m) => {
      const cd = cooldownMap.get(`${id}:${m.id}`);
      return {
        ...m,
        active: meta.configured && !cd,
        cooldown: cd
          ? {
              until: cd.until,
              statusCode: cd.statusCode,
              reason: cd.reason,
            }
          : null,
      };
    });

    return {
      ...def,
      configured: meta.configured,
      hint: meta.hint,
      updatedAt: meta.updatedAt,
      models,
    };
  });

  res.json({
    providers,
    cooldowns,
  });
});

app.post('/api/providers/:id/key', async (req, res) => {
  const { id } = req.params;
  if (!isProviderId(id)) {
    res.status(404).json({ error: `Unknown provider "${id}".` });
    return;
  }

  const parsed = SaveKeySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' });
    return;
  }

  const validation = await validateProviderCredential(id, parsed.data.credential);
  if (!validation.valid) {
    res.status(422).json({
      valid: false,
      error: validation.message,
    });
    return;
  }

  setProviderCredential(id, parsed.data.credential);
  smartRouter.clearProviderCooldowns(id);
  const meta = getProviderCredentialMeta(id);

  res.json({
    valid: true,
    providerId: id,
    message: validation.message,
    discoveredModels: validation.discoveredModels ?? [],
    configured: meta.configured,
    hint: meta.hint,
    updatedAt: meta.updatedAt,
  });
});

app.delete('/api/providers/:id/key', (req, res) => {
  const { id } = req.params;
  if (!isProviderId(id)) {
    res.status(404).json({ error: `Unknown provider "${id}".` });
    return;
  }

  const removed = deleteProviderCredential(id);
  smartRouter.clearProviderCooldowns(id);
  res.json({ removed, providerId: id });
});

app.post('/api/chat/test', async (req, res) => {
  const parsed = TestChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  const { prompt, role, requireTools } = parsed.data;

  try {
    const result = await smartRouter.routeCompletion({
      role,
      requireTools,
      messages: [
        {
          role: 'system',
          content:
            'You are Forge Agent, a concise, accurate AI coding assistant. Respond directly and clearly.',
        },
        { role: 'user', content: prompt },
      ],
      tools: requireTools
        ? [
            {
              type: 'function',
              function: {
                name: 'get_workspace_info',
                description: 'Returns basic metadata about the active Forge Agent workspace.',
                parameters: {
                  type: 'object',
                  properties: {
                    includeEnv: { type: 'boolean' },
                  },
                },
              },
            },
          ]
        : undefined,
    });

    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Routed completion failed';
    res.status(502).json({ error: message });
  }
});

if (fs.existsSync(WEB_DIST_DIR)) {
  app.use(express.static(WEB_DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(WEB_DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(
    `Agent Brukk server listening on http://${HOST}:${PORT}${ACCESS_TOKEN ? ' (token-protected)' : ''}`,
  );
});
