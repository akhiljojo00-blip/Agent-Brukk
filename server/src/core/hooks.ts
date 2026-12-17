import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getWorkspaceRoot } from '../guardrails/workspace.js';
import { buildSafeCommandEnv } from '../tools/writeTools.js';

const PostEditHookSchema = z.object({
  name: z.string().trim().min(1).max(60),
  command: z.string().trim().min(1).max(500),
  match: z.string().optional(),
  timeoutMs: z.number().int().min(1000).max(60_000).default(30_000),
});

const HooksConfigSchema = z.object({
  postEdit: z.array(PostEditHookSchema).max(10).default([]),
});

export interface HookRunResult {
  name: string;
  ok: boolean;
  output: string;
}

const MAX_HOOK_OUTPUT_CHARS = 3_000;

function loadPostEditHooks(workspaceRoot: string) {
  const hooksPath = path.join(workspaceRoot, '.forge', 'hooks.json');
  if (!fs.existsSync(hooksPath)) return [];
  try {
    const lstat = fs.lstatSync(hooksPath);
    if (lstat.isSymbolicLink() || !lstat.isFile()) return [];
    const parsed = HooksConfigSchema.parse(JSON.parse(fs.readFileSync(hooksPath, 'utf8')));
    return parsed.postEdit;
  } catch {
    return [];
  }
}

function runSingleHook(
  command: string,
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      env: buildSafeCommandEnv(),
    });

    let combined = '';
    let truncated = false;
    let timedOut = false;

    const append = (chunk: Buffer) => {
      if (combined.length >= MAX_HOOK_OUTPUT_CHARS) {
        truncated = true;
        return;
      }
      const text = chunk.toString('utf8');
      const remaining = MAX_HOOK_OUTPUT_CHARS - combined.length;
      if (text.length > remaining) {
        combined += text.slice(0, remaining);
        truncated = true;
      } else {
        combined += text;
      }
    };

    const onAbort = () => child.kill('SIGTERM');
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, timeoutMs);

    child.stdout.on('data', append);
    child.stderr.on('data', append);

    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const ok = !timedOut && code === 0;
      const suffix = truncated ? '\n... [hook output truncated]' : '';
      const header = timedOut ? `TIMEOUT (${Math.round(timeoutMs / 1000)}s)` : `exit ${code}`;
      resolve({
        ok,
        output: `[${header}]${combined ? `\n${combined.trim()}${suffix}` : ''}`,
      });
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({
        ok: false,
        output: `[spawn error] ${err.message}`,
      });
    });
  });
}

export async function runPostEditHooks(
  relativePath: string,
  signal?: AbortSignal,
): Promise<{ results: HookRunResult[]; summaryText: string }> {
  const workspaceRoot = getWorkspaceRoot();
  const hooks = loadPostEditHooks(workspaceRoot);
  if (hooks.length === 0) {
    return { results: [], summaryText: '' };
  }

  const results: HookRunResult[] = [];

  for (const hook of hooks) {
    if (signal?.aborted) break;
    if (hook.match) {
      try {
        const re = new RegExp(hook.match, 'i');
        if (!re.test(relativePath)) continue;
      } catch {
        continue;
      }
    }

    const res = await runSingleHook(hook.command, workspaceRoot, hook.timeoutMs, signal);
    results.push({
      name: hook.name,
      ok: res.ok,
      output: res.output,
    });
  }

  if (results.length === 0) {
    return { results: [], summaryText: '' };
  }

  const summaryText = results
    .map((r) => `\n[Post-Edit Hook "${r.name}": ${r.ok ? 'PASSED' : 'FAILED'}] ${r.output}`)
    .join('\n');

  return { results, summaryText };
}
