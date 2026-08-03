import { el, card, field, input, select, checkbox, button, table, toast, guard,
         notice, empty, toLocalInput, fromLocalInput, confirmDialog, modal } from "../../lib/ui.js";
import { getOne, getAll, put, add, patch, remove } from "../../lib/db.js";
import { DEFAULTS, EVENT_CLASSES, POOL_LABEL } from "../../domain/constants.js";
import { availableTieBreakers } from "../../domain/scoring.js";
import { rebuildPublicSnapshots, rebuildScheduleSnapshot } from "../../domain/publish.js";
import { changeOwnPassword, validatePassword, deleteOwnAccount, session } from "../../lib/session.js";
import { wipeEverything } from "../../domain/reset.js";

const TABS = [
  ["basic",       "Fest details"],
  ["categories",  "Categories"],
  ["points",      "Points & grades"],
  ["limits",      "Participant limits"],
  ["leaderboard", "Leaderboard"],
  ["password",    "My password"],
  ["danger",      "Danger zone"]
];

export default async function settings(root) {
  let tab = "basic";
  root.appendChild(el("h1", { text: "Settings" }));
  const tabs = el("div.tabs");
  const panel = el("div");
  TABS.forEach(([id, label]) => tabs.appendChild(button(label, {
    class: id === tab ? "active" : "", onclick: () => { tab = id; paint(); }
  })));
  root.append(tabs, panel);

  async function paint() {
    tabs.querySelectorAll("button").forEach((b, i) => b.className = TABS[i][0] === tab ? "active" : "");
    panel.innerHTML = "";
    const render = { basic: basicTab, categories: categoriesTab, points: pointsTab,
                     limits: limitsTab, leaderboard: leaderboardTab, password: passwordTab,
                     danger: dangerTab }[tab];
    await render(panel);
  }
  await paint();
}

/* ── Fest details ──────────────────────────────────────────────────── */
async function basicTab(panel) {
  const s = { ...DEFAULTS.festSettings, ...(await getOne("config", "festSettings") || {}) };

  const festName  = input({ value: s.festName });
  const subtitle  = input({ value: s.subtitle || "" });
  const school    = input({ value: s.schoolName || "" });
  const scale     = input({ type: "number", min: 1, value: s.scoreScale });
  const aMin      = input({ type: "number", min: 0, max: 100, value: s.gradeThresholds.aMin });
  const bMin      = input({ type: "number", min: 0, max: 100, value: s.gradeThresholds.bMin });
  const cMin      = input({ type: "number", min: 0, max: 100, value: s.gradeThresholds.cMin });
  const regStart  = input({ type: "datetime-local", value: toLocalInput(s.registrationWindow?.start) });
  const regEnd    = input({ type: "datetime-local", value: toLocalInput(s.registrationWindow?.end) });

  let blind = !!s.blindJudgingDefault;
  let schedVisible = !!s.scheduleVisible;

  panel.appendChild(card(el("div", {}, [
    field("Fest name", festName),
    field("Subtitle", subtitle),
    field("School / college", school),
    field("Maximum score a judge can give", scale, "Percentages are calculated against this. 100 is typical.")
  ]), "Identity"));

  panel.appendChild(card(el("div", {}, [
    el("p.hint", { text: "One set of thresholds shared by all four event classes. A score above zero but below the C threshold is graded Without." }),
    el("div.grid.grid-3", {}, [
      field("A — at least (%)", aMin),
      field("B — at least (%)", bMin),
      field("C — at least (%)", cMin)
    ])
  ]), "Grade thresholds"));

  panel.appendChild(card(el("div", {}, [
    el("p.hint", { text: "The default window for every event. An individual event can override it." }),
    el("div.grid.grid-2", {}, [
      field("Registration opens", regStart),
      field("Registration deadline", regEnd)
    ])
  ]), "Registration window"));

  panel.appendChild(card(el("div", {}, [
    checkbox("Blind judging on by default (judges see code letters only)", blind, v => blind = v),
    checkbox("Schedule visible to the public", schedVisible, v => schedVisible = v),
    el("div.hint", { text: "While the schedule is hidden you can build and edit it privately." })
  ]), "Visibility"));

  panel.appendChild(el("div.btn-row", {}, button("Save settings", { class: "btn-accent", onclick: guard(async () => {
    const a = Number(aMin.value), b = Number(bMin.value), c = Number(cMin.value);
    if (!(a > b && b > c)) { toast("Thresholds must descend: A above B above C.", true); return; }
    await put("config", "festSettings", {
      festName: festName.value.trim() || "Our Fest",
      subtitle: subtitle.value.trim(),
      schoolName: school.value.trim(),
      scoreScale: Number(scale.value) || 100,
      gradeThresholds: { aMin: a, bMin: b, cMin: c },
      registrationWindow: { start: fromLocalInput(regStart.value), end: fromLocalInput(regEnd.value) },
      blindJudgingDefault: blind,
      scheduleVisible: schedVisible
    });
    window.__FEST_NAME__ = festName.value.trim();
    await rebuildScheduleSnapshot();
    toast("Settings saved.");
  })})));
}

