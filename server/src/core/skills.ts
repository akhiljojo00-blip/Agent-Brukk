import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getWorkspaceRoot } from '../guardrails/workspace.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORGE_ROOT = path.resolve(__dirname, '..', '..', '..');
const BUILTIN_SKILLS_DIR = path.join(FORGE_ROOT, 'skills');
const MAX_SKILL_BYTES = 64 * 1024;
const MAX_SKILL_BODY_CHARS = 16_000;
const VALID_SKILL_NAME_RE = /^[a-z0-9][a-z0-9_-]*$/i;

export type SkillSource = 'built-in' | 'global' | 'project';

export interface SkillSummary {
  name: string;
  description: string;
  source: SkillSource;
}

interface DiscoveredSkill extends SkillSummary {
  skillDir: string;
  skillFilePath: string;
}

export interface LoadedSkill extends SkillSummary {
  body: string;
  references: string[];
}

function stripQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseFrontmatterOnly(raw: string, fallbackName: string): {
  name: string;
  description: string;
  bodyOffset: number;
} {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return {
      name: fallbackName,
      description: 'No description provided.',
      bodyOffset: 0,
    };
  }

  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return {
      name: fallbackName,
      description: 'No description provided.',
      bodyOffset: 0,
    };
  }

  const fmBlock = normalized.slice(4, endIdx);
  let name = fallbackName;
  let description = 'No description provided.';

  for (const line of fmBlock.split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const value = stripQuotes(line.slice(colonIdx + 1));
    if (key === 'name' && value) name = value;
    if (key === 'description' && value) description = value;
  }

  return {
    name,
    description,
    bodyOffset: endIdx + 5,
  };
}

function isInsideDir(parentDir: string, targetPath: string): boolean {
  const rel = path.relative(parentDir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function scanDirectory(dirPath: string, source: SkillSource): DiscoveredSkill[] {
  if (!fs.existsSync(dirPath)) return [];

  let realDirPath: string;
  try {
    realDirPath = fs.realpathSync(dirPath);
  } catch {
    return [];
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(realDirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const results: DiscoveredSkill[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const skillDir = path.join(realDirPath, entry.name);
    const skillFilePath = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillFilePath)) continue;

    try {
      const fileLstat = fs.lstatSync(skillFilePath);
      if (fileLstat.isSymbolicLink() || !fileLstat.isFile()) continue;
      if (!isInsideDir(realDirPath, fs.realpathSync(skillFilePath))) continue;

      // Read only the first 4KB for frontmatter discovery (progressive disclosure)
      const fd = fs.openSync(skillFilePath, 'r');
      const buf = Buffer.alloc(4096);
      const bytesRead = fs.readSync(fd, buf, 0, 4096, 0);
      fs.closeSync(fd);

      const head = buf.subarray(0, bytesRead).toString('utf8');
      const parsed = parseFrontmatterOnly(head, entry.name);
      results.push({
        name: parsed.name,
        description: parsed.description,
        source,
        skillDir,
        skillFilePath,
      });
    } catch {
      // Skip unreadable SKILL.md
    }
  }

  return results;
}

function discoverSkillMap(): Map<string, DiscoveredSkill> {
  const map = new Map<string, DiscoveredSkill>();
  const tiers: Array<{ dir: string; source: SkillSource }> = [
    { dir: BUILTIN_SKILLS_DIR, source: 'built-in' },
    { dir: path.join(os.homedir(), '.agents', 'skills'), source: 'global' },
    { dir: path.join(getWorkspaceRoot(), '.agents', 'skills'), source: 'project' },
  ];

  // Priority order: built-in -> global -> project (later overrides earlier)
  for (const tier of tiers) {
    for (const skill of scanDirectory(tier.dir, tier.source)) {
      map.set(skill.name.toLowerCase(), skill);
    }
  }

  return map;
}

export function discoverSkills(): SkillSummary[] {
  const map = discoverSkillMap();
  return Array.from(map.values())
    .map(({ name, description, source }) => ({ name, description, source }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function listBundledReferences(skillDir: string): string[] {
  const refs: string[] = [];
  const MAX_REFS = 30;

  function walk(dir: string, depth: number): void {
    if (depth > 2 || refs.length >= MAX_REFS) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (refs.length >= MAX_REFS) return;
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      if (entry.isSymbolicLink()) continue;

      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        const rel = path.relative(skillDir, full).replace(/\\/g, '/');
        if (rel.toUpperCase() === 'SKILL.MD') continue;
        refs.push(rel);
      }
    }
  }

  walk(skillDir, 0);
  return refs;
}

export function loadSkill(skillName: string): LoadedSkill {
  const trimmed = skillName.trim();
  if (
    !trimmed ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    !VALID_SKILL_NAME_RE.test(trimmed)
  ) {
    throw new Error(
      `Invalid skill name "${skillName}". Skill names must match [a-z0-9_-] without paths or "..".`,
    );
  }

  const map = discoverSkillMap();
  const key = trimmed.toLowerCase();
  const found = map.get(key);

  if (!found) {
    const available = Array.from(map.values())
      .map((s) => s.name)
      .join(', ');
    throw new Error(
      `Skill "${skillName}" not found. Available skills: ${available || 'none'}.`,
    );
  }

  const lstat = fs.lstatSync(found.skillFilePath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new Error(`Skill "${found.name}" cannot be loaded from a symbolic link.`);
  }
  if (lstat.size > MAX_SKILL_BYTES) {
    throw new Error(
      `Skill "${found.name}" exceeds the ${MAX_SKILL_BYTES / 1024}KB size limit (${lstat.size} bytes).`,
    );
  }

  const raw = fs.readFileSync(found.skillFilePath, 'utf8').replace(/\r\n/g, '\n');
  const parsed = parseFrontmatterOnly(raw, found.name);
  let body = raw.slice(parsed.bodyOffset).trim();
  if (body.length > MAX_SKILL_BODY_CHARS) {
    body = `${body.slice(0, MAX_SKILL_BODY_CHARS)}\n\n... [skill body truncated at ${MAX_SKILL_BODY_CHARS} chars]`;
  }
  const references = listBundledReferences(found.skillDir);

  return {
    name: found.name,
    description: found.description,
    source: found.source,
    body,
    references,
  };
}

export function extractSlashSkills(prompt: string, skills: SkillSummary[]): SkillSummary[] {
  const byLower = new Map(skills.map((s) => [s.name.toLowerCase(), s]));
  const matched = new Map<string, SkillSummary>();
  const regex = /(?:^|\s)\/([a-z0-9][a-z0-9_-]*)/gi;

  for (const m of prompt.matchAll(regex)) {
    const candidate = m[1].toLowerCase();
    const skill = byLower.get(candidate);
    if (skill) {
      matched.set(candidate, skill);
    }
  }

  return Array.from(matched.values());
}
