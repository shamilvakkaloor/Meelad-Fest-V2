// House Manager panel: register the house's own participants for events,
// withdraw before code letters are assigned, and download the house's lists.
import { el, card, field, input, select, button, table, toast, guard, notice,
         empty, badge, modal, confirmDialog } from "../lib/ui.js";
import { getAll, getOne, where } from "../lib/db.js";
import { topbar } from "../app.js";
import { session } from "../lib/session.js";
import { registerEntry, withdrawEntry, windowState, canWithdraw } from "../domain/registration.js";
import { DEFAULTS, classLabel, isGroupClass, isGeneralClass } from "../domain/constants.js";
import { shortfalls } from "../domain/limits.js";
import { toCSV, downloadText } from "../lib/csv.js";
import { printDocument, htmlTable } from "../lib/pdf.js";

export default async function housePage(root) {
  root.appendChild(topbar());
  const wrap = el("div.wrap");
  root.appendChild(wrap);

  const house = await getOne("houses", session.refId);
  if (!house) { wrap.appendChild(empty("House not found", "Ask your Admin to check this account.")); return; }

  wrap.appendChild(el("h1", { text: house.name }));

  let tab = "register";
  const tabs = el("div.tabs");
  const panel = el("div");
  [["register", "Register"], ["entries", "Our entries"], ["people", "Our participants"], ["schedule", "Schedule"]]
    .forEach(([id, label]) => tabs.appendChild(button(label, {
      class: id === tab ? "active" : "", onclick: () => { tab = id; paint(); }
    })));
  wrap.append(tabs, panel);

  async function paint() {
    tabs.querySelectorAll("button").forEach((b, i) =>
      b.className = ["register", "entries", "people", "schedule"][i] === tab ? "active" : "");
    panel.innerHTML = "";
    const render = { register: registerTab, entries: entriesTab, people: peopleTab, schedule: scheduleTab }[tab];
    await render(panel, house, paint);
  }
  await paint();
}

async function registerTab(panel, house, refresh) {
  const [events, settings, limits, people, ourRegs] = await Promise.all([
    getAll("events"), getOne("config", "festSettings"), getOne("config", "participantLimits"),
    getAll("participants", where("houseId", "==", house.id)),
    getAll("registrations", where("houseId", "==", house.id))
  ]);
  const lim = { ...DEFAULTS.participantLimits, ...(limits || {}) };
  const countBy = {};
  for (const r of ourRegs) countBy[r.eventId] = (countBy[r.eventId] || 0) + 1;

  if (!people.length) {
    panel.appendChild(empty("No participants yet", "An organiser adds participants to your house before registration opens."));
    return;
  }

  const open = events.filter(e => windowState(e, settings).open);
  if (!open.length) {
    panel.appendChild(empty("Registration is closed", "No event is currently open for entries."));
    return;
  }

  panel.appendChild(notice("info",
    "Maximum event limits are checked as you register. If a participant is at their limit you will see which cap was hit."));

  panel.appendChild(card(table([
    { key: "code", label: "Code", render: e => el("span.mono", { text: e.code || "" }) },
    { key: "name", label: "Event" },
    { key: "eventClass", label: "Class", render: e => badge(classLabel(e.eventClass)) },
    { key: "entries", label: "Ours", num: true, render: e => {
        const cap = isGroupClass(e.eventClass) ? (e.maxEntriesPerHouse || 1) : "—";
        return `${countBy[e.id] || 0}${cap === "—" ? "" : " / " + cap}`;
      }},
    { key: "act", label: "", render: e => button("Register", {
        class: "btn-sm btn-accent",
        onclick: () => entryDialog(e, house, people, settings, lim, refresh)
      })}
  ], open.sort((a, b) => String(a.code).localeCompare(String(b.code)))), "Open events"));
}

function entryDialog(event, house, people, settings, limits, refresh) {
  const eligible = event.categoryId ? people.filter(p => p.categoryId === event.categoryId) : people;
  const chosen = new Set();
  const max = isGroupClass(event.eventClass) ? (event.maxParticipantsPerEntry || 1) : 1;

  const list = el("div", { style: "max-height:280px;overflow:auto;border:1px solid var(--line);border-radius:6px;padding:.5rem" });
  if (!eligible.length) list.appendChild(el("div.hint", { text: "No participant in your house is eligible for this event." }));

  for (const p of eligible.sort((a, b) => (a.chestNumber || 0) - (b.chestNumber || 0))) {
    const cb = el("input", { type: max === 1 ? "radio" : "checkbox", name: "pick", onchange: e => {
      if (max === 1) { chosen.clear(); chosen.add(p.id); }
      else e.target.checked ? chosen.add(p.id) : chosen.delete(p.id);
      if (chosen.size > max) { e.target.checked = false; chosen.delete(p.id); toast(`At most ${max} per entry.`, true); }
    }});
    list.appendChild(el("label.inline", { style: "padding:.3rem 0" }, [
      cb, el("span.mono", { text: "#" + (p.chestNumber ?? "") }), el("span", { text: p.name }),
      el("span.hint", { style: "margin:0", text: p.className || "" })
    ]));
  }

  modal({
    title: "Register for " + event.name,
    body: el("div", {}, [
      el("p.hint", { text: max === 1 ? "Choose one participant." : `Choose up to ${max} participants for this entry.` }),
      list
    ]),
    actions: [
      { label: "Cancel" },
      { label: "Register", kind: "accent", closes: false, busyLabel: "Registering…", onClick: guard(async close => {
          const picked = eligible.filter(p => chosen.has(p.id));
          if (!picked.length) { toast("Select at least one participant.", true); return; }
          await registerEntry({ event, house, participants: picked, settings, limits, registeredBy: house.name });
          toast("Registered.");
          close(true); refresh();
        })
      }
    ]
  });
}

