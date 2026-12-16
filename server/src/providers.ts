import OpenAI from 'openai';

export type ProviderId = 'google' | 'nvidia' | 'groq' | 'openrouter' | 'ollama';
export type TaskRole = 'architect' | 'code' | 'fast';

export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  description: string;
  baseURL: string;
  requiresKey: boolean;
  defaultCredential?: string;
  keyPlaceholder: string;
  docsUrl: string;
}

export interface ModelDefinition {
  id: string;
  providerId: ProviderId;
  displayName: string;
  roles: TaskRole[];
  supportsTools: boolean;
  contextWindow: number;
  priority: number;
}

export const PROVIDERS: Record<ProviderId, ProviderDefinition> = {
  google: {
    id: 'google',
    name: 'Google AI Studio',
    description: 'Gemini 2.5 Pro & Flash via OpenAI-compatible endpoint',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    requiresKey: true,
    keyPlaceholder: 'AIzaSy...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    description: 'Ultra-low-latency Llama 3.3 & 3.1 inference',
    baseURL: 'https://api.groq.com/openai/v1',
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    docsUrl: 'https://console.groq.com/keys',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (Free)',
    description: 'Free-tier community models (Gemini, Qwen Coder, Llama)',
    baseURL: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    keyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
  },
  nvidia: {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    description: 'Hosted DeepSeek R1, Qwen 2.5 Coder 32B & Llama 3.3 70B',
    baseURL: 'https://integrate.api.nvidia.com/v1',
    requiresKey: true,
    keyPlaceholder: 'nvapi-...',
    docsUrl: 'https://build.nvidia.com/',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Local)',
    description: 'Local models running on your machine (no API key required)',
    baseURL: 'http://localhost:11434/v1',
    requiresKey: false,
    defaultCredential: 'http://localhost:11434/v1',
    keyPlaceholder: 'http://localhost:11434/v1',
    docsUrl: 'https://ollama.com/library',
  },
};

