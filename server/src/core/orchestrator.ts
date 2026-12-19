import type { AgentMode } from '../tools/registry.js';
import type { CapacitySummary } from './usageTracker.js';

export type ComplexityTier = 0 | 1;

export type OrchestratorPhaseName =
  | 'VisionAnalyst'
  | 'CodebaseExplorer'
  | 'Implementer'
  | 'Verifier';

export interface ExecutionTimelineEntry {
  agent: OrchestratorPhaseName;
  role: string;
  model: string;
  durationMs: number;
  tokensUsed: number;
  status: 'ok' | 'failed' | 'skipped';
}

export interface ExecutionFileStat {
  path: string;
  additions: number;
  deletions: number;
}

export interface ExecutionVerificationStat {
  command: string;
  passed: boolean;
  summary: string;
}

export interface ExecutionReport {
  tier: ComplexityTier;
  summary: string;
  timeline: ExecutionTimelineEntry[];
  filesModified: ExecutionFileStat[];
  verifications: ExecutionVerificationStat[];
  efficiency: {
    totalTokens: number;
    tokensSavedEstimate: number;
    failovers: number;
    remainingCapacityStatus: CapacitySummary['status'];
  };
}

export function classifyTaskComplexity(input: {
  prompt: string;
  mode: AgentMode;
  hasImages: boolean;
  hasPinnedFiles: boolean;
  economyMode?: boolean;
}): { tier: ComplexityTier; shouldPreExplore: boolean; reason: string } {
  if (input.economyMode || input.mode === 'plan') {
    return {
      tier: 0,
      shouldPreExplore: false,
      reason: input.mode === 'plan' ? 'Plan/Chat read-only mode' : 'Economy mode active',
    };
  }

  const trimmed = input.prompt.trim();
  const isGoal = /^\/goal\b/i.test(trimmed);
  const multiFileSignals =
    /\b(multi[- ]?file|across the (repo|codebase|project)|full[- ]?stack|architecture|redesign|dashboard|end[- ]?to[- ]?end|refactor.*and.*test|build (a|an|the) (app|game|ui|page|feature|module))\b/i.test(
      trimmed,
    );

  if (isGoal || multiFileSignals || (input.hasImages && trimmed.length > 100) || trimmed.length > 320) {
    return {
      tier: 1,
      shouldPreExplore: !input.hasPinnedFiles && multiFileSignals,
      reason: isGoal
        ? 'Goal-driven build'
        : multiFileSignals
          ? 'Multi-file / feature build'
          : 'Complex build prompt',
    };
  }

  return {
    tier: 0,
    shouldPreExplore: false,
    reason: 'Focused single-agent task',
  };
}

export function countDiffLines(preview: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of preview.split(/\r?\n/)) {
    if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
  }
  return { additions, deletions };
}

export function buildExecutionReport(input: {
  tier: ComplexityTier;
  reason: 'completed' | 'max_steps' | 'aborted';
  timeline: ExecutionTimelineEntry[];
  fileStatsMap: Map<string, { additions: number; deletions: number }>;
  verifications: ExecutionVerificationStat[];
  totalTokens: number;
  tokensSavedEstimate: number;
  failovers: number;
  remainingCapacityStatus: CapacitySummary['status'];
}): ExecutionReport {
  const filesModified: ExecutionFileStat[] = Array.from(input.fileStatsMap.entries()).map(
    ([filePath, counts]) => ({
      path: filePath,
      additions: counts.additions,
      deletions: counts.deletions,
    }),
  );

  const fileCount = filesModified.length;
  const passedCount = input.verifications.filter((v) => v.passed).length;
  const failedCount = input.verifications.filter((v) => !v.passed).length;

  let summary: string;
  if (input.reason === 'aborted') {
    summary = `Run aborted after modifying ${fileCount} ${fileCount === 1 ? 'file' : 'files'}.`;
  } else if (input.reason === 'max_steps') {
    summary = `Reached step limit with ${fileCount} ${fileCount === 1 ? 'file' : 'files'} modified (${passedCount} passed, ${failedCount} failed checks).`;
  } else if (failedCount > 0 && passedCount === 0) {
    summary = `Completed edits across ${fileCount} ${fileCount === 1 ? 'file' : 'files'}, but verification failed.`;
  } else if (passedCount > 0) {
    summary = `Completed ${fileCount} ${fileCount === 1 ? 'file' : 'files'} update with ${passedCount} passing verification ${passedCount === 1 ? 'check' : 'checks'}.`;
  } else {
    summary = `Completed run cleanly (${fileCount} ${fileCount === 1 ? 'file' : 'files'} modified).`;
  }

  return {
    tier: input.tier,
    summary,
    timeline: input.timeline,
    filesModified,
    verifications: input.verifications,
    efficiency: {
      totalTokens: input.totalTokens,
      tokensSavedEstimate: input.tokensSavedEstimate,
      failovers: input.failovers,
      remainingCapacityStatus: input.remainingCapacityStatus,
    },
  };
}
