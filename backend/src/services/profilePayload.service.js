const zzzProfileModel = require('../models/zzzProfile.model');

function groupBy(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

// Pure mapper: DB rows (already loaded in bulk) -> the JSON the client expects.
function buildAgentPayload(agentSnapshot, weapon, discRows, skillRows, substatsByDisc) {
  const discs = discRows.map((disc) => ({
    slot: disc.slot,
    equipmentId: disc.equipment_id,
    setName: disc.set_name,
    rarity: disc.rarity,
    iconUrl: disc.icon_url,
    level: disc.level,
    mainStat: disc.main_stat_id
      ? {
          propertyId: disc.main_stat_id,
          name: disc.main_stat_name,
          value: Number(disc.main_stat_value),
          isPercent: disc.main_stat_is_percent,
        }
      : null,
    subStats: (substatsByDisc.get(disc.id) || []).map((s) => ({
      propertyId: s.property_id,
      name: s.name,
      value: Number(s.value),
      isPercent: s.is_percent,
      rolls: s.rolls,
    })),
  }));

  return {
    snapshotId: agentSnapshot.id,
    agentId: agentSnapshot.agent_id,
    name: agentSnapshot.name,
    attribute: agentSnapshot.attribute,
    specialty: agentSnapshot.specialty,
    rarity: agentSnapshot.rarity,
    iconUrl: agentSnapshot.icon_url,
    level: agentSnapshot.level,
    promotionLevel: agentSnapshot.promotion_level,
    mindscapeCinema: agentSnapshot.mindscape_cinema,
    coreSkillEnhancement: agentSnapshot.core_skill_enhancement,
    stats: {
      hp: Number(agentSnapshot.hp),
      atk: Number(agentSnapshot.atk),
      def: Number(agentSnapshot.def),
      impact: Number(agentSnapshot.impact),
      critRate: Number(agentSnapshot.crit_rate),
      critDmg: Number(agentSnapshot.crit_dmg),
      attributeDmgBonus: Number(agentSnapshot.attribute_dmg_bonus),
      anomalyMastery: Number(agentSnapshot.anomaly_mastery),
      anomalyProficiency: Number(agentSnapshot.anomaly_proficiency),
      penRatio: Number(agentSnapshot.pen_ratio),
      penFlat: Number(agentSnapshot.pen_flat),
      energyRegen: Number(agentSnapshot.energy_regen),
    },
    skills: skillRows.map((s) => ({ type: s.skill_type, level: s.level })),
    weapon: weapon
      ? {
          weaponId: weapon.weapon_id,
          name: weapon.name,
          specialty: weapon.specialty,
          rarity: weapon.rarity,
          iconUrl: weapon.icon_url,
          level: weapon.level,
          phase: weapon.phase,
          modification: weapon.modification,
          mainStat: weapon.main_stat_name
            ? { name: weapon.main_stat_name, value: Number(weapon.main_stat_value), isPercent: weapon.main_stat_is_percent }
            : null,
          subStat: weapon.sub_stat_name
            ? { name: weapon.sub_stat_name, value: Number(weapon.sub_stat_value), isPercent: weapon.sub_stat_is_percent }
            : null,
        }
      : null,
    discs,
  };
}

// Loads one stored snapshot completely (profile header + every agent with
// weapon, discs, substats and skills) in a constant 6 queries, regardless of
// how many agents it holds, and maps it to the JSON shape the client uses.
//
// Shared by GET /api/profile (latest snapshot) and GET /api/profile/diff
// (two snapshots compared).
async function loadSnapshotPayload(snapshot) {
  const agentSnapshots = await zzzProfileModel.getAgentSnapshots(snapshot.id);
  const agentIds = agentSnapshots.map((a) => a.id);

  const [weaponRows, discRows, skillRows] = await Promise.all([
    zzzProfileModel.getWeaponSnapshotsForAgents(agentIds),
    zzzProfileModel.getDiscSnapshotsForAgents(agentIds),
    zzzProfileModel.getSkillSnapshotsForAgents(agentIds),
  ]);
  const substatRows = await zzzProfileModel.getDiscSubstatsForDiscs(discRows.map((d) => d.id));

  const weaponByAgent = new Map(weaponRows.map((w) => [w.agent_snapshot_id, w]));
  const discsByAgent = groupBy(discRows, (d) => d.agent_snapshot_id);
  const skillsByAgent = groupBy(skillRows, (s) => s.agent_snapshot_id);
  const substatsByDisc = groupBy(substatRows, (s) => s.disc_snapshot_id);

  const agents = agentSnapshots.map((a) =>
    buildAgentPayload(
      a,
      weaponByAgent.get(a.id) || null,
      discsByAgent.get(a.id) || [],
      skillsByAgent.get(a.id) || [],
      substatsByDisc
    )
  );

  return {
    snapshotId: snapshot.id,
    uid: snapshot.uid,
    nickname: snapshot.nickname,
    interknotLevel: snapshot.interknot_level,
    fetchedAt: snapshot.fetched_at,
    agents,
  };
}

module.exports = { buildAgentPayload, loadSnapshotPayload };
