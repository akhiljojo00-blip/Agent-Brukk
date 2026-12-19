import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Flame,
  FolderTree,
  Gauge,
  GitBranch,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  KeyRound,
  Loader2,
  MessageSquare,
  Monitor,
  PanelLeft,
  PanelRight,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  Target,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  approveCommandApi,
  deleteSessionApi,
  fetchGitStatus,
  fetchMcpStatus,
  fetchProviders,
  fetchSessionById,
  fetchSessions,
  fetchSettings,
  fetchSkills,
  fetchUsage,
  fetchWorkspace,
  refreshUsage,
  reloadMcpServers,
  revertCheckpointApi,
  saveSessionApi,
  setUnauthorizedHandler,
  setWorkspacePath,
  streamAgentRun,
  updateSettingsApi,
} from './api';
import { ExecutionReportCard } from './components/ExecutionReportCard';
import { FileTree } from './components/FileTree';
import { MarkdownMessage } from './components/MarkdownMessage';
import { ModelPicker } from './components/ModelPicker';
import { PlanApprovalCard } from './components/PlanApprovalCard';
import { SettingsModal } from './components/SettingsModal';
import { ToolCallCard } from './components/ToolCallCard';
import { UnlockModal } from './components/UnlockModal';
import { UsageInspector } from './components/UsageInspector';
import { applyThemeToRoot } from './utils/themeEngine';
import type {
  AgentMode,
  AppSettings,
  ExecutionReport,
  FileTreeNode,
  GitStatusResponse,
  ImageAttachment,
  McpServerStatus,
  ProviderInfo,
  SavedPlan,
  SessionSummary,
  SkillSource,
  SkillSummary,
  TerminalEntry,
  UsageApiResponse,
} from './types';

type StreamItem =
  | {
      id: string;
      kind: 'user';
      content: string;
      mode: AgentMode;
      timestamp: string;
      images?: ImageAttachment[];
    }
  | {
      id: string;
      kind: 'goal';
      goal: string;
      status: 'active' | 'achieved' | 'failed';
      step: number;
      note?: string;
    }
  | {
      id: string;
      kind: 'tool';
      name: string;
      args: unknown;
      status: 'running' | 'ok' | 'error';
      output?: string;
      hooks?: Array<{ name: string; ok: boolean }>;
    }
  | {
      id: string;
      kind: 'subagent';
      subagentId: string;
      query: string;
      path?: string;
      status: 'running' | 'done' | 'error';
      stepsUsed?: number;
    }
  | { id: string; kind: 'diff'; path: string; preview: string }
  | { id: string; kind: 'plan'; plan: SavedPlan }
  | {
      id: string;
      kind: 'skill';
      name: string;
      source: SkillSource;
      description: string;
      references: string[];
    }
  | { id: string; kind: 'assistant'; content: string; providerId: string; modelId: string }
  | {
      id: string;
      kind: 'approval';
      approvalId: string;
      command: string;
      cwd: string;
      status: 'pending' | 'approved' | 'denied';
    }
  | {
      id: string;
      kind: 'vision_spec';
      spec: string;
      providerId: string;
      modelId: string;
      latencyMs: number;
    }
  | {
      id: string;
      kind: 'build_summary';
      filesModified: number;
      verificationPassed: boolean | null;
      reason: 'completed' | 'max_steps' | 'aborted';
      stepsUsed: number;
      checkpointId?: string;
      reverted?: boolean;
      tokensSavedEstimate?: number;
      executionReport?: ExecutionReport;
    }
  | { id: string; kind: 'failover'; message: string }
  | { id: string; kind: 'error'; error: string };

type RightTab = 'plan' | 'terminal' | 'usage' | 'preview';
type MobilePane = 'chat' | 'files' | 'inspect';
type LeftAccordion = 'files' | 'skills' | 'mcp';

const DEFAULT_SETTINGS: AppSettings = {
  autonomyMode: 'standard',
  maxSteps: 20,
  autoCheckpoint: true,
  stickyModel: true,
  rateLimitCooldownSec: 300,
  globalRules: '',
  themeAccent: 'gold',
  uiDensity: 'comfortable',
  responseStyle: 'concise',
  selectedModel: 'auto',
  fallbackOnPinnedRateLimit: true,
  themePreset: 'obsidian-gold',
  customAccentHex: '#F59E0B',
  surfaceContrast: 'obsidian',
  uiFont: 'inter',
  codeFont: 'jetbrains-mono',
  baseFontSize: 14,
  codeFontSize: 13,
  lineHeight: 'normal',
  bodyWeight: 400,
  headingWeight: 700,
};

function flattenFilePaths(nodes: FileTreeNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.type === 'file') {
      out.push(n.path);
    } else if (n.children) {
      out.push(...flattenFilePaths(n.children));
    }
  }
  return out;
}

