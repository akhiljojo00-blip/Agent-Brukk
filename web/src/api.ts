import type {
  AgentEvent,
  AgentMode,
  AppSettings,
  FileTreeNode,
  GitStatusResponse,
  ImageAttachment,
  McpStatusResponse,
  ProviderId,
  ProvidersResponse,
  SessionSummary,
  SkillSummary,
  StoredSession,
  TraceSpan,
  TraceSummary,
  UsageApiResponse,
  WorkspaceResponse,
} from './types';

const TOKEN_STORAGE_KEY = 'cinder_access_token';
let unauthorizedHandler: (() => void) | null = null;

export function getAccessToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setAccessToken(token: string): void {
  try {
    const trimmed = token.trim();
    if (trimmed) {
      localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getAccessToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra ?? {}),
  };
}

async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, {
    ...init,
    headers: authHeaders(init?.headers as Record<string, string> | undefined),
  });
  if (res.status === 401) {
    unauthorizedHandler?.();
  }
  return res;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json();
  if (!res.ok) {
    const msg =
      typeof data?.error === 'string'
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function verifyAccessToken(token: string): Promise<boolean> {
  const res = await fetch('/api/health', {
    headers: token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {},
  });
  return res.ok;
}

export async function fetchProviders(): Promise<ProvidersResponse> {
  const res = await apiFetch('/api/providers');
  return parseJson<ProvidersResponse>(res);
}

export async function saveProviderKey(
  providerId: ProviderId,
  credential: string,
): Promise<{
  valid: boolean;
  message: string;
  hint: string | null;
  discoveredModels: string[];
}> {
  const res = await apiFetch(`/api/providers/${providerId}/key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  return parseJson(res);
}

export async function deleteProviderKey(providerId: ProviderId): Promise<void> {
  const res = await apiFetch(`/api/providers/${providerId}/key`, {
    method: 'DELETE',
  });
  await parseJson(res);
}

export async function fetchWorkspace(): Promise<WorkspaceResponse> {
  const res = await apiFetch('/api/workspace');
  return parseJson<WorkspaceResponse>(res);
}

export async function fetchSkills(): Promise<{ skills: SkillSummary[] }> {
  const res = await apiFetch('/api/skills');
  return parseJson<{ skills: SkillSummary[] }>(res);
}

export async function fetchTraces(): Promise<{ traces: TraceSummary[] }> {
  const res = await apiFetch('/api/traces');
  return parseJson<{ traces: TraceSummary[] }>(res);
}

export async function fetchTraceDetail(
  runId: string,
): Promise<{ runId: string; spans: TraceSpan[] }> {
  const res = await apiFetch(`/api/traces/${encodeURIComponent(runId)}`);
  return parseJson<{ runId: string; spans: TraceSpan[] }>(res);
}

export async function setWorkspacePath(path: string): Promise<WorkspaceResponse> {
  const res = await apiFetch('/api/workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  return parseJson<WorkspaceResponse>(res);
}

export async function fetchSessions(workspace?: string): Promise<{ sessions: SessionSummary[] }> {
  const qs = workspace ? `?workspace=${encodeURIComponent(workspace)}` : '';
  const res = await apiFetch(`/api/sessions${qs}`);
  return parseJson<{ sessions: SessionSummary[] }>(res);
}

export async function fetchSessionById(id: string): Promise<{ session: StoredSession }> {
  const res = await apiFetch(`/api/sessions/${encodeURIComponent(id)}`);
  return parseJson<{ session: StoredSession }>(res);
}

export async function saveSessionApi(payload: {
  id?: string;
  title: string;
  workspacePath: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  streamItems: unknown[];
}): Promise<{ session: StoredSession }> {
  const res = await apiFetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ session: StoredSession }>(res);
}

export async function deleteSessionApi(id: string): Promise<void> {
  const res = await apiFetch(`/api/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseJson(res);
}

export async function revertCheckpointApi(checkpointId: string): Promise<{
  checkpointId: string;
  restoredFiles: string[];
  deletedFiles: string[];
  tree: FileTreeNode[];
}> {
  const res = await apiFetch(`/api/checkpoints/${encodeURIComponent(checkpointId)}/revert`, {
    method: 'POST',
  });
  return parseJson(res);
}

export async function approveCommandApi(approvalId: string, approved: boolean): Promise<void> {
  const res = await apiFetch('/api/agent/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvalId, approved }),
  });
  await parseJson(res);
}

export async function fetchMcpStatus(): Promise<McpStatusResponse> {
  const res = await apiFetch('/api/mcp/status');
  return parseJson<McpStatusResponse>(res);
}

export async function reloadMcpServers(): Promise<McpStatusResponse> {
  const res = await apiFetch('/api/mcp/reload', { method: 'POST' });
  return parseJson<McpStatusResponse>(res);
}

export async function fetchSettings(): Promise<{ settings: AppSettings }> {
  const res = await apiFetch('/api/settings');
  return parseJson<{ settings: AppSettings }>(res);
}

export async function updateSettingsApi(
  patch: Partial<AppSettings>,
): Promise<{ settings: AppSettings }> {
  const res = await apiFetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJson<{ settings: AppSettings }>(res);
}

export async function fetchMcpConfig(): Promise<{ config: unknown; path: string }> {
  const res = await apiFetch('/api/config/mcp');
  return parseJson<{ config: unknown; path: string }>(res);
}

export async function saveMcpConfig(
  config: unknown,
): Promise<{ config: unknown; status: McpStatusResponse }> {
  const res = await apiFetch('/api/config/mcp', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  return parseJson<{ config: unknown; status: McpStatusResponse }>(res);
}

export async function fetchHooksConfig(): Promise<{ config: unknown; path: string }> {
  const res = await apiFetch('/api/config/hooks');
  return parseJson<{ config: unknown; path: string }>(res);
}

export async function saveHooksConfig(config: unknown): Promise<{ config: unknown }> {
  const res = await apiFetch('/api/config/hooks', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  return parseJson<{ config: unknown }>(res);
}

export async function fetchRulesConfig(
  workspace?: string,
): Promise<{ content: string; path: string }> {
  const qs = workspace ? `?workspace=${encodeURIComponent(workspace)}` : '';
  const res = await apiFetch(`/api/config/rules${qs}`);
  return parseJson<{ content: string; path: string }>(res);
}

export async function saveRulesConfig(
  content: string,
): Promise<{ content: string; path: string }> {
  const res = await apiFetch('/api/config/rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  return parseJson<{ content: string; path: string }>(res);
}

export async function fetchGitStatus(): Promise<GitStatusResponse> {
  const res = await apiFetch('/api/git/status');
  return parseJson<GitStatusResponse>(res);
}

export async function fetchUsage(): Promise<UsageApiResponse> {
  const res = await apiFetch('/api/usage');
  return parseJson<UsageApiResponse>(res);
}

export async function refreshUsage(): Promise<UsageApiResponse> {
  const res = await apiFetch('/api/usage/refresh', { method: 'POST' });
  return parseJson<UsageApiResponse>(res);
}

export async function streamAgentRun(
  payload: {
    prompt: string;
    mode: AgentMode;
    maxSteps?: number;
    selectedModel?: string;
    economyMode?: boolean;
    images?: ImageAttachment[];
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await apiFetch('/api/agent/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text();
    throw new Error(text || `Agent request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processChunkBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const raw = line.slice(6).trim();
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as AgentEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed chunk
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const chunk of buffer.split(/\r?\n\r?\n/)) {
          if (chunk.trim()) processChunkBlock(chunk);
        }
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop() ?? '';

    for (const chunk of chunks) {
      processChunkBlock(chunk);
    }
  }
}
