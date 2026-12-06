/**
 * Appearance options for the exported build card: theme, accent colour and
 * which sections to include. Pure data + helpers (no Angular, no canvas), so
 * it can be validated and unit-tested on its own.
 */

export type CardTheme = 'dark' | 'light' | 'midnight';
export type StatsMode = 'all' | 'key';

export interface CardSections {
  skills: boolean;
  weapon: boolean;
  stats: boolean;
  discs: boolean;
}

export interface CardStyle {
  theme: CardTheme;
  /** '#rrggbb', or null to use the theme's own accent. */
  accent: string | null;
  sections: CardSections;
  /** 'all' = the 12 stats, 'key' = the 6 that matter most (smaller card). */
  statsMode: StatsMode;
}

export const CARD_THEMES: { id: CardTheme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'midnight', label: 'Midnight' },
];

export const SECTION_OPTIONS: { key: keyof CardSections; label: string }[] = [
  { key: 'skills', label: 'Skills' },
  { key: 'weapon', label: 'W-Engine' },
  { key: 'stats', label: 'Stats' },
  { key: 'discs', label: 'Drive Discs' },
];

export const ACCENT_PRESETS = ['#5b7fff', '#8b5cf6', '#f472b6', '#ff5f6d', '#fb923c', '#34d399', '#22d3ee'];

export const DEFAULT_CARD_STYLE: CardStyle = {
  theme: 'dark',
  accent: null,
  sections: { skills: true, weapon: true, stats: true, discs: true },
  statsMode: 'all',
};

// ─── Colour helpers ───────────────────────────────────────────────────────────

/** Accepts "#rgb" or "#rrggbb" (any case) and returns lower-case "#rrggbb", else null. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : null;
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };

  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** WCAG relative luminance of a "#rrggbb" colour. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio between two "#rrggbb" colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Minimum contrast an accent needs against the card colour (the WCAG bar for graphics and large text). */
export const MIN_ACCENT_CONTRAST = 3;

/**
 * Keeps a user-picked accent readable on the chosen theme: if it doesn't stand
 * out enough from the card colour, it is lightened (dark themes) or darkened
 * (light theme) until it does. The hue is preserved.
 */
export function clampAccent(hex: string, theme: CardTheme): string {
  const background = BASE[theme].card;
  const { h, s, l } = hexToHsl(hex);
  const step = theme === 'light' ? -0.02 : 0.02;

  let lightness = l;
  let current = hex;
  for (let i = 0; i < 60 && contrastRatio(current, background) < MIN_ACCENT_CONTRAST; i++) {
    lightness = Math.min(1, Math.max(0, lightness + step));
    current = hslToHex(h, s, lightness);
  }
  return current;
}

// ─── Palettes ─────────────────────────────────────────────────────────────────

export type GradeKey = 'S' | 'A' | 'B' | 'C' | 'D';

export interface Palette {
  bg: string;
  card: string;
  input: string;
  border: string;
  text: string;
  muted: string;
  gold: string;
  accent: string;
  accent2: string;
  /** Opacity of the background glows (0-1). */
  glow: number;
  grade: Record<GradeKey, string>;
}

interface BasePalette {
  bg: string;
  card: string;
  input: string;
  border: string;
  text: string;
  muted: string;
  gold: string;
  glow: number;
  accent: string;
  grades: Omit<Record<GradeKey, string>, 'B'>;
}

const BASE: Record<CardTheme, BasePalette> = {
  dark: {
    bg: '#0f1117', card: '#1a1d27', input: '#22263a', border: '#2e3450', text: '#e8eaf6', muted: '#7b82a8',
    gold: '#fbbf24', glow: 0.2, accent: '#5b7fff',
    grades: { S: '#fbbf24', A: '#34d399', C: '#7b82a8', D: '#ff5f6d' },
  },
  midnight: {
    bg: '#000000', card: '#0b0d12', input: '#141824', border: '#222842', text: '#f2f4ff', muted: '#8088ad',
    gold: '#fbbf24', glow: 0.14, accent: '#5b7fff',
    grades: { S: '#fbbf24', A: '#34d399', C: '#8088ad', D: '#ff5f6d' },
  },
  light: {
    bg: '#f3f5fb', card: '#ffffff', input: '#eceff8', border: '#d3d9ea', text: '#1b2033', muted: '#667090',
    gold: '#b45309', glow: 0.14, accent: '#3d5afe',
    grades: { S: '#d97706', A: '#059669', C: '#667090', D: '#dc2626' },
  },
};

export function defaultAccent(theme: CardTheme): string {
  return BASE[theme].accent;
}

export function buildPalette(style: CardStyle): Palette {
  const base = BASE[style.theme];
  const accent = style.accent ? clampAccent(style.accent, style.theme) : base.accent;
  const { h, s, l } = hexToHsl(accent);

  return {
    bg: base.bg,
    card: base.card,
    input: base.input,
    border: base.border,
    text: base.text,
    muted: base.muted,
    gold: base.gold,
    glow: base.glow,
    accent,
    accent2: s === 0 ? accent : hslToHex((h + 40) % 360, s, l), // a neighbouring hue for the second glow
    grade: { ...base.grades, B: accent },
  };
}

// ─── Validation ───────────────────────────────────────────────────────────────

/** Turns anything (e.g. JSON from storage) into a valid CardStyle. Never throws. */
export function sanitizeCardStyle(raw: unknown): CardStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sections = (r['sections'] && typeof r['sections'] === 'object' ? r['sections'] : {}) as Record<string, unknown>;

  const flag = (key: keyof CardSections): boolean =>
    typeof sections[key] === 'boolean' ? (sections[key] as boolean) : DEFAULT_CARD_STYLE.sections[key];

  return {
    theme: CARD_THEMES.some((t) => t.id === r['theme']) ? (r['theme'] as CardTheme) : DEFAULT_CARD_STYLE.theme,
    accent: normalizeHex(r['accent']),
    sections: { skills: flag('skills'), weapon: flag('weapon'), stats: flag('stats'), discs: flag('discs') },
    statsMode: r['statsMode'] === 'key' ? 'key' : 'all',
  };
}
