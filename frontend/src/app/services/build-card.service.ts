import { Injectable } from '@angular/core';

import { environment } from '../../environments/environment';
import { AgentSummary } from './zzz-profile.service';
import { CardStyle, DEFAULT_CARD_STYLE, Palette, buildPalette, sanitizeCardStyle } from './card-style';

export interface BuildCardOptions {
  playerName: string | null;
  uid: string | null;
  showPlayer: boolean;
  showUid: boolean;
  /** Estimated build score to print on the card; null / omitted = don't show. */
  score?: { value: number; grade: string } | null;
  /** Theme, accent colour and sections; omitted = the default dark, full card. */
  style?: CardStyle;
}

// ─── Data the card needs ──────────────────────────────────────────────────────
// A local structural type + a defensive mapper, so the card keeps working even
// if the app's AgentSummary interface is renamed or reshaped slightly.

interface CardStat {
  name: string;
  value: number;
  isPercent: boolean;
}

interface CardData {
  name: string;
  level: number;
  promotionLevel: number;
  mindscapeCinema: number;
  rarity: string | null;
  attribute: string | null;
  specialty: string | null;
  iconUrl: string | null;
  stats: Record<string, number>;
  skills: { type: string; level: number }[];
  weapon: {
    name: string;
    rarity: string | null;
    level: number;
    phase: number;
    modification: number;
    iconUrl: string | null;
    mainStat: CardStat | null;
    subStat: CardStat | null;
  } | null;
  discs: {
    slot: number;
    setName: string | null;
    level: number;
    iconUrl: string | null;
    mainStat: CardStat | null;
    subStats: (CardStat & { rolls: number })[];
  }[];
}

function toCardData(agent: AgentSummary): CardData {
  const a = agent as unknown as Partial<CardData>;
  return {
    name: a.name ?? 'Agent',
    level: a.level ?? 1,
    promotionLevel: a.promotionLevel ?? 0,
    mindscapeCinema: a.mindscapeCinema ?? 0,
    rarity: a.rarity ?? null,
    attribute: a.attribute ?? null,
    specialty: a.specialty ?? null,
    iconUrl: a.iconUrl ?? null,
    stats: (a.stats ?? {}) as Record<string, number>,
    skills: a.skills ?? [],
    weapon: a.weapon ?? null,
    discs: a.discs ?? [],
  };
}

// ─── Geometry (colours come from the chosen palette) ──────────────────────────

const W = 1080;
const PAD = 48;
const GAP = 20;
const INNER = W - PAD * 2;

const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const HEADER_H_FULL = 330; // with the skill strip
const HEADER_H_SLIM = 250; // without it
const WEAPON_H = 136;
const STATS_ROW_H = 42;
const DISC_CELL_H = 244;
const DISC_ROW_GAP = 16;
const FOOTER_GAP = 34;
const FOOTER_BOTTOM = 44;

const SKILL_SHORT: Record<string, string> = {
  basic: 'Basic',
  special: 'Special',
  dash: 'Dash',
  ultimate: 'Ult.',
  core: 'Core',
  assist: 'Assist',
};
const SKILL_ORDER = ['basic', 'special', 'dash', 'ultimate', 'core', 'assist'];

const STATS: { key: string; label: string; percent: boolean; decimals?: number }[] = [
  { key: 'hp', label: 'HP', percent: false },
  { key: 'atk', label: 'ATK', percent: false },
  { key: 'def', label: 'DEF', percent: false },
  { key: 'impact', label: 'Impact', percent: false },
  { key: 'critRate', label: 'CRIT Rate', percent: true },
  { key: 'critDmg', label: 'CRIT DMG', percent: true },
  { key: 'attributeDmgBonus', label: 'DMG Bonus', percent: true },
  { key: 'anomalyMastery', label: 'Anomaly Mastery', percent: false },
  { key: 'anomalyProficiency', label: 'Anomaly Prof.', percent: false },
  { key: 'penRatio', label: 'PEN Ratio', percent: true },
  { key: 'penFlat', label: 'PEN', percent: false },
  { key: 'energyRegen', label: 'Energy Regen', percent: false, decimals: 2 },
];

