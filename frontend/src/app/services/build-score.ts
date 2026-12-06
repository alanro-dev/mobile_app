/**
 * Build score: an ESTIMATE of how well an agent's Drive Discs are rolled for
 * the way that agent is played.
 *
 * Idea: every substat upgrade ("roll") that lands on a stat the agent wants is
 * worth its weight (0 to 1); upgrades on stats it doesn't want are worth 0.
 * A disc's score is its weighted rolls compared with the best a full disc
 * could do. The build score is the average of the six slots (an empty slot
 * counts as 0).
 *
 * Weights are conventions, not game facts, so they are grouped into a few
 * profiles the user can switch between per agent. Pure functions only (no
 * Angular, no storage) so everything here is easy to test.
 */

// ─── Stat classification ──────────────────────────────────────────────────────

export type StatKey =
  | 'hpPct'
  | 'hpFlat'
  | 'atkPct'
  | 'atkFlat'
  | 'defPct'
  | 'defFlat'
  | 'critRate'
  | 'critDmg'
  | 'penFlat'
  | 'penRatio'
  | 'anomalyProficiency'
  | 'anomalyMastery'
  | 'impact'
  | 'energyRegen'
  | 'dmgBonus'
  | 'unknown';

/**
 * Maps a stat's display name (as stored from Enka) plus its percent flag to a
 * stable key. Matching is deliberately forgiving about wording
 * ("CRIT DMG" / "Crit Damage", "PEN Ratio" / "PEN%").
 */
export function classifyStat(name: string, isPercent: boolean): StatKey {
  const n = (name ?? '').toLowerCase().trim();

  if (/crit/.test(n) && /rate|chance/.test(n)) return 'critRate';
  if (/crit/.test(n) && /dmg|damage/.test(n)) return 'critDmg';
  if (/anomaly/.test(n) && /prof/.test(n)) return 'anomalyProficiency';
  if (/anomaly/.test(n) && /mast/.test(n)) return 'anomalyMastery';
  if (/\bpen\b|penetrat/.test(n)) return /ratio/.test(n) || isPercent ? 'penRatio' : 'penFlat';
  if (/impact/.test(n)) return 'impact';
  if (/energy/.test(n)) return 'energyRegen';
  if (/(dmg|damage)/.test(n) && /(bonus|physical|fire|ice|electric|ether)/.test(n)) return 'dmgBonus';
  if (/^hp\b|health/.test(n)) return isPercent ? 'hpPct' : 'hpFlat';
  if (/^atk\b|attack/.test(n)) return isPercent ? 'atkPct' : 'atkFlat';
  if (/^def\b|defen[cs]e/.test(n)) return isPercent ? 'defPct' : 'defFlat';
  return 'unknown';
}

// ─── Profiles ─────────────────────────────────────────────────────────────────

export type ProfileId = 'crit' | 'anomaly' | 'stun' | 'support' | 'defense';

export interface BuildProfile {
  id: ProfileId;
  label: string;
  description: string;
  /** 0 to 1: how much one upgrade on this substat is worth. Missing = 0. */
  substatWeights: Partial<Record<StatKey, number>>;
  /** Main stats that make a slot 4, 5 or 6 disc "on-piece" for this profile. */
  preferredMain: Record<4 | 5 | 6, StatKey[]>;
}

