import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSIONS_DIR = path.resolve(__dirname, '..', '..', '..', '.forge', 'sessions');
const VALID_SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export interface StoredSessionMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface StoredSession {
  id: string;
  title: string;
  workspacePath: string;
  messages: StoredSessionMessage[];
  streamItems: unknown[];
  updatedAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  workspacePath: string;
  updatedAt: string;
  messageCount: number;
}

function ensureSessionsDir(): void {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

function normalizeWorkspaceKey(workspacePath: string): string {
  const resolved = path.resolve(workspacePath.trim());
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function resolveSessionFile(id: string): string {
  if (!VALID_SESSION_ID_RE.test(id)) {
    throw new Error('Invalid session id format.');
  }
  ensureSessionsDir();
  const filePath = path.join(SESSIONS_DIR, `${id}.json`);
  const realDir = fs.realpathSync(SESSIONS_DIR);
  if (fs.existsSync(filePath)) {
    const lstat = fs.lstatSync(filePath);
    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      throw new Error('Session file cannot be a symbolic link.');
    }
    if (path.dirname(fs.realpathSync(filePath)) !== realDir) {
      throw new Error('Session path escapes sessions directory.');
    }
  }
  return filePath;
}

export function saveSession(input: {
  id?: string;
  title: string;
  workspacePath: string;
  messages: StoredSessionMessage[];
  streamItems: unknown[];
}): StoredSession {
  const id =
    input.id && VALID_SESSION_ID_RE.test(input.id)
      ? input.id
      : `sess_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const filePath = resolveSessionFile(id);

  const session: StoredSession = {
    id,
    title: input.title.trim().slice(0, 120) || 'Untitled Session',
    workspacePath: path.resolve(input.workspacePath),
    messages: input.messages.slice(-40),
    streamItems: input.streamItems.slice(-200),
    updatedAt: new Date().toISOString(),
  };

  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(session, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
  return session;
}

export function getSessionById(id: string): StoredSession | null {
  const filePath = resolveSessionFile(id);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as StoredSession;
  } catch {
    return null;
  }
}

export function deleteSessionById(id: string): boolean {
  const filePath = resolveSessionFile(id);
  if (!fs.existsSync(filePath)) return false;
  fs.unlinkSync(filePath);
  return true;
}

export function listSessions(workspaceFilter?: string, limit = 30): SessionSummary[] {
  ensureSessionsDir();
  const targetKey = workspaceFilter ? normalizeWorkspaceKey(workspaceFilter) : null;

  const files = fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith('.json'));
  const summaries: SessionSummary[] = [];

  for (const file of files) {
    const fullPath = path.join(SESSIONS_DIR, file);
    try {
      const lstat = fs.lstatSync(fullPath);
      if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size > 4 * 1024 * 1024) {
        continue;
      }
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as StoredSession;
      if (targetKey && normalizeWorkspaceKey(parsed.workspacePath) !== targetKey) {
        continue;
      }
      summaries.push({
        id: parsed.id,
        title: parsed.title,
        workspacePath: parsed.workspacePath,
        updatedAt: parsed.updatedAt,
        messageCount: Array.isArray(parsed.messages) ? parsed.messages.length : 0,
      });
    } catch {
      // Skip malformed session files
    }
  }

  return summaries
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}