/* ── Categories ────────────────────────────────────────────────────── */
async function categoriesTab(panel) {
  const rows = (await getAll("categories")).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

  const name = input({ placeholder: "e.g. Sub-Junior" });
  const order = input({ type: "number", value: rows.length + 1, style: "max-width:110px" });

  panel.appendChild(card(el("div", {}, [
    el("p.hint", { text: "Age or grade groupings. Category events belong to exactly one; general events are open to all." }),
    el("div.grid.grid-2", {}, [field("Category name", name), field("Sort order", order)]),
    el("div.btn-row", {}, button("Add category", { class: "btn-primary", onclick: guard(async () => {
      if (!name.value.trim()) return;
      await add("categories", { name: name.value.trim(), sortOrder: Number(order.value) || rows.length + 1 });
      toast("Category added."); categoriesTab(clearPanel(panel));
    })}))
  ]), "Add a category"));

  panel.appendChild(card(rows.length ? table([
    { key: "name", label: "Category" },
    { key: "sortOrder", label: "Order", num: true },
    { key: "act", label: "", render: r => button("Delete", { class: "btn-sm btn-danger", onclick: guard(async () => {
        if (!await confirmDialog("Delete category", `Delete "${r.name}"? Events using it keep the reference and will show as blank.`, "Delete")) return;
        await remove("categories", r.id); toast("Deleted."); categoriesTab(clearPanel(panel));
      })}) }
  ], rows) : empty("No categories yet"), "Categories"));
}

