import { CheckSquare, Play } from 'lucide-react';
import type { SavedPlan } from '../types';

interface PlanApprovalCardProps {
  plan: SavedPlan;
  disabled: boolean;
  onApproveAndBuild: (plan: SavedPlan) => void;
}

export function PlanApprovalCard({
  plan,
  disabled,
  onApproveAndBuild,
}: PlanApprovalCardProps) {
  return (
    <div className="rounded-lg border border-[#E58A3C]/50 bg-[#13171D] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#242C37] pb-3">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-4 w-4 text-[#E58A3C]" />
          <div>
            <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">{plan.title}</h3>
            <p className="text-xs text-[#8B949E]">Saved to .forge/PLAN.md</p>
          </div>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onApproveAndBuild(plan)}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#E58A3C] px-3.5 py-1.5 text-xs font-semibold text-[#0D1014] transition hover:bg-[#F09A4E] disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          Approve &amp; Build
        </button>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-[#C9D1D9]">{plan.summary}</p>

      {plan.steps.length > 0 && (
        <ol className="mt-3 space-y-1.5">
          {plan.steps.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2 text-xs text-[#E6EDF3]">
              <span className="mt-0.5 font-mono text-[11px] text-[#E58A3C]">{idx + 1}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
