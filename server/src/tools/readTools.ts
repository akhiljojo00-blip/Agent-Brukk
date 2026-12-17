import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isIgnoredRelativePath, loadIgnorePatterns } from '../guardrails/agentignore.js';
import { getWorkspaceRoot, resolveSafePath } from '../guardrails/workspace.js';
import { savePlan } from './planStore.js';

export const ListDirSchema = z.object({
  path: z.string().default('.'),
});

export const ReadFileSchema = z.object({
  path: z.string().min(1, 'path is required'),
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
});

export const SearchCodeSchema = z.object({
  query: z.string().min(1, 'query is required').max(300),
  path: z.string().default('.'),
  isRegex: z.boolean().default(false),
});

export const SavePlanSchema = z.object({
  title: z.string().min(1).max(200),
  summary: z.string().min(1).max(2000),
  steps: z.array(z.string().min(1).max(500)).min(1).max(25),
  targetFiles: z.array(z.string().min(1)).max(50).optional(),
});

export function executeListDir(args: z.infer<typeof ListDirSchema>): string {
  const { absolutePath, relativePath } = resolveSafePath(args.path);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Directory not found: ${relativePath}`);
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${relativePath}`);
  }

  const root = getWorkspaceRoot();
  const patterns = loadIgnorePatterns(root);
  const entries = fs.readdirSync(absolutePath, { withFileTypes: true });

  const lines: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const entryRel = path
      .relative(root, path.join(absolutePath, entry.name))
      .replace(/\\/g, '/');
    if (isIgnoredRelativePath(entryRel, patterns)) continue;
    lines.push(`${entry.isDirectory() ? '[dir] ' : '[file]'} ${entry.name}`);
  }

  return lines.length > 0 ? lines.join('\n') : '(empty directory)';
}

export function executeReadFile(args: z.infer<typeof ReadFileSchema>): string {
  const { absolutePath, relativePath } = resolveSafePath(args.path);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`File not found: ${relativePath}`);
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isFile()) {
    throw new Error(`Not a file: ${relativePath}`);
  }
  if (stat.size > 512 * 1024) {
    throw new Error(`File too large (${stat.size} bytes). Use startLine/endLine or search_code.`);
  }

  const raw = fs.readFileSync(absolutePath, 'utf8');
  const allLines = raw.split(/\r?\n/);
  const start = Math.max(1, args.startLine ?? 1);
  const end = Math.min(allLines.length, args.endLine ?? Math.min(allLines.length, start + 399));

  if (start > allLines.length) {
    return `(file has ${allLines.length} lines; startLine ${start} is past EOF)`;
  }

  const slice = allLines.slice(start - 1, end);
  const MAX_READ_CHARS = 12_000;
  let formatted = slice.map((line, idx) => `${start + idx} | ${line}`).join('\n');
  let charTruncatedNote = '';

  if (formatted.length > MAX_READ_CHARS) {
    formatted = formatted.slice(0, MAX_READ_CHARS);
    const lastNewline = formatted.lastIndexOf('\n');
    if (lastNewline > 0) {
      formatted = formatted.slice(0, lastNewline);
    }
    charTruncatedNote = `\n... (output capped at ${MAX_READ_CHARS} chars; pass smaller startLine/endLine range to read more)`;
  }

  const lineTruncatedNote =
    !charTruncatedNote && end < allLines.length && args.endLine === undefined
      ? `\n... (truncated at line ${end} of ${allLines.length}; pass startLine/endLine to read more)`
      : '';

  return `${relativePath} (lines ${start}-${end} of ${allLines.length}):\n${formatted}${charTruncatedNote}${lineTruncatedNote}`;
}

export function executeSearchCode(args: z.infer<typeof SearchCodeSchema>): string {
  const { absolutePath, relativePath } = resolveSafePath(args.path);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Search path not found: ${relativePath}`);
  }

  const root = getWorkspaceRoot();
  const patterns = loadIgnorePatterns(root);
  const regex = args.isRegex
    ? new RegExp(args.query, 'i')
    : new RegExp(args.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

  const hits: string[] = [];
  const MAX_HITS = 50;

  function walk(target: string): void {
    if (hits.length >= MAX_HITS) return;
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(target);
    } catch {
      return;
    }
    if (stat.isSymbolicLink()) return;
    const rel = path.relative(root, target).replace(/\\/g, '/');
    if (rel && isIgnoredRelativePath(rel, patterns)) return;

    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target)) {
        walk(path.join(target, entry));
        if (hits.length >= MAX_HITS) return;
      }
      return;
    }

    if (!stat.isFile() || stat.size > 256 * 1024) return;
    let content: string;
    try {
      content = fs.readFileSync(target, 'utf8');
    } catch {
      return;
    }
    if (content.includes('\0')) return; // skip binary files

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (regex.test(lines[i])) {
        hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
        if (hits.length >= MAX_HITS) return;
      }
    }
  }

  walk(absolutePath);
  return hits.length > 0 ? hits.join('\n') : `No matches found for "${args.query}".`;
}

export function executeSavePlan(args: z.infer<typeof SavePlanSchema>) {
  const plan = savePlan(args);
  return {
    plan,
    output: `Plan "${plan.title}" saved to .forge/PLAN.md (${plan.steps.length} steps).`,
  };
}
