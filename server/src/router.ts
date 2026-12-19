import type OpenAI from 'openai';
import { getSettings } from './core/settingsStore.js';
import { usageTracker } from './core/usageTracker.js';
import { getProviderCredential } from './keystore.js';
import {
  MODEL_CATALOG,
  type ModelDefinition,
  type ProviderId,
  type TaskRole,
  createOpenAIClient,
  getHttpStatus,
  sanitizeErrorMessage,
} from './providers.js';

const FAILOVER_STATUS_CODES = new Set([429, 402, 503, 401, 404, 400, 410]);
const DEFAULT_TRANSIENT_COOLDOWN_MS = 25_000;
const AUTH_COOLDOWN_MS = 300_000;
const BILLING_COOLDOWN_MS = 30 * 60 * 1000;
const MODEL_NOT_FOUND_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MAX_WAIT_CYCLE_MS = 40_000;
const MAX_WAIT_CYCLES = 2;

const PROVIDER_PRIORITY: Record<ProviderId, number> = {
  google: 1,
  groq: 2,
  nvidia: 3,
  huggingface: 3,
  openrouter: 5,
  ollama: 6,
};

export interface CooldownEntry {
  key: string;
  providerId: ProviderId;
  modelId: string;
  until: number;
  failedAt: number;
  statusCode: number;
  transient: boolean;
  reason: string;
}

export interface FailoverAttempt {
  providerId: ProviderId;
  modelId: string;
  status: 'success' | 'failed';
  statusCode?: number;
  error?: string;
  latencyMs: number;
}

export interface RouteCompletionInput {
  role: TaskRole;
  requireTools: boolean;
  requireVision?: boolean;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
  temperature?: number;
  maxTokens?: number;
  preferredModelKey?: string;
  pinnedModelKey?: string;
  fallbackOnPinnedRateLimit?: boolean;
  signal?: AbortSignal;
  onWait?: (info: { waitMs: number; cycle: number; reason: string }) => void;
}

export interface RouteCompletionOutput {
  content: string;
  toolCalls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[];
  providerId: ProviderId;
  modelId: string;
  displayName: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
  trace: FailoverAttempt[];
}

