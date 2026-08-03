// Finalizing, publishing, and building the public snapshot documents.
//
// COST NOTE — this is the single most important design decision in the app.
// Public pages never read the raw `results` collection. They read one
// pre-built document per event plus one leaderboard document. A spectator
// loading /results costs 2–4 Firestore reads instead of several thousand,
// which is what keeps a whole fest inside the free tier's 50,000 reads/day.
import { getAll, getOne, put, batchWrite, where, serverTimestamp } from "../lib/db.js";
import { computeResults, finalizeBlockers, aggregate, studentScore, rankLeaderboard } from "./scoring.js";
import { PUBLISH_STATUS, DEFAULTS } from "./constants.js";

/** Load the four config documents every calculation needs. */
export async function loadConfig() {
  const [settings, gradePoints, limits, leaderboard] = await Promise.all([
    getOne("config", "festSettings"),
    getOne("config", "gradePoints"),
    getOne("config", "participantLimits"),
    getOne("config", "leaderboard")
  ]);
  return {
    settings:    { ...DEFAULTS.festSettings, ...(settings || {}) },
    gradePoints: { ...DEFAULTS.gradePoints, ...(gradePoints || {}) },
    limits:      { ...DEFAULTS.participantLimits, ...(limits || {}) },
    leaderboard: { ...DEFAULTS.leaderboard, ...(leaderboard || {}) }
  };
}

/** Everything needed to score one event: entries, their scores, absences. */
export async function loadEventEntries(eventId) {
  const [regs, scores, flags] = await Promise.all([
    getAll("registrations", where("eventId", "==", eventId)),
    getAll("scores", where("eventId", "==", eventId)),
    getAll("entryFlags", where("eventId", "==", eventId))
  ]);
  const byReg = {};
  for (const s of scores) (byReg[s.regId] ||= []).push(s);
  const absentBy = Object.fromEntries(flags.map(f => [f.regId, !!f.isAbsent]));

  return regs.map(r => ({
    regId: r.id,
    houseId: r.houseId,
    houseName: r.houseName || "",
    categoryId: r.categoryId || null,
    participantIds: r.participantIds || [],
    participantNames: r.participantNames || [],
    chestNumbers: r.chestNumbers || [],
    codeLetter: r.codeLetter || "",
    entryNumber: r.entryNumber || 1,
    isAbsent: !!absentBy[r.id],
    scores: (byReg[r.id] || []).map(s => Number(s.score))
  }));
}

/**
 * Score, rank and store one event. Refuses if any entry has neither a score
 * nor an Absent flag — a blank is never treated as a zero.
 * Re-running simply recomputes: a score correction is "finalize again".
 */
export async function finalizeEvent(eventId) {
  const event = await getOne("events", eventId);
  if (!event) throw new Error("Event not found.");

  const cfg = await loadConfig();
  const entries = await loadEventEntries(eventId);
  if (!entries.length) throw new Error("No entries are registered for this event.");

  const blockers = finalizeBlockers(entries);
  if (blockers.length) {
    throw new Error("Missing a score or an Absent mark for: " + blockers.join(", "));
  }

  const ladder = await getOne("pointsConfig", event.eventClass);
  const computed = computeResults(entries, {
    scoreScale:  Number(cfg.settings.scoreScale) || 100,
    thresholds:  cfg.settings.gradeThresholds,
    rankPoints:  ladder?.rankPoints || DEFAULTS.rankPoints,
    gradePoints: cfg.gradePoints
  });

  // Participant names are copied into the result rows on purpose. It costs a
  // little duplication and saves reading the participants collection every
  // time a leaderboard is rebuilt.
  const rows = computed.map(e => ({
    regId: e.regId, houseId: e.houseId, houseName: e.houseName,
    categoryId: e.categoryId, codeLetter: e.codeLetter,
    participantIds: e.participantIds, participantNames: e.participantNames,
    chestNumbers: e.chestNumbers,
    averageScore: e.averageScore, percent: e.percent, rank: e.rank,
    isAbsent: e.isAbsent, grade: e.grade,
    rankPoints: e.rankPoints, gradePoints: e.gradePoints, totalPoints: e.totalPoints
  })).sort((a, b) => (a.rank ?? 99999) - (b.rank ?? 99999));

  const existing = await getOne("results", eventId);
  await put("results", eventId, {
    eventId,
    eventName: event.name,
    eventCode: event.code || "",
    eventClass: event.eventClass,
    categoryId: event.categoryId || null,
    entries: rows,
    finalizedAt: serverTimestamp(),
    publishStatus: existing?.publishStatus === PUBLISH_STATUS.PUBLISHED
      ? PUBLISH_STATUS.PUBLISHED : PUBLISH_STATUS.FINALIZED,
    stagedForPublish: existing?.stagedForPublish ?? false
  });

  // Already-public results must reflect the correction immediately.
  if (existing?.publishStatus === PUBLISH_STATUS.PUBLISHED) await publishEvents([eventId]);
  return rows;
}

