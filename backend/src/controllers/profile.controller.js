const pool = require('../db/pool');
const enkaService = require('../services/enka.service');
const resolveProfileService = require('../services/resolveProfile.service');
const zzzProfileModel = require('../models/zzzProfile.model');
const profilePayloadService = require('../services/profilePayload.service');
const snapshotDiffService = require('../services/snapshotDiff.service');

// GET /api/profile
// Returns the latest stored snapshot for the authenticated user (per the
// "backend is always the source of truth" decision — /hub calls this on
// every load rather than reading from localStorage).
async function getProfile(req, res, next) {
  try {
    const snapshot = await zzzProfileModel.getLatestSnapshot(req.userId);
    if (!snapshot) {
      return res.status(404).json({ message: 'No profile snapshot yet. Set a UID first.' });
    }

    const { uid, nickname, interknotLevel, fetchedAt, agents } =
      await profilePayloadService.loadSnapshotPayload(snapshot);

    return res.status(200).json({ uid, nickname, interknotLevel, fetchedAt, agents });
  } catch (err) {
    return next(err);
  }
}

// GET /api/profile/diff[?from=<snapshotId>&to=<snapshotId>]
// What changed between two snapshots. Defaults to the latest snapshot versus
// the one before it (same UID), i.e. "what did my last refresh change?".
//
// If `from` is newer than `to` they are swapped, so the result always reads
// oldest → newest. With only one snapshot there is nothing to compare:
// { hasPrevious: false, ... } and no changes.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function snapshotMeta(payload) {
  return {
    snapshotId: payload.snapshotId,
    fetchedAt: payload.fetchedAt,
    interknotLevel: payload.interknotLevel,
    nickname: payload.nickname,
  };
}

async function getDiff(req, res, next) {
  try {
    const { from, to } = req.query;

    for (const [name, value] of [['from', from], ['to', to]]) {
      if (value !== undefined && (typeof value !== 'string' || !UUID_PATTERN.test(value))) {
        return res.status(400).json({ message: `Invalid "${name}" snapshot id.` });
      }
    }

    let current = to
      ? await zzzProfileModel.getSnapshotForUser(req.userId, to)
      : await zzzProfileModel.getLatestSnapshot(req.userId);
    if (!current) {
      return res.status(404).json({
        message: to ? 'Snapshot not found.' : 'No profile snapshot yet. Set a UID first.',
      });
    }

    let previous = from
      ? await zzzProfileModel.getSnapshotForUser(req.userId, from)
      : await zzzProfileModel.getPreviousSnapshot(req.userId, current);

    if (from && !previous) {
      return res.status(404).json({ message: 'Snapshot not found.' });
    }

    if (!previous) {
      return res.status(200).json({
        hasPrevious: false,
        from: null,
        to: { snapshotId: current.id, fetchedAt: current.fetched_at, interknotLevel: current.interknot_level, nickname: current.nickname },
        ...snapshotDiffService.emptyDiff(),
      });
    }

    if (previous.id === current.id) {
      return res.status(400).json({ message: 'Choose two different snapshots to compare.' });
    }
    if (previous.uid !== current.uid) {
      return res.status(400).json({ message: 'These snapshots belong to different UIDs and cannot be compared.' });
    }
    if (new Date(previous.fetched_at) > new Date(current.fetched_at)) {
      [previous, current] = [current, previous];
    }

    const [before, after] = await Promise.all([
      profilePayloadService.loadSnapshotPayload(previous),
      profilePayloadService.loadSnapshotPayload(current),
    ]);

    return res.status(200).json({
      hasPrevious: true,
      from: snapshotMeta(before),
      to: snapshotMeta(after),
      ...snapshotDiffService.diffSnapshots(before, after),
    });
  } catch (err) {
    return next(err);
  }
}

const DEFAULT_HISTORY_LIMIT = 50;
const MAX_HISTORY_LIMIT = 200;

function toStats(row) {
  return {
    hp: Number(row.hp),
    atk: Number(row.atk),
    def: Number(row.def),
    impact: Number(row.impact),
    critRate: Number(row.crit_rate),
    critDmg: Number(row.crit_dmg),
    attributeDmgBonus: Number(row.attribute_dmg_bonus),
    anomalyMastery: Number(row.anomaly_mastery),
    anomalyProficiency: Number(row.anomaly_proficiency),
    penRatio: Number(row.pen_ratio),
    penFlat: Number(row.pen_flat),
    energyRegen: Number(row.energy_regen),
  };
}

