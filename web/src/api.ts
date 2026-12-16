import type {
  AgentEvent,
  AgentMode,
  ProviderId,
  ProvidersResponse,
  SkillSummary,
  TraceSpan,
  TraceSummary,
  WorkspaceResponse,
} from './types';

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

export async function fetchProviders(): Promise<ProvidersResponse> {
  const res = await fetch('/api/providers');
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
  const res = await fetch(`/api/providers/${providerId}/key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  return parseJson(res);
}

export async function deleteProviderKey(providerId: ProviderId): Promise<void> {
  const res = await fetch(`/api/providers/${providerId}/key`, {
    method: 'DELETE',
  });
  await parseJson(res);
}

export async function fetchWorkspace(): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace');
  return parseJson<WorkspaceResponse>(res);
}

export async function fetchSkills(): Promise<{ skills: SkillSummary[] }> {
  const res = await fetch('/api/skills');
  return parseJson<{ skills: SkillSummary[] }>(res);
}

export async function fetchTraces(): Promise<{ traces: TraceSummary[] }> {
  const res = await fetch('/api/traces');
  return parseJson<{ traces: TraceSummary[] }>(res);
}

export async function fetchTraceDetail(
  runId: string,
): Promise<{ runId: string; spans: TraceSpan[] }> {
  const res = await fetch(`/api/traces/${encodeURIComponent(runId)}`);
  return parseJson<{ runId: string; spans: TraceSpan[] }>(res);
}

export async function setWorkspacePath(path: string): Promise<WorkspaceResponse> {
  const res = await fetch('/api/workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  return parseJson<WorkspaceResponse>(res);
}

export async function streamAgentRun(
  payload: {
    prompt: string;
    mode: AgentMode;
    maxSteps?: number;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/agent/run', {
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
