import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import cors from 'cors';
import express from 'express';
import { z } from 'zod';
import { resolveCommandApproval } from './core/approvalGate.js';
import { revertCheckpoint } from './core/checkpointStore.js';
import { runAgentLoop } from './core/loop.js';
import {
  deleteSessionById,
  getSessionById,
  listSessions,
  saveSession,
} from './core/sessionStore.js';
import {
  UpdateSettingsSchema,
  getSettings,
  updateSettings,
} from './core/settingsStore.js';
import { discoverSkills } from './core/skills.js';
import { usageTracker } from './core/usageTracker.js';
import {
  GuardrailError,
  getWorkspaceRoot,
  listWorkspaceTree,
  resolveSafePath,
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
import { mcpManager } from './mcp/mcpManager.js';
import { listRecentTraces, readTraceById } from './telemetry/tracer.js';
import { getActivePlan } from './tools/planStore.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..', '..');
const WEB_DIST_DIR = path.resolve(APP_ROOT, 'web', 'dist');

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
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-brukk-token', 'x-cinder-token'],
  }),
);
app.use(express.json({ limit: '8mb' }));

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

const SaveSessionSchema = z.object({
  id: z.string().trim().min(4).max(80).optional(),
  title: z.string().trim().min(1).max(120),
  workspacePath: z.string().trim().min(1).max(1024),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(32000),
      }),
    )
    .max(50),
  streamItems: z.array(z.unknown()).max(250),
});

const ApproveCommandSchema = z.object({
  approvalId: z.string().trim().min(4).max(80),
  approved: z.boolean(),
});

const AgentRunSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required').max(32000),
  mode: z.enum(['plan', 'build']).default('plan'),
  maxSteps: z.number().int().min(1).max(40).optional(),
  selectedModel: z.string().max(120).optional(),
  economyMode: z.boolean().optional(),
  images: z
    .array(
      z.object({
        dataUrl: z
          .string()
          .regex(/^data:image\/(png|jpeg|jpg|webp);base64,/i, 'Only PNG/JPG/WebP base64 images are supported')
          .max(6_000_000, 'Image exceeds 4MB limit'),
        name: z.string().max(120).optional(),
      }),
    )
    .max(3)
    .optional(),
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
    void mcpManager.reload();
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

app.get('/api/mcp/status', async (_req, res) => {
  await mcpManager.ensureInitialized();
  res.json(mcpManager.getStatus());
});

app.post('/api/mcp/reload', async (_req, res) => {
  await mcpManager.reload();
  res.json(mcpManager.getStatus());
});

const McpConfigPayloadSchema = z.object({
  mcpServers: z
    .record(
      z.object({
        command: z.string().min(1),
        args: z.array(z.string()).default([]),
        env: z.record(z.string()).optional(),
        disabled: z.boolean().default(false),
        readOnly: z.boolean().default(false),
      }),
    )
    .default({}),
});

const HooksConfigPayloadSchema = z.object({
  postEdit: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        command: z.string().trim().min(1).max(500),
        match: z.string().optional(),
        timeoutMs: z.number().int().min(1000).max(60_000).default(30_000),
      }),
    )
    .max(10)
    .default([]),
});

const RulesPayloadSchema = z.object({
  content: z.string().max(16000),
});

app.get('/api/settings', (_req, res) => {
  res.json({ settings: getSettings() });
});

app.put('/api/settings', (req, res) => {
  const parsed = UpdateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings payload' });
    return;
  }
  res.json({ settings: updateSettings(parsed.data) });
});

app.get('/api/config/mcp', (_req, res) => {
  const wsPath = path.join(getWorkspaceRoot(), '.forge', 'mcp.json');
  const appPath = path.join(APP_ROOT, '.forge', 'mcp.json');
  const target = fs.existsSync(wsPath) ? wsPath : fs.existsSync(appPath) ? appPath : null;
  if (!target) {
    res.json({ config: { mcpServers: {} }, path: wsPath });
    return;
  }
  try {
    res.json({ config: JSON.parse(fs.readFileSync(target, 'utf8')), path: target });
  } catch {
    res.json({ config: { mcpServers: {} }, path: target });
  }
});

app.put('/api/config/mcp', async (req, res) => {
  const parsed = McpConfigPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid mcp.json' });
    return;
  }
  const forgeDir = path.join(getWorkspaceRoot(), '.forge');
  if (!fs.existsSync(forgeDir)) fs.mkdirSync(forgeDir, { recursive: true });
  const target = path.join(forgeDir, 'mcp.json');
  fs.writeFileSync(target, JSON.stringify(parsed.data, null, 2), 'utf8');
  await mcpManager.reload();
  res.json({ config: parsed.data, status: mcpManager.getStatus() });
});

