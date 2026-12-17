import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, Wrench, XCircle } from 'lucide-react';

interface ToolCallCardProps {
  name: string;
  args: unknown;
  status: 'running' | 'ok' | 'error';
  output?: string;
  hooks?: Array<{ name: string; ok: boolean }>;
}

export function ToolCallCard({ name, args, status, output, hooks }: ToolCallCardProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-md border border-[#242C37] bg-[#13171D] text-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left transition hover:bg-[#1A2028]/60"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#8B949E]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[#8B949E]" />
          )}
          <Wrench className="h-3.5 w-3.5 text-[#E58A3C]" />
          <span className="font-mono font-medium text-[#E6EDF3]">{name}</span>
        </div>

        <span className="flex items-center gap-1">
          {status === 'running' && (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E58A3C]" />
              <span className="text-[11px] text-[#8B949E]">Running</span>
            </>
          )}
          {status === 'ok' && (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
              <span className="text-[11px] text-[#34D399]">Done</span>
            </>
          )}
          {status === 'error' && (
            <>
              <XCircle className="h-3.5 w-3.5 text-[#F87171]" />
              <span className="text-[11px] text-[#F87171]">Blocked / Error</span>
            </>
          )}
        </span>
      </button>

      {hooks && hooks.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-[#242C37] bg-[#0D1014]/60 px-3 py-1.5">
          {hooks.map((h, i) => (
            <span
              key={`${h.name}-${i}`}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] ${
                h.ok
                  ? 'bg-[#34D399]/15 text-[#34D399]'
                  : 'bg-[#F87171]/15 text-[#F87171]'
              }`}
            >
              {h.ok ? (
                <CheckCircle2 className="h-2.5 w-2.5" />
              ) : (
                <XCircle className="h-2.5 w-2.5" />
              )}
              Hook: {h.name} {h.ok ? 'passed' : 'failed'}
            </span>
          ))}
        </div>
      )}

      {expanded && (
        <div className="space-y-2 border-t border-[#242C37] bg-[#0D1014] p-3">
          <div>
            <p className="mb-1 text-[10px] font-medium text-[#8B949E]">Arguments</p>
            <pre className="max-h-40 overflow-auto rounded border border-[#242C37] bg-[#13171D] p-2 font-mono text-[11px] text-[#C9D1D9]">
              {JSON.stringify(args, null, 2)}
            </pre>
          </div>

          {output !== undefined && (
            <div>
              <p className="mb-1 text-[10px] font-medium text-[#8B949E]">Output</p>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded border border-[#242C37] bg-[#13171D] p-2 font-mono text-[11px] text-[#C9D1D9]">
                {output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
