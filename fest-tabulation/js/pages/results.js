// Public results. Reads ONLY the pre-built snapshot documents — one for the
// leaderboard, one per published event — so a page load costs a handful of
// reads no matter how many participants the fest has.
import { el, card, table, empty, badge, button, notice } from "../lib/ui.js";
import { getOne, getAll } from "../lib/db.js";
import { topbar } from "../app.js";
import { POOL_LABEL } from "../domain/constants.js";
import { printDocument, htmlTable } from "../lib/pdf.js";
import { toCSV, downloadText } from "../lib/csv.js";

export default async function resultsPage(root) {
  root.appendChild(topbar());
  const wrap = el("div.wrap");
  root.appendChild(wrap);

  const board = await getOne("publicLeaderboard", "main").catch(() => null);
  // Per-event tables are fetched only when that tab is opened: the leaderboard
  // is two reads, the event list is one per published event.
  let events = null;

  if (!board?.eventCount) {
    wrap.appendChild(empty("No results published yet", "Standings appear here as soon as the organisers publish them."));
    return;
  }

  let tab = "houses";
  const tabs = el("div.tabs");
  const panel = el("div");
  [["houses", "House rankings"], ["students", "Student talent"], ["events", "By event"]]
    .forEach(([id, label]) => tabs.appendChild(button(label, {
      class: id === tab ? "active" : "", onclick: () => { tab = id; paint(); }
    })));
  wrap.append(tabs, panel);

  function paint() {
    tabs.querySelectorAll("button").forEach((b, i) =>
      b.className = ["houses", "students", "events"][i] === tab ? "active" : "");
    panel.innerHTML = "";
    if (tab === "houses") paintHouses();
    else if (tab === "students") paintStudents();
    else paintEvents();
  }

  function paintHouses() {
    const rows = board?.houses || [];
    if (!rows.length) return panel.appendChild(empty("Nothing published yet"));
    panel.appendChild(card(table([
      { key: "rank", label: "Rank", render: r => el("span.rank-medal.rank-" + r.rank, { text: "#" + r.rank }) },
      { key: "name", label: "House" },
      { key: "total", label: "Points", num: true }
    ], rows), "House rankings", exportRow("house-rankings", rows,
      [{ label: "Rank", key: "rank" }, { label: "House", key: "name" }, { label: "Points", key: "total" }])));
  }

  function paintStudents() {
    const rows = board?.students || [];
    if (!rows.length) return panel.appendChild(empty("Nothing published yet"));
    const cfg = board?.config || {};
    const included = ["Category Individual"]
      .concat(cfg.includeCategoryGroupPoints ? ["Category Group"] : [])
      .concat(cfg.includeGeneralIndividualPoints ? ["General Individual"] : [])
      .concat(cfg.includeGeneralGroupPoints ? ["General Group"] : []);

    const groups = cfg.splitByCategory
      ? groupBy(rows, r => r.categoryName || "All categories")
      : { "All participants": rows };

    panel.appendChild(notice("info", "Counting: " + included.join(", ")));
    for (const [name, list] of Object.entries(groups)) {
      const ranked = cfg.splitByCategory ? reRank(list) : list;
      panel.appendChild(card(table([
        { key: "rank", label: "Rank", render: r => el("span.rank-medal.rank-" + r.rank, { text: "#" + r.rank }) },
        { key: "name", label: "Participant" },
        { key: "chestNumber", label: "Chest", render: r => el("span.mono", { text: r.chestNumber || "" }) },
        { key: "houseName", label: "House" },
        { key: "total", label: "Points", num: true }
      ], ranked), name, exportRow("talent-" + slug(name), ranked,
        [{ label: "Rank", key: "rank" }, { label: "Name", key: "name" }, { label: "Chest", key: "chestNumber" },
         { label: "House", key: "houseName" }, { label: "Points", key: "total" }])));
    }
  }

  async function paintEvents() {
    if (events === null) {
      panel.appendChild(el("div.hint", { text: "Loading events…" }));
      events = await getAll("publicResults").catch(() => []);
      panel.innerHTML = "";
    }
    if (!events.length) return panel.appendChild(empty("No event results published yet"));
    const sorted = [...events].sort((a, b) => String(a.eventName).localeCompare(String(b.eventName)));
    for (const ev of sorted) {
      const rows = (ev.entries || []).filter(e => !e.isAbsent);
      panel.appendChild(card(table([
        { key: "rank", label: "Rank", render: r => el("span.rank-medal.rank-" + r.rank, { text: "#" + r.rank }) },
        { key: "names", label: "Participant", render: r => (r.names || []).join(", ") },
        { key: "houseName", label: "House" },
        { key: "grade", label: "Grade", render: r => badge(r.grade, gradeKind(r.grade)) },
        { key: "totalPoints", label: "Points", num: true }
      ], rows), ev.eventName + (ev.categoryName ? " · " + ev.categoryName : ""),
        exportRow(slug(ev.eventName), rows,
          [{ label: "Rank", key: "rank" }, { label: "Participant", value: r => (r.names || []).join(", ") },
           { label: "House", key: "houseName" }, { label: "Grade", key: "grade" }, { label: "Points", key: "totalPoints" }])));
    }
  }

  function exportRow(name, rows, cols) {
    return [
      button("CSV", { class: "btn-sm", onclick: () => downloadText(name + ".csv", toCSV(cols, rows)) }),
      button("Print / PDF", { class: "btn-sm", onclick: () =>
        printDocument({ title: name.replace(/-/g, " "), subtitle: board?.festName || "", bodyHTML: htmlTable(cols, rows) }) })
    ];
  }

  paint();
}

function gradeKind(g) {
  return g === "A" ? "badge-ok" : g === "Absent" ? "badge-danger" : g === "Without" ? "badge-warn" : "";
}
function groupBy(rows, fn) {
  const out = {};
  for (const r of rows) (out[fn(r)] ||= []).push(r);
  return out;
}
function reRank(list) {
  let rank = 0, prev = null;
  return [...list].sort((a, b) => b.total - a.total).map(r => {
    if (prev === null || r.total !== prev) { rank++; prev = r.total; }
    return { ...r, rank };
  });
}
function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
