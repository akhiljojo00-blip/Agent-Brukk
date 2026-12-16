import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  FolderTree,
  Hammer,
  KeyRound,
  Loader2,
  Play,
  Send,
  Shield,
  Terminal,
  Wrench,
  Zap,
} from 'lucide-react';
import { fetchProviders, runTestCompletion } from './api';
import { ModelSettingsModal } from './components/ModelSettingsModal';
import type { ProviderInfo, TaskRole, TestChatResponse } from './types';

interface ConsoleEntry {
  id: string;
  prompt: string;
  role: TaskRole;
  requireTools: boolean;
  result?: TestChatResponse;
  error?: string;
  createdAt: string;
}

const ROLE_META: Record<TaskRole, { label: string; description: string }> = {
  architect: { label: 'Architect', description: 'Planning, system design & deep reasoning' },
  code: { label: 'Code', description: 'Implementation, refactoring & diffs' },
  fast: { label: 'Fast', description: 'Quick lookups, summaries & lightweight checks' },
};

export function App() {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [role, setRole] = useState<TaskRole>('code');
  const [requireTools, setRequireTools] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);

  const loadProviders = useCallback(async () => {
    try {
      setServerError(null);
      const data = await fetchProviders();
      setProviders(data.providers);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Unable to reach Forge Agent server on :3002',
      );
    } finally {
      setLoadingProviders(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const activeModels = providers.flatMap((p) => p.models.filter((m) => m.active));
  const configuredProvidersCount = providers.filter((p) => p.configured).length;
  const roleCandidates = activeModels.filter(
    (m) => m.roles.includes(role) && (!requireTools || m.supportsTools),
  );

  async function handleRunTest(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || running) return;

    setRunning(true);
    const id = crypto.randomUUID();
    const createdAt = new Date().toLocaleTimeString();

    try {
      const result = await runTestCompletion({ prompt: trimmed, role, requireTools });
      setEntries((prev) => [{ id, prompt: trimmed, role, requireTools, result, createdAt }, ...prev]);
      setPrompt('');
      await loadProviders();
    } catch (err) {
      setEntries((prev) => [
        {
          id,
          prompt: trimmed,
          role,
          requireTools,
          error: err instanceof Error ? err.message : 'Routed completion failed',
          createdAt,
        },
        ...prev,
      ]);
      await loadProviders();
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0D1014] text-[#E6EDF3]">
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#242C37] bg-[#13171D] px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#E58A3C] text-[#0D1014]">
              <Hammer className="h-4 w-4 stroke-[2.25]" />
            </div>
            <span className="font-display text-sm font-bold tracking-tight text-[#E6EDF3]">
              Forge Agent
            </span>
          </div>

          <span className="hidden h-4 w-px bg-[#242C37] sm:inline-block" />

          <span className="hidden items-center gap-1.5 rounded bg-[#1A2028] px-2 py-0.5 font-mono text-[11px] text-[#8B949E] sm:inline-flex">
            <Shield className="h-3 w-3 text-[#34D399]" />
            Plan Mode (Phase 1 Router)
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-1.5 rounded-md border border-[#242C37] bg-[#0D1014] px-2.5 py-1 text-xs text-[#8B949E] md:flex">
            <span
              className={`h-2 w-2 rounded-full ${
                activeModels.length > 0 ? 'bg-[#34D399]' : 'bg-[#FBBF24]'
              }`}
            />
            <span>
              {activeModels.length} active {activeModels.length === 1 ? 'model' : 'models'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#242C37] bg-[#1A2028] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#E58A3C]/60 hover:text-[#E58A3C]"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#E58A3C]" />
            Model Settings
            {configuredProvidersCount > 0 && (
              <span className="rounded bg-[#E58A3C]/15 px-1.5 py-0.2 font-mono text-[10px] text-[#E58A3C]">
                {configuredProvidersCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div className="flex min-h-0 flex-1">
        {/* Left Pane: Workspace & Providers Summary */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-[#242C37] bg-[#13171D] lg:flex">
          <div className="flex items-center gap-2 border-b border-[#242C37] px-3.5 py-2.5 text-xs font-medium text-[#8B949E]">
            <FolderTree className="h-3.5 w-3.5 text-[#E58A3C]" />
            Workspace
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
            <div className="rounded-md border border-[#242C37] bg-[#0D1014] p-3">
              <p className="font-mono text-xs font-medium text-[#E6EDF3]">forge-agent</p>
              <p className="mt-1 text-[11px] text-[#8B949E]">
                Phase 1: Multi-provider OpenAI-compatible router &amp; encrypted local key store.
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-xs font-medium text-[#8B949E]">
                <span>Providers</span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] text-[#E58A3C] hover:underline"
                >
                  Configure
                </button>
              </div>
              <div className="space-y-1.5">
                {providers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded border border-[#242C37] bg-[#0D1014] px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate text-[#C9D1D9]">{p.name}</span>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        p.configured ? 'bg-[#34D399]' : 'bg-[#333E4D]'
                      }`}
                      title={p.configured ? 'Configured' : 'Not configured'}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Center Pane: Routed Completion Console */}
        <main className="flex min-w-0 flex-1 flex-col bg-[#0D1014]">
          {/* Console Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242C37] bg-[#13171D]/60 px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              {(Object.keys(ROLE_META) as TaskRole[]).map((r) => {
                const selected = role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    title={ROLE_META[r].description}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      selected
                        ? 'bg-[#E58A3C] text-[#0D1014]'
                        : 'border border-[#242C37] bg-[#1A2028] text-[#8B949E] hover:text-[#E6EDF3]'
                    }`}
                  >
                    {ROLE_META[r].label}
                  </button>
                );
              })}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#C9D1D9]">
              <input
                type="checkbox"
                checked={requireTools}
                onChange={(e) => setRequireTools(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#E58A3C]"
              />
              <Wrench className="h-3.5 w-3.5 text-[#E58A3C]" />
              Require tool calling
            </label>
          </div>

          {/* Messages / Output Area */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {serverError && (
              <div className="mb-4 flex items-center gap-2 rounded-md border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#F87171]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            {entries.length === 0 ? (
              <div className="mx-auto mt-12 max-w-xl rounded-lg border border-[#242C37] bg-[#13171D] p-6">
                <div className="flex items-center gap-2.5">
                  <Zap className="h-5 w-5 text-[#E58A3C]" />
                  <h1 className="font-display text-lg font-semibold text-[#E6EDF3]">
                    SmartModelRouter Ready
                  </h1>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#8B949E]">
                  Add your free API keys in <strong className="text-[#E6EDF3]">Model Settings</strong>,
                  pick a task role above (<code className="text-[#C9D1D9]">architect</code>,{' '}
                  <code className="text-[#C9D1D9]">code</code>, or{' '}
                  <code className="text-[#C9D1D9]">fast</code>), and send a test prompt below. On
                  HTTP 429, 402, 503, or 401, Forge automatically places that model on cooldown and
                  retries on the next provider.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#E58A3C] px-3.5 py-1.5 text-xs font-medium text-[#0D1014] transition hover:bg-[#F09A4E]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Open Model Settings
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPrompt(
                        'Write a concise TypeScript function that debounces an async callback.',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#242C37] bg-[#1A2028] px-3.5 py-1.5 text-xs text-[#C9D1D9] transition hover:border-[#333E4D]"
                  >
                    <Play className="h-3.5 w-3.5 text-[#E58A3C]" />
                    Load sample prompt
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-[#242C37] bg-[#13171D] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242C37] pb-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded bg-[#E58A3C]/15 px-2 py-0.5 font-mono text-[11px] text-[#E58A3C]">
                          {entry.role}
                        </span>
                        {entry.requireTools && (
                          <span className="rounded bg-[#1A2028] px-2 py-0.5 text-[11px] text-[#C9D1D9]">
                            tools=true
                          </span>
                        )}
                        <span className="text-[#8B949E]">{entry.createdAt}</span>
                      </div>

                      {entry.result && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#34D399]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {entry.result.providerId}:{entry.result.modelId}
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-xs font-medium text-[#8B949E]">Prompt</p>
                    <p className="mt-1 text-sm text-[#E6EDF3]">{entry.prompt}</p>

                    {entry.error ? (
                      <div className="mt-3 rounded border border-[#F87171]/40 bg-[#F87171]/10 p-3 text-xs text-[#F87171]">
                        {entry.error}
                      </div>
                    ) : entry.result ? (
                      <>
                        <p className="mt-4 text-xs font-medium text-[#8B949E]">Response</p>
                        <pre className="mt-1 whitespace-pre-wrap rounded border border-[#242C37] bg-[#0D1014] p-3 font-mono text-xs leading-relaxed text-[#E6EDF3]">
                          {entry.result.content ||
                            (entry.result.toolCalls.length > 0
                              ? JSON.stringify(entry.result.toolCalls, null, 2)
                              : '(empty response)')}
                        </pre>

                        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[#8B949E]">
                          {entry.result.usage && (
                            <span className="font-mono">
                              tokens: {entry.result.usage.totalTokens} (in{' '}
                              {entry.result.usage.promptTokens} / out{' '}
                              {entry.result.usage.completionTokens})
                            </span>
                          )}
                          <span className="font-mono">
                            trace:{' '}
                            {entry.result.trace
                              .map(
                                (t) =>
                                  `${t.providerId}:${t.modelId} [${t.status}${
                                    t.statusCode ? ` ${t.statusCode}` : ''
                                  } ${t.latencyMs}ms]`,
                              )
                              .join(' → ')}
                          </span>
                        </div>
                      </>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Prompt Composer */}
          <form
            onSubmit={handleRunTest}
            className="border-t border-[#242C37] bg-[#13171D] p-3 sm:px-4"
          >
            <div className="mx-auto flex max-w-3xl items-end gap-2">
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleRunTest(e);
                  }
                }}
                placeholder={`Send a routed test prompt as "${role}" (Enter to send, Shift+Enter for newline)...`}
                className="flex-1 resize-none rounded-md border border-[#242C37] bg-[#0D1014] px-3 py-2 text-sm text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[#E58A3C] focus:outline-none"
              />
              <button
                type="submit"
                disabled={running || !prompt.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#E58A3C] px-4 text-xs font-medium text-[#0D1014] transition hover:bg-[#F09A4E] disabled:opacity-50"
              >
                {running ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Route
              </button>
            </div>
          </form>
        </main>

        {/* Right Pane: Live Router & Candidate Inspector */}
        <aside className="hidden w-76 shrink-0 flex-col border-l border-[#242C37] bg-[#13171D] xl:flex">
          <div className="flex items-center gap-2 border-b border-[#242C37] px-3.5 py-2.5 text-xs font-medium text-[#8B949E]">
            <Activity className="h-3.5 w-3.5 text-[#E58A3C]" />
            Router Inspector
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
            <div className="rounded-md border border-[#242C37] bg-[#0D1014] p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#8B949E]">Selected Role</span>
                <span className="font-mono font-medium text-[#E58A3C]">{role}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs">
                <span className="text-[#8B949E]">Tool Calling</span>
                <span className="font-mono text-[#C9D1D9]">
                  {requireTools ? 'required' : 'optional'}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs">
                <span className="text-[#8B949E]">Eligible Candidates</span>
                <span className="font-mono text-[#34D399]">{roleCandidates.length}</span>
              </div>
            </div>

            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#8B949E]">
                <Cpu className="h-3.5 w-3.5" />
                Failover Order ({role})
              </p>

              {loadingProviders ? (
                <p className="text-xs text-[#8B949E]">Loading router state...</p>
              ) : roleCandidates.length === 0 ? (
                <p className="rounded border border-[#242C37] bg-[#0D1014] p-3 text-xs text-[#8B949E]">
                  No eligible models for this filter. Configure a provider in Model Settings.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {roleCandidates.map((m, idx) => (
                    <div
                      key={`${m.providerId}:${m.id}`}
                      className="rounded border border-[#242C37] bg-[#0D1014] px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[#E6EDF3]">
                          {idx + 1}. {m.displayName}
                        </span>
                        {m.supportsTools && (
                          <span title="Supports tools">
                            <Wrench className="h-3 w-3 text-[#E58A3C]" />
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-[#8B949E]">
                        {m.providerId}:{m.id}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-md border border-[#242C37] bg-[#0D1014] p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#8B949E]">
                <Terminal className="h-3.5 w-3.5" />
                Phase 2 &amp; 3 Preview
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#8B949E]">
                Diff inspector, mode-gated tool registry, and <code className="text-[#C9D1D9]">SKILL.md</code>{' '}
                loader will mount here in Phases 2 &amp; 3.
              </p>
            </div>
          </div>
        </aside>
      </div>

      <ModelSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        providers={providers}
        onUpdated={loadProviders}
      />
    </div>
  );
}

export default App;