// The six stats shown in "key stats" mode: two columns of three.
const KEY_STAT_KEYS = ['hp', 'atk', 'def', 'critRate', 'critDmg', 'attributeDmgBonus'];

const IMAGE_TIMEOUT_MS = 8000;

type Ctx = CanvasRenderingContext2D;

/** Where each section sits (y positions) and how tall the finished card is. */
interface Layout {
  headerH: number;
  weaponY: number | null;
  stats: { y: number; h: number; rows: number } | null;
  discs: { titleY: number; top: number } | null;
  footerY: number;
  height: number;
}

/**
 * Draws a shareable "build card" for one agent onto a canvas and returns it as
 * a PNG. Plain Canvas 2D (no html-to-image dependency), so the output does not
 * depend on how the page happens to be styled. The card's height follows the
 * sections the user keeps.
 */
@Injectable({ providedIn: 'root' })
export class BuildCardService {
  private iconCache = new Map<string, Promise<CanvasImageSource | null>>();

  /** PNG file name for an agent, e.g. "ellen-joe-build.png". */
  fileName(agent: AgentSummary): string {
    const slug = (agent.name ?? 'agent')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `${slug || 'agent'}-build.png`;
  }

  async render(agent: AgentSummary, options: BuildCardOptions): Promise<Blob> {
    const data = toCardData(agent);
    const style = sanitizeCardStyle(options.style ?? DEFAULT_CARD_STYLE);
    const C = buildPalette(style);
    const layout = this.computeLayout(style);

    await this.ensureFonts();

    // Load only the icons the card will actually draw; a failed one becomes a placeholder.
    const [agentImg, weaponImg, ...discImgs] = await Promise.all([
      this.loadIcon(data.iconUrl),
      style.sections.weapon ? this.loadIcon(data.weapon?.iconUrl ?? null) : Promise.resolve(null),
      ...data.discs.map((d) => (style.sections.discs ? this.loadIcon(d.iconUrl) : Promise.resolve(null))),
    ]);

    const canvas = this.createCanvas(W, layout.height);
    const ctx = canvas.getContext('2d') as Ctx;

    this.drawBackground(ctx, C, layout.height);
    this.drawHeader(ctx, data, agentImg, options.score ?? null, C, style, layout.headerH);
    if (layout.weaponY !== null) this.drawWeapon(ctx, data, weaponImg, C, layout.weaponY);
    if (layout.stats) this.drawStats(ctx, data, C, layout.stats, style);
    if (layout.discs) this.drawDiscs(ctx, data, discImgs, C, layout.discs);
    this.drawFooter(ctx, options, C, layout.footerY);

    return this.toBlob(canvas);
  }

  /** Public so the layout rules can be tested without a canvas. */
  computeLayout(style: CardStyle): Layout {
    let y = PAD;

    const headerH = style.sections.skills ? HEADER_H_FULL : HEADER_H_SLIM;
    y += headerH;

    let weaponY: number | null = null;
    if (style.sections.weapon) {
      y += GAP;
      weaponY = y;
      y += WEAPON_H;
    }

    let stats: Layout['stats'] = null;
    if (style.sections.stats) {
      y += GAP;
      const rows = style.statsMode === 'key' ? 3 : 6;
      const h = 64 + rows * STATS_ROW_H + 20;
      stats = { y, h, rows };
      y += h;
    }

    let discs: Layout['discs'] = null;
    if (style.sections.discs) {
      y += GAP;
      const titleY = y + 32;
      const top = titleY + 24;
      discs = { titleY, top };
      y = top + 3 * DISC_CELL_H + 2 * DISC_ROW_GAP;
    }

    const footerY = y + FOOTER_GAP;
    return { headerH, weaponY, stats, discs, footerY, height: footerY + FOOTER_BOTTOM };
  }

