import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, Sparkles } from 'lucide-react';
import type { UsageApiResponse } from '../types';

interface ModelPickerProps {
  selectedModel: string;
  usage: UsageApiResponse | null;
  disabled?: boolean;
  onSelect: (modelKey: string) => void;
}

export function ModelPicker({
  selectedModel,
  usage,
  disabled,
  onSelect,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const activeLabel = (() => {
    if (!selectedModel || selectedModel === 'auto') {
      return 'Auto (Smart Route)';
    }
    for (const p of usage?.providers ?? []) {
      const m = p.models.find((item) => item.key === selectedModel);
      if (m) return m.displayName;
    }
    return selectedModel.split(':')[1] ?? selectedModel;
  })();

  const configuredProviders = (usage?.providers ?? []).filter((p) => p.configured);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-md border border-[#242C37] bg-[#13171D] px-2.5 py-1 text-[11px] font-medium text-[#D0D7DE] transition hover:border-[#3A4556] hover:text-white disabled:opacity-50"
        title="Select model routing mode (Auto or pin a specific model)"
      >
        <Sparkles className="h-3 w-3 text-[var(--accent)]" />
        <span className="max-w-[165px] truncate">{activeLabel}</span>
        <ChevronDown className="h-3 w-3 text-[#8B949E]" />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 z-40 mb-2 w-80 overflow-hidden rounded-lg border border-[#2A323F] bg-[#11151B] shadow-2xl">
          <div className="border-b border-[#1E242E] p-1.5">
            <button
              type="button"
              onClick={() => {
                onSelect('auto');
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs transition ${
                selectedModel === 'auto'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[#E6EDF3] hover:bg-[#19202B]'
              }`}
            >
              <div>
                <div className="font-medium">Auto (Smart Route)</div>
                <div className="text-[10.5px] text-[#8B949E]">
                  Quota-aware routing with automatic failover
                </div>
              </div>
              <span className="rounded bg-[#34D399]/15 px-1.5 py-0.5 font-mono text-[9.5px] text-[#34D399]">
                REC
              </span>
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-2">
            {configuredProviders.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-[#8B949E]">
                No providers configured yet. Open Settings → Models & Keys.
              </div>
            ) : (
              configuredProviders.map((p) => (
                <div key={p.providerId}>
                  <div className="px-2 py-1 text-[10px] font-semibold tracking-wide text-[#8B949E]">
                    {p.name}
                  </div>
                  <div className="space-y-0.5">
                    {p.models.map((m) => {
                      const dotColor =
                        m.lastStatus === 'healthy'
                          ? 'bg-[#34D399]'
                          : m.lastStatus === 'cooldown'
                            ? 'bg-[#FBBF24]'
                            : 'bg-[#F87171]';
                      const isSelected = selectedModel === m.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => {
                            onSelect(m.key);
                            setOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[11px] transition ${
                            isSelected
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[#D0D7DE] hover:bg-[#19202B]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                            <span className="truncate font-mono text-[10.5px]">
                              {m.displayName}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {m.supportsVision && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded bg-[#38BDF8]/15 px-1 py-0.5 font-mono text-[9px] text-[#38BDF8]"
                                title="Supports Vision"
                              >
                                <Eye className="h-2.5 w-2.5" />
                                Vision
                              </span>
                            )}
                            {m.remainingRequests !== null && (
                              <span className="font-mono text-[9.5px] text-[#8B949E]">
                                {m.remainingRequests}r
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