/* ── Points & grades ───────────────────────────────────────────────── */
async function pointsTab(panel) {
  const [gradePoints, settings] = await Promise.all([
    getOne("config", "gradePoints"), getOne("config", "festSettings")
  ]);
  const gp = { ...DEFAULTS.gradePoints, ...(gradePoints || {}) };
  const th = settings?.gradeThresholds || DEFAULTS.festSettings.gradeThresholds;

  let cls = EVENT_CLASSES[0].id;
  const ladders = {};
  for (const c of EVENT_CLASSES) {
    const doc = await getOne("pointsConfig", c.id);
    ladders[c.id] = { ...(doc?.rankPoints || DEFAULTS.rankPoints) };
  }

  const classTabs = el("div.tabs");
  const ladderBox = el("div");
  EVENT_CLASSES.forEach(c => classTabs.appendChild(button(c.label, {
    class: c.id === cls ? "active" : "", onclick: () => { cls = c.id; paintLadder(); }
  })));

  const preview = el("div.notice.notice-info");

  function paintLadder() {
    classTabs.querySelectorAll("button").forEach((b, i) =>
      b.className = EVENT_CLASSES[i].id === cls ? "active" : "");
    ladderBox.innerHTML = "";
    const ladder = ladders[cls];
    const ranks = Object.keys(ladder).map(Number).sort((a, b) => a - b);

    const grid = el("div.grid.grid-3");
    for (const r of ranks) {
      const inp = input({ type: "number", value: ladder[r], oninput: e => { ladder[r] = Number(e.target.value) || 0; updatePreview(); } });
      const row = el("div", {}, [
        field(ordinal(r) + " place", inp),
        button("Remove", { class: "btn-sm", onclick: () => { delete ladder[r]; paintLadder(); } })
      ]);
      grid.appendChild(row);
    }
    ladderBox.append(grid, el("div.btn-row", { style: "margin-top:.6rem" }, [
      button("+ Add rank", { onclick: () => { ladder[(ranks.at(-1) || 0) + 1] = 0; paintLadder(); } })
    ]));
    updatePreview();
  }

  const gpA = input({ type: "number", value: gp.A, oninput: updatePreview });
  const gpB = input({ type: "number", value: gp.B, oninput: updatePreview });
  const gpC = input({ type: "number", value: gp.C, oninput: updatePreview });

  function updatePreview() {
    const first = ladders[cls][1] ?? 0;
    preview.textContent =
      `Preview — ${EVENT_CLASSES.find(c => c.id === cls).label}, 1st place, grade A: ` +
      `${first} rank + ${Number(gpA.value) || 0} grade = ${first + (Number(gpA.value) || 0)} points`;
  }

  panel.appendChild(card(el("div", {}, [
    el("p.hint", { text: "Each event class has its own rank ladder. The grade table below is shared by all four." }),
    classTabs, ladderBox
  ]), "Rank points"));

  panel.appendChild(card(el("div", {}, [
    el("div.grid.grid-3", {}, [
      field(`A (at least ${th.aMin}%)`, gpA),
      field(`B (at least ${th.bMin}%)`, gpB),
      field(`C (at least ${th.cMin}%)`, gpC)
    ]),
    notice("info", "Without is fixed at 0 grade points. An entry graded Without still keeps any rank points it earned."),
    preview
  ]), "Grade points — shared"));

  panel.appendChild(el("div.btn-row", {}, button("Save points", { class: "btn-accent", onclick: guard(async () => {
    for (const c of EVENT_CLASSES) await put("pointsConfig", c.id, { rankPoints: ladders[c.id] });
    await put("config", "gradePoints", {
      A: Number(gpA.value) || 0, B: Number(gpB.value) || 0, C: Number(gpC.value) || 0, Without: 0
    });
    await rebuildPublicSnapshots();
    toast("Points saved and standings rebuilt.");
  })})));

  paintLadder();
}

/* ── Participant limits ────────────────────────────────────────────── */
async function limitsTab(panel) {
  const lim = { ...DEFAULTS.participantLimits, ...(await getOne("config", "participantLimits") || {}) };
  const refs = {};

  const num = (path, value) => {
    const i = input({ type: "number", min: 0, placeholder: "—", value: value ?? "" });
    refs[path] = i;
    return i;
  };

  panel.appendChild(notice("info",
    "Leave a box blank for no limit. Maximums block a registration outright. Minimums never block — they show up in the compliance report instead."));

  panel.appendChild(card(el("div.grid.grid-2", {}, [
    field("Maximum events overall", num("overallMax", lim.overallMax)),
    field("Minimum events overall", num("overallMin", lim.overallMin))
  ]), "Overall total"));

  for (const cls of EVENT_CLASSES) {
    const cfg = lim[cls.id] || {};
    const splittable = cls.id === "categoryIndividual" || cls.id === "generalIndividual";
    const box = el("div");
    let split = !!cfg.splitByStage;

    const flat = el("div.grid.grid-2", {}, [
      field("Maximum", num(cls.id + ".max", cfg.max)),
      field("Minimum", num(cls.id + ".min", cfg.min))
    ]);
    const bystage = el("div.grid.grid-2", {}, [
      field("On-stage maximum",  num(cls.id + ".onStageMax",  cfg.onStageMax)),
      field("On-stage minimum",  num(cls.id + ".onStageMin",  cfg.onStageMin)),
      field("Off-stage maximum", num(cls.id + ".offStageMax", cfg.offStageMax)),
      field("Off-stage minimum", num(cls.id + ".offStageMin", cfg.offStageMin))
    ]);

    function paint() {
      box.innerHTML = "";
      if (splittable) box.appendChild(checkbox("Split by stage", split, v => { split = v; refs[cls.id + ".splitByStage"] = { value: v }; paint(); }));
      box.appendChild(split && splittable ? bystage : flat);
    }
    refs[cls.id + ".splitByStage"] = { get value() { return split; } };
    paint();
    panel.appendChild(card(box, cls.label));
  }

  panel.appendChild(el("div.btn-row", {}, button("Save limits", { class: "btn-accent", onclick: guard(async () => {
    const val = k => {
      const raw = refs[k]?.value;
      if (raw === "" || raw === undefined || raw === null) return null;
      const n = Number(raw);
      return isNaN(n) ? null : n;
    };
    const out = { overallMax: val("overallMax"), overallMin: val("overallMin") };
    for (const cls of EVENT_CLASSES) {
      out[cls.id] = {
        splitByStage: !!refs[cls.id + ".splitByStage"]?.value,
        max: val(cls.id + ".max"), min: val(cls.id + ".min"),
        onStageMax: val(cls.id + ".onStageMax"), onStageMin: val(cls.id + ".onStageMin"),
        offStageMax: val(cls.id + ".offStageMax"), offStageMin: val(cls.id + ".offStageMin")
      };
    }
    await put("config", "participantLimits", out, false);
    toast("Limits saved.");
  })})));
}

