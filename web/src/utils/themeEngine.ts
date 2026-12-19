import type {
  AppSettings,
  CodeFont,
  LineHeightMode,
  SurfaceContrast,
  ThemePreset,
  UiFont,
} from '../types';

export const THEME_PRESETS: Record<
  Exclude<ThemePreset, 'custom'>,
  { label: string; accent: string; hover: string }
> = {
  'obsidian-gold': { label: 'Obsidian Gold', accent: '#E58A3C', hover: '#F09A4E' },
  'claude-warm': { label: 'Claude Warm', accent: '#D97757', hover: '#E5896A' },
  'antigravity-mono': { label: 'Antigravity Mono', accent: '#E6EDF3', hover: '#FFFFFF' },
  'midnight-sapphire': { label: 'Midnight Sapphire', accent: '#3B82F6', hover: '#60A5FA' },
  'emerald-studio': { label: 'Emerald Studio', accent: '#10B981', hover: '#34D399' },
};

const SURFACE_CONTRAST: Record<
  SurfaceContrast,
  { canvas: string; panel: string; border: string }
> = {
  soft: { canvas: '#11151B', panel: '#161B23', border: '#27303D' },
  obsidian: { canvas: '#0B0E12', panel: '#10141A', border: '#1F2631' },
  'high-contrast': { canvas: '#050709', panel: '#0B0E13', border: '#2F3947' },
};

const UI_FONT_STACK: Record<UiFont, string> = {
  inter: "'Inter', 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  geist: "'Geist', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
  'plus-jakarta': "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif",
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
};

const CODE_FONT_STACK: Record<CodeFont, string> = {
  'jetbrains-mono': "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
  'fira-code': "'Fira Code', 'JetBrains Mono', ui-monospace, monospace",
  cascadia: "'Cascadia Code', 'Cascadia Mono', Consolas, monospace",
  'system-mono': "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};

const LINE_HEIGHT_MAP: Record<LineHeightMode, string> = {
  compact: '1.4',
  normal: '1.6',
  relaxed: '1.8',
};

function parseHexRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#F59E0B';
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

export function computeContrastForeground(hex: string): '#0B0E12' | '#F8FAFC' {
  const [r, g, b] = parseHexRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.36 ? '#0B0E12' : '#F8FAFC';
}

function lightenHex(hex: string, amount = 18): string {
  const [r, g, b] = parseHexRgb(hex).map((c) => Math.min(255, c + amount));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function hexToSoftRgba(hex: string, alpha = 0.14): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyThemeToRoot(settings: AppSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const preset =
    settings.themePreset === 'custom'
      ? {
          accent: settings.customAccentHex || '#F59E0B',
          hover: lightenHex(settings.customAccentHex || '#F59E0B'),
        }
      : THEME_PRESETS[settings.themePreset] ?? THEME_PRESETS['obsidian-gold'];

  const surface = SURFACE_CONTRAST[settings.surfaceContrast] ?? SURFACE_CONTRAST.obsidian;

  root.style.setProperty('--accent', preset.accent);
  root.style.setProperty('--accent-hover', preset.hover);
  root.style.setProperty('--accent-soft', hexToSoftRgba(preset.accent, 0.14));
  root.style.setProperty('--accent-fg', computeContrastForeground(preset.accent));
  root.style.setProperty('--bg-canvas', surface.canvas);
  root.style.setProperty('--bg-panel', surface.panel);
  root.style.setProperty('--border-subtle', surface.border);
  root.style.setProperty('--font-sans', UI_FONT_STACK[settings.uiFont] ?? UI_FONT_STACK.inter);
  root.style.setProperty(
    '--font-mono',
    CODE_FONT_STACK[settings.codeFont] ?? CODE_FONT_STACK['jetbrains-mono'],
  );
  root.style.setProperty('--base-font-size', `${settings.baseFontSize ?? 14}px`);
  root.style.setProperty('--code-font-size', `${settings.codeFontSize ?? 13}px`);
  root.style.setProperty('--line-height', LINE_HEIGHT_MAP[settings.lineHeight] ?? '1.6');
  root.style.setProperty('--body-weight', String(settings.bodyWeight ?? 400));
  root.style.setProperty('--heading-weight', String(settings.headingWeight ?? 700));
}