export const BUILD_PROFILES: BuildProfile[] = [
  {
    id: 'crit',
    label: 'Crit damage',
    description: 'Attackers and Rupture agents that scale on CRIT and ATK.',
    substatWeights: { critRate: 1, critDmg: 1, atkPct: 0.8, penFlat: 0.6, atkFlat: 0.3, anomalyProficiency: 0.15 },
    preferredMain: { 4: ['critRate', 'critDmg'], 5: ['dmgBonus', 'penRatio'], 6: ['atkPct'] },
  },
  {
    id: 'anomaly',
    label: 'Anomaly',
    description: 'Agents that deal damage through anomaly buildup.',
    substatWeights: { anomalyProficiency: 1, atkPct: 0.7, penFlat: 0.4, atkFlat: 0.3, critRate: 0.3, critDmg: 0.3 },
    preferredMain: { 4: ['anomalyProficiency', 'atkPct'], 5: ['dmgBonus', 'atkPct'], 6: ['anomalyMastery', 'atkPct'] },
  },
  {
    id: 'stun',
    label: 'Stun',
    description: 'Agents that build stun with Impact, with a balanced ATK / CRIT stat line.',
    substatWeights: { atkPct: 0.8, critRate: 0.6, critDmg: 0.6, penFlat: 0.4, atkFlat: 0.3 },
    preferredMain: { 4: ['atkPct', 'critRate', 'critDmg'], 5: ['atkPct', 'penRatio', 'dmgBonus'], 6: ['impact', 'atkPct'] },
  },
  {
    id: 'support',
    label: 'Support',
    description: 'ATK-scaling buffers and debuffers.',
    substatWeights: { atkPct: 0.8, anomalyProficiency: 0.5, atkFlat: 0.3, critRate: 0.3, critDmg: 0.3 },
    preferredMain: { 4: ['atkPct', 'anomalyProficiency'], 5: ['atkPct'], 6: ['atkPct', 'energyRegen'] },
  },
  {
    id: 'defense',
    label: 'Defense',
    description: 'Agents that scale on HP and DEF.',
    substatWeights: { hpPct: 1, defPct: 0.8, hpFlat: 0.3, defFlat: 0.3 },
    preferredMain: { 4: ['hpPct', 'defPct'], 5: ['hpPct', 'defPct'], 6: ['hpPct', 'defPct', 'energyRegen'] },
  },
];

export function getProfile(id: ProfileId): BuildProfile {
  return BUILD_PROFILES.find((p) => p.id === id) ?? BUILD_PROFILES[0];
}

export function isProfileId(value: unknown): value is ProfileId {
  return typeof value === 'string' && BUILD_PROFILES.some((p) => p.id === value);
}

/** A sensible starting profile from the agent's specialty. */
export function defaultProfileFor(specialty: string | null | undefined): ProfileId {
  switch ((specialty ?? '').toLowerCase().trim()) {
    case 'anomaly':
      return 'anomaly';
    case 'stun':
      return 'stun';
    case 'support':
      return 'support';
    case 'defense':
    case 'defence':
      return 'defense';
    default:
      return 'crit'; // Attack, Rupture, unknown
  }
}

// ─── Scoring ──────────────────────────────────────────────────────────────────

export interface ScorableSubStat {
  name: string;
  isPercent: boolean;
  rolls: number;
}

export interface ScorableDisc {
  slot: number;
  setName: string | null;
  level: number;
  rarity?: string | null;
  mainStat: { name: string; isPercent: boolean } | null;
  subStats: ScorableSubStat[];
}

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
export type SubstatTier = 'core' | 'minor' | 'wasted';
export type MainStatFit = 'fixed' | 'ideal' | 'off';

export interface SubstatScore {
  name: string;
  rolls: number;
  weight: number;
  tier: SubstatTier;
}

export interface DiscScore {
  slot: number;
  score: number; // 0-100
  grade: Grade;
  substats: SubstatScore[];
  /** 'fixed' = slots 1-3 (main stat can't be chosen), else whether it suits the profile. */
  mainStat: MainStatFit;
  /** Share of this disc's rolls that went into stats the profile values at all (0-1). */
  usefulRollShare: number;
}

export interface SetSummary {
  name: string;
  count: number;
  bonus: '2pc' | '4pc' | null;
}

export interface AgentBuildScore {
  profileId: ProfileId;
  score: number; // 0-100, mean of the six slots
  grade: Grade;
  discs: DiscScore[];
  filledSlots: number;
  sets: SetSummary[];
  /** Lowest-scoring slot among filled discs (null with no discs). */
  weakest: { slot: number; score: number } | null;
}

