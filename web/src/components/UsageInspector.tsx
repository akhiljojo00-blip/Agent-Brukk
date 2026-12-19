import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { UsageApiResponse } from '../types';

interface UsageInspectorProps {
  usage: UsageApiResponse | null;
  refreshing: boolean;
  onRefresh: () => void;
}

function statusBadgeColor(status: UsageApiResponse['capacitySummary']['status']): string {
  switch (status) {
    case 'high':
      return 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]';
    case 'medium':
      return 'border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]';
    case 'low':
      return 'border-[#FB923C]/40 bg-[#FB923C]/10 text-[#FB923C]';
    case 'critical':
      return 'border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]';
  }
}

export function UsageInspector({ usage, refreshing, onRefresh }: UsageInspectorProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const hasCooldown = usage?.providers.some((p) =>
      p.models.some((m) => m.cooldownUntil && m.cooldownUntil > Date.now()),
    );
    if (!hasCooldown) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [usage]);

  if (!usage) {
    return (
      <div className="p-4 text-xs text-[#8B949E]">
        Loading quota telemetry...
      </div>
    );
  }

  const { capacitySummary, providers } = usage;

  return (
    <div className="space-y-4 p-3.5 text-xs">
      {/* Capacity Summary Card */}
      <div className="rounded-lg border border-[#242C37] bg-[#10141A] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-[#8B949E]">
              Pool Capacity ({usage.dateUtc} UTC)
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10.5px] font-semibold capitalize ${statusBadgeColor(
                  capacitySummary.status,
                )}`}
              >
                {capacitySummary.status}
              </span>
              <span className="font-mono text-[11px] text-[#E6EDF3]">
                {capacitySummary.healthyModels}/{capacitySummary.totalConfiguredModels} healthy
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded border border-[#242C37] bg-[#151A22] px-2.5 py-1 text-[11px] text-[#C9D1D9] transition hover:border-[#3A4556] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
        <div className="mt-2 font-mono text-[10.5px] text-[#8B949E]">
          Est. remaining builds today: ~{capacitySummary.estimatedRemainingBuilds}
        </div>
      </div>

      {/* Per-Provider & Per-Model Meters */}
      <div className="space-y-3">
        {providers.map((p) => (
          <div
            key={p.providerId}
            className="rounded-lg border border-[#1E242E] bg-[#0F1318] p-2.5"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    p.configured ? 'bg-[#34D399]' : 'bg-[#484F58]'
                  }`}
                />
                <span className="font-medium text-[#E6EDF3]">{p.name}</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                    p.telemetrySource === 'live'
                      ? 'bg-[#38BDF8]/15 text-[#38BDF8]'
                      : 'bg-[#242C37] text-[#8B949E]'
                  }`}
                >
                  {p.telemetrySource === 'live' ? 'Live' : 'Est.'}
                </span>
              </div>
              <span className="font-mono text-[10.5px] text-[#8B949E]">
                {p.requestsToday} req · {p.tokensToday.toLocaleString()} tok
              </span>
            </div>

            {p.openrouterKey && p.configured && (
              <div className="mb-2 rounded border border-[#242C37] bg-[#131820] px-2 py-1.5 font-mono text-[10px] text-[#C9D1D9]">
                OpenRouter Key: daily {p.openrouterKey.usageDaily ?? 0}
                {p.openrouterKey.limit !== null ? ` / ${p.openrouterKey.limit}` : ''}
                {p.openrouterKey.limitRemaining !== null
                  ? ` · rem ${p.openrouterKey.limitRemaining}`
                  : ''}
              </div>
            )}

            <div className="space-y-1.5">
              {p.models.map((m) => {
                const cdSec =
                  m.cooldownUntil && m.cooldownUntil > nowMs
                    ? Math.ceil((m.cooldownUntil - nowMs) / 1000)
                    : 0;
                const dotColor =
                  m.lastStatus === 'healthy'
                    ? 'bg-[#34D399]'
                    : m.lastStatus === 'cooldown'
                      ? 'bg-[#FBBF24]'
                      : m.lastStatus === 'exhausted'
                        ? 'bg-[#F87171]'
                        : 'bg-[#484F58]';

                const pct =
                  m.limitRequests && m.limitRequests > 0 && m.remainingRequests !== null
                    ? Math.max(0, Math.min(100, Math.round((m.remainingRequests / m.limitRequests) * 100)))
                    : null;

                return (
                  <div
                    key={m.key}
                    className="rounded border border-[#1B212B] bg-[#0B0E12] px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                        <span className="truncate font-mono text-[10.5px] text-[#D0D7DE]">
                          {m.modelId}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[#8B949E]">
                        {cdSec > 0
                          ? `cd ${cdSec}s`
                          : m.remainingRequests !== null && m.limitRequests !== null
                            ? `${m.remainingRequests}/${m.limitRequests} req`
                            : `${m.requestsToday} req`}
                      </span>
                    </div>
                    {pct !== null && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#1C222B]">
                        <div
                          className={`h-full transition-all ${
                            pct > 30
                              ? 'bg-[#34D399]'
                              : pct > 10
                                ? 'bg-[#FBBF24]'
                                : 'bg-[#F87171]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
