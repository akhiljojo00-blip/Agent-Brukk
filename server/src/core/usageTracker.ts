import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getProviderCredential, getProviderCredentialMeta } from '../keystore.js';
import {
  MODEL_CATALOG,
  type ProviderId,
  PROVIDERS,
} from '../providers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORGE_DIR = path.resolve(__dirname, '..', '..', '..', '.forge');
const USAGE_PATH = path.join(FORGE_DIR, 'usage.json');

export type ModelHealthStatus = 'healthy' | 'cooldown' | 'exhausted' | 'unavailable';
export type TelemetrySource = 'live' | 'estimated';

export interface ModelUsageRecord {
  key: string; // providerId:modelId
  providerId: ProviderId;
  modelId: string;
  requestsToday: number;
  promptTokensToday: number;
  completionTokensToday: number;
  lastStatus: ModelHealthStatus;
  cooldownUntil: number | null;
  telemetrySource: TelemetrySource;
  limitRequests: number | null;
  remainingRequests: number | null;
  resetRequests: string | null;
  limitTokens: number | null;
  remainingTokens: number | null;
  resetTokens: string | null;
  updatedAt: string;
}

export interface OpenRouterKeyTelemetry {
  usageDaily: number | null;
  limit: number | null;
  limitRemaining: number | null;
  limitReset: string | null;
  isFreeTier: boolean | null;
  fetchedAt: string | null;
  telemetrySource: TelemetrySource;
}

interface PersistedUsageState {
  dateUtc: string;
  models: Record<string, ModelUsageRecord>;
  openrouterKey: OpenRouterKeyTelemetry;
}

export interface CooldownInfo {
  key: string;
  until: number;
  statusCode: number;
  reason: string;
}

export interface CapacitySummary {
  healthyModels: number;
  totalConfiguredModels: number;
  estimatedRemainingBuilds: number;
  status: 'high' | 'medium' | 'low' | 'critical';
}

export interface UsageApiResponse {
  dateUtc: string;
  capacitySummary: CapacitySummary;
  providers: Array<{
    providerId: ProviderId;
    name: string;
    configured: boolean;
    requestsToday: number;
    tokensToday: number;
    telemetrySource: TelemetrySource;
    openrouterKey?: OpenRouterKeyTelemetry;
    models: Array<{
      key: string;
      modelId: string;
      displayName: string;
      supportsVision: boolean;
      supportsTools: boolean;
      requestsToday: number;
      promptTokensToday: number;
      completionTokensToday: number;
      lastStatus: ModelHealthStatus;
      cooldownUntil: number | null;
      cooldownRemainingSec: number;
      telemetrySource: TelemetrySource;
      limitRequests: number | null;
      remainingRequests: number | null;
      resetRequests: string | null;
      limitTokens: number | null;
      remainingTokens: number | null;
      resetTokens: string | null;
    }>;
  }>;
}

function currentUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyState(): PersistedUsageState {
  return {
    dateUtc: currentUtcDate(),
    models: {},
    openrouterKey: {
      usageDaily: null,
      limit: null,
      limitRemaining: null,
      limitReset: null,
      isFreeTier: null,
      fetchedAt: null,
      telemetrySource: 'estimated',
    },
  };
}

export type HeaderLike = { get(name: string): string | null } | Record<string, unknown>;

function readHeader(
  headers: HeaderLike | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  if (typeof (headers as { get?: unknown }).get === 'function') {
    return (headers as { get(name: string): string | null }).get(name);
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === lower && (typeof v === 'string' || typeof v === 'number')) {
      return String(v);
    }
  }
  return null;
}

function parseIntOrNull(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : null;
}

class UsageTracker {
  private state: PersistedUsageState;
  private lastOpenRouterPollMs = 0;

  constructor() {
    this.state = this.loadFromDisk();
    this.ensureTodayUtc();
  }