app.get('/api/config/hooks', (_req, res) => {
  const target = path.join(getWorkspaceRoot(), '.forge', 'hooks.json');
  if (!fs.existsSync(target)) {
    res.json({ config: { postEdit: [] }, path: target });
    return;
  }
  try {
    res.json({ config: JSON.parse(fs.readFileSync(target, 'utf8')), path: target });
  } catch {
    res.json({ config: { postEdit: [] }, path: target });
  }
});

app.put('/api/config/hooks', (req, res) => {
  const parsed = HooksConfigPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid hooks.json' });
    return;
  }
  const forgeDir = path.join(getWorkspaceRoot(), '.forge');
  if (!fs.existsSync(forgeDir)) fs.mkdirSync(forgeDir, { recursive: true });
  const target = path.join(forgeDir, 'hooks.json');
  fs.writeFileSync(target, JSON.stringify(parsed.data, null, 2), 'utf8');
  res.json({ config: parsed.data });
});

app.get('/api/config/rules', (req, res) => {
  try {
    const ws = typeof req.query.workspace === 'string' && req.query.workspace.trim()
      ? req.query.workspace.trim()
      : null;
    if (ws && path.resolve(ws).toLowerCase() !== path.resolve(getWorkspaceRoot()).toLowerCase()) {
      setWorkspaceRoot(ws);
    }
    const { absolutePath } = resolveSafePath('BRUKK.md');
    const content =
      fs.existsSync(absolutePath) && fs.lstatSync(absolutePath).isFile()
        ? fs.readFileSync(absolutePath, 'utf8')
        : '';
    res.json({ content, path: absolutePath });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read BRUKK.md' });
  }
});

app.put('/api/config/rules', (req, res) => {
  const parsed = RulesPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid rules payload' });
    return;
  }
  try {
    const { absolutePath } = resolveSafePath('BRUKK.md');
    fs.writeFileSync(absolutePath, parsed.data.content, 'utf8');
    res.json({ content: parsed.data.content, path: absolutePath });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write BRUKK.md' });
  }
});

app.get('/api/git/status', async (_req, res) => {
  const root = getWorkspaceRoot();
  try {
    const [{ stdout: branchOut }, { stdout: statusOut }] = await Promise.all([
      execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, timeout: 3000 }),
      execFileAsync('git', ['status', '--porcelain'], { cwd: root, timeout: 3000 }),
    ]);
    const branch = branchOut.trim();
    const dirtyCount = statusOut
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0).length;
    res.json({ isGitRepo: true, branch, dirtyCount });
  } catch {
    res.json({ isGitRepo: false, branch: null, dirtyCount: 0 });
  }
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

app.get('/api/sessions', (req, res) => {
  const workspace =
    typeof req.query.workspace === 'string' && req.query.workspace.trim()
      ? req.query.workspace.trim()
      : undefined;
  res.json({ sessions: listSessions(workspace) });
});

app.get('/api/sessions/:id', (req, res) => {
  try {
    const session = getSessionById(req.params.id);
    if (!session) {
      res.status(404).json({ error: `Session "${req.params.id}" not found.` });
      return;
    }
    res.json({ session });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid session id' });
  }
});

app.post('/api/sessions', (req, res) => {
  const parsed = SaveSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid session payload' });
    return;
  }
  try {
    const session = saveSession(parsed.data);
    res.json({ session });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save session' });
  }
});

app.delete('/api/sessions/:id', (req, res) => {
  try {
    const deleted = deleteSessionById(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: `Session "${req.params.id}" not found.` });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid session id' });
  }
});

app.post('/api/checkpoints/:id/revert', (req, res) => {
  try {
    const result = revertCheckpoint(req.params.id);
    res.json({
      ...result,
      tree: listWorkspaceTree(3),
    });
  } catch (err: unknown) {
    const status = err instanceof GuardrailError ? 400 : 404;
    res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to revert checkpoint' });
  }
});

app.post('/api/agent/approve', (req, res) => {
  const parsed = ApproveCommandSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid approval payload' });
    return;
  }
  const resolved = resolveCommandApproval(parsed.data.approvalId, parsed.data.approved);
  if (!resolved) {
    res.status(404).json({ error: 'Approval request not found or already resolved.' });
    return;
  }
  res.json({ ok: true, approvalId: parsed.data.approvalId, approved: parsed.data.approved });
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
        selectedModel: parsed.data.selectedModel,
        economyMode: parsed.data.economyMode,
        images: parsed.data.images,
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

app.get('/api/usage', (_req, res) => {
  res.json(usageTracker.getUsageSnapshot(smartRouter.getCooldowns()));
});

app.post('/api/usage/refresh', async (_req, res) => {
  await usageTracker.pollOpenRouterUsage(true);
  res.json(usageTracker.getUsageSnapshot(smartRouter.getCooldowns()));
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
  void usageTracker.pollOpenRouterUsage(true);
  console.log(
    `Agent Brukk server listening on http://${HOST}:${PORT}${ACCESS_TOKEN ? ' (token-protected)' : ''}`,
  );
});