export const MODEL_CATALOG: ModelDefinition[] = [
  // Google AI Studio
  {
    id: 'gemini-2.5-pro',
    providerId: 'google',
    displayName: 'Gemini 2.5 Pro',
    roles: ['architect', 'code'],
    supportsTools: true,
    contextWindow: 1000000,
    priority: 1,
  },
  {
    id: 'gemini-2.5-flash',
    providerId: 'google',
    displayName: 'Gemini 2.5 Flash',
    roles: ['code', 'fast'],
    supportsTools: true,
    contextWindow: 1000000,
    priority: 1,
  },
  // Groq
  {
    id: 'llama-3.3-70b-versatile',
    providerId: 'groq',
    displayName: 'Llama 3.3 70B Versatile',
    roles: ['architect', 'code'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 2,
  },
  {
    id: 'llama-3.1-8b-instant',
    providerId: 'groq',
    displayName: 'Llama 3.1 8B Instant',
    roles: ['fast'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 2,
  },
  // OpenRouter (Free)
  {
    id: 'qwen/qwen-2.5-coder-32b-instruct:free',
    providerId: 'openrouter',
    displayName: 'Qwen 2.5 Coder 32B (Free)',
    roles: ['code'],
    supportsTools: true,
    contextWindow: 32768,
    priority: 3,
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    providerId: 'openrouter',
    displayName: 'Llama 3.3 70B (Free)',
    roles: ['architect', 'code'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 3,
  },
  {
    id: 'google/gemini-2.0-flash-exp:free',
    providerId: 'openrouter',
    displayName: 'Gemini 2.0 Flash Exp (Free)',
    roles: ['fast', 'code'],
    supportsTools: true,
    contextWindow: 1000000,
    priority: 3,
  },
  // NVIDIA NIM
  {
    id: 'deepseek-ai/deepseek-r1',
    providerId: 'nvidia',
    displayName: 'DeepSeek R1 (NIM)',
    roles: ['architect'],
    supportsTools: false,
    contextWindow: 128000,
    priority: 4,
  },
  {
    id: 'qwen/qwen2.5-coder-32b-instruct',
    providerId: 'nvidia',
    displayName: 'Qwen 2.5 Coder 32B (NIM)',
    roles: ['code'],
    supportsTools: true,
    contextWindow: 32768,
    priority: 4,
  },
  {
    id: 'meta/llama-3.3-70b-instruct',
    providerId: 'nvidia',
    displayName: 'Llama 3.3 70B (NIM)',
    roles: ['architect', 'fast'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 4,
  },
  // Ollama (Local)
  {
    id: 'qwen2.5-coder:latest',
    providerId: 'ollama',
    displayName: 'Qwen 2.5 Coder (Local)',
    roles: ['code'],
    supportsTools: true,
    contextWindow: 32768,
    priority: 5,
  },
  {
    id: 'llama3.2:latest',
    providerId: 'ollama',
    displayName: 'Llama 3.2 (Local)',
    roles: ['fast'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 5,
  },
  {
    id: 'deepseek-r1:latest',
    providerId: 'ollama',
    displayName: 'DeepSeek R1 (Local)',
    roles: ['architect'],
    supportsTools: false,
    contextWindow: 64000,
    priority: 5,
  },
];

export function isProviderId(value: string): value is ProviderId {
  return value in PROVIDERS;
}

export function createOpenAIClient(providerId: ProviderId, credential: string): OpenAI {
  const def = PROVIDERS[providerId];
  const baseURL = providerId === 'ollama' ? credential || def.baseURL : def.baseURL;
  const apiKey = providerId === 'ollama' ? 'ollama' : credential;

  return new OpenAI({
    apiKey,
    baseURL,
    timeout: 25_000,
    maxRetries: 0, // SmartModelRouter handles retries & failover explicitly
    defaultHeaders:
      providerId === 'openrouter'
        ? {
            'HTTP-Referer': 'http://localhost:5173',
            'X-Title': 'Forge Agent',
          }
        : undefined,
  });
}

export interface ValidationResult {
  valid: boolean;
  message: string;
  discoveredModels?: string[];
}

export async function validateProviderCredential(
  providerId: ProviderId,
  credential: string,
): Promise<ValidationResult> {
  const trimmed = credential.trim();
  if (!trimmed) {
    return { valid: false, message: 'Credential cannot be empty.' };
  }

  if (providerId === 'ollama') {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, message: 'Ollama endpoint must use http:// or https://.' };
      }
    } catch {
      return { valid: false, message: 'Ollama endpoint must be a valid URL (e.g. http://localhost:11434/v1).' };
    }
  }

  const client = createOpenAIClient(providerId, trimmed);
  try {
    const list = await client.models.list();
    const discoveredModels = list.data.slice(0, 12).map((m) => m.id);
    return {
      valid: true,
      message:
        discoveredModels.length > 0
          ? `Connected (${discoveredModels.length}+ models available)`
          : 'Connected and verified',
      discoveredModels,
    };
  } catch (err: unknown) {
    const status = getHttpStatus(err);
    const errMsg = sanitizeErrorMessage(err, providerId === 'ollama' ? undefined : trimmed);

    if (status === 401 || status === 403) {
      return { valid: false, message: `Authentication failed (HTTP ${status}). Check your API key.` };
    }
    if (status === 402) {
      return { valid: false, message: 'Provider returned HTTP 402 (quota or billing required).' };
    }
    if (providerId === 'ollama') {
      return { valid: false, message: `Could not reach Ollama at ${trimmed}. Ensure Ollama is running.` };
    }
    return { valid: false, message: `Validation failed: ${errMsg}` };
  }
}

export function sanitizeErrorMessage(err: unknown, secretToRedact?: string): string {
  let msg = err instanceof Error ? err.message : 'Unknown error';
  if (secretToRedact && secretToRedact.length >= 6) {
    msg = msg.split(secretToRedact).join('[REDACTED]');
  }
  return msg.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export function getHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.status === 'number') return record.status;
  if (record.response && typeof record.response === 'object') {
    const resp = record.response as Record<string, unknown>;
    if (typeof resp.status === 'number') return resp.status;
  }
  return undefined;
}
