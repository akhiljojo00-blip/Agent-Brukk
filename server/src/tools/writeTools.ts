import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getWorkspaceRoot, resolveSafePath } from '../guardrails/workspace.js';

export const ApplyDiffSchema = z.object({
  path: z.string().min(1, 'path is required'),
  search: z.string().min(1, 'search block cannot be empty'),
  replace: z.string(),
});

export const CreateFileSchema = z.object({
  path: z.string().min(1, 'path is required'),
  content: z.string(),
  overwrite: z.boolean().default(true),
});

export const RunCommandSchema = z.object({
  command: z.string().min(1, 'command is required').max(1000),
  cwd: z.string().optional(),
});

function buildDiffPreview(relativePath: string, search: string, replace: string): string {
  const removed = search
    .split(/\r?\n/)
    .map((l) => `- ${l}`)
    .join('\n');
  const added = replace
    .split(/\r?\n/)
    .map((l) => `+ ${l}`)
    .join('\n');
  return `--- a/${relativePath}\n+++ b/${relativePath}\n${removed}\n${added}`;
}

export function executeApplyDiff(args: z.infer<typeof ApplyDiffSchema>) {
  const { absolutePath, relativePath } = resolveSafePath(args.path);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`File not found: ${relativePath}`);
  }
  const content = fs.readFileSync(absolutePath, 'utf8');
  const normalizedContent = content.replace(/\r\n/g, '\n');
  const normalizedSearch = args.search.replace(/\r\n/g, '\n');
  const normalizedReplace = args.replace.replace(/\r\n/g, '\n');

  const firstIdx = normalizedContent.indexOf(normalizedSearch);
  if (firstIdx === -1) {
    throw new Error(
      `Search block not found in ${relativePath}. Read the file first and provide an exact match.`,
    );
  }
  const secondIdx = normalizedContent.indexOf(normalizedSearch, firstIdx + 1);
  if (secondIdx !== -1) {
    throw new Error(
      `Search block matched multiple locations in ${relativePath}. Include more surrounding context.`,
    );
  }

  const updated =
    normalizedContent.slice(0, firstIdx) +
    normalizedReplace +
    normalizedContent.slice(firstIdx + normalizedSearch.length);

  fs.writeFileSync(absolutePath, updated, 'utf8');
  const diffPreview = buildDiffPreview(relativePath, normalizedSearch, normalizedReplace);

  return {
    relativePath,
    diffPreview,
    output: `Applied diff to ${relativePath}.`,
  };
}

export function executeCreateFile(args: z.infer<typeof CreateFileSchema>) {
  const { absolutePath, relativePath } = resolveSafePath(args.path);
  const existed = fs.existsSync(absolutePath);
  if (existed && !args.overwrite) {
    throw new Error(`File already exists and overwrite=false: ${relativePath}`);
  }

  const parent = path.dirname(absolutePath);
  if (!fs.existsSync(parent)) {
    fs.mkdirSync(parent, { recursive: true });
  }

  fs.writeFileSync(absolutePath, args.content, 'utf8');
  const previewLines = args.content
    .split(/\r?\n/)
    .slice(0, 40)
    .map((l) => `+ ${l}`)
    .join('\n');
  const diffPreview = `--- /dev/null\n+++ b/${relativePath}\n${previewLines}`;

  return {
    relativePath,
    diffPreview,
    output: `${existed ? 'Updated' : 'Created'} ${relativePath} (${args.content.length} chars).`,
  };
}

const SAFE_ENV_KEYS = new Set([
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'LANG',
  'LC_ALL',
  'NODE_ENV',
  'TERM',
  'CI',
]);

const SENSITIVE_ENV_PATTERN = /key|secret|token|password|auth|credential|private|aws_|gcp_|azure_/i;

function buildSafeCommandEnv(): Record<string, string> {
  const safeEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (SAFE_ENV_KEYS.has(k.toUpperCase()) && !SENSITIVE_ENV_PATTERN.test(k)) {
      safeEnv[k] = v;
    }
  }
  return safeEnv;
}

export async function executeRunCommand(
  args: z.infer<typeof RunCommandSchema>,
  signal?: AbortSignal,
): Promise<{
  command: string;
  cwd: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}> {
  const cwdPath = args.cwd ? resolveSafePath(args.cwd).absolutePath : getWorkspaceRoot();
  if (!fs.existsSync(cwdPath) || !fs.statSync(cwdPath).isDirectory()) {
    throw new Error(`Working directory does not exist: ${cwdPath}`);
  }

  const TIMEOUT_MS = 30_000;
  const MAX_OUTPUT = 16_000;

  return new Promise((resolve) => {
    const child = spawn(args.command, {
      cwd: cwdPath,
      shell: true,
      env: buildSafeCommandEnv(),
    });

    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;

    const onAbort = () => {
      child.kill('SIGTERM');
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length >= MAX_OUTPUT) {
        stdoutTruncated = true;
        return;
      }
      const remaining = MAX_OUTPUT - stdout.length;
      const text = chunk.toString('utf8');
      if (text.length > remaining) {
        stdout += text.slice(0, remaining);
        stdoutTruncated = true;
      } else {
        stdout += text;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length >= MAX_OUTPUT) {
        stderrTruncated = true;
        return;
      }
      const remaining = MAX_OUTPUT - stderr.length;
      const text = chunk.toString('utf8');
      if (text.length > remaining) {
        stderr += text.slice(0, remaining);
        stderrTruncated = true;
      } else {
        stderr += text;
      }
    });

    child.on('close', (exitCode) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const outNote = stdoutTruncated ? '\n... [stdout truncated at 16KB]' : '';
      const errNote = stderrTruncated ? '\n... [stderr truncated at 16KB]' : '';
      const summary = [
        `Command: ${args.command}`,
        `Exit code: ${timedOut ? 'TIMEOUT (30s)' : String(exitCode)}`,
        stdout ? `STDOUT:\n${stdout}${outNote}` : '',
        stderr ? `STDERR:\n${stderr}${errNote}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      resolve({
        command: args.command,
        cwd: cwdPath,
        stdout: stdout + outNote,
        stderr: stderr + errNote,
        exitCode,
        timedOut,
        output: summary,
      });
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({
        command: args.command,
        cwd: cwdPath,
        stdout,
        stderr: err.message,
        exitCode: 1,
        timedOut: false,
        output: `Command failed to spawn: ${err.message}`,
      });
    });
  });
}
