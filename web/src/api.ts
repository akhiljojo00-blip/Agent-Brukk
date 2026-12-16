import type { ProviderId, ProvidersResponse, TaskRole, TestChatResponse } from './types';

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

export async function runTestCompletion(payload: {
  prompt: string;
  role: TaskRole;
  requireTools: boolean;
}): Promise<TestChatResponse> {
  const res = await fetch('/api/chat/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<TestChatResponse>(res);
}