  // ─── Environment hooks (overridable, e.g. in tests) ─────────────────────────

  protected createCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  protected toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image.'))), 'image/png');
    });
  }

  protected loadImage(src: string): Promise<CanvasImageSource | null> {
    return new Promise((resolve) => {
      const img = new Image();
      // Required so the canvas is not "tainted" and can still be exported.
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  }

  protected async ensureFonts(): Promise<void> {
    try {
      await Promise.all([document.fonts.load(`700 40px ${FONT}`), document.fonts.load(`500 24px ${FONT}`)]);
    } catch {
      // Fall back to whatever the system font stack resolves to.
    }
  }

  // ─── Icons ──────────────────────────────────────────────────────────────────

  /**
   * Tries the icon URL directly (works when the CDN sends CORS headers); if
   * that fails, retries through the backend's icon proxy; otherwise null.
   */
  private loadIcon(url: string | null): Promise<CanvasImageSource | null> {
    if (!url) return Promise.resolve(null);

    let cached = this.iconCache.get(url);
    if (!cached) {
      cached = (async () => {
        const direct = await this.loadImage(url);
        if (direct) return direct;
        const proxied = this.proxyUrl(url);
        return proxied ? this.loadImage(proxied) : null;
      })();
      this.iconCache.set(url, cached);
    }
    return cached;
  }

  private proxyUrl(url: string): string | null {
    try {
      const parsed = new URL(url);
      if (parsed.hostname !== 'enka.network') return null;
      return `${environment.apiUrl}/assets/icon?path=${encodeURIComponent(parsed.pathname)}`;
    } catch {
      return null;
    }
  }

  // ─── Drawing helpers ────────────────────────────────────────────────────────

  private roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private panel(ctx: Ctx, C: Palette, x: number, y: number, w: number, h: number, r = 28): void {
    this.roundRect(ctx, x, y, w, h, r);
    ctx.fillStyle = C.card;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.border;
    ctx.stroke();
  }

  private font(ctx: Ctx, weight: number, size: number): void {
    ctx.font = `${weight} ${size}px ${FONT}`;
  }

  /** Shortens text with an ellipsis so it fits in `maxWidth` at the current font. */
  private fit(ctx: Ctx, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }

  private text(
    ctx: Ctx,
    value: string,
    x: number,
    y: number,
    color: string,
    align: CanvasTextAlign = 'left'
  ): void {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
  }

  /** Draws an icon scaled to cover a rounded square, or a placeholder if it failed to load. */
  private icon(
    ctx: Ctx,
    C: Palette,
    img: CanvasImageSource | null,
    x: number,
    y: number,
    size: number,
    radius: number,
    fallbackLabel: string
  ): void {
    ctx.save();
    this.roundRect(ctx, x, y, size, size, radius);
    ctx.fillStyle = C.input;
    ctx.fill();
    ctx.clip();

    if (img) {
      const iw = (img as { width: number }).width || size;
      const ih = (img as { height: number }).height || size;
      const scale = Math.max(size / iw, size / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
    } else {
      this.font(ctx, 700, Math.round(size * 0.42));
      this.text(ctx, (fallbackLabel || '?').slice(0, 2).toUpperCase(), x + size / 2, y + size / 2 + size * 0.15, C.muted, 'center');
    }
    ctx.restore();

    this.roundRect(ctx, x, y, size, size, radius);
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.border;
    ctx.stroke();
  }

  /** Draws a pill and returns its width so pills can be laid out in a row. */
  private pill(ctx: Ctx, label: string, x: number, y: number, color: string): number {
    this.font(ctx, 600, 24);
    const w = ctx.measureText(label).width + 36;
    this.roundRect(ctx, x, y, w, 44, 22);
    ctx.fillStyle = this.withAlpha(color, 0.16);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
    this.text(ctx, label, x + w / 2, y + 30, color, 'center');
    return w;
  }

  private withAlpha(hex: string, alpha: number): string {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  private formatValue(value: number, isPercent: boolean, decimals = 0): string {
    if (isPercent) return `${(value * 100).toFixed(1)}%`;
    return decimals > 0 ? value.toFixed(decimals) : Math.round(value).toLocaleString();
  }

  // ─── Sections ───────────────────────────────────────────────────────────────

  private drawBackground(ctx: Ctx, C: Palette, height: number): void {
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, height);

    const glow = (cx: number, cy: number, radius: number, color: string) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      g.addColorStop(0, this.withAlpha(color, C.glow));
      g.addColorStop(1, this.withAlpha(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, height);
    };
    glow(0, 0, 900, C.accent);
    glow(W, height, 1000, C.accent2);
  }

  private drawHeader(
    ctx: Ctx,
    d: CardData,
    img: CanvasImageSource | null,
    score: { value: number; grade: string } | null,
    C: Palette,
    style: CardStyle,
    h: number
  ): void {
    const y = PAD;
    this.panel(ctx, C, PAD, y, INNER, h);

    const iconSize = h - 56;
    const iconX = PAD + 28;
    const iconY = y + 28;
    this.icon(ctx, C, img, iconX, iconY, iconSize, 36, d.name);

    const tx = iconX + iconSize + 34;
    const tw = W - PAD - 28 - tx;

    this.font(ctx, 700, 64);
    this.text(ctx, this.fit(ctx, d.name, tw), tx, y + 100, C.text);

    // Pills
    const rarityColor: Record<string, string> = { S: C.gold, A: C.accent2, B: C.accent };
    let px = tx;
    const py = y + 122;
    if (d.rarity) px += this.pill(ctx, `${d.rarity}-Rank`, px, py, rarityColor[d.rarity] ?? C.accent) + 10;
    if (d.attribute) px += this.pill(ctx, d.attribute, px, py, C.accent) + 10;
    if (d.specialty) this.pill(ctx, d.specialty, px, py, C.accent);

    // Build score pill, right-aligned on the level line
    let levelWidth = tw;
    if (score) {
      const gradeColor = C.grade[score.grade as keyof Palette['grade']] ?? C.accent;
      this.font(ctx, 700, 24);
      const label = `Build ${score.value} · ${score.grade}`;
      const w = ctx.measureText(label).width + 36;
      this.roundRect(ctx, tx + tw - w, y + 170, w, 40, 20);
      ctx.fillStyle = this.withAlpha(gradeColor, 0.16);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = gradeColor;
      ctx.stroke();
      this.text(ctx, label, tx + tw - w / 2, y + 199, gradeColor, 'center');
      levelWidth = tw - w - 16;
    }

    this.font(ctx, 500, 26);
    this.text(
      ctx,
      this.fit(ctx, `Lv. ${d.level} · Promotion ${d.promotionLevel} · Mindscape ${d.mindscapeCinema}`, levelWidth),
      tx,
      y + 206,
      C.muted
    );

    if (!style.sections.skills) return;

    // Skill strip
    const skills = [...d.skills].sort((a, b) => SKILL_ORDER.indexOf(a.type) - SKILL_ORDER.indexOf(b.type));
    const gap = 8;
    const boxW = (tw - gap * 5) / 6;
    const boxH = 86;
    const boxY = iconY + iconSize - boxH;
    SKILL_ORDER.forEach((type, i) => {
      const skill = skills.find((s) => s.type === type);
      const bx = tx + i * (boxW + gap);
      this.roundRect(ctx, bx, boxY, boxW, boxH, 16);
      ctx.fillStyle = C.input;
      ctx.fill();
      this.font(ctx, 600, 17);
      this.text(ctx, SKILL_SHORT[type], bx + boxW / 2, boxY + 29, C.muted, 'center');
      this.font(ctx, 700, 34);
      this.text(ctx, skill ? String(skill.level) : '–', bx + boxW / 2, boxY + 68, skill ? C.text : C.muted, 'center');
    });
  }

  private drawWeapon(ctx: Ctx, d: CardData, img: CanvasImageSource | null, C: Palette, y: number): void {
    const h = WEAPON_H;
    this.panel(ctx, C, PAD, y, INNER, h);

    const w = d.weapon;
    if (!w) {
      this.font(ctx, 500, 26);
      this.text(ctx, 'No W-Engine equipped', PAD + INNER / 2, y + h / 2 + 9, C.muted, 'center');
      return;
    }

    const iconSize = 92;
    this.icon(ctx, C, img, PAD + 28, y + 22, iconSize, 22, w.name);

    const tx = PAD + 28 + iconSize + 24;
    const tw = W - PAD - 28 - tx;

    this.font(ctx, 700, 30);
    this.text(ctx, this.fit(ctx, w.name, tw), tx, y + 50, C.text);

    this.font(ctx, 500, 22);
    const meta = [w.rarity, `Lv. ${w.level}`, `Phase ${w.phase}`, `Mod ${w.modification}`].filter(Boolean).join(' · ');
    this.text(ctx, this.fit(ctx, meta, tw), tx, y + 82, C.muted);

    this.font(ctx, 600, 22);
    const stats = [w.mainStat, w.subStat]
      .filter((s): s is CardStat => !!s)
      .map((s) => `${s.name}: ${this.formatValue(s.value, s.isPercent)}`)
      .join('  ·  ');
    this.text(ctx, this.fit(ctx, stats, tw), tx, y + 114, C.accent);
  }

  private drawStats(
    ctx: Ctx,
    d: CardData,
    C: Palette,
    box: { y: number; h: number; rows: number },
    style: CardStyle
  ): void {
    const { y, h, rows } = box;
    this.panel(ctx, C, PAD, y, INNER, h);

    this.font(ctx, 700, 20);
    this.text(ctx, style.statsMode === 'key' ? 'KEY STATS' : 'STATS', PAD + 28, y + 42, C.muted);

    const shown = style.statsMode === 'key' ? STATS.filter((s) => KEY_STAT_KEYS.includes(s.key)) : STATS;
    // Keep the key-stat order (HP, ATK, DEF | CRIT Rate, CRIT DMG, DMG Bonus) regardless of STATS order.
    const ordered =
      style.statsMode === 'key' ? KEY_STAT_KEYS.map((k) => shown.find((s) => s.key === k)!).filter(Boolean) : shown;

    const colW = (INNER - 56 - 40) / 2;
    ordered.forEach((stat, i) => {
      const col = Math.floor(i / rows);
      const row = i % rows;
      const x = PAD + 28 + col * (colW + 40);
      const ry = y + 64 + row * STATS_ROW_H;

      if (row > 0) {
        ctx.fillStyle = C.border;
        ctx.fillRect(x, ry, colW, 1);
      }

      const value = d.stats[stat.key];
      this.font(ctx, 500, 23);
      this.text(ctx, stat.label, x, ry + 30, C.muted);
      this.font(ctx, 700, 25);
      this.text(ctx, value === undefined ? '–' : this.formatValue(value, stat.percent, stat.decimals), x + colW, ry + 30, C.text, 'right');
    });
  }

  private drawDiscs(
    ctx: Ctx,
    d: CardData,
    imgs: (CanvasImageSource | null)[],
    C: Palette,
    box: { titleY: number; top: number }
  ): void {
    this.font(ctx, 700, 20);
    this.text(ctx, 'DRIVE DISCS', PAD + 4, box.titleY, C.muted);

    const cellW = (INNER - GAP) / 2;

    for (let slot = 1; slot <= 6; slot++) {
      const col = (slot - 1) % 2;
      const row = Math.floor((slot - 1) / 2);
      const x = PAD + col * (cellW + GAP);
      const y = box.top + row * (DISC_CELL_H + DISC_ROW_GAP);

      const index = d.discs.findIndex((disc) => disc.slot === slot);
      if (index === -1) {
        this.drawEmptyDisc(ctx, C, slot, x, y, cellW, DISC_CELL_H);
      } else {
        this.drawDisc(ctx, C, d.discs[index], imgs[index] ?? null, x, y, cellW, DISC_CELL_H);
      }
    }
  }

  private drawEmptyDisc(ctx: Ctx, C: Palette, slot: number, x: number, y: number, w: number, h: number): void {
    this.roundRect(ctx, x, y, w, h, 24);
    ctx.fillStyle = this.withAlpha(C.card, 0.5);
    ctx.fill();
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.border;
    ctx.stroke();
    ctx.setLineDash([]);
    this.font(ctx, 500, 24);
    this.text(ctx, `Slot ${slot} · empty`, x + w / 2, y + h / 2 + 8, C.muted, 'center');
  }

  private drawDisc(
    ctx: Ctx,
    C: Palette,
    disc: CardData['discs'][number],
    img: CanvasImageSource | null,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    this.panel(ctx, C, x, y, w, h, 24);

    const iconSize = 76;
    this.icon(ctx, C, img, x + 18, y + 18, iconSize, 18, disc.setName ?? `D${disc.slot}`);

    const tx = x + 18 + iconSize + 16;
    const right = x + w - 18;

    // Level pill (top right)
    this.font(ctx, 700, 22);
    const levelLabel = `+${disc.level}`;
    const lw = ctx.measureText(levelLabel).width + 24;
    this.roundRect(ctx, right - lw, y + 16, lw, 34, 17);
    ctx.fillStyle = this.withAlpha(C.accent, 0.16);
    ctx.fill();
    this.text(ctx, levelLabel, right - lw / 2, y + 40, C.accent, 'center');

    this.font(ctx, 700, 24);
    this.text(ctx, this.fit(ctx, disc.setName ?? 'Drive Disc', right - lw - 12 - tx), tx, y + 40, C.text);

    this.font(ctx, 500, 20);
    this.text(ctx, `Slot ${disc.slot}`, tx, y + 66, C.muted);

    if (disc.mainStat) {
      this.font(ctx, 700, 26);
      const main = `${disc.mainStat.name} ${this.formatValue(disc.mainStat.value, disc.mainStat.isPercent)}`;
      this.text(ctx, this.fit(ctx, main, right - tx), tx, y + 94, C.gold);
    }

    // Divider
    ctx.fillStyle = C.border;
    ctx.fillRect(x + 18, y + 112, w - 36, 1);

    // Substats with roll pips
    disc.subStats.slice(0, 4).forEach((sub, i) => {
      const by = y + 142 + i * 28;
      const pips = Math.max(0, Math.min(sub.rolls || 0, 8));
      const pipsW = pips * 17;

      this.font(ctx, 500, 22);
      const name = this.fit(ctx, sub.name, w - 36 - pipsW - 150);
      this.text(ctx, name, x + 18, by, C.muted);
      const nameW = ctx.measureText(name).width;

      this.font(ctx, 700, 22);
      this.text(ctx, `+${this.formatValue(sub.value, sub.isPercent)}`, x + 18 + nameW + 10, by, C.text);

      for (let p = 0; p < pips; p++) {
        this.roundRect(ctx, right - pipsW + p * 17, by - 15, 12, 17, 4);
        ctx.fillStyle = C.accent;
        ctx.fill();
      }
    });
  }

  private drawFooter(ctx: Ctx, options: BuildCardOptions, C: Palette, y: number): void {
    this.font(ctx, 600, 22);
    this.text(ctx, 'ZZZ Companion', PAD, y, C.muted);

    const parts: string[] = [];
    if (options.showPlayer && options.playerName) parts.push(options.playerName);
    if (options.showUid && options.uid) parts.push(`UID ${options.uid}`);
    parts.push(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }));

    this.font(ctx, 500, 22);
    this.text(ctx, parts.join(' · '), W - PAD, y, C.muted, 'right');
  }
}
