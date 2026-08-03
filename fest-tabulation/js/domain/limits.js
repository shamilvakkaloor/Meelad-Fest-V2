// Participant event-count caps. Pure logic; the transaction in
// registrations.js applies it, and firestore.rules re-checks the resulting
// counters so a hand-crafted write cannot slip past.

const SPLIT_CLASSES = ["categoryIndividual", "generalIndividual"];

/** Counter key an event contributes to, e.g. "categoryIndividual.onStage". */
export function counterKeys(event, limits) {
  const keys = ["overall", event.eventClass];
  const cfg = limits?.[event.eventClass];
  if (cfg?.splitByStage && SPLIT_CLASSES.includes(event.eventClass)) {
    keys.push(`${event.eventClass}.${event.stage}`);
  }
  return keys;
}

export const emptyCounts = () => ({ overall: 0 });

/** Maximum configured for a counter key, or null when uncapped. */
export function maxFor(key, limits) {
  if (!limits) return null;
  if (key === "overall") return numOrNull(limits.overallMax);
  const [cls, stage] = key.split(".");
  const cfg = limits[cls];
  if (!cfg) return null;
  if (!stage) return numOrNull(cfg.max);
  return numOrNull(stage === "onStage" ? cfg.onStageMax : cfg.offStageMax);
}

export function minFor(key, limits) {
  if (!limits) return null;
  if (key === "overall") return numOrNull(limits.overallMin);
  const [cls, stage] = key.split(".");
  const cfg = limits[cls];
  if (!cfg) return null;
  if (!stage) return numOrNull(cfg.min);
  return numOrNull(stage === "onStage" ? cfg.onStageMin : cfg.offStageMin);
}

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

export const LABEL = {
  overall: "overall events",
  categoryIndividual: "Category Individual events",
  categoryGroup: "Category Group events",
  generalIndividual: "General Individual events",
  generalGroup: "General Group events",
  "categoryIndividual.onStage":  "on-stage Category Individual events",
  "categoryIndividual.offStage": "off-stage Category Individual events",
  "generalIndividual.onStage":   "on-stage General Individual events",
  "generalIndividual.offStage":  "off-stage General Individual events"
};

/**
 * Would adding this event breach a cap? Returns an explanatory message, or
 * null if the registration is allowed. Maximums hard-block; minimums never
 * do — they only surface later in the compliance report.
 */
export function checkCaps(counts, event, limits) {
  for (const key of counterKeys(event, limits)) {
    const max = maxFor(key, limits);
    if (max === null) continue;
    const current = Number(counts?.[key] || 0);
    if (current + 1 > max) {
      return `This exceeds the maximum of ${max} ${LABEL[key] || key} for this participant.`;
    }
  }
  return null;
}

export function applyCounts(counts, event, limits, delta) {
  const next = { ...(counts || {}) };
  for (const key of counterKeys(event, limits)) {
    next[key] = Math.max(0, Number(next[key] || 0) + delta);
  }
  return next;
}

/** Every configured minimum this participant currently falls short of. */
export function shortfalls(counts, limits) {
  const out = [];
  const keys = ["overall", "categoryIndividual", "categoryGroup", "generalIndividual", "generalGroup",
    "categoryIndividual.onStage", "categoryIndividual.offStage",
    "generalIndividual.onStage", "generalIndividual.offStage"];
  for (const key of keys) {
    const [cls] = key.split(".");
    if (key.includes(".") && !limits?.[cls]?.splitByStage) continue;
    const min = minFor(key, limits);
    if (min === null || min <= 0) continue;
    const current = Number(counts?.[key] || 0);
    if (current < min) out.push({ key, label: LABEL[key] || key, required: min, actual: current });
  }
  return out;
}
