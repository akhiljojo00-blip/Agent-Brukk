import crypto from 'node:crypto';

const SHELL_META_RE = /&&|\|\||[;|><`\r\n&]|\$\(/;

const SAFE_COMMAND_PATTERNS: RegExp[] = [
  /^tsc(\s+--noEmit)?$/i,
  /^npx\s+tsc(\s+--noEmit)?$/i,
  /^npm\s+run\s+(build|typecheck|lint|test)(:[a-z0-9_-]+)?$/i,
  /^npm\s+test$/i,
  /^node\s+(-v|--version)$/i,
  /^node\s+--test(\s+[a-zA-Z0-9_./\\-]+)?$/i,
  /^git\s+(status|diff)(\s+[a-zA-Z0-9_./\\-]+)?$/i,
  /^dir(\s+[a-zA-Z0-9_./\\-]+)?$/i,
];

export function isAutoApprovedCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed || SHELL_META_RE.test(trimmed)) {
    return false;
  }
  return SAFE_COMMAND_PATTERNS.some((re) => re.test(trimmed));
}

interface PendingApproval {
  resolve: (approved: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingApprovals = new Map<string, PendingApproval>();
const DEFAULT_APPROVAL_TIMEOUT_MS = 120_000;

export function createApprovalId(): string {
  return `apr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export function waitForCommandApproval(
  approvalId: string,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_APPROVAL_TIMEOUT_MS,
): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const cleanup = () => {
      const entry = pendingApprovals.get(approvalId);
      if (entry) {
        clearTimeout(entry.timer);
        pendingApprovals.delete(approvalId);
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      resolve(false);
    };

    const timer = setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);

    pendingApprovals.set(approvalId, {
      resolve: (approved: boolean) => {
        cleanup();
        resolve(approved);
      },
      timer,
    });

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function resolveCommandApproval(approvalId: string, approved: boolean): boolean {
  const entry = pendingApprovals.get(approvalId);
  if (!entry) return false;
  entry.resolve(approved);
  return true;
}
