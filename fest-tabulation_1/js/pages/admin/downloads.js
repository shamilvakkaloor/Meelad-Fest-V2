import { el, card, button, table, toast, guard, notice, empty, badge, modal } from "../../lib/ui.js";
import { getAll, getOne, where } from "../../lib/db.js";
import { toCSV, downloadText } from "../../lib/csv.js";
import { printDocument, htmlTable, escapeHTML } from "../../lib/pdf.js";
import { shortfalls } from "../../domain/limits.js";
import { DEFAULTS, classLabel, PUBLISH_STATUS } from "../../domain/constants.js";
import { is } from "../../lib/session.js";

export default async function downloads(root) {
  root.appendChild(el("h1", { text: "Downloads" }));

  root.appendChild(card(el("div", {}, [
    el("p.hint", { text: "CSV opens in Excel or Sheets. Print / PDF opens your browser's print dialog — choose \"Save as PDF\" as the destination." }),
    el("div.grid.grid-2", {}, [
      pack("Master participant list", participantsData),
      pack("Full results report", resultsData),
      pack("All-venue schedule", scheduleData),
      pack("Judge assignments", judgeData),
      pack("Registrations by event", registrationsData)
    ])
  ]), "Reports"));

  if (is.admin()) {
    root.appendChild(card(el("div", {}, [
      el("p.hint", { text: "Every participant currently below a configured minimum. Minimums never block a registration — this is how you catch shortfalls." }),
      el("div.btn-row", {}, button("Run compliance report", { class: "btn-accent", onclick: guard(runCompliance) }))
    ]), "Compliance report"));
  }

  function pack(title, loader) {
    return el("div.card", { style: "margin:0" }, [
      el("h3", { text: title }),
      el("div.btn-row", {}, [
        button("CSV", { class: "btn-sm", onclick: guard(async () => {
          const { columns, rows, name } = await loader();
          if (!rows.length) { toast("Nothing to export yet.", true); return; }
          downloadText(name + ".csv", toCSV(columns, rows));
        })}),
        button("Print / PDF", { class: "btn-sm", onclick: guard(async () => {
          const { columns, rows, name } = await loader();
          if (!rows.length) { toast("Nothing to export yet.", true); return; }
          printDocument({ title, subtitle: window.__FEST_NAME__ || "", bodyHTML: htmlTable(columns, rows), landscape: columns.length > 6 });
        })})
      ])
    ]);
  }
}

async function participantsData() {
  const [rows, houses, cats] = await Promise.all([getAll("participants"), getAll("houses"), getAll("categories")]);
  const h = Object.fromEntries(houses.map(x => [x.id, x.name]));
  const c = Object.fromEntries(cats.map(x => [x.id, x.name]));
  return {
    name: "participants",
    columns: [
      { label: "Chest", key: "chestNumber" }, { label: "Name", key: "name" },
      { label: "House", value: r => h[r.houseId] || "" }, { label: "Category", value: r => c[r.categoryId] || "" },
      { label: "Class", key: "className" },
      { label: "Events entered", value: r => r.eventCounts?.overall || 0 }
    ],
    rows: rows.sort((a, b) => (a.chestNumber || 0) - (b.chestNumber || 0))
  };
}

async function resultsData() {
  const results = await getAll("results");
  const rows = [];
  for (const r of results) {
    for (const e of r.entries || []) {
      rows.push({
        event: r.eventName, code: r.eventCode, cls: classLabel(r.eventClass),
        status: r.publishStatus,
        rank: e.isAbsent ? "" : e.rank,
        names: (e.participantNames || []).join(" / "),
        house: e.houseName, grade: e.grade,
        percent: e.percent === null ? "" : e.percent.toFixed(2),
        points: e.totalPoints
      });
    }
  }
  return {
    name: "results",
    columns: [
      { label: "Code", key: "code" }, { label: "Event", key: "event" }, { label: "Class", key: "cls" },
      { label: "Status", key: "status" }, { label: "Rank", key: "rank" }, { label: "Entry", key: "names" },
      { label: "House", key: "house" }, { label: "%", key: "percent" }, { label: "Grade", key: "grade" },
      { label: "Points", key: "points" }
    ],
    rows
  };
}

