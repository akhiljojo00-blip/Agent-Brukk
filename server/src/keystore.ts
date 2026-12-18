import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORGE_DIR = path.resolve(__dirname, '..', '..', '.forge');
const MASTER_KEY_PATH = path.join(FORGE_DIR, 'master.key');
const KEYS_FILE_PATH = path.join(FORGE_DIR, 'keys.enc.json');

interface EncryptedRecord {
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

type KeyStoreFile = Record<string, EncryptedRecord>;

function ensureForgeDir(): void {
  if (!fs.existsSync(FORGE_DIR)) {
    fs.mkdirSync(FORGE_DIR, { recursive: true, mode: 0o700 });
  }
  try {
    fs.chmodSync(FORGE_DIR, 0o700);
  } catch {
    // Windows ACLs may ignore POSIX mode bits
  }
}

function getMasterKey(): Buffer {
  ensureForgeDir();
  if (fs.existsSync(MASTER_KEY_PATH)) {
    const hex = fs.readFileSync(MASTER_KEY_PATH, 'utf8').trim();
    const buf = Buffer.from(hex, 'hex');
    if (buf.length === 32) return buf;
  }
  const key = crypto.randomBytes(32);
  try {
    fs.writeFileSync(MASTER_KEY_PATH, key.toString('hex'), { mode: 0o600, flag: 'wx' });
    return key;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
      const hex = fs.readFileSync(MASTER_KEY_PATH, 'utf8').trim();
      const buf = Buffer.from(hex, 'hex');
      if (buf.length === 32) return buf;
    }
    throw err;
  }
}

function readStore(): KeyStoreFile {
  ensureForgeDir();
  if (!fs.existsSync(KEYS_FILE_PATH)) return {};
  try {
    const raw = fs.readFileSync(KEYS_FILE_PATH, 'utf8');
    return JSON.parse(raw) as KeyStoreFile;
  } catch {
    return {};
  }
}

function writeStore(store: KeyStoreFile): void {
  ensureForgeDir();
  const tmpPath = `${KEYS_FILE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, KEYS_FILE_PATH);
}

function encryptValue(plaintext: string): EncryptedRecord {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
    updatedAt: new Date().toISOString(),
  };
}

function decryptValue(record: EncryptedRecord): string | null {
  try {
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(record.iv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(record.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function maskSecret(secret: string): string {
  if (secret.startsWith('http://') || secret.startsWith('https://')) {
    return secret;
  }
  if (secret.length < 16) return '••••••••';
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

export function getProviderCredential(providerId: string): string | null {
  const store = readStore();
  const record = store[providerId];
  if (record) return decryptValue(record);
  if (providerId === 'huggingface') {
    const envToken = process.env.HF_TOKEN?.trim();
    if (envToken) return envToken;
  }
  return null;
}

export function setProviderCredential(providerId: string, secret: string): void {
  const store = readStore();
  store[providerId] = encryptValue(secret.trim());
  writeStore(store);
}

export function deleteProviderCredential(providerId: string): boolean {
  const store = readStore();
  if (!(providerId in store)) return false;
  delete store[providerId];
  writeStore(store);
  return true;
}

export function getProviderCredentialMeta(
  providerId: string,
): { configured: boolean; hint: string | null; updatedAt: string | null } {
  const store = readStore();
  const record = store[providerId];
  if (record) {
    const value = decryptValue(record);
    if (value) {
      return {
        configured: true,
        hint: maskSecret(value),
        updatedAt: record.updatedAt,
      };
    }
  }
  if (providerId === 'huggingface') {
    const envToken = process.env.HF_TOKEN?.trim();
    if (envToken) {
      return {
        configured: true,
        hint: `${maskSecret(envToken)} (HF_TOKEN)`,
        updatedAt: null,
      };
    }
  }
  return { configured: false, hint: null, updatedAt: null };
}
