// Pure functions — no Firestore, no DOM. This is the part of the system
// that must be right, so it is deliberately isolated and independently
// testable (open tests.html in a browser to run the checks).

/**
 * Grade for a percentage score.
 *   A / B / C  — highest threshold met
 *   Without    — scored, but under the C threshold (0% included)
 *   Absent     — never inferred here; the caller passes isAbsent explicitly
 */
export function gradeFor(percent, thresholds) {
  const { aMin, bMin, cMin } = thresholds;
  if (percent >= aMin) return "A";
  if (percent >= bMin) return "B";
  if (percent >= cMin) return "C";
  return "Without";
}

export function averageOf(scores) {
  const nums = scores.filter(s => typeof s === "number" && !isNaN(s));
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Dense ranking, highest score first. Equal scores share a rank and the
 * next distinct score takes the next consecutive rank — so 90, 90, 80
 * ranks 1, 1, 2 (not 1, 1, 3).
 */
export function denseRank(entries) {
  const sorted = [...entries].sort((a, b) => b.averageScore - a.averageScore);
  let rank = 0, prev = null;
  return sorted.map(e => {
    if (prev === null || e.averageScore !== prev) { rank++; prev = e.averageScore; }
    return { ...e, rank };
  });
}

/**
 * Turn raw judge scores into a finished, ranked result table.
 *
 * entries: [{ regId, houseId, participantIds, codeLetter, scores:[n], isAbsent }]
 * Returns the same rows with averageScore, percent, rank, grade and points.
 */
export function computeResults(entries, { scoreScale, thresholds, rankPoints, gradePoints }) {
  const absent = [];
  const scored = [];

  for (const e of entries) {
    if (e.isAbsent) {
      absent.push({
        ...e, averageScore: null, percent: null, rank: null, isAbsent: true,
        grade: "Absent", rankPoints: 0, gradePoints: 0, totalPoints: 0
      });
      continue;
    }
    const avg = averageOf(e.scores);
    if (avg === null) continue;            // caller must guarantee this cannot happen
    scored.push({ ...e, averageScore: avg, percent: (avg / scoreScale) * 100, isAbsent: false });
  }

  const ranked = denseRank(scored).map(e => {
    const grade = gradeFor(e.percent, thresholds);
    const rp = Number(rankPoints?.[e.rank] ?? 0);
    const gp = Number(gradePoints?.[grade] ?? 0);
    return { ...e, grade, rankPoints: rp, gradePoints: gp, totalPoints: rp + gp };
  });

  return [...ranked, ...absent];
}

/**
 * Which entries block a Finalize. Every entry must have at least one score
 * or an explicit Absent flag — a missing score is never read as a zero.
 */
export function finalizeBlockers(entries) {
  return entries
    .filter(e => !e.isAbsent && averageOf(e.scores) === null)
    .map(e => e.codeLetter || e.regId);
}

/**
 * Roll finished events up into House and Participant totals.
 *
 * Two deliberately different rules, per the fest's scoring decision:
 *
 *  · HOUSE totals count each ENTRY once. A four-member group placing first
 *    earns the House the entry's points a single time, not once per member.
 *
 *  · PARTICIPANT pools credit every member of a group entry with the full
 *    entry points. These pools drive the Student Talent leaderboard only and
 *    are never rolled back into House totals, so there is no double counting.
 */
export function aggregate(events, resultDocs, houses) {
  const housePoints = {};
  const participants = {};
  const eventById = Object.fromEntries(events.map(e => [e.id, e]));

  for (const h of houses) housePoints[h.id] = Number(h.adjustmentPoints || 0);

  for (const res of resultDocs) {
    const ev = eventById[res.id];
    if (!ev) continue;
    const poolField = {
      categoryIndividual: "categoryIndividualPoints",
      categoryGroup:      "categoryGroupPoints",
      generalIndividual:  "generalIndividualPoints",
      generalGroup:       "generalGroupPoints"
    }[ev.eventClass];

    for (const entry of res.entries || []) {
      const pts = Number(entry.totalPoints || 0);
      if (entry.houseId) housePoints[entry.houseId] = (housePoints[entry.houseId] || 0) + pts;

      for (const pid of entry.participantIds || []) {
        if (!participants[pid]) {
          participants[pid] = {
            categoryIndividualPoints: 0, categoryGroupPoints: 0,
            generalIndividualPoints: 0, generalGroupPoints: 0
          };
        }
        participants[pid][poolField] += pts;
      }
    }
  }
  return { housePoints, participants };
}

/** Leaderboard score for one participant, honouring the pool toggles. */
export function studentScore(pools, cfg) {
  let total = pools.categoryIndividualPoints || 0;
  if (cfg.includeCategoryGroupPoints)     total += pools.categoryGroupPoints || 0;
  if (cfg.includeGeneralIndividualPoints) total += pools.generalIndividualPoints || 0;
  if (cfg.includeGeneralGroupPoints)      total += pools.generalGroupPoints || 0;
  return total;
}

/** Pools not counted in the main score — the only valid tiebreakers. */
export function availableTieBreakers(cfg) {
  const out = [];
  if (!cfg.includeCategoryGroupPoints)     out.push("categoryGroupPoints");
  if (!cfg.includeGeneralIndividualPoints) out.push("generalIndividualPoints");
  if (!cfg.includeGeneralGroupPoints)      out.push("generalGroupPoints");
  return out;
}

/** Sort by total, then walk the tiebreak list until the tie resolves. */
export function rankLeaderboard(rows, tieBreakOrder = []) {
  const sorted = [...rows].sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    for (const key of tieBreakOrder) {
      const d = (b.pools?.[key] || 0) - (a.pools?.[key] || 0);
      if (d !== 0) return d;
    }
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  let rank = 0, prev = null;
  return sorted.map(r => {
    if (prev === null || r.total !== prev) { rank++; prev = r.total; }
    return { ...r, rank };
  });
}
