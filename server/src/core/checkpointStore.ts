import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getWorkspaceRoot,
  resolveSafePath,
  setWorkspaceRoot,
} from '../guardrails/workspace.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHECKPOINTS_DIR = path.resolve(__dirname, '..', '..', '..', '.forge', 'checkpoints');
const VALID_CHECKPOINT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

interface CheckpointEntry {
  relativePath: string;
  existed: boolean;
  backupFile?: string;
}

interface CheckpointManifest {
  id: string;
  workspaceRoot: string;
  createdAt: string;
  entries: CheckpointEntry[];
}

export class CheckpointRecorder {
  public readonly id: string;
  private readonly dirPath: string;
  private readonly filesDir: string;
  private readonly workspaceRoot: string;
  private readonly recorded = new Set<string>();
  private readonly entries: CheckpointEntry[] = [];
  private initialized = false;

  constructor(workspaceRoot: string) {
    this.id = `cp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    this.dirPath = path.join(CHECKPOINTS_DIR, this.id);
    this.filesDir = path.join(this.dirPath, 'files');
    this.workspaceRoot = workspaceRoot;
  }

  private ensureDirs(): void {
    if (this.initialized) return;
    fs.mkdirSync(this.filesDir, { recursive: true });
    this.initialized = true;
  }

  public snapshotBeforeWrite(inputPath: string): void {
    const { absolutePath, relativePath } = resolveSafePath(inputPath);
    if (this.recorded.has(relativePath)) return;
    this.recorded.add(relativePath);

    this.ensureDirs();

    if (fs.existsSync(absolutePath)) {
      const lstat = fs.lstatSync(absolutePath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        throw new Error(`Cannot snapshot non-regular file: ${relativePath}`);
      }
      const backupFile = `${this.entries.length}.bin`;
      fs.copyFileSync(absolutePath, path.join(this.filesDir, backupFile));
      this.entries.push({
        relativePath,
        existed: true,
        backupFile,
      });
    } else {
      this.entries.push({
        relativePath,
        existed: false,
      });
    }

    const manifest: CheckpointManifest = {
      id: this.id,
      workspaceRoot: this.workspaceRoot,
      createdAt: new Date().toISOString(),
      entries: this.entries,
    };
    fs.writeFileSync(
      path.join(this.dirPath, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8',
    );
  }

  public get hasChanges(): boolean {
    return this.entries.length > 0;
  }
}

export function revertCheckpoint(checkpointId: string): {
  checkpointId: string;
  restoredFiles: string[];
  deletedFiles: string[];
} {
  if (!VALID_CHECKPOINT_ID_RE.test(checkpointId)) {
    throw new Error('Invalid checkpoint id format.');
  }

  const dirPath = path.join(CHECKPOINTS_DIR, checkpointId);
  const manifestPath = path.join(dirPath, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Checkpoint "${checkpointId}" not found.`);
  }

  const realCheckpointsDir = fs.realpathSync(CHECKPOINTS_DIR);
  const realManifestPath = fs.realpathSync(manifestPath);
  if (!realManifestPath.startsWith(realCheckpointsDir)) {
    throw new Error('Checkpoint path escapes checkpoints directory.');
  }

  const manifest = JSON.parse(fs.readFileSync(realManifestPath, 'utf8')) as CheckpointManifest;
  const currentRoot = getWorkspaceRoot();
  if (path.resolve(currentRoot).toLowerCase() !== path.resolve(manifest.workspaceRoot).toLowerCase()) {
    setWorkspaceRoot(manifest.workspaceRoot);
  }

  const restoredFiles: string[] = [];
  const deletedFiles: string[] = [];

  for (const entry of manifest.entries) {
    const { absolutePath, relativePath } = resolveSafePath(entry.relativePath);

    if (entry.existed && entry.backupFile) {
      const backupPath = path.join(dirPath, 'files', entry.backupFile);
      if (!fs.existsSync(backupPath)) {
        throw new Error(`Missing backup data for "${relativePath}".`);
      }
      const parent = path.dirname(absolutePath);
      if (!fs.existsSync(parent)) {
        fs.mkdirSync(parent, { recursive: true });
      }
      fs.copyFileSync(backupPath, absolutePath);
      restoredFiles.push(relativePath);
    } else if (!entry.existed && fs.existsSync(absolutePath)) {
      const lstat = fs.lstatSync(absolutePath);
      if (!lstat.isSymbolicLink() && lstat.isFile()) {
        fs.unlinkSync(absolutePath);
        deletedFiles.push(relativePath);
      }
    }
  }

  return {
    checkpointId,
    restoredFiles,
    deletedFiles,
  };
}
