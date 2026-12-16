import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, Wrench, XCircle } from 'lucide-react';

interface ToolCallCardProps {
  name: string;
  args: unknown;
  status: 'running' | 'ok' | 'error';
  output?: string;
}

export function ToolCallCard({ name, args, status, output }: ToolCallCardProps) {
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