export function App() {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [gitStatus, setGitStatus] = useState<GitStatusResponse>({
    isGitRepo: false,
    branch: null,
    dirtyCount: 0,
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>('chat');
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);

  // Vision attachments
  const [attachedImages, setAttachedImages] = useState<ImageAttachment[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Live Preview pane
  const [previewUrlInput, setPreviewUrlInput] = useState('http://localhost:5173');
  const [previewUrl, setPreviewUrl] = useState('http://localhost:5173');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewKey, setPreviewKey] = useState(0);

  // Workspace & Mode
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [workspaceRoot, setWorkspaceRoot] = useState('');
  const [workspaceTree, setWorkspaceTree] = useState<FileTreeNode[]>([]);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [mode, setMode] = useState<AgentMode>('plan');

  // Agent stream
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState<string | null>(null);
  const [streamItems, setStreamItems] = useState<StreamItem[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  // Right pane tabs & collapsible rails
  const [rightTab, setRightTab] = useState<RightTab>('plan');
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [leftAccordion, setLeftAccordion] = useState<LeftAccordion>('files');
  const [sessionSearch, setSessionSearch] = useState('');
  const [activePlan, setActivePlan] = useState<SavedPlan | null>(null);
  const [terminalLogs, setTerminalLogs] = useState<TerminalEntry[]>([]);
  const [usage, setUsage] = useState<UsageApiResponse | null>(null);
  const [refreshingUsage, setRefreshingUsage] = useState(false);
  const [lowQuotaPrompt, setLowQuotaPrompt] = useState<{
    text: string;
    mode: AgentMode;
    images: ImageAttachment[];
  } | null>(null);

  // Sessions
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const streamItemsRef = useRef<StreamItem[]>([]);
  const [revertingCheckpointId, setRevertingCheckpointId] = useState<string | null>(null);

  // Skills & MCP
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [activeSkillNames, setActiveSkillNames] = useState<string[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [mcpServers, setMcpServers] = useState<McpServerStatus[]>([]);
  const [reloadingMcp, setReloadingMcp] = useState(false);

  const loadProviders = useCallback(async () => {
    try {
      setServerError(null);
      const data = await fetchProviders();
      setProviders(data.providers);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Unable to reach Agent Brukk server on :3002',
      );
    }
  }, []);

  const loadSessionsForWorkspace = useCallback(async (wsRoot: string, restoreLatest: boolean) => {
    if (!wsRoot) return;
    try {
      const data = await fetchSessions(wsRoot);
      setSessions(data.sessions);
      if (restoreLatest && data.sessions.length > 0) {
        const latest = await fetchSessionById(data.sessions[0].id);
        setCurrentSessionId(latest.session.id);
        setStreamItems(latest.session.streamItems as StreamItem[]);
      }
    } catch {
      // Ignore if offline or auth required
    }
  }, []);

  const loadWorkspace = useCallback(async (restoreLatestSession = false) => {
    try {
      const ws = await fetchWorkspace();
      setWorkspaceRoot(ws.root);
      setWorkspaceInput(ws.root);
      setWorkspaceTree(ws.tree);
      if (ws.plan) setActivePlan(ws.plan);
      setWorkspaceError(null);
      if (restoreLatestSession) {
        await loadSessionsForWorkspace(ws.root, true);
      }
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to load workspace');
    }
  }, [loadSessionsForWorkspace]);

  const loadSkills = useCallback(async () => {
    try {
      const data = await fetchSkills();
      setSkills(data.skills);
    } catch {
      // Ignore if server offline
    }
  }, []);

  const loadMcp = useCallback(async () => {
    try {
      const data = await fetchMcpStatus();
      setMcpServers(data.servers);
    } catch {
      // Ignore if server offline
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const data = await fetchSettings();
      setSettings(data.settings);
    } catch {
      // Keep default settings
    }
  }, []);

  const loadGitStatus = useCallback(async () => {
    try {
      const data = await fetchGitStatus();
      setGitStatus(data);
    } catch {
      setGitStatus({ isGitRepo: false, branch: null, dirtyCount: 0 });
    }
  }, []);

  const loadUsage = useCallback(async () => {
    try {
      const data = await fetchUsage();
      setUsage(data);
    } catch {
      // Ignore if server offline
    }
  }, []);

  const handleRefreshUsage = useCallback(async () => {
    setRefreshingUsage(true);
    try {
      const data = await refreshUsage();
      setUsage(data);
    } catch {
      // Ignore refresh failure
    } finally {
      setRefreshingUsage(false);
    }
  }, []);

  useEffect(() => {
    applyThemeToRoot(settings);
  }, [settings]);

  useEffect(() => {
    setUnauthorizedHandler(() => setUnlockOpen(true));
    void loadSettings();
    void loadProviders();
    void loadWorkspace(true);
    void loadSkills();
    void loadMcp();
    void loadGitStatus();
    void loadUsage();
    return () => setUnauthorizedHandler(null);
  }, [loadSettings, loadProviders, loadWorkspace, loadSkills, loadMcp, loadGitStatus, loadUsage]);

  useEffect(() => {
    streamItemsRef.current = streamItems;
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [streamItems, thinkingLabel]);

  const configuredProvidersCount = providers.filter((p) => p.configured).length;

  async function handleSetWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!workspaceInput.trim()) return;
    setSavingWorkspace(true);
    setWorkspaceError(null);
    try {
      const ws = await setWorkspacePath(workspaceInput.trim());
      setWorkspaceRoot(ws.root);
      setWorkspaceInput(ws.root);
      setWorkspaceTree(ws.tree);
      setActivePlan(ws.plan);
      setStreamItems([]);
      setCurrentSessionId(null);
      setTerminalLogs([]);
      setActiveSkillNames([]);
      await loadSkills();
      await loadMcp();
      await loadGitStatus();
      await loadUsage();
      await loadSessionsForWorkspace(ws.root, true);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Invalid workspace path');
    } finally {
      setSavingWorkspace(false);
    }
  }

  const executeAgentTurn = useCallback(
    async (
      userPrompt: string,
      targetMode: AgentMode,
      images: ImageAttachment[] = [],
      options?: { economyMode?: boolean; selectedModelOverride?: string },
    ) => {
      if (running) return;
      const trimmed = userPrompt.trim();
      if (!trimmed) return;

      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      setActiveSkillNames([]);
      setThinkingLabel(`Step 1 · ${targetMode === 'plan' ? 'Architect' : 'Code'} thinking...`);

      const history = streamItems
        .filter(
          (item): item is Extract<StreamItem, { kind: 'user' | 'assistant' }> =>
            item.kind === 'user' || item.kind === 'assistant',
        )
        .map((item) => ({
          role: item.kind === 'user' ? ('user' as const) : ('assistant' as const),
          content: item.content,
        }));

      setStreamItems((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          kind: 'user',
          content: trimmed,
          mode: targetMode,
          timestamp: new Date().toLocaleTimeString(),
          ...(images.length > 0 ? { images } : {}),
        },
      ]);

      const toolCallKeyMap = new Map<string, string>();
      try {
        await streamAgentRun(
          {
            prompt: trimmed,
            mode: targetMode,
            maxSteps: targetMode === 'build' ? settings.maxSteps : Math.min(settings.maxSteps, 15),
            selectedModel: options?.selectedModelOverride ?? settings.selectedModel ?? 'auto',
            ...(options?.economyMode ? { economyMode: true } : {}),
            ...(images.length > 0 ? { images } : {}),
            history,
          },
          (event) => {
            switch (event.type) {
              case 'thinking':
                setThinkingLabel(
                  event.role === 'vision'
                    ? 'Analyzing attached image(s) -> Visual Spec...'
                    : `Step ${event.step} · ${event.role} (${event.mode} mode)...`,
                );
                break;

              case 'vision_spec':
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'vision_spec',
                    spec: event.spec,
                    providerId: event.providerId,
                    modelId: event.modelId,
                    latencyMs: event.latencyMs,
                  },
                ]);
                break;

              case 'router_failover': {
                // Failover notices are kept in Router Telemetry tab to keep the chat stream clean
                break;
              }

              case 'router_wait':
                setThinkingLabel(`Step ${event.step} · ${event.reason}`);
                break;

              case 'phase_start':
                setThinkingLabel(`${event.phase} (${event.role})...`);
                break;

              case 'phase_done':
                setThinkingLabel(`${event.phase} completed (${event.model})`);
                break;

              case 'telemetry':
                break;

              case 'tool_call': {
                const localId = crypto.randomUUID();
                if (event.id) toolCallKeyMap.set(event.id, localId);
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: localId,
                    kind: 'tool',
                    name: event.name,
                    args: event.args,
                    status: 'running',
                  },
                ]);
                break;
              }

              case 'tool_result': {
                const targetId = (event.id && toolCallKeyMap.get(event.id)) || event.id;
                setStreamItems((prev) =>
                  prev.map((item) =>
                    item.kind === 'tool' && item.id === targetId
                      ? {
                          ...item,
                          status: event.ok ? 'ok' : 'error',
                          output: event.output,
                          hooks: event.hooks,
                        }
                      : item,
                  ),
                );
                break;
              }

              case 'subagent_start':
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'subagent',
                    subagentId: event.id,
                    query: event.query,
                    path: event.path,
                    status: 'running',
                  },
                ]);
                break;

              case 'subagent_done':
                setStreamItems((prev) =>
                  prev.map((item) =>
                    item.kind === 'subagent' && item.subagentId === event.id
                      ? {
                          ...item,
                          status: event.ok ? 'done' : 'error',
                          stepsUsed: event.stepsUsed,
                        }
                      : item,
                  ),
                );
                break;

              case 'plan_ready':
                setActivePlan(event.plan);
                setRightTab('plan');
                setStreamItems((prev) => [
                  ...prev,
                  { id: crypto.randomUUID(), kind: 'plan', plan: event.plan },
                ]);
                break;

              case 'skill_activated':
                setActiveSkillNames((prev) =>
                  prev.includes(event.name) ? prev : [...prev, event.name],
                );
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'skill',
                    name: event.name,
                    source: event.source,
                    description: event.description,
                    references: event.references,
                  },
                ]);
                break;

              case 'diff_applied':
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'diff',
                    path: event.path,
                    preview: event.preview,
                  },
                ]);
                void loadWorkspace();
                break;

              case 'file_deleted':
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'failover',
                    message: `Deleted file: ${event.path}`,
                  },
                ]);
                void loadWorkspace();
                break;

              case 'terminal_output':
                setTerminalLogs((prev) => [
                  {
                    id: crypto.randomUUID(),
                    command: event.command,
                    stdout: event.stdout,
                    stderr: event.stderr,
                    exitCode: event.exitCode,
                    timedOut: event.timedOut,
                    timestamp: new Date().toLocaleTimeString(),
                  },
                  ...prev,
                ]);
                setRightTab('terminal');
                break;

              case 'message':
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'assistant',
                    content: event.content,
                    providerId: event.providerId,
                    modelId: event.modelId,
                  },
                ]);
                break;

              case 'error':
                setStreamItems((prev) => [
                  ...prev,
                  { id: crypto.randomUUID(), kind: 'error', error: event.error },
                ]);
                break;

              case 'approval_required':
                setThinkingLabel('Waiting for command approval...');
                setStreamItems((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    kind: 'approval',
                    approvalId: event.approvalId,
                    command: event.command,
                    cwd: event.cwd,
                    status: 'pending',
                  },
                ]);
                break;

              case 'goal_status':
                setStreamItems((prev) => {
                  const existingIdx = [...prev]
                    .reverse()
                    .findIndex((s) => s.kind === 'goal' && s.goal === event.goal);
                  if (existingIdx !== -1 && event.status !== 'active') {
                    const realIdx = prev.length - 1 - existingIdx;
                    return prev.map((s, idx) =>
                      idx === realIdx && s.kind === 'goal'
                        ? { ...s, status: event.status, step: event.step, note: event.note }
                        : s,
                    );
                  }
                  return [
                    ...prev,
                    {
                      id: crypto.randomUUID(),
                      kind: 'goal',
                      goal: event.goal,
                      status: event.status,
                      step: event.step,
                      note: event.note,
                    },
                  ];
                });
                break;

              case 'done':
                setThinkingLabel(null);
                if ((event.mode ?? targetMode) === 'build') {
                  setStreamItems((prev) => [
                    ...prev,
                    {
                      id: crypto.randomUUID(),
                      kind: 'build_summary',
                      filesModified: event.filesModified ?? 0,
                      verificationPassed: event.verificationPassed ?? null,
                      reason: event.reason,
                      stepsUsed: event.stepsUsed,
                      checkpointId: event.checkpointId,
                      tokensSavedEstimate: event.tokensSavedEstimate,
                      executionReport: event.executionReport,
                    },
                  ]);
                }
                break;
            }
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setStreamItems((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              kind: 'error',
              error: err instanceof Error ? err.message : 'Agent stream failed',
            },
          ]);
        }
      } finally {
        setRunning(false);
        setThinkingLabel(null);
        abortRef.current = null;
        if (workspaceRoot) {
          const latestItems = streamItemsRef.current;
          const msgs = latestItems
            .filter(
              (item): item is Extract<StreamItem, { kind: 'user' | 'assistant' }> =>
                item.kind === 'user' || item.kind === 'assistant',
            )
            .map((item) => ({
              role: item.kind === 'user' ? ('user' as const) : ('assistant' as const),
              content: item.content,
            }));
          const firstUser = latestItems.find((i) => i.kind === 'user');
          const title =
            firstUser && firstUser.kind === 'user'
              ? firstUser.content.slice(0, 60)
              : 'Session';
          try {
            const saved = await saveSessionApi({
              id: currentSessionId ?? undefined,
              title,
              workspacePath: workspaceRoot,
              messages: msgs,
              streamItems: latestItems,
            });
            setCurrentSessionId(saved.session.id);
            await loadSessionsForWorkspace(workspaceRoot, false);
          } catch {
            // Ignore session save error
          }
        }
        void loadProviders();
        void loadWorkspace();
        void loadGitStatus();
        void loadUsage();
      }
    },
    [
      running,
      streamItems,
      workspaceRoot,
      currentSessionId,
      settings.maxSteps,
      settings.selectedModel,
      loadSessionsForWorkspace,
      loadProviders,
      loadWorkspace,
      loadGitStatus,
      loadUsage,
    ],
  );

  const slashMatch = prompt.match(/(?:^|\s)\/([a-z0-9_-]*)$/i);
  const slashQuery = slashMatch ? slashMatch[1].toLowerCase() : null;
  const slashMatches =
    slashQuery !== null
      ? skills.filter((s) => s.name.toLowerCase().includes(slashQuery))
      : [];

  const allWorkspaceFiles = flattenFilePaths(workspaceTree);
  const atMatch = !mentionDismissed ? prompt.match(/(?:^|\s)@([a-zA-Z0-9_./\\-]*)$/) : null;
  const atQuery = atMatch ? atMatch[1].toLowerCase() : null;
  const atMatches =
    atQuery !== null
      ? allWorkspaceFiles.filter((f) => f.toLowerCase().includes(atQuery)).slice(0, 12)
      : [];

  function insertAtFile(filePath: string) {
    setPrompt((prev) =>
      prev.replace(/(?:^|\s)@([a-zA-Z0-9_./\\-]*)$/, (full) => {
        const leadingSpace = full.startsWith(' ') ? ' ' : '';
        return `${leadingSpace}@${filePath} `;
      }),
    );
    setMentionIndex(0);
  }

  function insertSlashSkill(skillName: string) {
    setPrompt((prev) => prev.replace(/(?:^|\s)\/([a-z0-9_-]*)$/i, (full) => {
      const leadingSpace = full.startsWith(' ') ? ' ' : '';
      return `${leadingSpace}/${skillName} `;
    }));
    setSlashIndex(0);
  }

  async function compressImageFile(file: File): Promise<string> {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image'));
        el.src = objectUrl;
      });
      const maxEdge = 1280;
      const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height, 1);
      const scale = longest > maxEdge ? maxEdge / longest : 1;
      const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context unavailable');
      }
      ctx.drawImage(img, 0, 0, width, height);

      const webpUrl = canvas.toDataURL('image/webp', 0.82);
      if (webpUrl.startsWith('data:image/webp')) {
        return webpUrl;
      }
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  function handleImageFiles(files: FileList | File[]) {
    setImageError(null);
    const list = Array.from(files);
    for (const file of list) {
      if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
        setImageError('Only PNG, JPG, and WebP images are supported.');
        continue;
      }
      if (file.size > 8 * 1024 * 1024) {
        setImageError(`"${file.name}" exceeds the 8MB raw upload limit.`);
        continue;
      }
      void compressImageFile(file)
        .then((dataUrl) => {
          if (!dataUrl) return;
          if (dataUrl.length > 600_000) {
            setImageError(`"${file.name}" remained too large after compression.`);
            return;
          }
          setAttachedImages((prev) =>
            prev.length >= 3 ? prev : [...prev, { dataUrl, name: file.name || 'screenshot.webp' }],
          );
        })
        .catch(() => {
          setImageError(`Failed to process "${file.name}".`);
        });
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || running) return;
    const text = prompt;
    const imgs = attachedImages;

    // Pre-Flight Credit Guard for Build runs when pool capacity is low or critical
    if (
      mode === 'build' &&
      usage &&
      (usage.capacitySummary.status === 'low' || usage.capacitySummary.status === 'critical')
    ) {
      setLowQuotaPrompt({ text, mode, images: imgs });
      return;
    }

    setPrompt('');
    setAttachedImages([]);
    setImageError(null);
    void executeAgentTurn(text, mode, imgs);
  }

  function handleApproveAndBuild(plan: SavedPlan) {
    setMode('build');
    void executeAgentTurn(
      `Execute the approved plan "${plan.title}" step by step. Apply changes carefully and verify with run_command where appropriate.`,
      'build',
    );
  }

  return (
    <div
      data-accent={settings.themeAccent}
      data-density={settings.uiDensity}
      className="flex h-screen w-screen flex-col bg-[#0B0E12] text-[#E6EDF3]"
    >
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#242C37] bg-[#13171D] px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setLeftCollapsed((v) => !v)}
            className="hidden rounded border border-[#242C37] bg-[#0D1014] p-1 text-[#8B949E] transition hover:text-[#E6EDF3] lg:inline-flex"
            title={leftCollapsed ? 'Expand left rail' : 'Collapse left rail'}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent)] text-[#0B0E12]">
              <Flame className="h-4 w-4 stroke-[2.25]" />
            </div>
            <span className="font-display text-sm font-bold tracking-tight text-[#E6EDF3]">
              Agent Brukk
            </span>
          </div>

          {workspaceRoot && (
            <span
              className="hidden max-w-[240px] truncate rounded border border-[#242C37] bg-[#0B0E12] px-2 py-0.5 font-mono text-[11px] text-[#9BA3B0] md:inline-block"
              title={workspaceRoot}
            >
              {workspaceRoot}
            </span>
          )}

          {gitStatus.isGitRepo && gitStatus.branch && (
            <span
              className="hidden items-center gap-1.5 rounded border border-[#242C37] bg-[#0B0E12] px-2 py-0.5 font-mono text-[11px] text-[#C9D1D9] md:inline-flex"
              title={`${gitStatus.dirtyCount} uncommitted change(s)`}
            >
              <GitBranch className="h-3 w-3 text-[var(--accent)]" />
              <span>{gitStatus.branch}</span>
              {gitStatus.dirtyCount > 0 && (
                <span className="rounded bg-[var(--accent-soft)] px-1 text-[10px] text-[var(--accent)]">
                  {gitStatus.dirtyCount}
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {usage && (
            <button
              type="button"
              onClick={() => {
                setRightCollapsed(false);
                setRightTab('usage');
                setMobilePane('inspect');
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#242C37] bg-[#0D1014] px-2.5 py-1 text-xs font-medium text-[#C9D1D9] transition hover:border-[#3A4556]"
              title="Open Quota & Usage Inspector"
            >
              <Gauge className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="capitalize">{usage.capacitySummary.status}</span>
              <span className="hidden font-mono text-[10.5px] text-[#8B949E] sm:inline">
                ({usage.capacitySummary.healthyModels}/{usage.capacitySummary.totalConfiguredModels})
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#242C37] bg-[#1A2028] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
          >
            <Settings className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline">Settings</span>
            {configuredProvidersCount > 0 && (
              <span className="rounded bg-[var(--accent-soft)] px-1.5 font-mono text-[10px] text-[var(--accent)]">
                {configuredProvidersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setRightCollapsed((v) => !v)}
            className="hidden rounded border border-[#242C37] bg-[#0D1014] p-1.5 text-[#8B949E] transition hover:text-[#E6EDF3] lg:inline-flex"
            title={rightCollapsed ? 'Expand right inspector' : 'Collapse right inspector'}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main 3-Pane IDE Workspace */}
      <div className="flex min-h-0 flex-1">
        {/* Left Rail (260px, collapsible) */}
        <aside
          className={`${
            mobilePane === 'files' ? 'flex w-full' : 'hidden'
          } ${
            leftCollapsed ? 'lg:hidden' : 'lg:flex lg:w-[260px]'
          } shrink-0 flex-col border-r border-[#1F2631] bg-[#10141A]`}
        >
          {/* + New Chat & Workspace Selector */}
          <div className="space-y-2.5 border-b border-[#1F2631] p-3">
            <button
              type="button"
              disabled={running}
              onClick={() => {
                setCurrentSessionId(null);
                setStreamItems([]);
                setTerminalLogs([]);
                setMobilePane('chat');
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[#0B0E12] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              New Chat
            </button>

            <form onSubmit={handleSetWorkspace}>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={workspaceInput}
                  onChange={(e) => setWorkspaceInput(e.target.value)}
                  placeholder="C:\path\to\project"
                  className="min-w-0 flex-1 rounded border border-[#242C37] bg-[#0B0E12] px-2 py-1 font-mono text-[11px] text-[#E6EDF3] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingWorkspace}
                  className="rounded border border-[#242C37] bg-[#151A22] px-2 py-1 text-[11px] font-medium text-[#C9D1D9] transition hover:border-[var(--accent)] disabled:opacity-50"
                >
                  Set
                </button>
              </div>
              {workspaceError && (
                <p className="mt-1 text-[11px] text-[#F87171]">{workspaceError}</p>
              )}
            </form>
          </div>

          {/* Searchable Recent Chats */}
          <div className="flex min-h-0 flex-1 flex-col border-b border-[#1F2631]">
            <div className="flex items-center gap-1.5 border-b border-[#1F2631]/60 px-3 py-1.5">
              <Search className="h-3 w-3 shrink-0 text-[#6E7681]" />
              <input
                type="text"
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="Search recent chats..."
                className="min-w-0 flex-1 bg-transparent text-[11px] text-[#D0D7DE] placeholder:text-[#6E7681] focus:outline-none"
              />
            </div>
            <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {sessions
                .filter(
                  (s) =>
                    !sessionSearch.trim() ||
                    s.title.toLowerCase().includes(sessionSearch.trim().toLowerCase()),
                )
                .map((s) => {
                  const isActive = s.id === currentSessionId;
                  return (
                    <div
                      key={s.id}
                      className={`group flex items-center justify-between gap-1 rounded px-2 py-1.5 text-xs transition ${
                        isActive
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[#C9D1D9] hover:bg-[#151A22]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={running}
                        onClick={async () => {
                          try {
                            const res = await fetchSessionById(s.id);
                            setCurrentSessionId(res.session.id);
                            setStreamItems(res.session.streamItems as StreamItem[]);
                            setMobilePane('chat');
                          } catch {
                            // Ignore load error
                          }
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-[11.5px] font-medium">{s.title}</div>
                        <div className="font-mono text-[9.5px] text-[#6E7681]">
                          {new Date(s.updatedAt).toLocaleDateString()} · {s.messageCount}m
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={running}
                        onClick={async () => {
                          try {
                            await deleteSessionApi(s.id);
                            setSessions((prev) => prev.filter((item) => item.id !== s.id));
                            if (currentSessionId === s.id) {
                              setCurrentSessionId(null);
                              setStreamItems([]);
                            }
                          } catch {
                            // Ignore delete error
                          }
                        }}
                        className="hidden rounded p-1 text-[#6E7681] hover:text-[#F87171] group-hover:inline-flex"
                        title="Delete session"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              {sessions.length === 0 && (
                <p className="px-2 py-2 text-[11px] text-[#6E7681]">No saved chats yet.</p>
              )}
            </div>
          </div>

          {/* Single-Expanded Accordions: Files | Skills | MCP Servers */}
          <div className="flex flex-col">
            {/* Files Accordion */}
            <div className="border-b border-[#1F2631]">
              <button
                type="button"
                onClick={() => setLeftAccordion('files')}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[#9BA3B0] hover:text-[#E6EDF3]"
              >
                <span className="flex items-center gap-1.5">
                  {leftAccordion === 'files' ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <FolderTree className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Files
                </span>
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    void loadWorkspace();
                  }}
                  className="rounded p-0.5 hover:bg-[#1A2028]"
                  title="Refresh file tree"
                >
                  <RefreshCw className="h-3 w-3" />
                </span>
              </button>
              {leftAccordion === 'files' && (
                <div className="max-h-52 overflow-y-auto px-2 pb-2">
                  <FileTree
                    nodes={workspaceTree}
                    onSelectFile={(relPath) => {
                      setPrompt((prev) =>
                        prev ? `${prev} @${relPath} ` : `Inspect @${relPath} and explain it.`,
                      );
                      setMobilePane('chat');
                    }}
                  />
                </div>
              )}
            </div>

            {/* Skills Accordion */}
            <div className="border-b border-[#1F2631]">
              <button
                type="button"
                onClick={() => setLeftAccordion('skills')}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[#9BA3B0] hover:text-[#E6EDF3]"
              >
                <span className="flex items-center gap-1.5">
                  {leftAccordion === 'skills' ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Skills ({skills.length})
                </span>
              </button>
              {leftAccordion === 'skills' && (
                <div className="max-h-48 space-y-1 overflow-y-auto px-2 pb-2">
                  {skills.length === 0 ? (
                    <p className="px-1.5 py-1 text-[11px] text-[#56606D]">No skills discovered.</p>
                  ) : (
                    skills.map((skill) => {
                      const isActive = activeSkillNames.includes(skill.name);
                      return (
                        <button
                          key={`${skill.source}:${skill.name}`}
                          type="button"
                          onClick={() =>
                            setPrompt((prev) =>
                              prev ? `${prev.trimEnd()} /${skill.name} ` : `/${skill.name} `,
                            )
                          }
                          title={skill.description}
                          className={`flex w-full items-center justify-between rounded border px-2 py-1 text-left text-xs transition ${
                            isActive
                              ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[#242C37] bg-[#0B0E12] text-[#C9D1D9] hover:border-[#333E4D]'
                          }`}
                        >
                          <span className="truncate font-mono text-[11px]">/{skill.name}</span>
                          <span className="ml-1.5 shrink-0 rounded bg-[#1A2028] px-1.5 py-0.5 text-[10px] text-[#8B949E]">
                            {skill.source}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* MCP Servers Accordion */}
            <div className="border-b border-[#1F2631]">
              <button
                type="button"
                onClick={() => setLeftAccordion('mcp')}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[#9BA3B0] hover:text-[#E6EDF3]"
              >
                <span className="flex items-center gap-1.5">
                  {leftAccordion === 'mcp' ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <Plug className="h-3.5 w-3.5 text-[var(--accent)]" />
                  MCP Servers ({mcpServers.length})
                </span>
                <span
                  onClick={async (e) => {
                    e.stopPropagation();
                    setReloadingMcp(true);
                    try {
                      const data = await reloadMcpServers();
                      setMcpServers(data.servers);
                    } finally {
                      setReloadingMcp(false);
                    }
                  }}
                  className="rounded p-0.5 hover:bg-[#1A2028]"
                  title="Reload .forge/mcp.json"
                >
                  <RefreshCw className={`h-3 w-3 ${reloadingMcp ? 'animate-spin' : ''}`} />
                </span>
              </button>
              {leftAccordion === 'mcp' && (
                <div className="max-h-40 space-y-1 overflow-y-auto px-2 pb-2">
                  {mcpServers.length === 0 ? (
                    <p className="px-1.5 py-1 text-[11px] text-[#56606D]">
                      No MCP servers in <code className="text-[#8B949E]">.forge/mcp.json</code>.
                    </p>
                  ) : (
                    mcpServers.map((srv) => (
                      <div
                        key={srv.name}
                        title={srv.error ?? `${srv.tools.length} tool(s)`}
                        className="flex items-center justify-between rounded border border-[#242C37] bg-[#0B0E12] px-2 py-1 text-xs"
                      >
                        <span className="truncate font-mono text-[11px] text-[#C9D1D9]">
                          {srv.name}
                        </span>
                        <div className="ml-1.5 flex shrink-0 items-center gap-1">
                          <span className="font-mono text-[10px] text-[#8B949E]">
                            {srv.tools.length}t
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              srv.status === 'connected'
                                ? 'bg-[#34D399]/15 text-[#34D399]'
                                : srv.status === 'error'
                                  ? 'bg-[#F87171]/15 text-[#F87171]'
                                  : 'bg-[#1A2028] text-[#8B949E]'
                            }`}
                          >
                            {srv.status}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pinned Settings Footer in Left Rail */}
          <div className="p-2.5">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex w-full items-center justify-between rounded-md border border-[#1F2631] bg-[#151A22] px-3 py-1.5 text-xs font-medium text-[#C9D1D9] transition hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
            >
              <span className="flex items-center gap-2">
                <Settings className="h-3.5 w-3.5 text-[var(--accent)]" />
                Settings &amp; Rules
              </span>
              <span className="font-mono text-[10px] text-[#8B949E]">
                {configuredProvidersCount} keys
              </span>
            </button>
          </div>
        </aside>

        {/* Center Pane: Live SSE Agent Stream */}
        <main
          className={`${
            mobilePane === 'chat' ? 'flex' : 'hidden'
          } min-w-0 flex-1 flex-col bg-[#0D1014] lg:flex`}
        >
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {serverError && (
              <div className="mb-4 flex items-center gap-2 rounded-md border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#F87171]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            {streamItems.length === 0 ? (
              <div className="mx-auto mt-10 max-w-xl rounded-lg border border-[#242C37] bg-[#13171D] p-6">
                <h1 className="font-display text-lg font-semibold text-[#E6EDF3]">
                  Mode-Gated Agent Workspace
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-[#8B949E]">
                  Start in <strong className="text-[#34D399]">Chat / Plan Mode</strong> to explore
                  the workspace safely with read-only tools (<code className="text-[#C9D1D9]">list_dir</code>,{' '}
                  <code className="text-[#C9D1D9]">read_file</code>,{' '}
                  <code className="text-[#C9D1D9]">search_code</code>,{' '}
                  <code className="text-[#C9D1D9]">save_plan</code>). When a plan is saved, click{' '}
                  <strong className="text-[#E58A3C]">Approve &amp; Build</strong> to switch to Build
                  Mode and execute it.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#E58A3C] px-3.5 py-1.5 text-xs font-medium text-[#0D1014] transition hover:bg-[#F09A4E]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Model Settings
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPrompt(
                        'List the files in this workspace, read README.md, and save a brief plan to add a hello-world TypeScript script.',
                      )
                    }
                    className="rounded-md border border-[#242C37] bg-[#1A2028] px-3.5 py-1.5 text-xs text-[#C9D1D9] transition hover:border-[#333E4D]"
                  >
                    Load sample Plan prompt
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-3">
                {streamItems.map((item) => {
                  if (item.kind === 'user') {
                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border border-[#242C37] bg-[#1A2028] p-3.5"
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] text-[#8B949E]">
                          <span className="font-mono text-[#E58A3C]">you · {item.mode}</span>
                          <span>{item.timestamp}</span>
                        </div>
                        {item.images && item.images.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-2">
                            {item.images.map((img, i) => (
                              <img
                                key={i}
                                src={img.dataUrl}
                                alt={img.name}
                                className="h-16 w-16 rounded border border-[#242C37] object-cover"
                              />
                            ))}
                          </div>
                        )}
                        <p className="text-sm text-[#E6EDF3]">{item.content}</p>
                      </div>
                    );
                  }

                  if (item.kind === 'goal') {
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
                          item.status === 'achieved'
                            ? 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]'
                            : item.status === 'failed'
                              ? 'border-[#F87171]/50 bg-[#F87171]/10 text-[#F87171]'
                              : 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2 font-medium">
                          <Target className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">/goal: {item.goal}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] uppercase">
                          {item.status === 'active' ? 'Auto-Iterating' : item.status}
                        </span>
                      </div>
                    );
                  }

                  if (item.kind === 'tool') {
                    return (
                      <ToolCallCard
                        key={item.id}
                        name={item.name}
                        args={item.args}
                        status={item.status}
                        output={item.output}
                        hooks={item.hooks}
                      />
                    );
                  }

                  if (item.kind === 'subagent') {
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-[#242C37] bg-[#13171D] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Search className="h-3.5 w-3.5 shrink-0 text-[#E58A3C]" />
                          <span className="font-mono text-[11px] font-medium text-[#E6EDF3]">
                            explore_codebase
                          </span>
                          <span className="truncate text-[11px] text-[#8B949E]">
                            {item.query}
                          </span>
                        </div>
                        <span className="flex shrink-0 items-center gap-1 font-mono text-[11px]">
                          {item.status === 'running' ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin text-[#E58A3C]" />
                              <span className="text-[#8B949E]">Exploring...</span>
                            </>
                          ) : item.status === 'done' ? (
                            <span className="text-[#34D399]">
                              Done ({item.stepsUsed ?? 0}s)
                            </span>
                          ) : (
                            <span className="text-[#F87171]">Stopped</span>
                          )}
                        </span>
                      </div>
                    );
                  }

                  if (item.kind === 'diff') {
                    return (
                      <div
                        key={item.id}
                        className="overflow-hidden rounded-md border border-[#242C37] bg-[#13171D]"
                      >
                        <div className="border-b border-[#242C37] px-3 py-1.5 font-mono text-[11px] text-[#E58A3C]">
                          diff applied · {item.path}
                        </div>
                        <pre className="max-h-60 overflow-auto p-3 font-mono text-[11px] leading-relaxed">
                          {item.preview.split('\n').map((line, i) => (
                            <div
                              key={i}
                              className={
                                line.startsWith('+')
                                  ? 'text-[#34D399]'
                                  : line.startsWith('-')
                                    ? 'text-[#F87171]'
                                    : 'text-[#8B949E]'
                              }
                            >
                              {line}
                            </div>
                          ))}
                        </pre>
                      </div>
                    );
                  }

                  if (item.kind === 'plan') {
                    return (
                      <PlanApprovalCard
                        key={item.id}
                        plan={item.plan}
                        disabled={running}
                        onApproveAndBuild={handleApproveAndBuild}
                      />
                    );
                  }

                  if (item.kind === 'skill') {
                    return (
                      <div
                        key={item.id}
                        className="flex items-start gap-2.5 rounded-md border border-[#E58A3C]/40 bg-[#E58A3C]/10 px-3.5 py-2.5 text-xs"
                      >
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E58A3C]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#E58A3C]">
                              /{item.name}
                            </span>
                            <span className="rounded bg-[#13171D] px-1.5 py-0.5 text-[10px] text-[#8B949E]">
                              {item.source}
                            </span>
                            {item.references.length > 0 && (
                              <span className="text-[10px] text-[#C9D1D9]">
                                {item.references.length} bundled ref(s)
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#C9D1D9]">{item.description}</p>
                        </div>
                      </div>
                    );
                  }

                  if (item.kind === 'vision_spec') {
                    return (
                      <div
                        key={item.id}
                        className="rounded-md border border-[#38BDF8]/35 bg-[#111822] px-3.5 py-2.5 text-xs"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium text-[#38BDF8]">
                            <ImageIcon className="h-3.5 w-3.5" />
                            Visual Spec Extracted
                          </span>
                          <span className="font-mono text-[10px] text-[#8B949E]">
                            {item.providerId}:{item.modelId} · {item.latencyMs}ms
                          </span>
                        </div>
                        <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#C9D1D9]">
                          {item.spec}
                        </pre>
                      </div>
                    );
                  }

                  if (item.kind === 'failover') {
                    return (
                      <div
                        key={item.id}
                        className="rounded border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3 py-2 font-mono text-[11px] text-[#FBBF24]"
                      >
                        {item.message}
                      </div>
                    );
                  }

                  if (item.kind === 'error') {
                    return (
                      <div
                        key={item.id}
                        className="rounded border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#F87171]"
                      >
                        {item.error}
                      </div>
                    );
                  }

                  if (item.kind === 'approval') {
                    return (
                      <div
                        key={item.id}
                        className="rounded-md border border-[#E58A3C]/50 bg-[#13171D] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium text-[#E58A3C]">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            Command Approval Required
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                              item.status === 'pending'
                                ? 'bg-[#E58A3C]/15 text-[#E58A3C]'
                                : item.status === 'approved'
                                  ? 'bg-[#34D399]/15 text-[#34D399]'
                                  : 'bg-[#F87171]/15 text-[#F87171]'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <pre className="mt-2 overflow-x-auto rounded border border-[#242C37] bg-[#0D1014] p-2 font-mono text-[11px] text-[#E6EDF3]">
                          $ {item.command}
                        </pre>
                        <p className="mt-1 truncate font-mono text-[10px] text-[#8B949E]">
                          cwd: {item.cwd}
                        </p>
                        {item.status === 'pending' && (
                          <div className="mt-3 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                setStreamItems((prev) =>
                                  prev.map((s) =>
                                    s.id === item.id && s.kind === 'approval'
                                      ? { ...s, status: 'approved' }
                                      : s,
                                  ),
                                );
                                await approveCommandApi(item.approvalId, true);
                              }}
                              className="inline-flex items-center gap-1 rounded bg-[#34D399] px-3 py-1 text-xs font-semibold text-[#0D1014] transition hover:bg-[#4ADE80]"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Allow
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setStreamItems((prev) =>
                                  prev.map((s) =>
                                    s.id === item.id && s.kind === 'approval'
                                      ? { ...s, status: 'denied' }
                                      : s,
                                  ),
                                );
                                await approveCommandApi(item.approvalId, false);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#F87171]/50 bg-[#F87171]/10 px-3 py-1 text-xs font-semibold text-[#F87171] transition hover:bg-[#F87171]/20"
                            >
                              <X className="h-3.5 w-3.5" />
                              Deny
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }

                  if (item.kind === 'build_summary') {
                    return (
                      <ExecutionReportCard
                        key={item.id}
                        report={item.executionReport}
                        filesModifiedFallback={item.filesModified}
                        verificationPassed={item.verificationPassed}
                        reason={item.reason}
                        stepsUsed={item.stepsUsed}
                        checkpointId={item.checkpointId}
                        reverted={item.reverted}
                        reverting={revertingCheckpointId === item.checkpointId}
                        tokensSavedEstimate={item.tokensSavedEstimate}
                        onRevert={async (cpId) => {
                          setRevertingCheckpointId(cpId);
                          try {
                            const res = await revertCheckpointApi(cpId);
                            setWorkspaceTree(res.tree);
                            void loadGitStatus();
                            setStreamItems((prev) =>
                              prev.map((s) =>
                                s.id === item.id && s.kind === 'build_summary'
                                  ? { ...s, reverted: true }
                                  : s,
                              ),
                            );
                          } finally {
                            setRevertingCheckpointId(null);
                          }
                        }}
                      />
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-[#242C37] bg-[#13171D] p-4"
                    >
                      <div className="mb-2 flex items-center justify-between text-[11px] text-[#8B949E]">
                        <span className="inline-flex items-center gap-1 font-mono text-[#34D399]">
                          <CheckCircle2 className="h-3 w-3" />
                          {item.providerId}:{item.modelId}
                        </span>
                      </div>
                      <MarkdownMessage content={item.content} />
                    </div>
                  );
                })}

                {thinkingLabel && (
                  <div className="flex items-center gap-2 px-1 py-1 text-xs text-[#8B949E]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E58A3C]" />
                    <span className="font-mono">{thinkingLabel}</span>
                  </div>
                )}

                <div ref={streamEndRef} />
              </div>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="relative border-t border-[#242C37] bg-[#13171D] p-3 sm:px-4"
          >
            {(attachedImages.length > 0 || imageError) && (
              <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-2">
                {attachedImages.map((img, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-1.5 rounded border border-[#242C37] bg-[#0D1014] py-1 pr-1.5 pl-1 text-[11px] text-[#C9D1D9]"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      className="h-6 w-6 rounded object-cover"
                    />
                    <span className="max-w-28 truncate font-mono">{img.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-0.5 text-[#8B949E] hover:text-[#F87171]"
                      aria-label="Remove image"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {imageError && <span className="text-xs text-[#F87171]">{imageError}</span>}
              </div>
            )}

            <div className="relative mx-auto flex max-w-3xl items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleImageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={running || attachedImages.length >= 3}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#242C37] bg-[#0D1014] text-[#8B949E] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                title="Attach screenshot (PNG/JPG/WebP, max 4MB, or Ctrl+V)"
              >
                <ImagePlus className="h-4 w-4" />
              </button>
              {slashMatches.length > 0 && !running && (
                <div className="absolute bottom-full left-0 z-20 mb-2 w-full max-w-md overflow-hidden rounded-md border border-[#242C37] bg-[#13171D] shadow-xl">
                  <div className="border-b border-[#242C37] px-3 py-1.5 text-[10px] font-medium text-[#8B949E]">
                    Slash Skills (Tab or Enter to insert)
                  </div>
                  <div className="max-h-48 overflow-y-auto p-1">
                    {slashMatches.map((s, idx) => (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => insertSlashSkill(s.name)}
                        className={`flex w-full items-start justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition ${
                          idx === slashIndex % slashMatches.length
                            ? 'bg-[#E58A3C]/15 text-[#E58A3C]'
                            : 'text-[#E6EDF3] hover:bg-[#1A2028]'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-medium">/{s.name}</span>
                          <p className="truncate text-[11px] text-[#8B949E]">{s.description}</p>
                        </div>
                        <span className="shrink-0 rounded bg-[#0D1014] px-1.5 py-0.5 text-[10px] text-[#8B949E]">
                          {s.source}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {atMatches.length > 0 && slashMatches.length === 0 && !running && (
                <div className="absolute bottom-full left-0 z-20 mb-2 w-full max-w-md overflow-hidden rounded-md border border-[#242C37] bg-[#13171D] shadow-xl">
                  <div className="border-b border-[#242C37] px-3 py-1.5 text-[10px] font-medium text-[#8B949E]">
                    Pin Workspace File (Tab or Enter to insert, Esc to close)
                  </div>
                  <div className="max-h-48 overflow-y-auto p-1">
                    {atMatches.map((filePath, idx) => (
                      <button
                        key={filePath}
                        type="button"
                        onClick={() => insertAtFile(filePath)}
                        className={`flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left font-mono text-xs transition ${
                          idx === mentionIndex % atMatches.length
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[#E6EDF3] hover:bg-[#1A2028]'
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span className="truncate">{filePath}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <textarea
                rows={2}
                value={prompt}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files && files.length > 0) {
                    const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
                    if (imgs.length > 0) {
                      e.preventDefault();
                      handleImageFiles(imgs);
                    }
                  }
                }}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  setSlashIndex(0);
                  setMentionIndex(0);
                  setMentionDismissed(false);
                }}
                onKeyDown={(e) => {
                  if (atMatches.length > 0 && slashMatches.length === 0) {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setMentionDismissed(true);
                      return;
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setMentionIndex((i) => (i + 1) % atMatches.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setMentionIndex((i) => (i - 1 + atMatches.length) % atMatches.length);
                      return;
                    }
                    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                      e.preventDefault();
                      const target = atMatches[mentionIndex % atMatches.length];
                      if (target) insertAtFile(target);
                      return;
                    }
                  }
                  if (slashMatches.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSlashIndex((i) => (i + 1) % slashMatches.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                      return;
                    }
                    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                      e.preventDefault();
                      const target = slashMatches[slashIndex % slashMatches.length];
                      if (target) insertSlashSkill(target.name);
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder={
                  mode === 'plan'
                    ? 'Ask Agent Brukk to inspect or design a plan (type / for skills)...'
                    : 'Instruct Agent Brukk to build, edit files, or run commands (type / for skills)...'
                }
                className="flex-1 resize-none rounded-md border border-[#242C37] bg-[#0D1014] px-3 py-2 text-sm text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[#E58A3C] focus:outline-none"
              />

              {running ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#F87171]/50 bg-[#F87171]/15 px-4 text-xs font-medium text-[#F87171] transition hover:bg-[#F87171]/25"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!prompt.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 text-xs font-semibold text-[#0B0E12] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {mode === 'plan' ? 'Plan' : 'Build'}
                </button>
              )}
            </div>

            {/* Pre-Flight Credit Guard Warning Bar */}
            {lowQuotaPrompt && (
              <div className="mx-auto mt-2.5 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-md border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3 py-2 text-xs">
                <span className="font-medium text-[#FBBF24]">
                  Low Quota Warning ({usage?.capacitySummary.status} capacity ·{' '}
                  {usage?.capacitySummary.healthyModels}/{usage?.capacitySummary.totalConfiguredModels}{' '}
                  healthy).
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const pending = lowQuotaPrompt;
                      setLowQuotaPrompt(null);
                      setPrompt('');
                      setAttachedImages([]);
                      setImageError(null);
                      void executeAgentTurn(pending.text, pending.mode, pending.images, {
                        economyMode: true,
                      });
                    }}
                    className="rounded border border-[#FBBF24]/50 bg-[#13171D] px-2.5 py-1 text-[11px] font-medium text-[#FBBF24] hover:bg-[#1A2028]"
                  >
                    Continue in Economy Mode
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const pending = lowQuotaPrompt;
                      setLowQuotaPrompt(null);
                      setPrompt('');
                      setAttachedImages([]);
                      setImageError(null);
                      setSettings((s) => ({ ...s, selectedModel: 'auto' }));
                      void updateSettingsApi({ selectedModel: 'auto' });
                      void executeAgentTurn(pending.text, pending.mode, pending.images, {
                        selectedModelOverride: 'auto',
                      });
                    }}
                    className="rounded border border-[#34D399]/50 bg-[#13171D] px-2.5 py-1 text-[11px] font-medium text-[#34D399] hover:bg-[#1A2028]"
                  >
                    Switch to Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => setLowQuotaPrompt(null)}
                    className="rounded px-2 py-1 text-[11px] text-[#8B949E] hover:text-[#E6EDF3]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Docked Composer Control Bar */}
            <div className="mx-auto mt-2 flex max-w-3xl flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md border border-[#242C37] bg-[#0B0E12] p-0.5 text-[11px]">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setMode('plan')}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      mode === 'plan'
                        ? 'bg-[#34D399]/15 text-[#34D399]'
                        : 'text-[#8B949E] hover:text-[#E6EDF3]'
                    }`}
                  >
                    Plan
                  </button>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setMode('build')}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      mode === 'build'
                        ? 'bg-[var(--accent)] text-[#0B0E12]'
                        : 'text-[#8B949E] hover:text-[#E6EDF3]'
                    }`}
                  >
                    Build
                  </button>
                </div>

                <ModelPicker
                  selectedModel={settings.selectedModel}
                  usage={usage}
                  disabled={running}
                  onSelect={(modelKey) => {
                    setSettings((s) => ({ ...s, selectedModel: modelKey }));
                    void updateSettingsApi({ selectedModel: modelKey });
                  }}
                />
              </div>

              <div className="flex items-center gap-3 font-mono text-[10.5px] text-[#6E7681]">
                <span>@file · /skill · /goal · /compact</span>
                {usage && (
                  <span className="hidden sm:inline">
                    pool: {usage.capacitySummary.healthyModels}/{usage.capacitySummary.totalConfiguredModels}
                  </span>
                )}
              </div>
            </div>
          </form>
        </main>

        {/* Right Inspector (380px, collapsible): Plan | Term | Usage | Preview */}
        <aside
          className={`${
            mobilePane === 'inspect' ? 'flex w-full' : 'hidden'
          } ${
            rightCollapsed ? 'lg:hidden' : 'lg:flex lg:w-[380px]'
          } shrink-0 flex-col border-l border-[#1F2631] bg-[#10141A]`}
        >
          <div className="grid grid-cols-4 border-b border-[#1F2631] text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setRightTab('plan')}
              className={`flex items-center justify-center gap-1 border-b-2 py-2.5 transition ${
                rightTab === 'plan'
                  ? 'border-[var(--accent)] text-[#E6EDF3]'
                  : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Plan
            </button>
            <button
              type="button"
              onClick={() => setRightTab('terminal')}
              className={`flex items-center justify-center gap-1 border-b-2 py-2.5 transition ${
                rightTab === 'terminal'
                  ? 'border-[var(--accent)] text-[#E6EDF3]'
                  : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Term
            </button>
            <button
              type="button"
              onClick={() => setRightTab('usage')}
              className={`flex items-center justify-center gap-1 border-b-2 py-2.5 transition ${
                rightTab === 'usage'
                  ? 'border-[var(--accent)] text-[#E6EDF3]'
                  : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Usage
            </button>
            <button
              type="button"
              onClick={() => setRightTab('preview')}
              className={`flex items-center justify-center gap-1 border-b-2 py-2.5 transition ${
                rightTab === 'preview'
                  ? 'border-[var(--accent)] text-[#E6EDF3]'
                  : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Preview
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5">
            {rightTab === 'plan' && (
              activePlan ? (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap rounded-md border border-[#242C37] bg-[#0D1014] p-3 font-mono text-[11px] leading-relaxed text-[#C9D1D9]">
                    {activePlan.markdown}
                  </pre>
                  {mode === 'plan' && (
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => handleApproveAndBuild(activePlan)}
                      className="w-full rounded-md bg-[#E58A3C] py-2 text-xs font-semibold text-[#0D1014] transition hover:bg-[#F09A4E] disabled:opacity-50"
                    >
                      Approve &amp; Build
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#8B949E]">
                  No plan saved yet. Ask Agent Brukk in Plan Mode to create a plan and it will appear
                  here (<code className="text-[#C9D1D9]">.forge/PLAN.md</code>).
                </p>
              )
            )}

            {rightTab === 'terminal' && (
              terminalLogs.length === 0 ? (
                <p className="text-xs text-[#8B949E]">
                  No commands executed yet. Commands run in Build Mode via{' '}
                  <code className="text-[#C9D1D9]">run_command</code> appear here.
                </p>
              ) : (
                <div className="space-y-3">
                  {terminalLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-md border border-[#242C37] bg-[#0D1014] p-3"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[#242C37] pb-1.5">
                        <code className="truncate font-mono text-[11px] text-[#E6EDF3]">
                          $ {log.command}
                        </code>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            log.timedOut || log.exitCode !== 0
                              ? 'bg-[#F87171]/15 text-[#F87171]'
                              : 'bg-[#34D399]/15 text-[#34D399]'
                          }`}
                        >
                          {log.timedOut ? 'TIMEOUT' : `exit ${log.exitCode}`}
                        </span>
                      </div>
                      {log.stdout && (
                        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[#C9D1D9]">
                          {log.stdout}
                        </pre>
                      )}
                      {log.stderr && (
                        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[#F87171]">
                          {log.stderr}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )
            )}

            {rightTab === 'usage' && (
              <UsageInspector
                usage={usage}
                refreshing={refreshingUsage}
                onRefresh={() => void handleRefreshUsage()}
              />
            )}

            {rightTab === 'preview' && (
              <div className="flex h-full flex-col gap-2.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setPreviewError(null);
                    try {
                      const u = new URL(previewUrlInput.trim());
                      if (
                        u.protocol !== 'http:' ||
                        (u.hostname !== 'localhost' && u.hostname !== '127.0.0.1')
                      ) {
                        setPreviewError('Only http://localhost:<port> or http://127.0.0.1:<port> URLs are allowed.');
                        return;
                      }
                      setPreviewUrl(u.toString());
                      setPreviewKey((k) => k + 1);
                    } catch {
                      setPreviewError('Enter a valid local URL (e.g. http://localhost:5173).');
                    }
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={previewUrlInput}
                    onChange={(e) => setPreviewUrlInput(e.target.value)}
                    placeholder="http://localhost:5173"
                    className="min-w-0 flex-1 rounded border border-[#242C37] bg-[#0B0E12] px-2 py-1 font-mono text-[11px] text-[#E6EDF3] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setPreviewKey((k) => k + 1)}
                    className="rounded border border-[#242C37] bg-[#1A2028] p-1.5 text-[#8B949E] hover:text-[#E6EDF3]"
                    title="Reload preview"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded border border-[#242C37] bg-[#1A2028] p-1.5 text-[#8B949E] hover:text-[#E6EDF3]"
                    title="Open in new tab"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewViewport((v) => (v === 'desktop' ? 'mobile' : 'desktop'))
                    }
                    className="rounded border border-[#242C37] bg-[#1A2028] p-1.5 text-[var(--accent)]"
                    title={previewViewport === 'desktop' ? 'Switch to Mobile (390px)' : 'Switch to Desktop (100%)'}
                  >
                    {previewViewport === 'desktop' ? (
                      <Smartphone className="h-3.5 w-3.5" />
                    ) : (
                      <Monitor className="h-3.5 w-3.5" />
                    )}
                  </button>
                </form>

                {previewError && <p className="text-[11px] text-[#F87171]">{previewError}</p>}

                <div className="flex flex-1 justify-center overflow-hidden rounded-md border border-[#242C37] bg-[#0B0E12]">
                  <iframe
                    key={previewKey}
                    src={previewUrl}
                    title="Agent Brukk Live Preview"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    style={{
                      width: previewViewport === 'mobile' ? '390px' : '100%',
                      height: '100%',
                    }}
                    className="border-0 bg-white transition-all"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-[#242C37] px-3.5 py-2 text-right font-mono text-[10px] leading-tight text-[#56606D]">
            <div>Developed by,</div>
            <div className="text-[#E58A3C]/85">Akhil Jojo</div>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Tab Bar (< lg) */}
      <nav
        className="grid shrink-0 grid-cols-3 border-t border-[#242C37] bg-[#13171D] pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Mobile workspace navigation"
      >
        <button
          type="button"
          onClick={() => setMobilePane('chat')}
          className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition ${
            mobilePane === 'chat' ? 'text-[#E58A3C]' : 'text-[#8B949E]'
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          Chat
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('files')}
          className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition ${
            mobilePane === 'files' ? 'text-[#E58A3C]' : 'text-[#8B949E]'
          }`}
        >
          <FolderTree className="h-4 w-4" />
          Files &amp; Skills
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('inspect')}
          className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition ${
            mobilePane === 'inspect' ? 'text-[#E58A3C]' : 'text-[#8B949E]'
          }`}
        >
          <Terminal className="h-4 w-4" />
          Plan / Terminal
        </button>
      </nav>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        providers={providers}
        settings={settings}
        workspaceRoot={workspaceRoot}
        onProvidersUpdated={loadProviders}
        onSettingsUpdated={(next) => setSettings(next)}
        onMcpUpdated={(status) => setMcpServers(status.servers)}
      />

      <UnlockModal
        open={unlockOpen}
        onUnlocked={async () => {
          setUnlockOpen(false);
          await Promise.all([
            loadSettings(),
            loadProviders(),
            loadWorkspace(),
            loadSkills(),
            loadMcp(),
            loadGitStatus(),
            loadUsage(),
          ]);
        }}
      />
    </div>
  );
}

export default App;
