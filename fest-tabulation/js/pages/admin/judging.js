import { el, card, field, input, select, button, table, toast, guard, notice, empty,
         badge, confirmDialog } from "../../lib/ui.js";
import { getAll, getOne, put, remove, where } from "../../lib/db.js";
import { finalizeEvent } from "../../domain/publish.js";
import { averageOf, gradeFor } from "../../domain/scoring.js";
import { PUBLISH_STATUS, DEFAULTS, classLabel } from "../../domain/constants.js";
import { session } from "../../lib/session.js";

export default async function judging(root) {
  root.appendChild(el("h1", { text: "Judging" }));

  const [events, settings] = await Promise.all([getAll("events"), getOne("config", "festSettings")]);
  if (!events.length) { root.appendChild(empty("No events yet")); return; }
  const scale = Number(settings?.scoreScale) || 100;
  const thresholds = settings?.gradeThresholds || DEFAULTS.festSettings.gradeThresholds;

  const picker = select(events
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
    .map(e => ({ value: e.id, label: `${e.code || ""} ${e.name}`.trim() })));
  const panel = el("div");
  root.appendChild(card(field("Event", picker), "Pick an event"));
  root.appendChild(panel);
  picker.addEventListener("change", paint);
  await paint();

  async function paint() {
    const event = events.find(e => e.id === picker.value);
    panel.innerHTML = "";
    if (!event) return;

    const [regs, judgeAssignments, scores, flags, result] = await Promise.all([
      getAll("registrations", where("eventId", "==", event.id)),
      getAll("judgeAssignments", where("eventId", "==", event.id)),
      getAll("scores", where("eventId", "==", event.id)),
      getAll("entryFlags", where("eventId", "==", event.id)),
      getOne("results", event.id)
    ]);

    // With no judge assigned, Admin fills a single column directly. Same
    // mechanism as filling in for an absent judge — no special-case logic.
    const columns = judgeAssignments.length
      ? judgeAssignments.map(j => ({ uid: j.judgeUid, name: j.judgeName }))
      : [{ uid: "admin", name: "Admin score" }];

    const lettered = regs.filter(r => r.codeLetter);
    if (!lettered.length) {
      panel.appendChild(notice("warn", "Assign code letters on the Registrations screen before scoring."));
      return;
    }

    const scoreBy = {};
    for (const s of scores) scoreBy[s.regId + "|" + s.judgeUid] = s;
    const absentBy = Object.fromEntries(flags.map(f => [f.regId, !!f.isAbsent]));

    const statusBadge = !result ? badge("Not finalized", "badge-warn")
      : result.publishStatus === PUBLISH_STATUS.PUBLISHED ? badge("Published", "badge-ok")
      : badge("Finalized", "badge-live");

    panel.appendChild(card(el("div", {}, [
      el("div.btn-row", {}, [badge(classLabel(event.eventClass)), statusBadge,
        badge(`Score out of ${scale}`), badge(`${lettered.length} entries`)]),
      el("p.hint", { style: "margin-top:.7rem" , text:
        "Admin can fill a missing judge's score or correct one already submitted. A blank score is never read as zero — mark the entry Absent instead." })
    ]), event.name));

    const rows = lettered.sort((a, b) => a.codeLetter.localeCompare(b.codeLetter));

    const cols = [
      { key: "codeLetter", label: "Code", render: r => el("span.code-letter", { text: r.codeLetter }) },
      { key: "who", label: "Entry", render: r => event.blindJudging
          ? el("span.hint", { text: "hidden while blind" })
          : (r.participantNames || []).join(", ") + " · " + r.houseName }
    ];

    for (const c of columns) {
      cols.push({ key: c.uid, label: c.name, num: true, render: r => scoreInput(r, c) });
    }

    cols.push({ key: "avg", label: "Average", num: true, render: r => {
      const vals = columns.map(c => scoreBy[r.id + "|" + c.uid]?.score).filter(v => typeof v === "number");
      const avg = averageOf(vals);
      if (absentBy[r.id]) return badge("Absent", "badge-danger");
      if (avg === null) return el("span.hint", { text: "—" });
      const pct = (avg / scale) * 100;
      return el("span", {}, [
        el("span.mono", { text: avg.toFixed(2) }), " ",
        badge(gradeFor(pct, thresholds))
      ]);
    }});

    cols.push({ key: "absent", label: "", render: r => button(absentBy[r.id] ? "Undo absent" : "Mark absent", {
      class: "btn-sm " + (absentBy[r.id] ? "" : "btn-danger"),
      onclick: guard(async () => {
        if (absentBy[r.id]) await remove("entryFlags", event.id + "_" + r.id);
        else await put("entryFlags", event.id + "_" + r.id, {
          eventId: event.id, regId: r.id, isAbsent: true, markedBy: session.name, markedAt: Date.now()
        });
        toast(absentBy[r.id] ? "Absence removed." : "Marked absent.");
        paint();
      })
    })});

    panel.appendChild(card(table(cols, rows)));

    panel.appendChild(el("div.btn-row", {}, [
      button("Finalize event", { class: "btn-accent", onclick: guard(async () => {
        await finalizeEvent(event.id);
        toast("Finalized. Publish it from the Results screen.");
        paint();
      })}),
      result ? button("View computed table", { onclick: () => showComputed(panel, result) }) : null
    ]));

    function scoreInput(reg, col) {
      const existing = scoreBy[reg.id + "|" + col.uid];
      const box = input({
        type: "number", min: 0, max: scale, step: "0.01",
        value: existing?.score ?? "",
        style: "max-width:110px",
        disabled: absentBy[reg.id]
      });
      box.addEventListener("change", guard(async () => {
        const raw = box.value.trim();
        const id = `${event.id}_${reg.id}_${col.uid}`;
        if (raw === "") { await remove("scores", id); toast("Score cleared."); paint(); return; }
        const val = Number(raw);
        if (isNaN(val) || val < 0 || val > scale) { toast(`Score must be between 0 and ${scale}.`, true); box.value = existing?.score ?? ""; return; }
        await put("scores", id, {
          eventId: event.id, regId: reg.id, judgeUid: col.uid, judgeName: col.name,
          score: val, timestamp: Date.now(),
          enteredByAdminOverride: true,
          ...(existing && existing.score !== val ? { correctedFromScore: existing.score } : {})
        });
        toast(existing ? "Score corrected." : "Score saved.");
        paint();
      }));
      return box;
    }
  }
}

function showComputed(panel, result) {
  const box = card(table([
    { key: "rank", label: "Rank", render: r => r.isAbsent ? badge("Absent", "badge-danger") : el("span.rank-medal", { text: "#" + r.rank }) },
    { key: "codeLetter", label: "Code", render: r => el("span.mono", { text: r.codeLetter }) },
    { key: "names", label: "Entry", render: r => (r.participantNames || []).join(", ") },
    { key: "houseName", label: "House" },
    { key: "percent", label: "%", num: true, render: r => r.percent === null ? "—" : r.percent.toFixed(1) },
    { key: "grade", label: "Grade", render: r => badge(r.grade) },
    { key: "rankPoints", label: "Rank pts", num: true },
    { key: "gradePoints", label: "Grade pts", num: true },
    { key: "totalPoints", label: "Total", num: true }
  ], result.entries || []), "Computed result");
  panel.appendChild(box);
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