/* ── Leaderboard ───────────────────────────────────────────────────── */
async function leaderboardTab(panel) {
  const cfg = { ...DEFAULTS.leaderboard, ...(await getOne("config", "leaderboard") || {}) };
  const state = { ...cfg };
  const tieBox = el("div");

  function paintTies() {
    tieBox.innerHTML = "";
    const options = availableTieBreakers(state);
    const order = (state.tieBreakOrder || []).filter(k => options.includes(k));
    for (const k of options) if (!order.includes(k)) order.push(k);
    state.tieBreakOrder = order;

    if (!order.length) {
      tieBox.appendChild(el("div.hint", { text: "All pools are counted in the score, so none are available as tiebreakers." }));
      return;
    }
    order.forEach((k, i) => {
      tieBox.appendChild(el("div.slot-row", {}, [
        el("span.mono", { text: String(i + 1) }),
        el("div.body", { text: POOL_LABEL[k] }),
        button("↑", { class: "btn-sm", disabled: i === 0, onclick: () => { swap(order, i, i - 1); paintTies(); } }),
        button("↓", { class: "btn-sm", disabled: i === order.length - 1, onclick: () => { swap(order, i, i + 1); paintTies(); } })
      ]));
    });
  }

  panel.appendChild(card(el("div", {}, [
    el("p.hint", { text: "The Student Talent leaderboard always counts Category Individual points. Add other pools here." }),
    checkbox("Also count Category Group points",     state.includeCategoryGroupPoints,     v => { state.includeCategoryGroupPoints = v; paintTies(); }),
    checkbox("Also count General Individual points", state.includeGeneralIndividualPoints, v => { state.includeGeneralIndividualPoints = v; paintTies(); }),
    checkbox("Also count General Group points",      state.includeGeneralGroupPoints,      v => { state.includeGeneralGroupPoints = v; paintTies(); }),
    el("hr", { style: "border:none;border-top:1px solid var(--line);margin:1rem 0" }),
    checkbox("Show one ranking per category", state.splitByCategory, v => state.splitByCategory = v)
  ]), "What counts"));

  panel.appendChild(card(el("div", {}, [
    el("p.hint", { text: "When two participants tie, these pools are compared in order until the tie breaks. Only pools left out of the score above can serve as tiebreakers." }),
    tieBox
  ]), "Tiebreakers"));

  panel.appendChild(notice("warn", "House totals always count all four pools plus manual adjustments, regardless of these toggles."));

  panel.appendChild(el("div.btn-row", {}, button("Save and rebuild", { class: "btn-accent", onclick: guard(async () => {
    await put("config", "leaderboard", state, false);
    await rebuildPublicSnapshots();
    toast("Leaderboard rebuilt.");
  })})));

  paintTies();
}