  private loadFromDisk(): PersistedUsageState {
    if (!fs.existsSync(USAGE_PATH)) {
      return createEmptyState();
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(USAGE_PATH, 'utf8')) as PersistedUsageState;
      if (!parsed || typeof parsed !== 'object' || !parsed.models) {
        return createEmptyState();
      }
      return {
        dateUtc: parsed.dateUtc || currentUtcDate(),
        models: parsed.models ?? {},
        openrouterKey: parsed.openrouterKey ?? createEmptyState().openrouterKey,
      };
    } catch {
      return createEmptyState();
    }
  }

  private saveToDisk(): void {
    try {
      if (!fs.existsSync(FORGE_DIR)) {
        fs.mkdirSync(FORGE_DIR, { recursive: true });
      }
      const tmp = `${USAGE_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, USAGE_PATH);
    } catch {
      // Never crash agent execution on telemetry write failure
    }
  }

  private ensureTodayUtc(): void {
    const today = currentUtcDate();
    if (this.state.dateUtc === today) return;

    this.state.dateUtc = today;
    for (const rec of Object.values(this.state.models)) {
      rec.requestsToday = 0;
      rec.promptTokensToday = 0;
      rec.completionTokensToday = 0;
      rec.remainingRequests = rec.limitRequests;
      rec.remainingTokens = rec.limitTokens;
      if (rec.lastStatus === 'exhausted') {
        rec.lastStatus = 'healthy';
      }
    }
    this.saveToDisk();
  }

  private getOrCreateModel(providerId: ProviderId, modelId: string): ModelUsageRecord {
    this.ensureTodayUtc();
    const key = `${providerId}:${modelId}`;
    let rec = this.state.models[key];
    if (!rec) {
      rec = {
        key,
        providerId,
        modelId,
        requestsToday: 0,
        promptTokensToday: 0,
        completionTokensToday: 0,
        lastStatus: 'healthy',
        cooldownUntil: null,
        telemetrySource: 'estimated',
        limitRequests: null,
        remainingRequests: null,
        resetRequests: null,
        limitTokens: null,
        remainingTokens: null,
        resetTokens: null,
        updatedAt: new Date().toISOString(),
      };
      this.state.models[key] = rec;
    }
    return rec;
  }

  public ingestProviderHeaders(
    providerId: ProviderId,
    modelId: string,
    headers: HeaderLike | undefined,
  ): void {
    if (!headers) return;
    const limitReq = parseIntOrNull(readHeader(headers, 'x-ratelimit-limit-requests'));
    const remReq = parseIntOrNull(readHeader(headers, 'x-ratelimit-remaining-requests'));
    const resetReq = readHeader(headers, 'x-ratelimit-reset-requests');
    const limitTok = parseIntOrNull(readHeader(headers, 'x-ratelimit-limit-tokens'));
    const remTok = parseIntOrNull(readHeader(headers, 'x-ratelimit-remaining-tokens'));
    const resetTok = readHeader(headers, 'x-ratelimit-reset-tokens');

    if (
      limitReq === null &&
      remReq === null &&
      limitTok === null &&
      remTok === null &&
      !resetReq &&
      !resetTok
    ) {
      return;
    }

    const rec = this.getOrCreateModel(providerId, modelId);
    if (limitReq !== null) rec.limitRequests = limitReq;
    if (remReq !== null) rec.remainingRequests = remReq;
    if (resetReq) rec.resetRequests = resetReq;
    if (limitTok !== null) rec.limitTokens = limitTok;
    if (remTok !== null) rec.remainingTokens = remTok;
    if (resetTok) rec.resetTokens = resetTok;
    rec.telemetrySource = 'live';
    rec.updatedAt = new Date().toISOString();
    this.saveToDisk();
  }

  public recordModelRequest(input: {
    providerId: ProviderId;
    modelId: string;
    ok: boolean;
    statusCode?: number;
    promptTokens?: number;
    completionTokens?: number;
    cooldownUntil?: number | null;
  }): void {
    const rec = this.getOrCreateModel(input.providerId, input.modelId);
    rec.requestsToday += 1;
    if (input.promptTokens && input.promptTokens > 0) {
      rec.promptTokensToday += input.promptTokens;
    }
    if (input.completionTokens && input.completionTokens > 0) {
      rec.completionTokensToday += input.completionTokens;
    }

    if (input.ok) {
      rec.lastStatus = 'healthy';
      rec.cooldownUntil = null;
    } else if (input.statusCode === 402) {
      rec.lastStatus = 'exhausted';
      rec.cooldownUntil = input.cooldownUntil ?? null;
    } else if (input.statusCode === 404 || input.statusCode === 410 || input.statusCode === 401) {
      rec.lastStatus = 'unavailable';
      rec.cooldownUntil = input.cooldownUntil ?? null;
    } else {
      rec.lastStatus = 'cooldown';
      rec.cooldownUntil = input.cooldownUntil ?? null;
    }

    rec.updatedAt = new Date().toISOString();
    this.saveToDisk();
  }

  public async pollOpenRouterUsage(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastOpenRouterPollMs < 60_000) {
      return;
    }
    const key = getProviderCredential('openrouter');
    if (!key) return;

    this.lastOpenRouterPollMs = now;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('https://openrouter.ai/api/v1/key', {
        headers: { Authorization: `Bearer ${key}` },
        signal: controller.signal,
      });
      if (!res.ok) return;
      const body = (await res.json()) as {
        data?: {
          usage_daily?: number | null;
          limit?: number | null;
          limit_remaining?: number | null;
          limit_reset?: string | null;
          is_free_tier?: boolean | null;
        };
      };
      if (body?.data) {
        this.state.openrouterKey = {
          usageDaily: typeof body.data.usage_daily === 'number' ? body.data.usage_daily : null,
          limit: typeof body.data.limit === 'number' ? body.data.limit : null,
          limitRemaining:
            typeof body.data.limit_remaining === 'number' ? body.data.limit_remaining : null,
          limitReset: typeof body.data.limit_reset === 'string' ? body.data.limit_reset : null,
          isFreeTier: typeof body.data.is_free_tier === 'boolean' ? body.data.is_free_tier : null,
          fetchedAt: new Date().toISOString(),
          telemetrySource: 'live',
        };
        this.saveToDisk();
      }
    } catch {
      // Never fail a user run if OpenRouter key poll fails
    } finally {
      clearTimeout(timer);
    }
  }

  public isModelUnderPressure(providerId: ProviderId, modelId: string): boolean {
    this.ensureTodayUtc();
    const rec = this.state.models[`${providerId}:${modelId}`];
    if (!rec) return false;
    if (rec.remainingRequests !== null && rec.remainingRequests < 5) return true;
    if (rec.remainingTokens !== null && rec.remainingTokens < 1500) return true;
    return false;
  }

  public getUsageSnapshot(cooldowns: CooldownInfo[]): UsageApiResponse {
    this.ensureTodayUtc();
    const now = Date.now();
    const cdMap = new Map(cooldowns.map((c) => [c.key, c]));

    let healthyModels = 0;
    let totalConfiguredModels = 0;
    let remainingReqPool = 0;

    const providerList = (Object.keys(PROVIDERS) as ProviderId[]).map((providerId) => {
      const def = PROVIDERS[providerId];
      const meta = getProviderCredentialMeta(providerId);
      const catalogModels = MODEL_CATALOG.filter((m) => m.providerId === providerId);

      let providerRequests = 0;
      let providerTokens = 0;
      let providerSource: TelemetrySource =
        providerId === 'openrouter' && this.state.openrouterKey.telemetrySource === 'live'
          ? 'live'
          : 'estimated';

      const models = catalogModels.map((m) => {
        const key = `${providerId}:${m.id}`;
        const rec = this.state.models[key];
        const cd = cdMap.get(key);

        let status: ModelHealthStatus = 'healthy';
        let cooldownUntil: number | null = null;
        let cooldownRemainingSec = 0;

        if (!meta.configured) {
          status = 'unavailable';
        } else if (cd && cd.until > now) {
          cooldownUntil = cd.until;
          cooldownRemainingSec = Math.ceil((cd.until - now) / 1000);
          if (cd.statusCode === 402) status = 'exhausted';
          else if (cd.statusCode === 401 || cd.statusCode === 404 || cd.statusCode === 410) {
            status = 'unavailable';
          } else {
            status = 'cooldown';
          }
        } else if (rec?.lastStatus === 'exhausted') {
          status = 'exhausted';
        }

        if (meta.configured) {
          totalConfiguredModels += 1;
          if (status === 'healthy') {
            healthyModels += 1;
            const rem = rec?.remainingRequests;
            remainingReqPool += rem !== null && rem !== undefined ? rem : 30;
          }
        }

        const reqs = rec?.requestsToday ?? 0;
        const pTok = rec?.promptTokensToday ?? 0;
        const cTok = rec?.completionTokensToday ?? 0;
        providerRequests += reqs;
        providerTokens += pTok + cTok;
        if (rec?.telemetrySource === 'live') {
          providerSource = 'live';
        }

        return {
          key,
          modelId: m.id,
          displayName: m.displayName,
          supportsVision: Boolean(m.supportsVision),
          supportsTools: m.supportsTools,
          requestsToday: reqs,
          promptTokensToday: pTok,
          completionTokensToday: cTok,
          lastStatus: status,
          cooldownUntil,
          cooldownRemainingSec,
          telemetrySource: rec?.telemetrySource ?? 'estimated',
          limitRequests: rec?.limitRequests ?? null,
          remainingRequests: rec?.remainingRequests ?? null,
          resetRequests: rec?.resetRequests ?? null,
          limitTokens: rec?.limitTokens ?? null,
          remainingTokens: rec?.remainingTokens ?? null,
          resetTokens: rec?.resetTokens ?? null,
        };
      });

      return {
        providerId,
        name: def.name,
        configured: meta.configured,
        requestsToday: providerRequests,
        tokensToday: providerTokens,
        telemetrySource: providerSource,
        ...(providerId === 'openrouter' ? { openrouterKey: this.state.openrouterKey } : {}),
        models,
      };
    });

    const estimatedRemainingBuilds = Math.max(0, Math.floor(remainingReqPool / 6));
    let status: CapacitySummary['status'] = 'high';
    if (healthyModels === 0) {
      status = 'critical';
    } else if (healthyModels <= 2 || estimatedRemainingBuilds < 3) {
      status = 'low';
    } else if (healthyModels <= 4 || estimatedRemainingBuilds < 8) {
      status = 'medium';
    }

    return {
      dateUtc: this.state.dateUtc,
      capacitySummary: {
        healthyModels,
        totalConfiguredModels,
        estimatedRemainingBuilds,
        status,
      },
      providers: providerList,
    };
  }
}

export const usageTracker = new UsageTracker();