/**
 * Read-only simulation: what would standings look like if everything
 * currently checked were published? Nothing is written.
 */
export async function previewImpact(stagedEventIds) {
  const [events, houses, published] = await Promise.all([
    getAll("events"),
    getAll("houses"),
    getAll("results", where("publishStatus", "==", PUBLISH_STATUS.PUBLISHED))
  ]);
  const staged = [];
  for (const id of stagedEventIds) {
    if (published.some(r => r.id === id)) continue;
    const r = await getOne("results", id);
    if (r) staged.push(r);
  }
  const before = aggregate(events, published, houses);
  const after  = aggregate(events, [...published, ...staged], houses);

  return houses.map(h => ({
    houseId: h.id,
    name: h.name,
    before: before.housePoints[h.id] || 0,
    after:  after.housePoints[h.id]  || 0,
    delta: (after.housePoints[h.id] || 0) - (before.housePoints[h.id] || 0)
  })).sort((a, b) => b.after - a.after);
}

/**
 * Make results live. Admin only — Security Rules reject writes to the
 * `public*` collections from any other role, so this is enforced by the
 * database, not just by hiding the button.
 */
export async function publishEvents(eventIds) {
  if (!eventIds.length) return;

  const ops = eventIds.map(id => ({
    type: "set", path: "results", id,
    data: { publishStatus: PUBLISH_STATUS.PUBLISHED, stagedForPublish: false, publishedAt: serverTimestamp() }
  }));
  await batchWrite(ops);
  await rebuildPublicSnapshots();
}

export async function unpublishEvent(eventId) {
  await put("results", eventId, { publishStatus: PUBLISH_STATUS.FINALIZED, stagedForPublish: false });
  await batchWrite([{ type: "delete", path: "publicResults", id: eventId }]);
  await rebuildPublicSnapshots();
}

/**
 * Rebuild every public document from the published results.
 *
 * Deliberately a full rebuild rather than an incremental update: it costs
 * roughly one read per event (results store their entries inline) and
 * removes a whole category of drift bug where a correction leaves a stale
 * number on the public leaderboard.
 */
