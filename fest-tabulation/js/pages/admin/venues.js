import { el, card, field, input, select, button, toast, guard, notice, empty,
         modal, confirmDialog, badge, checkbox } from "../../lib/ui.js";
import { getAll, getOne, add, put, patch, remove, batchWrite, where } from "../../lib/db.js";
import { rebuildScheduleSnapshot } from "../../domain/publish.js";
import { is } from "../../lib/session.js";

export default async function venues(root) {
  root.appendChild(el("h1", { text: "Schedule" }));
  const panel = el("div");
  root.appendChild(panel);

  let activeVenue = null;
  await paint();

  async function paint() {
    panel.innerHTML = "";
    const [list, events, settings] = await Promise.all([
      getAll("venues"), getAll("events"), getOne("config", "festSettings")
    ]);
    list.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || a.name.localeCompare(b.name));
    if (!activeVenue || !list.some(v => v.id === activeVenue)) activeVenue = list[0]?.id || null;

    panel.appendChild(card(el("div", {}, [
      el("div.btn-row", {}, [
        button("Add venue", { class: "btn-accent", onclick: () => venueDialog(null, paint) }),
        button("Check for clashes", { onclick: guard(() => showConflicts(list, events)) }),
        button("Publish schedule changes", { onclick: guard(async () => {
          await rebuildScheduleSnapshot();
          toast("Public schedule updated.");
        })})
      ]),
      el("div", { style: "margin-top:.8rem" }, checkbox(
        "Schedule visible to the public", !!settings?.scheduleVisible,
        guard(async v => {
          await put("config", "festSettings", { scheduleVisible: v });
          await rebuildScheduleSnapshot();
          toast(v ? "Schedule is now public." : "Schedule hidden from the public.");
        })))
    ]), "Venues & programme"));

    if (!list.length) { panel.appendChild(empty("No venues yet", "Add a venue to start building the programme.")); return; }

    const tabs = el("div.tabs");
    list.forEach(v => tabs.appendChild(button(v.name, {
      class: v.id === activeVenue ? "active" : "",
      onclick: () => { activeVenue = v.id; paint(); }
    })));
    panel.appendChild(tabs);

    const venue = list.find(v => v.id === activeVenue);
    await renderVenue(panel, venue, events, paint);
  }
}

async function renderVenue(panel, venue, events, refresh) {
  const slots = (await getAll(`venues/${venue.id}/slots`)).sort((a, b) => (a.order || 0) - (b.order || 0));
  const eventById = Object.fromEntries(events.map(e => [e.id, e]));
  const timed = computeTimes(venue.startTime, slots);

  const box = el("div");

  panel.appendChild(card(el("div", {}, [
    el("div.btn-row", { style: "margin-bottom:.8rem" }, [
      button("Add event slot", { class: "btn-primary", onclick: () => slotDialog(venue, null, events, slots, refresh) }),
      button("Add break", { onclick: guard(async () => {
        await add(`venues/${venue.id}/slots`, { type: "break", title: "Break", durationMin: 15, order: slots.length + 1 });
        toast("Break added."); refresh();
      })}),
      button("Edit venue", { onclick: () => venueDialog(venue, refresh) }),
      button("Delete venue", { class: "btn-danger", onclick: guard(async () => {
        if (!await confirmDialog("Delete venue", `Delete ${venue.name} and its whole programme?`, "Delete")) return;
        await batchWrite(slots.map(s => ({ type: "delete", path: `venues/${venue.id}/slots`, id: s.id })));
        await remove("venues", venue.id);
        toast("Venue deleted."); refresh();
      })})
    ]),
    el("div.hint", { text: `Starts ${venue.startTime || "—"}${venue.date ? " on " + venue.date : ""}. Times below recalculate automatically as durations change.` }),
    box
  ]), venue.name));

  if (!slots.length) { box.appendChild(empty("Nothing scheduled here yet")); return; }

  slots.forEach((s, i) => {
    const t = timed[i];
    const dur = input({ type: "number", min: 0, value: s.durationMin || 0, style: "max-width:90px" });
    dur.addEventListener("change", guard(async () => {
      await patch(`venues/${venue.id}/slots`, s.id, { durationMin: Number(dur.value) || 0 });
      refresh();
    }));

    const row = el("div.slot-row" + (s.type === "break" ? ".break" : ""), { draggable: "true" }, [
      el("span.grip", { text: "⠿", title: "Drag to reorder" }),
      el("span.time", { text: `${t.start} – ${t.end}` }),
      el("div.body", {}, s.type === "break"
        ? [el("strong", { text: s.title || "Break" })]
        : [el("strong", { text: eventById[s.eventId]?.name || "— event removed —" }),
           el("div.hint", { style: "margin:0", text: eventById[s.eventId]?.code || "" })]),
      dur,
      button("↑", { class: "btn-sm", disabled: i === 0, onclick: guard(() => move(i, -1)) }),
      button("↓", { class: "btn-sm", disabled: i === slots.length - 1, onclick: guard(() => move(i, +1)) }),
      button("✕", { class: "btn-sm btn-danger", onclick: guard(async () => {
        await remove(`venues/${venue.id}/slots`, s.id); toast("Removed."); refresh();
      })})
    ]);

    // Native HTML5 drag — no library, works with a mouse; the arrow buttons
    // cover touch devices where dragging a list row is fiddly.
    row.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", String(i)); row.classList.add("dragging"); });
    row.addEventListener("dragend", () => row.classList.remove("dragging"));
    row.addEventListener("dragover", e => e.preventDefault());
    row.addEventListener("drop", guard(async e => {
      e.preventDefault();
      const from = Number(e.dataTransfer.getData("text/plain"));
      if (isNaN(from) || from === i) return;
      const order = [...slots];
      const [moved] = order.splice(from, 1);
      order.splice(i, 0, moved);
      await saveOrder(order);
    }));

    box.appendChild(row);
  });

  async function move(index, delta) {
    const order = [...slots];
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    await saveOrder(order);
  }

  async function saveOrder(order) {
    await batchWrite(order.map((s, idx) => ({
      type: "set", path: `venues/${venue.id}/slots`, id: s.id, data: { order: idx + 1 }
    })));
    refresh();
  }
}

