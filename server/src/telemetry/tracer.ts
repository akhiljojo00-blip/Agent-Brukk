import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProviderId, TaskRole } from '../providers.js';
import type { SkillSource } from '../core/skills.js';
import type { AgentMode } from '../tools/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TRACES_DIR = path.resolve(__dirname, '..', '..', '..', '.forge', 'traces');
const VALID_RUN_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export type TraceSpan =
  | {
      type: 'run_start';
      runId: string;
      mode: AgentMode;
      workspaceRoot: string;
      timestamp: string;
    }
  | {
      type: 'llm_request';
      runId: string;
      step: number;
      providerId: ProviderId;
      modelId: string;
      role: TaskRole;
      latencyMs: number;
      usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
      timestamp: string;
    }
  | {
      type: 'router_failover';
      runId: string;
      step: number;
      from: string;
      to: string;
      statusCode?: number;
      timestamp: string;
    }
  | {
      type: 'tool_call';
      runId: string;
      step: number;
      name: string;
      argsSummary: string;
      durationMs: number;
      ok: boolean;
      timestamp: string;
    }
  | {
      type: 'skill_activated';
      runId: string;
      step: number;
      name: string;
      source: SkillSource;
      timestamp: string;
    }
  | {
      type: 'run_end';
      runId: string;
      totalSteps: number;
      finalStatus: 'completed' | 'max_steps' | 'aborted' | 'error';
      durationMs: number;
      error?: string;
      timestamp: string;
    };

export interface TraceSummary {
  runId: string;
  mode: AgentMode | 'unknown';
  workspaceRoot: string;
  startedAt: string;
  totalSteps: number;
  finalStatus: string;
  durationMs: number | null;
}

function ensureTracesDir(): void {
  if (!fs.existsSync(TRACES_DIR)) {
    fs.mkdirSync(TRACES_DIR, { recursive: true });
  }
}

function summarizeArgs(args: unknown): string {
  try {
    const raw = JSON.stringify(args ?? {});
    return raw.length > 200 ? `${raw.slice(0, 200)}...` : raw;
  } catch {
    return '[unserializable]';
  }
}

export class RunTracer {
  public readonly runId: string;
  private readonly filePath: string;
  private readonly startedAtMs: number;

  constructor(mode: AgentMode, workspaceRoot: string, customRunId?: string) {
    ensureTracesDir();
    this.runId =
      customRunId && VALID_RUN_ID_RE.test(customRunId)
        ? customRunId
        : `run_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    this.filePath = path.join(TRACES_DIR, `${this.runId}.jsonl`);
    this.startedAtMs = Date.now();

    this.writeSpan({
      type: 'run_start',
      runId: this.runId,
      mode,
      workspaceRoot,
      timestamp: new Date().toISOString(),
    });
  }

  private writeSpan(span: TraceSpan): void {
    try {
      fs.appendFileSync(this.filePath, `${JSON.stringify(span)}\n`, 'utf8');
    } catch {
      // Telemetry write failures should not crash the agent run
    }
  }

  public logLlmRequest(input: {
    step: number;
    providerId: ProviderId;
    modelId: string;
    role: TaskRole;
    latencyMs: number;
    usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
  }): void {
    this.writeSpan({
      type: 'llm_request',
      runId: this.runId,
      ...input,
      timestamp: new Date().toISOString(),
    });
  }

  public logFailover(input: {
    step: number;
    from: string;
    to: string;
    statusCode?: number;
  }): void {
    this.writeSpan({
      type: 'router_failover',
      runId: this.runId,
      ...input,
      timestamp: new Date().toISOString(),
    });
  }

  public logToolCall(input: {
    step: number;
    name: string;
    args: unknown;
    durationMs: number;
    ok: boolean;
  }): void {
    this.writeSpan({
      type: 'tool_call',
      runId: this.runId,
      step: input.step,
      name: input.name,
      argsSummary: summarizeArgs(input.args),
      durationMs: input.durationMs,
      ok: input.ok,
      timestamp: new Date().toISOString(),
    });
  }

  public logSkillActivated(input: {
    step: number;
    name: string;
    source: SkillSource;
  }): void {
    this.writeSpan({
      type: 'skill_activated',
      runId: this.runId,
      ...input,
      timestamp: new Date().toISOString(),
    });
  }

  public logRunEnd(
    totalSteps: number,
    finalStatus: 'completed' | 'max_steps' | 'aborted' | 'error',
    error?: string,
  ): void {
    this.writeSpan({
      type: 'run_end',
      runId: this.runId,
      totalSteps,
      finalStatus,
      durationMs: Date.now() - this.startedAtMs,
      ...(error ? { error } : {}),
      timestamp: new Date().toISOString(),
    });
  }
}

export function listRecentTraces(limit = 25): TraceSummary[] {
  if (!fs.existsSync(TRACES_DIR)) return [];

  const files = fs
    .readdirSync(TRACES_DIR)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => {
      const fullPath = path.join(TRACES_DIR, f);
      try {
        const lstat = fs.lstatSync(fullPath);
        if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size > 5 * 1024 * 1024) {
          return null;
        }
        return { name: f, fullPath, mtimeMs: lstat.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { name: string; fullPath: string; mtimeMs: number } => x !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, limit);

  const summaries: TraceSummary[] = [];

  for (const file of files) {
    const runId = file.name.replace(/\.jsonl$/, '');
    try {
      const lines = fs
        .readFileSync(file.fullPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean);
      const spans = lines.map((l) => JSON.parse(l) as TraceSpan);
      const start = spans.find((s) => s.type === 'run_start');
      const end = [...spans].reverse().find((s) => s.type === 'run_end');

      summaries.push({
        runId,
        mode: start?.type === 'run_start' ? start.mode : 'unknown',
        workspaceRoot: start?.type === 'run_start' ? start.workspaceRoot : '',
        startedAt: start?.timestamp ?? new Date(file.mtimeMs).toISOString(),
        totalSteps: end?.type === 'run_end' ? end.totalSteps : 0,
        finalStatus: end?.type === 'run_end' ? end.finalStatus : 'running',
        durationMs: end?.type === 'run_end' ? end.durationMs : null,
      });
    } catch {
      // Skip malformed trace file
    }
  }

  return summaries;
}

export function readTraceById(runId: string): TraceSpan[] | null {
  if (!VALID_RUN_ID_RE.test(runId)) {
    throw new Error('Invalid runId format.');
  }
  if (!fs.existsSync(TRACES_DIR)) return null;
  const filePath = path.join(TRACES_DIR, `${runId}.jsonl`);
  if (!fs.existsSync(filePath)) return null;

  const lstat = fs.lstatSync(filePath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new Error('Trace file cannot be a symbolic link.');
  }
  const realTracesDir = fs.realpathSync(TRACES_DIR);
  const realFilePath = fs.realpathSync(filePath);
  if (path.dirname(realFilePath) !== realTracesDir) {
    throw new Error('Trace path escapes traces directory.');
  }

  const lines = fs
    .readFileSync(realFilePath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean);
  return lines.map((l) => JSON.parse(l) as TraceSpan);
}
