import fs from 'node:fs';
import path from 'node:path';
import { getWorkspaceRoot } from '../guardrails/workspace.js';

export interface SavedPlan {
  title: string;
  summary: string;
  steps: string[];
  targetFiles: string[];
  markdown: string;
  updatedAt: string;
}

let activePlan: SavedPlan | null = null;

function formatPlanMarkdown(input: {
  title: string;
  summary: string;
  steps: string[];
  targetFiles: string[];
  updatedAt: string;
}): string {
  const stepLines = input.steps.map((s, i) => `${i + 1}. [ ] ${s}`).join('\n');
  const fileLines =
    input.targetFiles.length > 0
      ? input.targetFiles.map((f) => `- \`${f}\``).join('\n')
      : '- (none specified)';

  return [
    `# ${input.title}`,
    '',
    `> Updated: ${input.updatedAt}`,
    '',
    '## Summary',
    input.summary,
    '',
    '## Steps',
    stepLines,
    '',
    '## Target Files',
    fileLines,
    '',
  ].join('\n');
}

export function savePlan(input: {
  title: string;
  summary: string;
  steps: string[];
  targetFiles?: string[];
}): SavedPlan {
  const updatedAt = new Date().toISOString();
  const targetFiles = input.targetFiles ?? [];
  const markdown = formatPlanMarkdown({
    title: input.title,
    summary: input.summary,
    steps: input.steps,
    targetFiles,
    updatedAt,
  });

  const plan: SavedPlan = {
    title: input.title,
    summary: input.summary,
    steps: input.steps,
    targetFiles,
    markdown,
    updatedAt,
  };

  activePlan = plan;

  const forgeDir = path.join(getWorkspaceRoot(), '.forge');
  if (!fs.existsSync(forgeDir)) {
    fs.mkdirSync(forgeDir, { recursive: true });
  }
  fs.writeFileSync(path.join(forgeDir, 'PLAN.md'), markdown, 'utf8');

  return plan;
}

export function getActivePlan(): SavedPlan | null {
  if (activePlan) return activePlan;

  const planPath = path.join(getWorkspaceRoot(), '.forge', 'PLAN.md');
  if (!fs.existsSync(planPath)) return null;

  try {
    const markdown = fs.readFileSync(planPath, 'utf8');
    return {
      title: 'Saved Workspace Plan',
      summary: 'Loaded from .forge/PLAN.md',
      steps: [],
      targetFiles: [],
      markdown,
      updatedAt: fs.statSync(planPath).mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearActivePlan(): void {
  activePlan = null;
}
