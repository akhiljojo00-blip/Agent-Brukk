import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIgnoredRelativePath, loadIgnorePatterns } from './agentignore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SANDBOX_ROOT = path.resolve(__dirname, '..', '..', '..', '.forge', 'sandbox');

export class GuardrailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardrailError';
  }
}

function ensureSandboxExists(): void {
  if (!fs.existsSync(DEFAULT_SANDBOX_ROOT)) {
    fs.mkdirSync(DEFAULT_SANDBOX_ROOT, { recursive: true });
    const readme = path.join(DEFAULT_SANDBOX_ROOT, 'README.md');
    if (!fs.existsSync(readme)) {
      fs.writeFileSync(
        readme,
        '# Forge Agent Sandbox\n\nDefault isolated workspace. Set your target project path in the left sidebar.\n',
        'utf8',
      );
    }
  }
}

ensureSandboxExists();
let currentWorkspaceRoot = fs.realpathSync(DEFAULT_SANDBOX_ROOT);

export function getWorkspaceRoot(): string {
  return currentWorkspaceRoot;
}

export function setWorkspaceRoot(targetPath: string): string {
  const trimmed = targetPath.trim();
  if (!trimmed) {
    throw new GuardrailError('Workspace path cannot be empty.');
  }
  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved)) {
    throw new GuardrailError(`Workspace path does not exist: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new GuardrailError(`Workspace path is not a directory: ${resolved}`);
  }
  currentWorkspaceRoot = fs.realpathSync(resolved);
  return currentWorkspaceRoot;
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function findNearestExistingAncestor(targetPath: string): string {
  let cursor = targetPath;
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return cursor;
}

export interface SafePathResult {
  absolutePath: string;
  relativePath: string;
}

export function resolveSafePath(inputPath: string): SafePathResult {
  if (inputPath.includes('\0')) {
    throw new GuardrailError('Invalid null byte in path.');
  }

  const root = currentWorkspaceRoot;
  const cleaned = inputPath.trim() || '.';
  const resolved = path.resolve(root, cleaned);

  if (!isInsideRoot(root, resolved)) {
    throw new GuardrailError(`Path escapes workspace root: "${inputPath}"`);
  }

  // Reject direct symlink targets (including broken symlinks)
  try {
    const lstat = fs.lstatSync(resolved);
    if (lstat.isSymbolicLink()) {
      throw new GuardrailError(`Symbolic links are not permitted: "${inputPath}"`);
    }
  } catch (err: unknown) {
    if (err instanceof GuardrailError) throw err;
    // ENOENT is fine for create_file
  }

  const existingAncestor = findNearestExistingAncestor(resolved);
  if (fs.existsSync(existingAncestor)) {
    const realAncestor = fs.realpathSync(existingAncestor);
    if (!isInsideRoot(root, realAncestor)) {
      throw new GuardrailError(`Symlink escapes workspace root: "${inputPath}"`);
    }
  }

  const relativePath = path.relative(root, resolved).replace(/\\/g, '/') || '.';
  const patterns = loadIgnorePatterns(root);
  if (relativePath !== '.' && isIgnoredRelativePath(relativePath, patterns)) {
    throw new GuardrailError(
      `Access denied by .agentignore / security policy: "${relativePath}"`,
    );
  }

  return { absolutePath: resolved, relativePath };
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: FileTreeNode[];
}

export function listWorkspaceTree(maxDepth = 3): FileTreeNode[] {
  const root = currentWorkspaceRoot;
  const patterns = loadIgnorePatterns(root);

  function walk(dir: string, depth: number): FileTreeNode[] {
    if (depth > maxDepth) return [];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const sorted = entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const nodes: FileTreeNode[] = [];
    for (const entry of sorted) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (isIgnoredRelativePath(rel, patterns)) continue;

      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: rel,
          type: 'directory',
          children: depth < maxDepth ? walk(full, depth + 1) : [],
        });
      } else if (entry.isFile()) {
        nodes.push({
          name: entry.name,
          path: rel,
          type: 'file',
        });
      }
    }
    return nodes;
  }

  return walk(root, 1);
}