function parseRetryDelayMs(err: unknown, message: string, statusCode?: number): number {
  if (statusCode === 402) {
    return BILLING_COOLDOWN_MS;
  }

  if (statusCode === 404 || statusCode === 410) {
    return MODEL_NOT_FOUND_COOLDOWN_MS;
  }

  if (statusCode === 401 || statusCode === 400) {
    return AUTH_COOLDOWN_MS;
  }

  if (statusCode === 429) {
    return getSettings().rateLimitCooldownSec * 1000;
  }

  // Check retry-after header if present on SDK error
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    const headers = record.headers as Record<string, unknown> | { get?: (k: string) => string | null } | undefined;
    let retryAfterRaw: string | null = null;
    if (headers && typeof (headers as { get?: unknown }).get === 'function') {
      retryAfterRaw = (headers as { get: (k: string) => string | null }).get('retry-after');
    } else if (headers && typeof headers === 'object') {
      const val = (headers as Record<string, unknown>)['retry-after'];
      if (typeof val === 'string' || typeof val === 'number') {
        retryAfterRaw = String(val);
      }
    }
    if (retryAfterRaw) {
      const secs = Number(retryAfterRaw);
      if (!Number.isNaN(secs) && secs > 0) {
        return Math.min(Math.max(Math.ceil(secs * 1000), 1000), 120_000);
      }
    }
  }

  // Regex-match "try again in 21s" or "try again in 12.5s"
  const match = message.match(/try again in (\d+(?:\.\d+)?)s/i);
  if (match) {
    const secs = Number(match[1]);
    if (!Number.isNaN(secs) && secs > 0) {
      return Math.min(Math.max(Math.ceil(secs * 1000), 1000), 120_000);
    }
  }

  return DEFAULT_TRANSIENT_COOLDOWN_MS;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class SmartModelRouter {
  private cooldowns = new Map<string, CooldownEntry>();

  private modelKey(providerId: ProviderId, modelId: string): string {
    return `${providerId}:${modelId}`;
  }

  private pruneExpiredCooldowns(): void {
    const now = Date.now();
    for (const [key, entry] of this.cooldowns.entries()) {
      if (entry.until <= now) {
        this.cooldowns.delete(key);
      }
    }
  }

  public putOnCooldown(
    providerId: ProviderId,
    modelId: string,
    statusCode: number,
    reason: string,
    err?: unknown,
  ): void {
    const transient = statusCode === 429 || statusCode === 503;
    const duration = parseRetryDelayMs(err, reason, statusCode);
    const now = Date.now();

    // Billing / credit exhaustion (402) affects the entire provider, not just one model.
    if (statusCode === 402) {
      const providerModels = MODEL_CATALOG.filter((m) => m.providerId === providerId);
      const modelIds = new Set<string>([modelId, ...providerModels.map((m) => m.id)]);
      for (const id of modelIds) {
        const key = this.modelKey(providerId, id);
        this.cooldowns.set(key, {
          key,
          providerId,
          modelId: id,
          until: now + duration,
          failedAt: now,
          statusCode,
          transient,
          reason,
        });
      }
      return;
    }

    const key = this.modelKey(providerId, modelId);
    this.cooldowns.set(key, {
      key,
      providerId,
      modelId,
      until: now + duration,
      failedAt: now,
      statusCode,
      transient,
      reason,
    });
  }

  public clearProviderCooldowns(providerId: ProviderId): void {
    for (const [key, entry] of this.cooldowns.entries()) {
      if (entry.providerId === providerId) {
        this.cooldowns.delete(key);
      }
    }
  }

  public getCooldowns(): CooldownEntry[] {
    this.pruneExpiredCooldowns();
    return Array.from(this.cooldowns.values());
  }

  public getCandidates(
    role: TaskRole,
    requireTools: boolean,
    preferredModelKey?: string,
    requireVision = false,
  ): ModelDefinition[] {
    this.pruneExpiredCooldowns();

    return MODEL_CATALOG.filter((model) => {
      if (role === 'utility' && model.providerId === 'openrouter') return false;
      if (!model.roles.includes(role)) return false;
      if (requireTools && !model.supportsTools) return false;
      if (requireVision && !model.supportsVision) return false;

      const cred = getProviderCredential(model.providerId);
      if (!cred) return false;

      const key = this.modelKey(model.providerId, model.id);
      if (this.cooldowns.has(key)) return false;

      return true;
    }).sort((a, b) => {
      if (preferredModelKey) {
        const aPref = this.modelKey(a.providerId, a.id) === preferredModelKey ? 0 : 1;
        const bPref = this.modelKey(b.providerId, b.id) === preferredModelKey ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
      }
      const aPressure = usageTracker.isModelUnderPressure(a.providerId, a.id) ? 1 : 0;
      const bPressure = usageTracker.isModelUnderPressure(b.providerId, b.id) ? 1 : 0;
      if (aPressure !== bPressure) return aPressure - bPressure;
      const pDiff =
        (PROVIDER_PRIORITY[a.providerId] ?? 99) - (PROVIDER_PRIORITY[b.providerId] ?? 99);
      if (pDiff !== 0) return pDiff;
      return a.priority - b.priority;
    });
  }

  private findShortestTransientWaitMs(
    role: TaskRole,
    requireTools: boolean,
    requireVision = false,
  ): number | null {
    this.pruneExpiredCooldowns();
    const now = Date.now();
    let shortest: number | null = null;

    for (const model of MODEL_CATALOG) {
      if (role === 'utility' && model.providerId === 'openrouter') continue;
      if (!model.roles.includes(role)) continue;
      if (requireTools && !model.supportsTools) continue;
      if (requireVision && !model.supportsVision) continue;
      if (!getProviderCredential(model.providerId)) continue;

      const cd = this.cooldowns.get(this.modelKey(model.providerId, model.id));
      if (!cd || !cd.transient) continue;

      const remaining = cd.until - now;
      if (remaining > 0 && (shortest === null || remaining < shortest)) {
        shortest = remaining;
      }
    }

    return shortest;
  }

  private getLeastRecentlyFailedVisionCandidate(
    role: TaskRole,
    requireTools: boolean,
  ): ModelDefinition | null {
    let best: { model: ModelDefinition; failedAt: number } | null = null;
    for (const model of MODEL_CATALOG) {
      if (role === 'utility' && model.providerId === 'openrouter') continue;
      if (!model.roles.includes(role)) continue;
      if (requireTools && !model.supportsTools) continue;
      if (!model.supportsVision) continue;
      if (!getProviderCredential(model.providerId)) continue;

      const cd = this.cooldowns.get(this.modelKey(model.providerId, model.id));
      if (!cd) continue;
      if (cd.statusCode === 401 || cd.statusCode === 402 || cd.statusCode === 404 || cd.statusCode === 410) continue;

      if (!best || cd.failedAt < best.failedAt) {
        best = { model, failedAt: cd.failedAt };
      }
    }
    return best?.model ?? null;
  }

  public async routeCompletion(input: RouteCompletionInput): Promise<RouteCompletionOutput> {
    const trace: FailoverAttempt[] = [];
    let retriedStaleVision = false;
    const basePayload: Omit<OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, 'model'> = {
      messages: input.messages,
      temperature: input.temperature ?? 0.2,
      max_tokens: input.maxTokens ?? 1024,
      ...(input.requireTools && input.tools && input.tools.length > 0
        ? { tools: input.tools, tool_choice: 'auto' as const }
        : {}),
    };

    for (let waitCycle = 0; waitCycle <= MAX_WAIT_CYCLES; waitCycle++) {
      if (input.signal?.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }

      const pinnedKey =
        input.pinnedModelKey && input.pinnedModelKey !== 'auto'
          ? input.pinnedModelKey
          : undefined;
      const allowFallback = input.fallbackOnPinnedRateLimit ?? true;

      let candidates = this.getCandidates(
        input.role,
        input.requireTools,
        pinnedKey ?? input.preferredModelKey,
        input.requireVision ?? false,
      );

      if (pinnedKey) {
        const pinnedModel = MODEL_CATALOG.find(
          (m) =>
            this.modelKey(m.providerId, m.id) === pinnedKey &&
            (!input.requireTools || m.supportsTools) &&
            (!input.requireVision || m.supportsVision) &&
            Boolean(getProviderCredential(m.providerId)),
        );
        if (pinnedModel && !this.cooldowns.has(pinnedKey)) {
          const rest = candidates.filter((c) => this.modelKey(c.providerId, c.id) !== pinnedKey);
          candidates = allowFallback ? [pinnedModel, ...rest] : [pinnedModel];
        } else if (!allowFallback) {
          throw new Error(
            `Pinned model "${pinnedKey}" is unavailable, on cooldown, or lacks required capabilities.`,
          );
        }
      }

      if (candidates.length === 0) {
        if (input.requireVision && !retriedStaleVision) {
          const fallbackVision = this.getLeastRecentlyFailedVisionCandidate(
            input.role,
            input.requireTools,
          );
          if (fallbackVision) {
            retriedStaleVision = true;
            candidates = [fallbackVision];
          }
        }
      }

      if (candidates.length === 0) {
        const shortestWait = this.findShortestTransientWaitMs(
          input.role,
          input.requireTools,
          input.requireVision ?? false,
        );
        if (shortestWait !== null && shortestWait <= MAX_WAIT_CYCLE_MS && waitCycle < MAX_WAIT_CYCLES) {
          const waitMs = shortestWait + 1000;
          input.onWait?.({
            waitMs,
            cycle: waitCycle + 1,
            reason: `All candidates on transient rate-limit cooldown; waiting ${Math.ceil(waitMs / 1000)}s`,
          });
          await sleepWithSignal(waitMs, input.signal);
          continue;
        }

        if (trace.length > 0) {
          const summary = trace
            .map((t) => `${t.providerId}:${t.modelId} (${t.statusCode ?? 'ERR'}: ${t.error})`)
            .join(' -> ');
          throw new Error(`All candidate models failed. Trace: ${summary}`);
        }

        throw new Error(
          `No active models available for role="${input.role}"${input.requireTools ? ' with tool-calling support' : ''}. Add and validate at least one provider in Model Settings.`,
        );
      }

      for (const candidate of candidates) {
        if (input.signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        if (this.cooldowns.has(this.modelKey(candidate.providerId, candidate.id))) {
          continue;
        }

        const credential = getProviderCredential(candidate.providerId);
        if (!credential) continue;

        const client = createOpenAIClient(candidate.providerId, credential);
        const startedAt = Date.now();

        try {
          const { data: completion, response } = await client.chat.completions
            .create(
              {
                ...basePayload,
                model: candidate.id,
              },
              { signal: input.signal },
            )
            .withResponse();

          usageTracker.ingestProviderHeaders(
            candidate.providerId,
            candidate.id,
            response.headers,
          );
          usageTracker.recordModelRequest({
            providerId: candidate.providerId,
            modelId: candidate.id,
            ok: true,
            promptTokens: completion.usage?.prompt_tokens,
            completionTokens: completion.usage?.completion_tokens,
          });
          if (candidate.providerId === 'openrouter') {
            void usageTracker.pollOpenRouterUsage(false);
          }

          const choice = completion.choices[0];
          const latencyMs = Date.now() - startedAt;

          trace.push({
            providerId: candidate.providerId,
            modelId: candidate.id,
            status: 'success',
            latencyMs,
          });

          return {
            content: choice?.message?.content ?? '',
            toolCalls: choice?.message?.tool_calls ?? [],
            providerId: candidate.providerId,
            modelId: candidate.id,
            displayName: candidate.displayName,
            usage: completion.usage
              ? {
                  promptTokens: completion.usage.prompt_tokens,
                  completionTokens: completion.usage.completion_tokens,
                  totalTokens: completion.usage.total_tokens,
                }
              : null,
            trace,
          };
        } catch (err: unknown) {
          if ((err as Error)?.name === 'AbortError' || input.signal?.aborted) {
            throw err;
          }

          const latencyMs = Date.now() - startedAt;
          const statusCode = getHttpStatus(err);
          const message = sanitizeErrorMessage(
            err,
            candidate.providerId === 'ollama' ? undefined : credential,
          );
          const errHeaders =
            err && typeof err === 'object'
              ? ((err as { headers?: Headers | Record<string, unknown> }).headers ?? undefined)
              : undefined;
          usageTracker.ingestProviderHeaders(candidate.providerId, candidate.id, errHeaders);

          trace.push({
            providerId: candidate.providerId,
            modelId: candidate.id,
            status: 'failed',
            statusCode,
            error: message,
            latencyMs,
          });

          const effectiveStatus =
            statusCode !== undefined && FAILOVER_STATUS_CODES.has(statusCode)
              ? statusCode
              : (statusCode ?? 503);
          this.putOnCooldown(candidate.providerId, candidate.id, effectiveStatus, message, err);
          const cd = this.cooldowns.get(this.modelKey(candidate.providerId, candidate.id));
          usageTracker.recordModelRequest({
            providerId: candidate.providerId,
            modelId: candidate.id,
            ok: false,
            statusCode: effectiveStatus,
            cooldownUntil: cd?.until ?? null,
          });

          if (pinnedKey && !allowFallback) {
            throw new Error(`Pinned model ${pinnedKey} failed (${effectiveStatus}): ${message}`);
          }
          continue;
        }
      }

      // All candidates tried in this cycle failed; check if we can wait for a transient cooldown
      const shortestWait = this.findShortestTransientWaitMs(
        input.role,
        input.requireTools,
        input.requireVision ?? false,
      );
      if (shortestWait !== null && shortestWait <= MAX_WAIT_CYCLE_MS && waitCycle < MAX_WAIT_CYCLES) {
        const waitMs = shortestWait + 1000;
        input.onWait?.({
          waitMs,
          cycle: waitCycle + 1,
          reason: `All candidates rate-limited; waiting ${Math.ceil(waitMs / 1000)}s before retry`,
        });
        await sleepWithSignal(waitMs, input.signal);
        continue;
      }

      break;
    }

    const summary = trace
      .map((t) => `${t.providerId}:${t.modelId} (${t.statusCode ?? 'ERR'}: ${t.error})`)
      .join(' -> ');

    throw new Error(`All candidate models failed. Trace: ${summary}`);
  }
}

export const smartRouter = new SmartModelRouter();
