import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookText,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Palette,
  Plug,
  Server,
  Settings,
  Sliders,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  deleteProviderKey,
  fetchHooksConfig,
  fetchMcpConfig,
  fetchRulesConfig,
  saveHooksConfig,
  saveMcpConfig,
  saveProviderKey,
  saveRulesConfig,
  updateSettingsApi,
} from '../api';
import type {
  AppSettings,
  McpStatusResponse,
  ProviderId,
  ProviderInfo,
  ResponseStyle,
  ThemeAccent,
  UiDensity,
} from '../types';

type SettingsTab = 'general' | 'models' | 'rules' | 'mcp' | 'appearance';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderInfo[];
  settings: AppSettings;
  workspaceRoot: string;
  onProvidersUpdated: () => Promise<void>;
  onSettingsUpdated: (next: AppSettings) => void;
  onMcpUpdated: (status: McpStatusResponse) => void;
}

interface RowFeedback {
  type: 'success' | 'error';
  message: string;
}

export function SettingsModal({
  open,
  onClose,
  providers,
  settings,
  workspaceRoot,
  onProvidersUpdated,
  onSettingsUpdated,
  onMcpUpdated,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('general');

  // Models tab state
  const [inputs, setInputs] = useState<Partial<Record<ProviderId, string>>>({});
  const [savingId, setSavingId] = useState<ProviderId | null>(null);
  const [deletingId, setDeletingId] = useState<ProviderId | null>(null);
  const [feedback, setFeedback] = useState<Partial<Record<ProviderId, RowFeedback>>>({});

  // General & Appearance draft
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<RowFeedback | null>(null);

  // Rules tab
  const [brukkRules, setBrukkRules] = useState('');
  const [savingRules, setSavingRules] = useState(false);
  const [rulesMsg, setRulesMsg] = useState<RowFeedback | null>(null);

  // MCP & Hooks tab
  const [mcpJson, setMcpJson] = useState('{\n  "mcpServers": {}\n}');
  const [hooksJson, setHooksJson] = useState('{\n  "postEdit": []\n}');
  const [savingConfigs, setSavingConfigs] = useState(false);
  const [configMsg, setConfigMsg] = useState<RowFeedback | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (!open) return;
    setSettingsMsg(null);
    setRulesMsg(null);
    setConfigMsg(null);

    void (async () => {
      try {
        const [rulesRes, mcpRes, hooksRes] = await Promise.all([
          fetchRulesConfig(workspaceRoot),
          fetchMcpConfig(),
          fetchHooksConfig(),
        ]);
        setBrukkRules(rulesRes.content);
        setMcpJson(JSON.stringify(mcpRes.config, null, 2));
        setHooksJson(JSON.stringify(hooksRes.config, null, 2));
      } catch {
        // Ignore initial load errors
      }
    })();
  }, [open, workspaceRoot]);

  if (!open) return null;

  const activeModels = providers.flatMap((p) => p.models.filter((m) => m.active));
  const cooldownModels = providers.flatMap((p) => p.models.filter((m) => m.cooldown !== null));

  async function handleSaveSettings(patch: Partial<AppSettings>) {
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await updateSettingsApi(patch);
      setDraft(res.settings);
      onSettingsUpdated(res.settings);
      setSettingsMsg({ type: 'success', message: 'Settings saved.' });
    } catch (err) {
      setSettingsMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveProvider(provider: ProviderInfo) {
    const raw = inputs[provider.id] ?? (provider.requiresKey ? '' : provider.defaultCredential ?? '');
    if (!raw.trim()) {
      setFeedback((prev) => ({
        ...prev,
        [provider.id]: { type: 'error', message: 'Enter an API key or endpoint URL first.' },
      }));
      return;
    }

    setSavingId(provider.id);
    setFeedback((prev) => ({ ...prev, [provider.id]: undefined }));

    try {
      const res = await saveProviderKey(provider.id, raw);
      setInputs((prev) => ({ ...prev, [provider.id]: '' }));
      setFeedback((prev) => ({
        ...prev,
        [provider.id]: { type: 'success', message: res.message },
      }));
      await onProvidersUpdated();
    } catch (err) {
      setFeedback((prev) => ({
        ...prev,
        [provider.id]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Validation failed',
        },
      }));
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteProvider(providerId: ProviderId) {
    setDeletingId(providerId);
    setFeedback((prev) => ({ ...prev, [providerId]: undefined }));
    try {
      await deleteProviderKey(providerId);
      setFeedback((prev) => ({
        ...prev,
        [providerId]: { type: 'success', message: 'Key removed from local encrypted store.' },
      }));
      await onProvidersUpdated();
    } catch (err) {
      setFeedback((prev) => ({
        ...prev,
        [providerId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to remove key',
        },
      }));
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSaveRules() {
    setSavingRules(true);
    setRulesMsg(null);
    try {
      const [settingsRes] = await Promise.all([
        updateSettingsApi({ globalRules: draft.globalRules }),
        saveRulesConfig(brukkRules),
      ]);
      onSettingsUpdated(settingsRes.settings);
      setRulesMsg({ type: 'success', message: 'Saved Global Rules & workspace BRUKK.md.' });
    } catch (err) {
      setRulesMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save rules.',
      });
    } finally {
      setSavingRules(false);
    }
  }

  async function handleSaveMcpAndHooks() {
    setSavingConfigs(true);
    setConfigMsg(null);
    try {
      const parsedMcp = JSON.parse(mcpJson);
      const parsedHooks = JSON.parse(hooksJson);
      const [mcpRes] = await Promise.all([
        saveMcpConfig(parsedMcp),
        saveHooksConfig(parsedHooks),
      ]);
      onMcpUpdated(mcpRes.status);
      setConfigMsg({ type: 'success', message: 'Saved MCP & Hooks and reloaded servers.' });
    } catch (err) {
      setConfigMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Invalid JSON or save failed.',
      });
    } finally {
      setSavingConfigs(false);
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Settings }> = [
    { id: 'general', label: 'General & Autonomy', icon: Sliders },
    { id: 'models', label: 'Models & Keys', icon: KeyRound },
    { id: 'rules', label: 'Rules', icon: BookText },
    { id: 'mcp', label: 'MCP & Hooks', icon: Plug },
    { id: 'appearance', label: 'Appearance', icon: Palette },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="control-center-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#242C37] bg-[#13171D] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#242C37] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h2 id="control-center-title" className="font-display text-base font-semibold text-[#E6EDF3]">
                Agent Brukk Control Center
              </h2>
              <p className="text-xs text-[#8B949E]">
                Configure autonomy, models, workspace rules, MCP servers, and theme.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#8B949E] transition hover:bg-[#1A2028] hover:text-[#E6EDF3]"
            aria-label="Close Settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex overflow-x-auto border-b border-[#242C37] bg-[#0B0E12] px-3">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'border-[var(--accent)] text-[#E6EDF3]'
                    : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[var(--accent)]' : ''}`} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'general' && (
            <div className="space-y-4">
              <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                <p className="text-xs font-semibold text-[#E6EDF3]">Autonomy Mode</p>
                <p className="mt-0.5 text-xs text-[#8B949E]">
                  Standard prompts before non-trivial shell commands. Turbo auto-approves all commands.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(['standard', 'turbo'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, autonomyMode: m }))}
                      className={`rounded-md border px-3 py-2 text-left text-xs transition ${
                        draft.autonomyMode === m
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[#E6EDF3]'
                          : 'border-[#242C37] bg-[#13171D] text-[#8B949E]'
                      }`}
                    >
                      <div className="font-semibold capitalize">{m}</div>
                      <div className="text-[11px] opacity-80">
                        {m === 'standard' ? 'Interactive command approval' : 'Auto-approve commands'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#E6EDF3]">Max Steps (Build Mode)</span>
                    <span className="font-mono text-[var(--accent)]">{draft.maxSteps}</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={40}
                    value={draft.maxSteps}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, maxSteps: Number(e.target.value) }))
                    }
                    className="mt-3 w-full accent-[var(--accent)]"
                  />
                </div>

                <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#E6EDF3]">429 Cooldown (seconds)</span>
                    <span className="font-mono text-[var(--accent)]">
                      {draft.rateLimitCooldownSec}s
                    </span>
                  </div>
                  <input
                    type="number"
                    min={30}
                    max={1800}
                    value={draft.rateLimitCooldownSec}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        rateLimitCooldownSec: Math.min(1800, Math.max(30, Number(e.target.value) || 300)),
                      }))
                    }
                    className="mt-2.5 w-full rounded border border-[#242C37] bg-[#13171D] px-2.5 py-1.5 font-mono text-xs text-[#E6EDF3] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#242C37] bg-[#0B0E12] p-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#E6EDF3]">Auto-Checkpoint</p>
                    <p className="text-[11px] text-[#8B949E]">Snapshot files before Build edits</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.autoCheckpoint}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, autoCheckpoint: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-md border border-[#242C37] bg-[#0B0E12] p-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#E6EDF3]">Sticky Healthy Model</p>
                    <p className="text-[11px] text-[#8B949E]">Keep working model across steps</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.stickyModel}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, stickyModel: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>
              </div>

              <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                <p className="text-xs font-semibold text-[#E6EDF3]">Response Style</p>
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {(['concise', 'balanced', 'detailed'] as ResponseStyle[]).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, responseStyle: style }))}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium capitalize transition ${
                        draft.responseStyle === style
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[#E6EDF3]'
                          : 'border-[#242C37] bg-[#13171D] text-[#8B949E]'
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                {settingsMsg ? (
                  <span
                    className={`text-xs ${
                      settingsMsg.type === 'success' ? 'text-[#34D399]' : 'text-[#F87171]'
                    }`}
                  >
                    {settingsMsg.message}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() =>
                    void handleSaveSettings({
                      autonomyMode: draft.autonomyMode,
                      maxSteps: draft.maxSteps,
                      rateLimitCooldownSec: draft.rateLimitCooldownSec,
                      autoCheckpoint: draft.autoCheckpoint,
                      stickyModel: draft.stickyModel,
                      responseStyle: draft.responseStyle,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[#0B0E12] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {savingSettings && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Autonomy Settings
                </button>
              </div>
            </div>
          )}

          {tab === 'models' && (
            <div className="space-y-4">
              <p className="text-xs text-[#8B949E]">
                Keys are encrypted locally with AES-256-GCM in{' '}
                <code className="text-[#C9D1D9]">.forge/keys.enc.json</code>.
              </p>

              <div className="space-y-3">
                {providers.map((provider) => {
                  const isSaving = savingId === provider.id;
                  const isDeleting = deletingId === provider.id;
                  const rowFeedback = feedback[provider.id];
                  const inputValue =
                    inputs[provider.id] ??
                    (!provider.requiresKey && !provider.configured
                      ? provider.defaultCredential ?? ''
                      : '');

                  return (
                    <div
                      key={provider.id}
                      className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-semibold text-[#E6EDF3]">
                              {provider.name}
                            </span>
                            {provider.configured ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#34D399]/10 px-2 py-0.5 text-[11px] font-medium text-[#34D399]">
                                <CheckCircle2 className="h-3 w-3" />
                                Connected
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-[#1A2028] px-2 py-0.5 text-[11px] text-[#8B949E]">
                                Not configured
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#8B949E]">{provider.description}</p>
                        </div>

                        <a
                          href={provider.docsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-[#8B949E] transition hover:text-[var(--accent)]"
                        >
                          Get key
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>

                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type={provider.requiresKey ? 'password' : 'text'}
                          value={inputValue}
                          onChange={(e) =>
                            setInputs((prev) => ({ ...prev, [provider.id]: e.target.value }))
                          }
                          placeholder={
                            provider.configured && provider.hint
                              ? `Saved: ${provider.hint} (paste new to replace)`
                              : provider.keyPlaceholder
                          }
                          className="flex-1 rounded-md border border-[#242C37] bg-[#13171D] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[var(--accent)] focus:outline-none"
                        />

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isSaving || isDeleting}
                            onClick={() => void handleSaveProvider(provider)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[#0B0E12] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                          >
                            {isSaving ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Validating
                              </>
                            ) : provider.requiresKey ? (
                              'Save & Validate'
                            ) : (
                              'Connect'
                            )}
                          </button>

                          {provider.configured && (
                            <button
                              type="button"
                              disabled={isSaving || isDeleting}
                              onClick={() => void handleDeleteProvider(provider.id)}
                              className="inline-flex items-center justify-center rounded-md border border-[#242C37] bg-[#1A2028] p-1.5 text-[#8B949E] transition hover:border-[#F87171]/50 hover:text-[#F87171] disabled:opacity-50"
                              title="Remove stored credential"
                            >
                              {isDeleting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {rowFeedback && (
                        <p
                          className={`mt-2 text-xs ${
                            rowFeedback.type === 'success' ? 'text-[#34D399]' : 'text-[#F87171]'
                          }`}
                        >
                          {rowFeedback.message}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-[var(--accent)]" />
                    <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">
                      Active Routed Models ({activeModels.length})
                    </h3>
                  </div>
                  {cooldownModels.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs text-[#FBBF24]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {cooldownModels.length} on cooldown
                    </span>
                  )}
                </div>

                {activeModels.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {activeModels.map((model) => (
                      <div
                        key={`${model.providerId}:${model.id}`}
                        className="flex items-center justify-between rounded border border-[#242C37] bg-[#13171D] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[#E6EDF3]">
                            {model.displayName}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[#8B949E]">
                            {model.providerId} · {model.id}
                          </p>
                        </div>
                        <div className="ml-2 flex shrink-0 items-center gap-1.5">
                          {model.supportsTools && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#1A2028] px-1.5 py-0.5 text-[10px] text-[#C9D1D9]">
                              <Wrench className="h-2.5 w-2.5 text-[var(--accent)]" />
                              Tools
                            </span>
                          )}
                          <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]">
                            {model.roles.join('/')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'rules' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#E6EDF3]">
                  Global Rules (applied across all workspaces)
                </label>
                <textarea
                  rows={5}
                  value={draft.globalRules}
                  onChange={(e) => setDraft((d) => ({ ...d, globalRules: e.target.value }))}
                  placeholder="e.g. Always write TypeScript strict mode, prefer small pure functions..."
                  className="mt-1.5 w-full rounded-md border border-[#242C37] bg-[#0B0E12] p-3 font-mono text-xs text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#E6EDF3]">
                  Workspace <code className="text-[var(--accent)]">BRUKK.md</code> ({workspaceRoot})
                </label>
                <textarea
                  rows={7}
                  value={brukkRules}
                  onChange={(e) => setBrukkRules(e.target.value)}
                  placeholder="Project-specific conventions, commands, or constraints..."
                  className="mt-1.5 w-full rounded-md border border-[#242C37] bg-[#0B0E12] p-3 font-mono text-xs text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between">
                {rulesMsg ? (
                  <span
                    className={`text-xs ${
                      rulesMsg.type === 'success' ? 'text-[#34D399]' : 'text-[#F87171]'
                    }`}
                  >
                    {rulesMsg.message}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={savingRules}
                  onClick={() => void handleSaveRules()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[#0B0E12] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {savingRules && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Rules
                </button>
              </div>
            </div>
          )}

          {tab === 'mcp' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#E6EDF3]">
                  MCP Servers (<code className="text-[var(--accent)]">.forge/mcp.json</code>)
                </label>
                <textarea
                  rows={7}
                  value={mcpJson}
                  onChange={(e) => setMcpJson(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-[#242C37] bg-[#0B0E12] p-3 font-mono text-xs text-[#E6EDF3] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#E6EDF3]">
                  Post-Edit Hooks (<code className="text-[var(--accent)]">.forge/hooks.json</code>)
                </label>
                <textarea
                  rows={6}
                  value={hooksJson}
                  onChange={(e) => setHooksJson(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-[#242C37] bg-[#0B0E12] p-3 font-mono text-xs text-[#E6EDF3] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between">
                {configMsg ? (
                  <span
                    className={`text-xs ${
                      configMsg.type === 'success' ? 'text-[#34D399]' : 'text-[#F87171]'
                    }`}
                  >
                    {configMsg.message}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={savingConfigs}
                  onClick={() => void handleSaveMcpAndHooks()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[#0B0E12] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {savingConfigs && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save &amp; Reload
                </button>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-5">
              <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                <p className="text-xs font-semibold text-[#E6EDF3]">Theme Accent</p>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      { id: 'gold', label: 'Solar Gold', hex: '#E58A3C' },
                      { id: 'sapphire', label: 'Midnight Sapphire', hex: '#3B82F6' },
                      { id: 'emerald', label: 'Emerald', hex: '#10B981' },
                    ] as Array<{ id: ThemeAccent; label: string; hex: string }>
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleSaveSettings({ themeAccent: item.id })}
                      className={`flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-xs font-medium transition ${
                        draft.themeAccent === item.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[#E6EDF3]'
                          : 'border-[#242C37] bg-[#13171D] text-[#8B949E]'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full"
                        style={{ backgroundColor: item.hex }}
                      />
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-md border border-[#242C37] bg-[#0B0E12] p-4">
                <p className="text-xs font-semibold text-[#E6EDF3]">UI Density</p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  {(['comfortable', 'compact'] as UiDensity[]).map((density) => (
                    <button
                      key={density}
                      type="button"
                      onClick={() => void handleSaveSettings({ uiDensity: density })}
                      className={`rounded-md border px-3 py-2 text-xs font-medium capitalize transition ${
                        draft.uiDensity === density
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[#E6EDF3]'
                          : 'border-[#242C37] bg-[#13171D] text-[#8B949E]'
                      }`}
                    >
                      {density}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-[#242C37] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#242C37] bg-[#1A2028] px-4 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:bg-[#242C37]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
