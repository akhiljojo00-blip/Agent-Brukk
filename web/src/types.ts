export type ProviderId =
  | 'google'
  | 'nvidia'
  | 'groq'
  | 'openrouter'
  | 'huggingface'
  | 'ollama';
export type TaskRole = 'architect' | 'code' | 'fast' | 'utility' | 'vision';
export type AgentMode = 'plan' | 'build';
export type SkillSource = 'built-in' | 'global' | 'project';

export interface SkillSummary {
  name: string;
  description: string;
  source: SkillSource;
}

export interface ModelCooldown {
  until: number;
  statusCode: number;
  reason: string;
}

export interface ModelInfo {
  id: string;
  providerId: ProviderId;
  displayName: string;
  roles: TaskRole[];
  supportsTools: boolean;
  contextWindow: number;
  priority: number;
  active: boolean;
  cooldown: ModelCooldown | null;
}

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  description: string;
  baseURL: string;
  requiresKey: boolean;
  defaultCredential?: string;
  keyPlaceholder: string;
  docsUrl: string;
  configured: boolean;
  hint: string | null;
  updatedAt: string | null;
  models: ModelInfo[];
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  cooldowns: Array<{
    key: string;
    providerId: ProviderId;
    modelId: string;
    until: number;
    statusCode: number;
    reason: string;
  }>;
}

export interface FailoverAttempt {
  providerId: ProviderId;
  modelId: string;
  status: 'success' | 'failed';
  statusCode?: number;
  error?: string;
  latencyMs: number;
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: FileTreeNode[];
}

export interface SavedPlan {
  title: string;
  summary: string;
  steps: string[];
  targetFiles: string[];
  markdown: string;
  updatedAt: string;
}

export interface WorkspaceResponse {
  root: string;
  tree: FileTreeNode[];
  plan: SavedPlan | null;
}

export interface ExecutionTimelineEntry {
  agent: 'VisionAnalyst' | 'CodebaseExplorer' | 'Implementer' | 'Verifier';
  role: string;
  model: string;
  durationMs: number;
  tokensUsed: number;
  status: 'ok' | 'failed' | 'skipped';
}

export interface ExecutionReport {
  tier: 0 | 1;
  summary: string;
  timeline: ExecutionTimelineEntry[];
  filesModified: Array<{ path: string; additions: number; deletions: number }>;
  verifications: Array<{ command: string; passed: boolean; summary: string }>;
  efficiency: {
    totalTokens: number;
    tokensSavedEstimate: number;
    failovers: number;
    remainingCapacityStatus: 'high' | 'medium' | 'low' | 'critical';
  };
}

export type AgentEvent =
  | { type: 'thinking'; step: number; mode: AgentMode; role: TaskRole }
  | { type: 'router_failover'; step: number; attempts: FailoverAttempt[] }
  | { type: 'router_wait'; step: number; waitMs: number; cycle: number; reason: string }
  | {
      type: 'telemetry';
      step: number;
      providerId: ProviderId;
      modelId: string;
      displayName: string;
      usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
      trace: FailoverAttempt[];
    }
  | { type: 'tool_call'; step: number; id: string; name: string; args: unknown }
  | {
      type: 'tool_result';
      step: number;
      id: string;
      name: string;
      ok: boolean;
      output: string;
      hooks?: Array<{ name: string; ok: boolean }>;
    }
  | { type: 'subagent_start'; id: string; query: string; path?: string }
  | { type: 'subagent_done'; id: string; query: string; stepsUsed: number; ok: boolean }
  | { type: 'plan_ready'; plan: SavedPlan }
  | { type: 'diff_applied'; path: string; preview: string }
  | { type: 'file_deleted'; path: string }
  | { type: 'approval_required'; approvalId: string; command: string; cwd: string }
  | {
      type: 'terminal_output';
      command: string;
      stdout: string;
      stderr: string;
      exitCode: number | null;
      timedOut: boolean;
    }
  | {
      type: 'skill_activated';
      name: string;
      source: SkillSource;
      description: string;
      references: string[];
    }
  | { type: 'message'; content: string; providerId: ProviderId; modelId: string }
  | {
      type: 'goal_status';
      goal: string;
      status: 'active' | 'achieved' | 'failed';
      step: number;
      note?: string;
    }
  | {
      type: 'phase_start';
      phase: 'VisionAnalyst' | 'CodebaseExplorer' | 'Implementer' | 'Verifier';
      role: string;
    }
  | {
      type: 'phase_done';
      phase: 'VisionAnalyst' | 'CodebaseExplorer' | 'Implementer' | 'Verifier';
      role: string;
      model: string;
      durationMs: number;
      tokensUsed: number;
      status: 'ok' | 'failed' | 'skipped';
    }
  | {
      type: 'vision_spec';
      spec: string;
      providerId: ProviderId;
      modelId: string;
      latencyMs: number;
    }
  | { type: 'error'; error: string }
  | {
      type: 'done';
      stepsUsed: number;
      reason: 'completed' | 'max_steps' | 'aborted';
      mode?: AgentMode;
      filesModified?: number;
      verificationPassed?: boolean | null;
      checkpointId?: string;
      tokensSavedEstimate?: number;
      executionReport?: ExecutionReport;
    };