/* ── Danger zone ───────────────────────────────────────────────────── */
async function dangerTab(panel) {
  const settings = await getOne("config", "festSettings");
  const festName = settings?.festName || "this fest";

  panel.appendChild(notice("danger",
    `This permanently deletes every event, participant, registration, score and result. There is no undo and no backup — this is not a "hide" or "archive", the data is gone.`));

  panel.appendChild(card(el("div", {}, [
    el("p", { text: "What this does, exactly:" }),
    el("ul", {}, [
      "Deletes all events, participants, registrations, scores, results and published pages",
      "Deletes the schedule and every venue",
      "Revokes every House, Judge and Co-Admin account — they can no longer log in",
      "Deletes your own Admin login too, and signs you out",
      "Sends you back to the first-run Set up your fest screen"
    ].map(t => el("li", { text: t }))),
    el("p.hint", {
      text: "One limitation worth knowing: revoked House, Judge and Co-Admin logins are disabled immediately, but the underlying account entries still show up under Firebase console → Authentication until you delete them there by hand. They cannot sign in to anything once this finishes — they are just not swept away automatically. The browser is only ever allowed to delete the account currently signed in, which is why your own Admin login can be removed completely but theirs cannot."
    })
  ]), "What resetting does"));

  const nameCheck = input({ placeholder: festName });
  const pw = input({ type: "password", autocomplete: "current-password" });
  const status = el("div");
  const goBtn = button("Delete everything and start over", { class: "btn-danger", disabled: true });

  const checkReady = () => { goBtn.disabled = nameCheck.value.trim() !== festName || !pw.value; };
  nameCheck.addEventListener("input", checkReady);
  pw.addEventListener("input", checkReady);

  goBtn.addEventListener("click", guard(async () => {
    const ok = await confirmDialog(
      "This cannot be undone",
      `You are about to permanently delete everything in "${festName}", including your own Admin login. Type-to-confirm has already matched. This is the last check before it happens.`,
      "Yes, delete everything"
    );
    if (!ok) return;

    goBtn.disabled = true;
    status.innerHTML = "";
    const progress = el("div.hint", { text: "Starting…" });
    status.appendChild(progress);

    try {
      await wipeEverything({
        currentUid: session.user.uid,
        currentSlug: "admin",   // the only account that can ever hold the "admin" role
        onProgress: msg => { progress.textContent = msg; }
      });
      progress.textContent = "Removing your login…";
      await deleteOwnAccount(pw.value);
      toast("Everything has been deleted.");
      location.reload();   // re-run boot() so it re-detects that no fest exists
    } catch (err) {
      goBtn.disabled = false;
      status.innerHTML = "";
      throw err;
    }
  }));

  panel.appendChild(card(el("div", {}, [
    field(`Type the fest name to confirm — "${festName}"`, nameCheck),
    field("Your current password", pw, "Needed to remove your own login."),
    status,
    el("div.btn-row", {}, goBtn)
  ]), "Confirm"));
}


async function passwordTab(panel) {
  const cur = input({ type: "password", autocomplete: "current-password" });
  const nw  = input({ type: "password", autocomplete: "new-password" });
  const nw2 = input({ type: "password", autocomplete: "new-password" });

  panel.appendChild(card(el("div", {}, [
    field("Current password", cur),
    field("New password", nw, "At least 6 characters."),
    field("Confirm new password", nw2),
    el("div.btn-row", {}, button("Change password", { class: "btn-accent", onclick: guard(async () => {
      const err = validatePassword(nw.value, nw2.value);
      if (err) { toast(err, true); return; }
      await changeOwnPassword(cur.value, nw.value);
      cur.value = nw.value = nw2.value = "";
      toast("Password changed.");
    })}))
  ]), "Change my password"));

  panel.appendChild(notice("warn",
    "There is no email recovery. If the Admin password is lost, reset it from Firebase console → Authentication → the admin user → Reset password."));
}

function swap(arr, i, j) { const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function clearPanel(p) { p.innerHTML = ""; return p; }
