import OpenAI from 'openai';

export type ProviderId =
  | 'google'
  | 'nvidia'
  | 'groq'
  | 'openrouter'
  | 'huggingface'
  | 'ollama';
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
  supportsVision?: boolean;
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
  huggingface: {
    id: 'huggingface',
    name: 'Hugging Face',
    description: 'Hugging Face Inference Providers (DeepSeek, Qwen, Gemma via router)',
    baseURL: 'https://router.huggingface.co/v1',
    requiresKey: true,
    keyPlaceholder: 'hf_...',
    docsUrl: 'https://huggingface.co/settings/tokens',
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
    id: 'gemini-3-flash-preview',
    providerId: 'google',
    displayName: 'Gemini 3 Flash Preview',
    roles: ['code', 'fast', 'architect'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 1000000,
    priority: 1,
  },
  {
    id: 'gemini-3.1-pro-preview',
    providerId: 'google',
    displayName: 'Gemini 3.1 Pro Preview',
    roles: ['architect', 'code'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 1000000,
    priority: 2,
  },
  // Groq
  {
    id: 'openai/gpt-oss-120b',
    providerId: 'groq',
    displayName: 'GPT-OSS 120B (Groq)',
    roles: ['architect', 'code'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 2,
  },
  {
    id: 'qwen/qwen3.8-27b',
    providerId: 'groq',
    displayName: 'Qwen 3.8 27B (Groq)',
    roles: ['architect', 'code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 2,
  },
  {
    id: 'openai/gpt-oss-20b',
    providerId: 'groq',
    displayName: 'GPT-OSS 20B (Groq)',
    roles: ['fast'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 2,
  },
  // NVIDIA NIM
  {
    id: 'qwen/qwen4-35b-a3b',
    providerId: 'nvidia',
    displayName: 'Qwen 4 35B A3B (NIM)',
    roles: ['code', 'fast'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 3,
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    providerId: 'nvidia',
    displayName: 'Nemotron 3 Ultra 550B (NIM)',
    roles: ['architect', 'code'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 3,
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    providerId: 'nvidia',
    displayName: 'Nemotron 3.5 Super 120B (NIM)',
    roles: ['architect', 'code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 3,
  },
  // OpenRouter (Free fallback)
  {
    id: 'google/gemma-4-31b-it:free',
    providerId: 'openrouter',
    displayName: 'Gemma 4 31B IT (Free)',
    roles: ['architect', 'code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 5,
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    providerId: 'openrouter',
    displayName: 'Nemotron 3.5 Super VL (Free)',
    roles: ['architect', 'code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 5,
  },
  {
    id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    providerId: 'openrouter',
    displayName: 'Nemotron 3 Nano Omni (Free)',
    roles: ['architect', 'code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 5,
  },
  // Hugging Face Inference Providers
  {
    id: 'deepseek-ai/DeepSeek-V4.1-Flash',
    providerId: 'huggingface',
    displayName: 'DeepSeek V4.1 Flash (HF)',
    roles: ['architect', 'code'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 3,
  },
  {
    id: 'Qwen/Qwen4-35B-A3B',
    providerId: 'huggingface',
    displayName: 'Qwen4 35B A3B (HF)',
    roles: ['code', 'fast'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 3,
  },
  {
    id: 'Qwen/Qwen3.8-27B',
    providerId: 'huggingface',
    displayName: 'Qwen3.8 27B (HF)',
    roles: ['code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 3,
  },
  {
    id: 'z-ai/glm-5.3:free',
    providerId: 'openrouter',
    displayName: 'GLM 5.3 (Free)',
    roles: ['architect', 'code'],
    supportsTools: true,
    contextWindow: 128000,
    priority: 5,
  },
  {
    id: 'openrouter/free',
    providerId: 'openrouter',
    displayName: 'OpenRouter Free Router',
    roles: ['architect', 'code', 'fast'],
    supportsTools: true,
    supportsVision: true,
    contextWindow: 128000,
    priority: 6,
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