export async function rebuildPublicSnapshots() {
  const cfg = await loadConfig();
  const [events, houses, categories, results] = await Promise.all([
    getAll("events"), getAll("houses"), getAll("categories"),
    getAll("results", where("publishStatus", "==", PUBLISH_STATUS.PUBLISHED))
  ]);

  const catName   = Object.fromEntries(categories.map(c => [c.id, c.name]));
  const houseName = Object.fromEntries(houses.map(h => [h.id, h.name]));
  const eventById = Object.fromEntries(events.map(e => [e.id, e]));
  const ops = [];

  // ── One document per published event ──────────────────────────────
  for (const res of results) {
    const ev = eventById[res.id];
    ops.push({
      type: "set", path: "publicResults", id: res.id, merge: false,
      data: {
        eventId: res.id,
        eventName: res.eventName || ev?.name || "",
        eventCode: res.eventCode || ev?.code || "",
        eventClass: res.eventClass || ev?.eventClass || "",
        categoryName: catName[res.categoryId] || "",
        publishedAt: Date.now(),
        entries: (res.entries || []).map(e => ({
          rank: e.rank, codeLetter: e.codeLetter,
          names: e.participantNames || [], chestNumbers: e.chestNumbers || [],
          houseName: e.houseName || houseName[e.houseId] || "",
          grade: e.grade, percent: e.percent === null ? null : Math.round(e.percent * 100) / 100,
          totalPoints: e.totalPoints, isAbsent: e.isAbsent
        }))
      }
    });
  }

  // ── Totals ────────────────────────────────────────────────────────
  const { housePoints, participants } = aggregate(events, results, houses);

  const houseRows = rankLeaderboard(houses.map(h => ({
    id: h.id, name: h.name, total: housePoints[h.id] || 0, pools: {}
  })), []);

  // Names come from the result rows, so no participants read is needed here.
  const meta = {};
  for (const res of results) {
    for (const e of res.entries || []) {
      (e.participantIds || []).forEach((pid, i) => {
        meta[pid] ||= {
          name: (e.participantNames || [])[i] || "",
          chestNumber: (e.chestNumbers || [])[i] || "",
          houseName: e.houseName || houseName[e.houseId] || "",
          categoryId: e.categoryId || null
        };
      });
    }
  }

  const studentRows = rankLeaderboard(Object.entries(participants).map(([pid, pools]) => ({
    id: pid,
    name: meta[pid]?.name || "",
    chestNumber: meta[pid]?.chestNumber || "",
    houseName: meta[pid]?.houseName || "",
    categoryName: catName[meta[pid]?.categoryId] || "",
    pools,
    total: studentScore(pools, cfg.leaderboard)
  })).filter(r => r.total > 0), cfg.leaderboard.tieBreakOrder || []);

  // Per-participant lookup cards. Merged, not overwritten: the registered
  // event list is written when a House Manager registers, and this only
  // stamps the result onto events that have gone public.
  for (const res of results) {
    for (const e of res.entries || []) {
      for (const pid of e.participantIds || []) {
        ops.push({
          type: "set", path: "participantPublic", id: pid, merge: true,
          data: {
            events: {
              [res.id]: {
                name: res.eventName, code: res.eventCode || "",
                rank: e.rank, grade: e.grade, points: e.totalPoints,
                isAbsent: !!e.isAbsent, published: true
              }
            }
          }
        });
      }
    }
  }

  ops.push({
    type: "set", path: "publicLeaderboard", id: "main", merge: false,
    data: {
      festName: cfg.settings.festName,
      updatedAt: Date.now(),
      config: cfg.leaderboard,
      houses: houseRows,
      students: studentRows,
      eventCount: results.length
    }
  });

  await batchWrite(ops);
  return { events: results.length, students: studentRows.length };
}

/** Public schedule snapshot — rebuilt whenever the schedule is edited. */
export async function rebuildScheduleSnapshot() {
  const cfg = await loadConfig();
  const [venues, events] = await Promise.all([getAll("venues"), getAll("events")]);
  const eventById = Object.fromEntries(events.map(e => [e.id, e]));
  const out = [];

  for (const v of venues) {
    const slots = await getAll(`venues/${v.id}/slots`);
    out.push({
      id: v.id, name: v.name, date: v.date || "", startTime: v.startTime || "",
      slots: slots.sort((a, b) => (a.order || 0) - (b.order || 0)).map(s => ({
        type: s.type, order: s.order,
        title: s.type === "break" ? (s.title || "Break") : (eventById[s.eventId]?.name || "—"),
        code: s.type === "event" ? (eventById[s.eventId]?.code || "") : "",
        eventId: s.eventId || null,
        durationMin: s.durationMin || 0,
        startTime: s.startTime || "", endTime: s.endTime || ""
      }))
    });
  }

  await put("publicSchedule", "main", {
    visible: !!cfg.settings.scheduleVisible,
    festName: cfg.settings.festName,
    updatedAt: Date.now(),
    venues: out
  }, false);
}