async function entriesTab(panel, house, refresh) {
  const [regs, events, settings, limits] = await Promise.all([
    getAll("registrations", where("houseId", "==", house.id)),
    getAll("events"), getOne("config", "festSettings"), getOne("config", "participantLimits")
  ]);
  const lim = { ...DEFAULTS.participantLimits, ...(limits || {}) };
  const byId = Object.fromEntries(events.map(e => [e.id, e]));

  if (!regs.length) { panel.appendChild(empty("No entries yet")); return; }

  panel.appendChild(card(table([
    { key: "eventName", label: "Event" },
    { key: "participantNames", label: "Participants", render: r => (r.participantNames || []).join(", ") },
    { key: "codeLetter", label: "Code", render: r => r.codeLetter
        ? el("span.code-letter", { text: r.codeLetter }) : el("span.hint", { text: "not yet" }) },
    { key: "act", label: "", render: r => {
        const ev = byId[r.eventId];
        const check = ev ? canWithdraw(r, ev, settings) : { ok: false, reason: "Event removed." };
        return check.ok
          ? button("Withdraw", { class: "btn-sm btn-danger", onclick: guard(async () => {
              if (!await confirmDialog("Withdraw entry", `Withdraw from ${r.eventName}?`, "Withdraw")) return;
              await withdrawEntry({ registration: r, event: ev, limits: lim });
              toast("Withdrawn."); refresh();
            })})
          : el("span.hint", { text: check.reason });
      }}
  ], regs.sort((a, b) => String(a.eventName).localeCompare(String(b.eventName)))), "Our entries",
    button("Download CSV", { class: "btn-sm", onclick: () => downloadText(house.name + "-entries.csv", toCSV([
      { label: "Event", key: "eventName" }, { label: "Code letter", key: "codeLetter" },
      { label: "Participants", value: r => (r.participantNames || []).join(" / ") }
    ], regs)) })));
}

async function peopleTab(panel, house) {
  const [people, limits] = await Promise.all([
    getAll("participants", where("houseId", "==", house.id)),
    getOne("config", "participantLimits")
  ]);
  const lim = { ...DEFAULTS.participantLimits, ...(limits || {}) };
  if (!people.length) { panel.appendChild(empty("No participants yet")); return; }

  const rows = people.sort((a, b) => (a.chestNumber || 0) - (b.chestNumber || 0));
  const columns = [
    { label: "Chest", key: "chestNumber" }, { label: "Name", key: "name" },
    { label: "Category", key: "categoryName" }, { label: "Class", key: "className" },
    { label: "Events", value: r => r.eventCounts?.overall || 0 }
  ];

  panel.appendChild(card(table([
    { key: "chestNumber", label: "Chest", render: r => el("span.mono", { text: String(r.chestNumber ?? "") }) },
    { key: "name", label: "Name" },
    { key: "categoryName", label: "Category" },
    { key: "className", label: "Class" },
    { key: "count", label: "Events", num: true, render: r => String(r.eventCounts?.overall || 0) },
    { key: "short", label: "Shortfall", render: r => {
        const s = shortfalls(r.eventCounts, lim);
        return s.length ? badge(`${s.length} unmet`, "badge-warn") : badge("OK", "badge-ok");
      }}
  ], rows), "Our participants", [
    button("CSV", { class: "btn-sm", onclick: () => downloadText(house.name + "-participants.csv", toCSV(columns, rows)) }),
    button("Print / PDF", { class: "btn-sm", onclick: () => printDocument({
      title: house.name + " — participants", subtitle: window.__FEST_NAME__ || "",
      bodyHTML: htmlTable(columns, rows) }) })
  ]));
}

async function scheduleTab(panel, house) {
  const snap = await getOne("publicSchedule", "main").catch(() => null);
  if (!snap?.visible) { panel.appendChild(empty("Schedule not published yet")); return; }

  const rows = [];
  for (const v of snap.venues || []) {
    for (const s of v.slots || []) rows.push({ venue: v.name, date: v.date, ...s });
  }
  const columns = [
    { label: "Venue", key: "venue" }, { label: "Start", key: "startTime" },
    { label: "End", key: "endTime" }, { label: "Item", key: "title" }, { label: "Code", key: "code" }
  ];

  panel.appendChild(card(table([
    { key: "venue", label: "Venue" },
    { key: "startTime", label: "Start", render: r => el("span.mono", { text: r.startTime || "" }) },
    { key: "title", label: "Item" },
    { key: "code", label: "Code", render: r => el("span.mono", { text: r.code || "" }) }
  ], rows), "Fest schedule", [
    button("CSV", { class: "btn-sm", onclick: () => downloadText(house.name + "-schedule.csv", toCSV(columns, rows)) }),
    button("Print / PDF", { class: "btn-sm", onclick: () => printDocument({
      title: house.name + " — schedule", subtitle: window.__FEST_NAME__ || "", bodyHTML: htmlTable(columns, rows) }) })
  ]));
}
