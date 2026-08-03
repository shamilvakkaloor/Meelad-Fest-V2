// Vocabulary shared by the whole app. Change a label here and it changes
// everywhere — nothing else hard-codes these strings.

export const EVENT_CLASSES = [
  { id: "categoryIndividual", label: "Category Individual", group: false, general: false },
  { id: "categoryGroup",      label: "Category Group",      group: true,  general: false },
  { id: "generalIndividual",  label: "General Individual",  group: false, general: true  },
  { id: "generalGroup",       label: "General Group",       group: true,  general: true  }
];

export const CLASS_BY_ID = Object.fromEntries(EVENT_CLASSES.map(c => [c.id, c]));
export const classLabel = id => CLASS_BY_ID[id]?.label ?? id;
export const isGroupClass = id => !!CLASS_BY_ID[id]?.group;
export const isGeneralClass = id => !!CLASS_BY_ID[id]?.general;

export const STAGES = [
  { value: "onStage",  label: "On stage"  },
  { value: "offStage", label: "Off stage" }
];

export const GRADES = ["A", "B", "C", "Without", "Absent"];

export const PUBLISH_STATUS = {
  NOT_FINALIZED: "NotFinalized",
  FINALIZED:     "Finalized",
  PUBLISHED:     "Published"
};

export const ROLES = [
  { value: "admin",   label: "Admin"         },
  { value: "coAdmin", label: "Co-Admin"      },
  { value: "judge",   label: "Judge"         },
  { value: "house",   label: "House Manager" }
];

export const DEFAULTS = {
  festSettings: {
    festName: "Our Fest",
    subtitle: "",
    schoolName: "",
    scoreScale: 100,
    gradeThresholds: { aMin: 85, bMin: 70, cMin: 50 },
    registrationWindow: { start: null, end: null },
    blindJudgingDefault: true,
    scheduleVisible: false,
    resultsVisible: true
  },
  gradePoints: { A: 5, B: 3, C: 1, Without: 0 },
  participantLimits: {
    overallMax: null, overallMin: null,
    categoryIndividual: { splitByStage: false, max: null, min: null, onStageMax: null, onStageMin: null, offStageMax: null, offStageMin: null },
    categoryGroup:      { max: null, min: null },
    generalIndividual:  { splitByStage: false, max: null, min: null, onStageMax: null, onStageMin: null, offStageMax: null, offStageMin: null },
    generalGroup:       { max: null, min: null }
  },
  rankPoints: { 1: 5, 2: 3, 3: 1 },
  leaderboard: {
    includeCategoryGroupPoints: false,
    includeGeneralIndividualPoints: false,
    includeGeneralGroupPoints: false,
    splitByCategory: true,
    tieBreakOrder: ["categoryGroupPoints", "generalIndividualPoints", "generalGroupPoints"]
  }
};

/** Zero-filled point pools — the shape every participant total uses. */
export const emptyPools = () => ({
  categoryIndividualPoints: 0,
  categoryGroupPoints: 0,
  generalIndividualPoints: 0,
  generalGroupPoints: 0
});

export const POOL_FIELD = {
  categoryIndividual: "categoryIndividualPoints",
  categoryGroup:      "categoryGroupPoints",
  generalIndividual:  "generalIndividualPoints",
  generalGroup:       "generalGroupPoints"
};

export const POOL_LABEL = {
  categoryIndividualPoints: "Category Individual",
  categoryGroupPoints:      "Category Group",
  generalIndividualPoints:  "General Individual",
  generalGroupPoints:       "General Group"
};

/** Code letters A…Z, then AA, AB… so an event is never capped at 26 entries. */
export function codeLetterAt(index) {
  let n = index, s = "";
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return s;
}
