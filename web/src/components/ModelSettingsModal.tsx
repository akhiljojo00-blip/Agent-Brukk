import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Server,
  Trash2,
  Wrench,
  X,
  AlertTriangle,
} from 'lucide-react';
import { deleteProviderKey, saveProviderKey } from '../api';
import type { ProviderId, ProviderInfo } from '../types';

interface ModelSettingsModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderInfo[];
  onUpdated: () => Promise<void>;
}

interface RowFeedback {
  type: 'success' | 'error';
  message: string;
}

export function ModelSettingsModal({
  open,
  onClose,
  providers,
  onUpdated,
}: ModelSettingsModalProps) {
  const [inputs, setInputs] = useState<Partial<Record<ProviderId, string>>>({});
  const [savingId, setSavingId] = useState<ProviderId | null>(null);
  const [deletingId, setDeletingId] = useState<ProviderId | null>(null);
  const [feedback, setFeedback] = useState<Partial<Record<ProviderId, RowFeedback>>>({});

  if (!open) return null;

  const activeModels = providers.flatMap((p) => p.models.filter((m) => m.active));
  const cooldownModels = providers.flatMap((p) => p.models.filter((m) => m.cooldown !== null));

  async function handleSave(provider: ProviderInfo) {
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
      await onUpdated();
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

  async function handleDelete(providerId: ProviderId) {
    setDeletingId(providerId);
    setFeedback((prev) => ({ ...prev, [providerId]: undefined }));
    try {
      await deleteProviderKey(providerId);
      setFeedback((prev) => ({
        ...prev,
        [providerId]: { type: 'success', message: 'Key removed from local encrypted store.' },
      }));
      await onUpdated();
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-settings-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#242C37] bg-[#13171D] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#242C37] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#E58A3C]/15 text-[#E58A3C]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="model-settings-title" className="font-display text-base font-semibold text-[#E6EDF3]">
                Model Settings &amp; Provider Keys
              </h2>
              <p className="text-xs text-[#8B949E]">
                Keys are encrypted locally with AES-256-GCM in <code className="text-[#C9D1D9]">.forge/keys.enc.json</code>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#8B949E] transition hover:bg-[#1A2028] hover:text-[#E6EDF3]"
            aria-label="Close Model Settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Provider list */}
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
                  className="rounded-md border border-[#242C37] bg-[#0D1014] p-4"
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
                      className="inline-flex items-center gap-1 text-xs text-[#8B949E] transition hover:text-[#E58A3C]"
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
                      className="flex-1 rounded-md border border-[#242C37] bg-[#13171D] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[#E58A3C] focus:outline-none"
                    />

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSaving || isDeleting}
                        onClick={() => handleSave(provider)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#E58A3C] px-3 py-1.5 text-xs font-medium text-[#0D1014] transition hover:bg-[#F09A4E] disabled:opacity-50"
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
                          onClick={() => handleDelete(provider.id)}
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

          {/* Active Model Pool */}
          <div className="rounded-md border border-[#242C37] bg-[#0D1014] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[#E58A3C]" />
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

            {activeModels.length === 0 ? (
              <p className="mt-2 text-xs text-[#8B949E]">
                No models are active yet. Add and validate at least one provider above to enable routing.
              </p>
            ) : (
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
                        <span
                          className="inline-flex items-center gap-0.5 rounded bg-[#1A2028] px-1.5 py-0.5 text-[10px] text-[#C9D1D9]"
                          title="Supports tool calling"
                        >
                          <Wrench className="h-2.5 w-2.5 text-[#E58A3C]" />
                          Tools
                        </span>
                      )}
                      <span className="rounded bg-[#E58A3C]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#E58A3C]">
                        {model.roles.join('/')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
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