async function scheduleData() {
  const venues = await getAll("venues");
  const events = await getAll("events");
  const byId = Object.fromEntries(events.map(e => [e.id, e]));
  const rows = [];
  for (const v of venues) {
    const slots = (await getAll(`venues/${v.id}/slots`)).sort((a, b) => (a.order || 0) - (b.order || 0));
    let cursor = toMin(v.startTime) ?? 540;
    for (const s of slots) {
      const start = cursor; cursor += Number(s.durationMin) || 0;
      rows.push({
        venue: v.name, date: v.date || "",
        start: fmt(start), end: fmt(cursor),
        item: s.type === "break" ? (s.title || "Break") : (byId[s.eventId]?.name || "—"),
        code: s.type === "event" ? (byId[s.eventId]?.code || "") : ""
      });
    }
  }
  return {
    name: "schedule",
    columns: [
      { label: "Venue", key: "venue" }, { label: "Date", key: "date" },
      { label: "Start", key: "start" }, { label: "End", key: "end" },
      { label: "Item", key: "item" }, { label: "Code", key: "code" }
    ],
    rows
  };
}

async function judgeData() {
  const [events, assignments] = await Promise.all([getAll("events"), getAll("judgeAssignments")]);
  const rows = [];
  for (const e of events) {
    const assigned = assignments.filter(a => a.eventId === e.id);
    if (!assigned.length) rows.push({ code: e.code, event: e.name, judge: "— none assigned —" });
    for (const a of assigned) rows.push({ code: e.code, event: e.name, judge: a.judgeName });
  }
  return {
    name: "judge-assignments",
    columns: [{ label: "Code", key: "code" }, { label: "Event", key: "event" }, { label: "Judge", key: "judge" }],
    rows
  };
}

async function registrationsData() {
  const regs = await getAll("registrations");
  return {
    name: "registrations",
    columns: [
      { label: "Event", key: "eventName" }, { label: "Code letter", key: "codeLetter" },
      { label: "House", key: "houseName" },
      { label: "Participants", value: r => (r.participantNames || []).join(" / ") },
      { label: "Chest numbers", value: r => (r.chestNumbers || []).join(" / ") }
    ],
    rows: regs.sort((a, b) => String(a.eventName).localeCompare(String(b.eventName)))
  };
}

async function runCompliance() {
  const [participants, limits, houses] = await Promise.all([
    getAll("participants"), getOne("config", "participantLimits"), getAll("houses")
  ]);
  const lim = { ...DEFAULTS.participantLimits, ...(limits || {}) };
  const houseName = Object.fromEntries(houses.map(h => [h.id, h.name]));

  const rows = [];
  for (const p of participants) {
    for (const s of shortfalls(p.eventCounts, lim)) {
      rows.push({
        chest: p.chestNumber, name: p.name, house: houseName[p.houseId] || "",
        requirement: s.label, required: s.required, actual: s.actual, short: s.required - s.actual
      });
    }
  }

  const columns = [
    { label: "Chest", key: "chest" }, { label: "Name", key: "name" }, { label: "House", key: "house" },
    { label: "Requirement", key: "requirement" }, { label: "Needs", key: "required" },
    { label: "Has", key: "actual" }, { label: "Short by", key: "short" }
  ];

  modal({
    title: "Compliance report",
    body: rows.length
      ? el("div", {}, [
          notice("warn", `${rows.length} shortfall${rows.length > 1 ? "s" : ""} across ${new Set(rows.map(r => r.name)).size} participants.`),
          table(columns, rows.slice(0, 100)),
          el("div.btn-row", {}, [
            button("Download CSV", { onclick: () => downloadText("compliance.csv", toCSV(columns, rows)) }),
            button("Print / PDF", { onclick: () => printDocument({
              title: "Compliance report", subtitle: window.__FEST_NAME__ || "", bodyHTML: htmlTable(columns, rows) }) })
          ])
        ])
      : notice("ok", "Every participant meets the configured minimums."),
    actions: [{ label: "Close" }]
  });
}

function toMin(hhmm) { const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; }
function fmt(mins) { const h = Math.floor(mins / 60) % 24, m = mins % 60; return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0"); }
