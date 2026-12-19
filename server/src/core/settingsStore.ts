import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORGE_DIR = path.resolve(__dirname, '..', '..', '..', '.forge');
const SETTINGS_PATH = path.join(FORGE_DIR, 'settings.json');

export const SettingsSchema = z.object({
  autonomyMode: z.enum(['standard', 'turbo']).default('standard'),
  maxSteps: z.number().int().min(8).max(40).default(20),
  autoCheckpoint: z.boolean().default(true),
  stickyModel: z.boolean().default(true),
  rateLimitCooldownSec: z.number().int().min(30).max(1800).default(300),
  globalRules: z.string().max(4000).default(''),
  themeAccent: z.enum(['gold', 'sapphire', 'emerald']).default('gold'),
  uiDensity: z.enum(['comfortable', 'compact']).default('comfortable'),
  responseStyle: z.enum(['concise', 'balanced', 'detailed']).default('concise'),
  selectedModel: z.string().max(120).default('auto'),
  fallbackOnPinnedRateLimit: z.boolean().default(true),
});

export type AppSettings = z.infer<typeof SettingsSchema>;
export const UpdateSettingsSchema = SettingsSchema.partial();

export function getSettings(): AppSettings {
  if (!fs.existsSync(SETTINGS_PATH)) {
    return SettingsSchema.parse({});
  }
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
    return SettingsSchema.parse(raw);
  } catch {
    return SettingsSchema.parse({});
  }
}

export function updateSettings(patch: z.infer<typeof UpdateSettingsSchema>): AppSettings {
  const current = getSettings();
  const next = SettingsSchema.parse({ ...current, ...patch });
  if (!fs.existsSync(FORGE_DIR)) {
    fs.mkdirSync(FORGE_DIR, { recursive: true });
  }
  const tmpPath = `${SETTINGS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpPath, SETTINGS_PATH);
  return next;
}