/** Discs with 4 starting substats gain one roll per 3 levels: 4 + 5 = 9 rolls at +15. */
const BASE_ROLLS = 4;
const MAX_LEVEL_BY_RARITY: Record<string, number> = { S: 15, A: 12, B: 9 };
const DEFAULT_MAX_LEVEL = 15;

/** An "off" main stat on slot 4, 5 or 6 costs a quarter of the disc's score. */
export const OFF_PIECE_MULTIPLIER = 0.75;

export const GRADE_THRESHOLDS: { grade: Grade; min: number }[] = [
  { grade: 'S', min: 80 },
  { grade: 'A', min: 65 },
  { grade: 'B', min: 50 },
  { grade: 'C', min: 35 },
  { grade: 'D', min: 0 },
];

export function gradeFor(score: number): Grade {
  return (GRADE_THRESHOLDS.find((t) => score >= t.min) ?? GRADE_THRESHOLDS[GRADE_THRESHOLDS.length - 1]).grade;
}

function maxRollsFor(rarity: string | null | undefined): number {
  const maxLevel = MAX_LEVEL_BY_RARITY[(rarity ?? '').toUpperCase()] ?? DEFAULT_MAX_LEVEL;
  return BASE_ROLLS + Math.floor(maxLevel / 3);
}

function tierOf(weight: number): SubstatTier {
  if (weight >= 0.7) return 'core';
  if (weight > 0) return 'minor';
  return 'wasted';
}

export function scoreDisc(disc: ScorableDisc, profile: BuildProfile): DiscScore {
  const substats: SubstatScore[] = (disc.subStats ?? []).map((s) => {
    const weight = profile.substatWeights[classifyStat(s.name, s.isPercent)] ?? 0;
    return { name: s.name, rolls: Math.max(0, s.rolls || 0), weight, tier: tierOf(weight) };
  });

  const totalRolls = substats.reduce((sum, s) => sum + s.rolls, 0);
  const weightedRolls = substats.reduce((sum, s) => sum + s.rolls * s.weight, 0);
  const usefulRolls = substats.reduce((sum, s) => sum + (s.weight > 0 ? s.rolls : 0), 0);

  let mainStat: MainStatFit = 'fixed';
  if (disc.slot >= 4 && disc.slot <= 6 && disc.mainStat) {
    const key = classifyStat(disc.mainStat.name, disc.mainStat.isPercent);
    mainStat = profile.preferredMain[disc.slot as 4 | 5 | 6].includes(key) ? 'ideal' : 'off';
  }

  const base = Math.min(1, weightedRolls / maxRollsFor(disc.rarity));
  const score = Math.round(base * (mainStat === 'off' ? OFF_PIECE_MULTIPLIER : 1) * 100);

  return {
    slot: disc.slot,
    score,
    grade: gradeFor(score),
    substats,
    mainStat,
    usefulRollShare: totalRolls > 0 ? usefulRolls / totalRolls : 0,
  };
}

export function scoreBuild(discs: ScorableDisc[], profileId: ProfileId): AgentBuildScore {
  const profile = getProfile(profileId);
  const scored = (discs ?? []).map((d) => scoreDisc(d, profile));

  // Six slots always count, so an empty slot drags the average down.
  const total = scored.reduce((sum, d) => sum + d.score, 0);
  const score = Math.round(total / 6);

  const setCounts = new Map<string, number>();
  for (const disc of discs ?? []) {
    if (disc.setName) setCounts.set(disc.setName, (setCounts.get(disc.setName) ?? 0) + 1);
  }
  const sets: SetSummary[] = [...setCounts.entries()]
    .map(([name, count]) => ({ name, count, bonus: count >= 4 ? ('4pc' as const) : count >= 2 ? ('2pc' as const) : null }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const weakest = scored.length
    ? scored.reduce((min, d) => (d.score < min.score ? d : min), scored[0])
    : null;

  return {
    profileId,
    score,
    grade: gradeFor(score),
    discs: scored,
    filledSlots: scored.length,
    sets,
    weakest: weakest ? { slot: weakest.slot, score: weakest.score } : null,
  };
}
