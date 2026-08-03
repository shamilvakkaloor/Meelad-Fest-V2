// Judge panel. A judge only ever reads judgingEntries documents, which for a
// blind event contain code letters and nothing else — the names are not
// hidden in the UI, they are simply not in the data the judge can read.
import { el, card, field, input, select, button, table, toast, guard, notice,
         empty, badge } from "../lib/ui.js";
import { getAll, getOne, put, remove, where } from "../lib/db.js";
import { topbar } from "../app.js";
import { session } from "../lib/session.js";
import { toCSV, downloadText } from "../lib/csv.js";
import { printDocument, htmlTable } from "../lib/pdf.js";

export default async function judgePage(root) {
  root.appendChild(topbar());
  const wrap = el("div.wrap");
  root.appendChild(wrap);

  const [assignments, settings] = await Promise.all([
    getAll("judgeAssignments", where("judgeUid", "==", session.user.uid)),
    getOne("config", "festSettings")
  ]);
  const scale = Number(settings?.scoreScale) || 100;

  wrap.appendChild(el("h1", { text: "My events" }));

  if (!assignments.length) {
    wrap.appendChild(empty("No events assigned yet", "An organiser will assign your events before judging starts."));
    return;
  }

  const picker = select(assignments
    .sort((a, b) => String(a.eventCode).localeCompare(String(b.eventCode)))
    .map(a => ({ value: a.eventId, label: `${a.eventCode || ""} ${a.eventName}`.trim() })));
  const panel = el("div");
  wrap.appendChild(card(field("Event", picker), "Pick an event"));
  wrap.appendChild(panel);
  picker.addEventListener("change", paint);
  await paint();

  async function paint() {
    const eventId = picker.value;
    panel.innerHTML = "";
    const [entries, myScores, flags] = await Promise.all([
      getOne("judgingEntries", eventId),
      getAll("scores", where("eventId", "==", eventId), where("judgeUid", "==", session.user.uid)),
      getAll("entryFlags", where("eventId", "==", eventId))
    ]);

    if (!entries || !entries.entries?.length) {
      panel.appendChild(notice("warn", "Code letters have not been assigned for this event yet. Check back shortly."));
      return;
    }

    const scoreBy = Object.fromEntries(myScores.map(s => [s.regId, s]));
    const absentBy = Object.fromEntries(flags.map(f => [f.regId, !!f.isAbsent]));
    const done = entries.entries.filter(e => scoreBy[e.regId] || absentBy[e.regId]).length;

    panel.appendChild(card(el("div.btn-row", {}, [
      entries.blind ? badge("Blind judging", "badge-live") : badge("Names visible"),
      badge(`Score out of ${scale}`),
      badge(`${done} of ${entries.entries.length} done`, done === entries.entries.length ? "badge-ok" : "badge-warn"),
      button("Download my sheet", { class: "btn-sm", onclick: () => downloadText(
        "judging-" + (entries.eventCode || eventId) + ".csv",
        toCSV([{ label: "Code", key: "codeLetter" }, { label: "Entry", value: r => r.label || "" },
               { label: "My score", value: r => scoreBy[r.regId]?.score ?? "" }], entries.entries)) }),
      button("Print", { class: "btn-sm", onclick: () => printDocument({
        title: entries.eventName, subtitle: entries.blind ? "Blind judging — code letters only" : "",
        bodyHTML: htmlTable([{ label: "Code", key: "codeLetter" }, { label: "Entry", value: r => r.label || "" },
                             { label: "Score", value: () => "" }], entries.entries) }) })
    ]), entries.eventName));

    panel.appendChild(card(table([
      { key: "codeLetter", label: "Code", render: r => el("span.code-letter", { text: r.codeLetter }) },
      { key: "label", label: "Entry", render: r => entries.blind
          ? el("span.hint", { text: "—" })
          : el("span", {}, [r.label || "", r.houseName ? el("div.hint", { style: "margin:0", text: r.houseName }) : null]) },
      { key: "score", label: "Score", num: true, render: r => scoreCell(r) },
      { key: "absent", label: "", render: r => button(absentBy[r.regId] ? "Undo absent" : "Mark absent", {
          class: "btn-sm " + (absentBy[r.regId] ? "" : "btn-danger"),
          onclick: guard(async () => {
            if (absentBy[r.regId]) await remove("entryFlags", eventId + "_" + r.regId);
            else await put("entryFlags", eventId + "_" + r.regId, {
              eventId, regId: r.regId, isAbsent: true, markedBy: session.name, markedAt: Date.now()
            });
            paint();
          })
        })}
    ], entries.entries)));

    panel.appendChild(notice("info",
      "Scores save as you type them — there is no submit button. Leave a score blank only if the entry is marked absent."));

    function scoreCell(r) {
      const existing = scoreBy[r.regId];
      const box = input({
        type: "number", min: 0, max: scale, step: "0.01", inputmode: "decimal",
        value: existing?.score ?? "", style: "max-width:120px", disabled: absentBy[r.regId]
      });
      box.addEventListener("change", guard(async () => {
        const raw = box.value.trim();
        const id = `${eventId}_${r.regId}_${session.user.uid}`;
        if (raw === "") { await remove("scores", id); toast("Cleared."); paint(); return; }
        const val = Number(raw);
        if (isNaN(val) || val < 0 || val > scale) {
          toast(`Score must be between 0 and ${scale}.`, true);
          box.value = existing?.score ?? "";
          return;
        }
        await put("scores", id, {
          eventId, regId: r.regId, judgeUid: session.user.uid, judgeName: session.name,
          score: val, timestamp: Date.now(), enteredByAdminOverride: false
        });
        toast("Saved " + val + ".");
        paint();
      }));
      return box;
    }
  }
}