/** Cascade start/end times down the venue from its opening time. */
function computeTimes(startTime, slots) {
  let cursor = parseTime(startTime) ?? 9 * 60;
  return slots.map(s => {
    const start = cursor;
    cursor += Number(s.durationMin) || 0;
    return { start: fmt(start), end: fmt(cursor) };
  });
}
function parseTime(hhmm) {
  const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function fmt(mins) {
  const h = Math.floor(mins / 60) % 24, m = mins % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

function venueDialog(existing, refresh) {
  const name  = input({ value: existing?.name || "", placeholder: "e.g. Main Stage" });
  const date  = input({ type: "date", value: existing?.date || "" });
  const start = input({ type: "time", value: existing?.startTime || "09:00" });

  modal({
    title: existing ? "Edit venue" : "Add venue",
    body: el("div", {}, [field("Venue name", name), field("Date", date), field("Starts at", start)]),
    actions: [
      { label: "Cancel" },
      { label: "Save", kind: "accent", closes: false, busyLabel: "Saving…", onClick: guard(async close => {
          if (!name.value.trim()) { toast("Name is required.", true); return; }
          const data = { name: name.value.trim(), date: date.value, startTime: start.value };
          if (existing) await patch("venues", existing.id, data); else await add("venues", data);
          toast("Saved."); close(true); refresh();
        })
      }
    ]
  });
}

function slotDialog(venue, existing, events, slots, refresh) {
  const scheduledIds = new Set(slots.filter(s => s.type === "event").map(s => s.eventId));
  const options = events
    .filter(e => !scheduledIds.has(e.id))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
    .map(e => ({ value: e.id, label: `${e.code || ""} ${e.name}`.trim() }));

  const picker = select(options.length ? options : [{ value: "", label: "Every event is already scheduled" }]);
  const dur = input({ type: "number", min: 0, value: 30 });

  modal({
    title: "Add event to " + venue.name,
    body: el("div", {}, [field("Event", picker), field("Duration (minutes)", dur)]),
    actions: [
      { label: "Cancel" },
      { label: "Add", kind: "accent", closes: false, busyLabel: "Adding…", onClick: guard(async close => {
          if (!picker.value) { toast("No event selected.", true); return; }
          await add(`venues/${venue.id}/slots`, {
            type: "event", eventId: picker.value,
            durationMin: Number(dur.value) || 0, order: slots.length + 1
          });
          await patch("events", picker.value, { venueId: venue.id });
          toast("Added."); close(true); refresh();
        })
      }
    ]
  });
}

/**
 * Flag participants or houses booked in two places at once.
 * Reads registrations for scheduled events only — cheap even on a large fest.
 */
async function showConflicts(venueList, events) {
  const windows = [];
  for (const v of venueList) {
    const slots = (await getAll(`venues/${v.id}/slots`)).sort((a, b) => (a.order || 0) - (b.order || 0));
    const times = computeTimes(v.startTime, slots);
    slots.forEach((s, i) => {
      if (s.type !== "event" || !s.eventId) return;
      windows.push({
        venue: v.name, date: v.date || "", eventId: s.eventId,
        start: toMin(times[i].start), end: toMin(times[i].end),
        label: times[i].start + "–" + times[i].end
      });
    });
  }

  const regsByEvent = {};
  for (const w of windows) {
    regsByEvent[w.eventId] ||= await getAll("registrations", where("eventId", "==", w.eventId));
  }
  const eventName = Object.fromEntries(events.map(e => [e.id, e.name]));

  const clashes = [];
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length; j++) {
      const a = windows[i], b = windows[j];
      if (a.venue === b.venue) continue;
      if (a.date !== b.date) continue;
      if (a.end <= b.start || b.end <= a.start) continue;

      const peopleA = new Map();
      for (const r of regsByEvent[a.eventId] || []) {
        (r.participantIds || []).forEach((id, k) => peopleA.set(id, (r.participantNames || [])[k] || id));
      }
      for (const r of regsByEvent[b.eventId] || []) {
        (r.participantIds || []).forEach((id, k) => {
          if (peopleA.has(id)) {
            clashes.push({
              who: (r.participantNames || [])[k] || id,
              a: `${eventName[a.eventId]} (${a.venue} ${a.label})`,
              b: `${eventName[b.eventId]} (${b.venue} ${b.label})`
            });
          }
        });
      }
    }
  }

  modal({
    title: "Schedule clashes",
    body: clashes.length
      ? el("div", {}, [
          notice("warn", `${clashes.length} clash${clashes.length > 1 ? "es" : ""} found.`),
          ...clashes.slice(0, 40).map(c => el("div", { style: "padding:.4rem 0;border-bottom:1px solid var(--line)" }, [
            el("strong", { text: c.who }),
            el("div.hint", { style: "margin:0", text: c.a + "  ⟷  " + c.b })
          ]))
        ])
      : notice("ok", "No participant is booked in two overlapping events."),
    actions: [{ label: "Close" }]
  });

  function toMin(hhmm) { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; }
}
