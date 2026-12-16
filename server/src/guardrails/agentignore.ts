import fs from 'node:fs';
import path from 'node:path';

const MANDATORY_PATTERNS = [
  '.env',
  '.env.*',
  '.forge',
  '.forge/',
  'google-services.json',
  '*.pem',
  '*.key',
  'node_modules',
  'node_modules/',
  '.git',
  '.git/',
];

function globToRegex(pattern: string): RegExp {
  const cleaned = pattern.replace(/\\/g, '/').replace(/\/+$/, '');
  const escaped = cleaned
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*');
  return new RegExp(`^${escaped}$`, 'i');
}

export function loadIgnorePatterns(workspaceRoot: string): string[] {
  const patterns = [...MANDATORY_PATTERNS];
  const ignoreFile = path.join(workspaceRoot, '.agentignore');
  if (fs.existsSync(ignoreFile)) {
    try {
      const content = fs.readFileSync(ignoreFile, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        patterns.push(line);
      }
    } catch {
      // If unreadable, fall back to mandatory patterns
    }
  }
  return patterns;
}

export function isIgnoredRelativePath(relativePath: string, patterns: string[]): boolean {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized === '.') return false;

  const segments = normalized.split('/');

  for (const rawPattern of patterns) {
    const pattern = rawPattern.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!pattern) continue;

    const regex = globToRegex(pattern);

    // Match full relative path
    if (regex.test(normalized)) return true;

    // Match any individual segment (e.g., node_modules, .git, .env, *.pem)
    if (!pattern.includes('/')) {
      for (const seg of segments) {
        if (regex.test(seg)) return true;
      }
    } else if (normalized.startsWith(`${pattern}/`)) {
      return true;
    }
  }

  return false;
}