export interface TerminalEntry {
  id: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  timestamp: string;
}

export interface TelemetryEntry {
  id: string;
  step: number;
  providerId: ProviderId;
  modelId: string;
  displayName: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
  trace: FailoverAttempt[];
  timestamp: string;
}

export interface TraceSummary {
  runId: string;
  mode: AgentMode | 'unknown';
  workspaceRoot: string;
  startedAt: string;
  totalSteps: number;
  finalStatus: string;
  durationMs: number | null;
}

export interface SessionSummary {
  id: string;
  title: string;
  workspacePath: string;
  updatedAt: string;
  messageCount: number;
}

export interface StoredSession {
  id: string;
  title: string;
  workspacePath: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  streamItems: unknown[];
  updatedAt: string;
}

export interface McpServerStatus {
  name: string;
  status: 'connected' | 'error' | 'disabled';
  readOnly: boolean;
  error: string | null;
  tools: string[];
}

export interface McpStatusResponse {
  configPath: string | null;
  servers: McpServerStatus[];
}

export type AutonomyMode = 'standard' | 'turbo';
export type ThemeAccent = 'gold' | 'sapphire' | 'emerald';
export type UiDensity = 'comfortable' | 'compact';
export type ResponseStyle = 'concise' | 'balanced' | 'detailed';

export interface ImageAttachment {
  dataUrl: string;
  name: string;
}

export type ThemePreset =
  | 'obsidian-gold'
  | 'claude-warm'
  | 'antigravity-mono'
  | 'midnight-sapphire'
  | 'emerald-studio'
  | 'custom';
export type SurfaceContrast = 'soft' | 'obsidian' | 'high-contrast';
export type UiFont = 'inter' | 'geist' | 'plus-jakarta' | 'system';
export type CodeFont = 'jetbrains-mono' | 'fira-code' | 'cascadia' | 'system-mono';
export type LineHeightMode = 'compact' | 'normal' | 'relaxed';

export interface AppSettings {
  autonomyMode: AutonomyMode;
  maxSteps: number;
  autoCheckpoint: boolean;
  stickyModel: boolean;
  rateLimitCooldownSec: number;
  globalRules: string;
  themeAccent: ThemeAccent;
  uiDensity: UiDensity;
  responseStyle: ResponseStyle;
  selectedModel: string;
  fallbackOnPinnedRateLimit: boolean;
  themePreset: ThemePreset;
  customAccentHex: string;
  surfaceContrast: SurfaceContrast;
  uiFont: UiFont;
  codeFont: CodeFont;
  baseFontSize: number;
  codeFontSize: number;
  lineHeight: LineHeightMode;
  bodyWeight: 400 | 500 | 600;
  headingWeight: 600 | 700 | 800;
}

export type ModelHealthStatus = 'healthy' | 'cooldown' | 'exhausted' | 'unavailable';
export type TelemetrySource = 'live' | 'estimated';

export interface CapacitySummary {
  healthyModels: number;
  totalConfiguredModels: number;
  estimatedRemainingBuilds: number;
  status: 'high' | 'medium' | 'low' | 'critical';
}

export interface OpenRouterKeyTelemetry {
  usageDaily: number | null;
  limit: number | null;
  limitRemaining: number | null;
  limitReset: string | null;
  isFreeTier: boolean | null;
  fetchedAt: string | null;
  telemetrySource: TelemetrySource;
}

export interface UsageModelTelemetry {
  key: string;
  modelId: string;
  displayName: string;
  supportsVision: boolean;
  supportsTools: boolean;
  requestsToday: number;
  promptTokensToday: number;
  completionTokensToday: number;
  lastStatus: ModelHealthStatus;
  cooldownUntil: number | null;
  cooldownRemainingSec: number;
  telemetrySource: TelemetrySource;
  limitRequests: number | null;
  remainingRequests: number | null;
  resetRequests: string | null;
  limitTokens: number | null;
  remainingTokens: number | null;
  resetTokens: string | null;
}

export interface UsageProviderTelemetry {
  providerId: ProviderId;
  name: string;
  configured: boolean;
  requestsToday: number;
  tokensToday: number;
  telemetrySource: TelemetrySource;
  openrouterKey?: OpenRouterKeyTelemetry;
  models: UsageModelTelemetry[];
}

export interface UsageApiResponse {
  dateUtc: string;
  capacitySummary: CapacitySummary;
  providers: UsageProviderTelemetry[];
}

export interface GitStatusResponse {
  isGitRepo: boolean;
  branch: string | null;
  dirtyCount: number;
}

export interface TraceSpan {
  type: string;
  timestamp: string;
  step?: number;
  providerId?: string;
  modelId?: string;
  name?: string;
  ok?: boolean;
  durationMs?: number;
  latencyMs?: number;
  from?: string;
  to?: string;
  statusCode?: number;
  finalStatus?: string;
  totalSteps?: number;
}
