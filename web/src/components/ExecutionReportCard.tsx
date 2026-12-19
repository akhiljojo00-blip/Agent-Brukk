import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCode2,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { ExecutionReport } from '../types';

interface ExecutionReportCardProps {
  report?: ExecutionReport;
  filesModifiedFallback: number;
  verificationPassed: boolean | null;
  reason: 'completed' | 'max_steps' | 'aborted';
  stepsUsed: number;
  checkpointId?: string;
  reverted?: boolean;
  reverting?: boolean;
  tokensSavedEstimate?: number;
  onRevert?: (checkpointId: string) => void;
}

export function ExecutionReportCard({
  report,
  filesModifiedFallback,
  verificationPassed,
  reason,
  stepsUsed,
  checkpointId,
  reverted,
  reverting,
  tokensSavedEstimate,
  onRevert,
}: ExecutionReportCardProps) {
  const [timelineOpen, setTimelineOpen] = useState(false);

  const fileCount = report ? report.filesModified.length : filesModifiedFallback;
  const ok =
    reason === 'completed' &&
    (verificationPassed === true || (verificationPassed === null && fileCount === 0));

  const savedTok = report?.efficiency.tokensSavedEstimate ?? tokensSavedEstimate ?? 0;

  return (
    <div
      className={`rounded-lg border px-4 py-3 text-xs ${
        ok
          ? 'border-[#34D399]/40 bg-[#0F1815]'
          : 'border-[#F87171]/40 bg-[#1A1214]'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          {ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`font-semibold ${ok ? 'text-[#34D399]' : 'text-[#F87171]'}`}>
                {ok ? 'Build Completed' : 'Build Incomplete'}
              </span>
              {report && (
                <span className="rounded border border-[#2A323F] bg-[#141920] px-1.5 py-0.5 font-mono text-[10px] text-[#9BA3B0]">
                  Tier {report.tier} · {stepsUsed} {stepsUsed === 1 ? 'step' : 'steps'}
                </span>
              )}
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-[#D0D7DE]">
              {report?.summary ??
                `${fileCount} ${fileCount === 1 ? 'file' : 'files'} modified (${reason}).`}
            </p>
          </div>
        </div>

        {checkpointId && (
          <div>
            {reverted ? (
              <span className="rounded border border-[#2A323F] bg-[#13171D] px-2 py-1 font-mono text-[10px] text-[#8B949E]">
                Reverted
              </span>
            ) : (
              onRevert && (
                <button
                  type="button"
                  onClick={() => onRevert(checkpointId)}
                  disabled={reverting}
                  className="flex items-center gap-1 rounded border border-[#2C3440] bg-[#13171D] px-2.5 py-1 font-mono text-[11px] text-[#E6EDF3] transition hover:border-[#F87171]/60 hover:text-[#F87171] disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  {reverting ? 'Reverting...' : 'Revert Changes'}
                </button>
              )
            )}
          </div>
        )}
      </div>

      {/* Files Modified Chips */}
      {report && report.filesModified.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {report.filesModified.map((f) => (
            <span
              key={f.path}
              className="inline-flex items-center gap-1.5 rounded border border-[#242C37] bg-[#11151B] px-2 py-0.5 font-mono text-[10.5px] text-[#C9D1D9]"
            >
              <FileCode2 className="h-3 w-3 text-[#8B949E]" />
              <span className="max-w-[200px] truncate">{f.path}</span>
              <span className="text-[#34D399]">+{f.additions}</span>
              <span className="text-[#F87171]">-{f.deletions}</span>
            </span>
          ))}
        </div>
      )}

      {/* Verifications */}
      {report && report.verifications.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {report.verifications.map((v, idx) => (
            <span
              key={`${v.command}-${idx}`}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10.5px] ${
                v.passed
                  ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                  : 'border-[#F87171]/30 bg-[#F87171]/10 text-[#F87171]'
              }`}
            >
              <ShieldCheck className="h-3 w-3" />
              {v.passed ? 'PASS' : 'FAIL'}: {v.command.slice(0, 42)}
            </span>
          ))}
        </div>
      )}

      {/* Collapsible Timeline & Efficiency Footer */}
      {report && (
        <div className="mt-3 border-t border-[#242C37]/70 pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B949E]">
            <button
              type="button"
              onClick={() => setTimelineOpen((v) => !v)}
              className="flex items-center gap-1 font-medium text-[#C9D1D9] hover:text-white"
            >
              {timelineOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Agent Timeline ({report.timeline.length})
            </button>

            <div className="flex flex-wrap items-center gap-3 font-mono text-[10.5px]">
              <span className="flex items-center gap-1">
                <Zap className="h-3 w-3 text-[var(--accent)]" />
                {report.efficiency.totalTokens.toLocaleString()} tok
              </span>
              {savedTok > 0 && (
                <span className="text-[#34D399]">~{savedTok.toLocaleString()} saved</span>
              )}
              {report.efficiency.failovers > 0 && (
                <span className="text-[#FBBF24]">
                  {report.efficiency.failovers} failover{report.efficiency.failovers === 1 ? '' : 's'}
                </span>
              )}
              <span className="capitalize">cap: {report.efficiency.remainingCapacityStatus}</span>
            </div>
          </div>

          {timelineOpen && (
            <div className="mt-2 space-y-1.5">
              {report.timeline.map((t, idx) => (
                <div
                  key={`${t.agent}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1E242E] bg-[#0D1015] px-2.5 py-1.5 font-mono text-[10.5px]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        t.status === 'ok' ? 'bg-[#34D399]' : 'bg-[#F87171]'
                      }`}
                    />
                    <span className="font-semibold text-[#E6EDF3]">{t.agent}</span>
                    <span className="text-[#8B949E]">{t.model}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[#8B949E]">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {(t.durationMs / 1000).toFixed(1)}s
                    </span>
                    <span>{t.tokensUsed.toLocaleString()} tok</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
