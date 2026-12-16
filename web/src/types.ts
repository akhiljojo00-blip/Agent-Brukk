export type ProviderId = 'google' | 'nvidia' | 'groq' | 'openrouter' | 'ollama';
export type TaskRole = 'architect' | 'code' | 'fast';

export interface ModelCooldown {
  until: number;
  statusCode: number;
  reason: string;
}

export interface ModelInfo {
  id: string;
  providerId: ProviderId;
  displayName: string;
  roles: TaskRole[];
  supportsTools: boolean;
  contextWindow: number;
  priority: number;
  active: boolean;
  cooldown: ModelCooldown | null;
}

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  description: string;
  baseURL: string;
  requiresKey: boolean;
  defaultCredential?: string;
  keyPlaceholder: string;
  docsUrl: string;
  configured: boolean;
  hint: string | null;
  updatedAt: string | null;
  models: ModelInfo[];
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  cooldowns: Array<{
    key: string;
    providerId: ProviderId;
    modelId: string;
    until: number;
    statusCode: number;
    reason: string;
  }>;
}

export interface FailoverAttempt {
  providerId: ProviderId;
  modelId: string;
  status: 'success' | 'failed';
  statusCode?: number;
  error?: string;
  latencyMs: number;
}

export interface TestChatResponse {
  content: string;
  toolCalls: unknown[];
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
