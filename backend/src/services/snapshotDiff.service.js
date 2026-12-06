// Pure comparison of two snapshot payloads (as produced by
// profilePayload.service.js). No database access, so it is easy to test.
//
// Output (per agent that actually changed):
//   {
//     agentId, name, iconUrl, level, status: 'new' | 'removed' | 'changed',
//     progression: [{ field, from, to }],                    // level, promotion, mindscape, coreSkill
//     skills:      [{ type, from, to }],
//     weapon:      null | { change: 'equipped'|'removed'|'swapped'|'upgraded', from, to },
//     discs:       [{ slot, change: 'equipped'|'removed'|'swapped'|'upgraded', from, to,
//                     mainStat?, substats? }],
//     stats:       [{ key, label, isPercent, from, to, delta }],
//     changeCount
//   }
//
// Drive discs have no persistent id, so "the same disc, upgraded" is a
// heuristic: same slot, same set, same main stat, level did not go down, and
// every substat it used to have is still there with at least as many rolls.
// Anything else in that slot counts as a different disc ("swapped").

const STAT_DEFS = [
  { key: 'hp', label: 'HP', isPercent: false },
  { key: 'atk', label: 'ATK', isPercent: false },
  { key: 'def', label: 'DEF', isPercent: false },
  { key: 'impact', label: 'Impact', isPercent: false },
  { key: 'critRate', label: 'CRIT Rate', isPercent: true },
  { key: 'critDmg', label: 'CRIT DMG', isPercent: true },
  { key: 'attributeDmgBonus', label: 'DMG Bonus', isPercent: true },
  { key: 'anomalyMastery', label: 'Anomaly Mastery', isPercent: false },
  { key: 'anomalyProficiency', label: 'Anomaly Prof.', isPercent: false },
  { key: 'penRatio', label: 'PEN Ratio', isPercent: true },
  { key: 'penFlat', label: 'PEN', isPercent: false },
  { key: 'energyRegen', label: 'Energy Regen', isPercent: false },
];

const PROGRESSION_FIELDS = [
  { field: 'level', prop: 'level' },
  { field: 'promotion', prop: 'promotionLevel' },
  { field: 'mindscape', prop: 'mindscapeCinema' },
  { field: 'coreSkill', prop: 'coreSkillEnhancement' },
];

const SKILL_ORDER = ['basic', 'special', 'dash', 'ultimate', 'core', 'assist'];

// Ignore float noise so an unchanged stat never shows up as "changed".
const EPSILON_PERCENT = 0.00005; // 0.005 percentage points
const EPSILON_FLAT = 0.005;

function emptyDiff() {
  return {
    summary: { changedAgents: 0, newAgents: 0, removedAgents: 0, totalChanges: 0 },
    account: { interknotLevel: null, nickname: null },
    agents: [],
  };
}

function statChanges(before, after) {
  const changes = [];
  for (const def of STAT_DEFS) {
    const from = Number(before.stats?.[def.key]);
    const to = Number(after.stats?.[def.key]);
    if (Number.isNaN(from) || Number.isNaN(to)) continue;
    const epsilon = def.isPercent ? EPSILON_PERCENT : EPSILON_FLAT;
    if (Math.abs(to - from) > epsilon) {
      changes.push({ key: def.key, label: def.label, isPercent: def.isPercent, from, to, delta: to - from });
    }
  }
  return changes;
}

function progressionChanges(before, after) {
  return PROGRESSION_FIELDS.filter(({ prop }) => before[prop] !== after[prop]).map(({ field, prop }) => ({
    field,
    from: before[prop],
    to: after[prop],
  }));
}

function skillChanges(before, after) {
  const prev = new Map((before.skills || []).map((s) => [s.type, s.level]));
  const next = new Map((after.skills || []).map((s) => [s.type, s.level]));
  const types = [...new Set([...prev.keys(), ...next.keys()])].sort(
    (a, b) => rank(a) - rank(b)
  );

  return types
    .filter((type) => prev.get(type) !== next.get(type))
    .map((type) => ({ type, from: prev.get(type) ?? null, to: next.get(type) ?? null }));
}

function rank(type) {
  const index = SKILL_ORDER.indexOf(type);
  return index === -1 ? SKILL_ORDER.length : index;
}

function weaponBrief(w) {
  return w
    ? { weaponId: w.weaponId, name: w.name, level: w.level, phase: w.phase, modification: w.modification }
    : null;
}

function weaponChange(before, after) {
  const a = before.weapon;
  const b = after.weapon;
  if (!a && !b) return null;
  if (!a) return { change: 'equipped', from: null, to: weaponBrief(b) };
  if (!b) return { change: 'removed', from: weaponBrief(a), to: null };
  if (a.weaponId !== b.weaponId) return { change: 'swapped', from: weaponBrief(a), to: weaponBrief(b) };
  if (a.level !== b.level || a.phase !== b.phase || a.modification !== b.modification) {
    return { change: 'upgraded', from: weaponBrief(a), to: weaponBrief(b) };
  }
  return null;
}