// GET /api/profile/history?limit=50
// Growth over time: one point per stored snapshot, grouped per agent.
//
//   {
//     snapshots: [{ snapshotId, fetchedAt, interknotLevel, agentCount }],   // oldest → newest
//     agents: [{
//       agentId, name, iconUrl, attribute, specialty, rarity,
//       points: [{ snapshotId, fetchedAt, level, promotionLevel, mindscapeCinema,
//                  coreSkillEnhancement, stats: {...} }]                    // oldest → newest
//     }]
//   }
//
// An agent only has points for snapshots in which it was present. Returns an
// empty history (not a 404) when the user has no snapshots yet.
async function getHistory(req, res, next) {
  try {
    const requested = Number.parseInt(req.query.limit, 10);
    const limit =
      Number.isInteger(requested) && requested > 0
        ? Math.min(requested, MAX_HISTORY_LIMIT)
        : DEFAULT_HISTORY_LIMIT;

    const snapshotRows = await zzzProfileModel.getSnapshotHistory(req.userId, limit);
    if (snapshotRows.length === 0) {
      return res.status(200).json({ snapshots: [], agents: [] });
    }

    const agentRows = await zzzProfileModel.getAgentSnapshotsForProfiles(snapshotRows.map((s) => s.id));

    const snapshotIndex = new Map(snapshotRows.map((s, i) => [s.id, i]));
    const agentCounts = new Map();
    const byAgent = new Map();

    for (const row of agentRows) {
      const index = snapshotIndex.get(row.profile_snapshot_id);
      const snapshot = snapshotRows[index];

      agentCounts.set(row.profile_snapshot_id, (agentCounts.get(row.profile_snapshot_id) || 0) + 1);

      if (!byAgent.has(row.agent_id)) {
        byAgent.set(row.agent_id, {
          agentId: row.agent_id,
          name: row.name,
          iconUrl: row.icon_url,
          attribute: row.attribute,
          specialty: row.specialty,
          rarity: row.rarity,
          points: [],
        });
      }

      byAgent.get(row.agent_id).points.push({
        _order: index,
        snapshotId: row.profile_snapshot_id,
        fetchedAt: snapshot.fetched_at,
        level: row.level,
        promotionLevel: row.promotion_level,
        mindscapeCinema: row.mindscape_cinema,
        coreSkillEnhancement: row.core_skill_enhancement,
        stats: toStats(row),
      });
    }

    const agents = [...byAgent.values()]
      .map((agent) => ({
        ...agent,
        points: agent.points
          .sort((a, b) => a._order - b._order)
          .map(({ _order, ...point }) => point),
      }))
      // Highest-level agents first, then alphabetical — stable for the UI.
      .sort((a, b) => {
        const levelA = a.points[a.points.length - 1].level;
        const levelB = b.points[b.points.length - 1].level;
        return levelB - levelA || a.name.localeCompare(b.name);
      });

    const snapshots = snapshotRows.map((s) => ({
      snapshotId: s.id,
      fetchedAt: s.fetched_at,
      interknotLevel: s.interknot_level,
      agentCount: agentCounts.get(s.id) || 0,
    }));

    return res.status(200).json({ snapshots, agents });
  } catch (err) {
    return next(err);
  }
}

const DEFAULT_REFRESH_COOLDOWN_SECONDS = 120;

function refreshCooldownSeconds() {
  const parsed = Number.parseInt(process.env.REFRESH_COOLDOWN_SECONDS, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_REFRESH_COOLDOWN_SECONDS;
}

// POST /api/profile/refresh
// Manually re-fetches the player's profile from enka.network and stores a
// new snapshot. No automatic polling happens anywhere in this backend —
// refreshing is always a deliberate user action.
async function refreshProfile(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT zzz_uid FROM users WHERE id = $1', [req.userId]);
    const uid = rows[0]?.zzz_uid;

    if (!uid) {
      return res.status(400).json({ message: 'No UID saved for this account yet.' });
    }

    // Cooldown: protects enka.network's rate limit and stops the snapshot
    // tables from growing without bound. Set REFRESH_COOLDOWN_SECONDS=0 to disable.
    const cooldown = refreshCooldownSeconds();
    if (cooldown > 0) {
      const latest = await zzzProfileModel.getLatestSnapshot(req.userId);
      if (latest && latest.uid === uid) {
        const elapsed = (Date.now() - new Date(latest.fetched_at).getTime()) / 1000;
        const remaining = Math.ceil(cooldown - elapsed);
        if (remaining > 0) {
          res.set('Retry-After', String(remaining));
          return res.status(429).json({
            message: `Your profile was refreshed recently. Try again in ${remaining} second${remaining === 1 ? '' : 's'}.`,
            retryAfterSeconds: remaining,
          });
        }
      }
    }

    const raw = await enkaService.fetchRawProfile(uid);
    const snapshotId = await resolveProfileService.storeProfileSnapshot(req.userId, raw);

    return res.status(201).json({ snapshotId });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getProfile, getDiff, getHistory, refreshProfile };
