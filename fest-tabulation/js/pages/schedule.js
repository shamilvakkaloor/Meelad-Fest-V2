// Public schedule. One snapshot document, gated by the Schedule Visible toggle.
import { el, card, empty, badge, button, notice } from "../lib/ui.js";
import { getOne } from "../lib/db.js";
import { topbar } from "../app.js";
import { printDocument } from "../lib/pdf.js";
import { toCSV, downloadText } from "../lib/csv.js";
import { escapeHTML } from "../lib/pdf.js";

export default async function schedulePage(root) {
  root.appendChild(topbar());
  const wrap = el("div.wrap");
  root.appendChild(wrap);

  const snap = await getOne("publicSchedule", "main").catch(() => null);
  if (!snap || !snap.visible) {
    wrap.appendChild(empty("Schedule not published yet", "It will appear here once the organisers make it visible."));
    return;
  }

  const flat = [];
  for (const v of snap.venues || []) {
    for (const s of v.slots || []) flat.push({ venue: v.name, date: v.date, ...s });
  }

  wrap.appendChild(el("div.btn-row", { style: "margin-bottom:1rem" }, [
    button("Download CSV", { onclick: () => downloadText("schedule.csv", toCSV([
      { label: "Venue", key: "venue" }, { label: "Date", key: "date" },
      { label: "Start", key: "startTime" }, { label: "End", key: "endTime" },
      { label: "Item", key: "title" }, { label: "Code", key: "code" }
    ], flat)) }),
    button("Print / PDF", { onclick: () => printDocument({
      title: (snap.festName || "Fest") + " — Schedule",
      bodyHTML: (snap.venues || []).map(v =>
        `<h2>${escapeHTML(v.name)}${v.date ? " · " + escapeHTML(v.date) : ""}</h2>` +
        `<table><thead><tr><th>Time</th><th>Item</th><th>Code</th></tr></thead><tbody>` +
        (v.slots || []).map(s =>
          `<tr><td class="mono">${escapeHTML(s.startTime)}–${escapeHTML(s.endTime)}</td>` +
          `<td>${escapeHTML(s.title)}</td><td class="mono">${escapeHTML(s.code || "")}</td></tr>`).join("") +
        `</tbody></table>`).join("")
    }) })
  ]));

  if (!snap.venues?.length) { wrap.appendChild(empty("Nothing scheduled")); return; }

  for (const v of snap.venues) {
    wrap.appendChild(card(
      (v.slots || []).length
        ? el("div", {}, v.slots.map(s => el("div.slot-row" + (s.type === "break" ? ".break" : ""), {}, [
            el("span.time", { text: (s.startTime || "") + " – " + (s.endTime || "") }),
            el("div.body", {}, [
              el("strong", { text: s.title }),
              s.code ? el("div.hint", { text: s.code, style: "margin:0" }) : null
            ]),
            s.type === "break" ? badge("Break", "badge-warn") : null
          ])))
        : el("div.hint", { text: "No items yet." }),
      v.name + (v.date ? " · " + v.date : "")));
  }
}