function discBrief(d) {
  return d
    ? {
        setName: d.setName,
        level: d.level,
        mainStat: d.mainStat ? { name: d.mainStat.name, value: d.mainStat.value, isPercent: d.mainStat.isPercent } : null,
      }
    : null;
}

function isSameDisc(prev, next) {
  if (prev.equipmentId !== next.equipmentId) return false;
  if ((prev.mainStat?.propertyId ?? null) !== (next.mainStat?.propertyId ?? null)) return false;
  if (next.level < prev.level) return false;

  const nextSubs = new Map((next.subStats || []).map((s) => [s.propertyId, s]));
  return (prev.subStats || []).every((s) => {
    const match = nextSubs.get(s.propertyId);
    return match && match.rolls >= s.rolls;
  });
}

function substatChanges(prev, next) {
  const prevSubs = new Map((prev.subStats || []).map((s) => [s.propertyId, s]));
  const changes = [];

  for (const sub of next.subStats || []) {
    const old = prevSubs.get(sub.propertyId);
    if (!old) {
      changes.push({ name: sub.name, isPercent: sub.isPercent, change: 'new', fromRolls: null, toRolls: sub.rolls, fromValue: null, toValue: sub.value });
    } else if (old.rolls !== sub.rolls) {
      changes.push({ name: sub.name, isPercent: sub.isPercent, change: 'rolled', fromRolls: old.rolls, toRolls: sub.rolls, fromValue: old.value, toValue: sub.value });
    }
  }
  return changes;
}

function discChanges(before, after) {
  const prevBySlot = new Map((before.discs || []).map((d) => [d.slot, d]));
  const nextBySlot = new Map((after.discs || []).map((d) => [d.slot, d]));
  const slots = [...new Set([...prevBySlot.keys(), ...nextBySlot.keys()])].sort((a, b) => a - b);

  const changes = [];
  for (const slot of slots) {
    const prev = prevBySlot.get(slot);
    const next = nextBySlot.get(slot);

    if (!prev) {
      changes.push({ slot, change: 'equipped', from: null, to: discBrief(next) });
    } else if (!next) {
      changes.push({ slot, change: 'removed', from: discBrief(prev), to: null });
    } else if (!isSameDisc(prev, next)) {
      changes.push({ slot, change: 'swapped', from: discBrief(prev), to: discBrief(next) });
    } else {
      const substats = substatChanges(prev, next);
      if (next.level !== prev.level || substats.length > 0) {
        changes.push({ slot, change: 'upgraded', from: discBrief(prev), to: discBrief(next), substats });
      }
    }
  }
  return changes;
}

function agentHeader(agent) {
  return { agentId: agent.agentId, name: agent.name, iconUrl: agent.iconUrl, level: agent.level };
}

function diffAgent(before, after) {
  const progression = progressionChanges(before, after);
  const skills = skillChanges(before, after);
  const weapon = weaponChange(before, after);
  const discs = discChanges(before, after);
  const stats = statChanges(before, after);

  const changeCount = progression.length + skills.length + (weapon ? 1 : 0) + discs.length + stats.length;
  if (changeCount === 0) return null;

  return { ...agentHeader(after), status: 'changed', progression, skills, weapon, discs, stats, changeCount };
}

function diffAccount(before, after) {
  return {
    interknotLevel:
      before.interknotLevel !== after.interknotLevel
        ? { from: before.interknotLevel ?? null, to: after.interknotLevel ?? null }
        : null,
    nickname: before.nickname !== after.nickname ? { from: before.nickname ?? null, to: after.nickname ?? null } : null,
  };
}

function diffSnapshots(before, after) {
  const prevAgents = new Map(before.agents.map((a) => [a.agentId, a]));
  const nextAgents = new Map(after.agents.map((a) => [a.agentId, a]));
  const agents = [];

  for (const next of after.agents) {
    const prev = prevAgents.get(next.agentId);
    if (!prev) {
      agents.push({ ...agentHeader(next), status: 'new', progression: [], skills: [], weapon: null, discs: [], stats: [], changeCount: 1 });
    } else {
      const changed = diffAgent(prev, next);
      if (changed) agents.push(changed);
    }
  }
  for (const prev of before.agents) {
    if (!nextAgents.has(prev.agentId)) {
      agents.push({ ...agentHeader(prev), status: 'removed', progression: [], skills: [], weapon: null, discs: [], stats: [], changeCount: 1 });
    }
  }

  // New agents first, then the most-changed, then removed; name as a stable tiebreaker.
  const order = { new: 0, changed: 1, removed: 2 };
  agents.sort((a, b) => order[a.status] - order[b.status] || b.changeCount - a.changeCount || a.name.localeCompare(b.name));

  const account = diffAccount(before, after);
  const summary = {
    changedAgents: agents.filter((a) => a.status === 'changed').length,
    newAgents: agents.filter((a) => a.status === 'new').length,
    removedAgents: agents.filter((a) => a.status === 'removed').length,
    totalChanges: 0,
  };
  summary.totalChanges =
    summary.changedAgents + summary.newAgents + summary.removedAgents + (account.interknotLevel ? 1 : 0);

  return { summary, account, agents };
}

module.exports = { diffSnapshots, emptyDiff, STAT_DEFS };
