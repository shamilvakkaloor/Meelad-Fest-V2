import { el, card, field, input, select, checkbox, button, table, toast, guard,
         notice, empty, badge, modal } from "../../lib/ui.js";
import { getAll, getOne, where } from "../../lib/db.js";
import { printDocument, escapeHTML } from "../../lib/pdf.js";
import { PUBLISH_STATUS, classLabel } from "../../domain/constants.js";

export default async function generator(root) {
  root.appendChild(el("h1", { text: "Certificates & posters" }));

  const [settings, results, participants, houses, events] = await Promise.all([
    getOne("config", "festSettings"), getAll("results"),
    getAll("participants"), getAll("houses"), getAll("events")
  ]);

  const published = results.filter(r => r.publishStatus === PUBLISH_STATUS.PUBLISHED);
  const festName = settings?.festName || "Fest";
  const schoolName = settings?.schoolName || "";

  if (!published.length) {
    root.appendChild(notice("warn",
      "Nothing is published yet. Certificates and winner posters are built from published results only, so publish an event first."));
  }

  root.appendChild(el("div.grid.grid-2", {}, [
    tool("Participation certificates",
      "One combined certificate per participant, listing every event they took part in and how they placed.",
      () => certificateDialog()),
    tool("Winner posters",
      "A poster per event showing the top three, ready to print or project.",
      () => posterDialog()),
    tool("House roster posters",
      "One sheet per house listing every participant and their chest number.",
      () => rosterDialog()),
    tool("Participant ID cards",
      "Printable cards with name, chest number, house and category — 8 per A4 sheet.",
      () => idCardDialog())
  ]));

  function tool(title, desc, onOpen) {
    return el("div.card", { style: "margin:0" }, [
      el("h3", { text: title }),
      el("p.hint", { text: desc }),
      el("div.btn-row", {}, button("Open", { class: "btn-accent", onclick: onOpen }))
    ]);
  }

  /* ── Certificates ───────────────────────────────────────────────── */
  function certificateDialog() {
    const houseSel = select([{ value: "", label: "All houses" },
      ...houses.map(h => ({ value: h.id, label: h.name }))]);
    let winnersOnly = false;

    modal({
      title: "Participation certificates",
      body: el("div", {}, [
        el("p.hint", { text: "One certificate per participant, combining all their events onto a single page." }),
        field("House", houseSel),
        checkbox("Only participants who placed (rank 1–3)", winnersOnly, v => winnersOnly = v)
      ]),
      actions: [
        { label: "Cancel" },
        { label: "Generate", kind: "accent", busyLabel: "Building…", closes: false,
          onClick: guard(async close => {
            const perParticipant = collectByParticipant();
            let list = participants.filter(p => perParticipant[p.id]?.length);
            if (houseSel.value) list = list.filter(p => p.houseId === houseSel.value);
            if (winnersOnly) list = list.filter(p => perParticipant[p.id].some(e => e.rank && e.rank <= 3));
            if (!list.length) { toast("No participants match.", true); return false; }

            printDocument({
              title: festName + " — Certificates",
              subtitle: `${list.length} certificates`,
              bodyHTML: list.map(p => certificateHTML(p, perParticipant[p.id])).join("")
            });
            close(true);
          })
        }
      ]
    });
  }

  function certificateHTML(p, entries) {
    const house = houses.find(h => h.id === p.houseId)?.name || "";
    const rows = entries.map(e => `<tr>
        <td>${escapeHTML(e.eventName)}</td>
        <td>${escapeHTML(classLabel(e.eventClass))}</td>
        <td>${e.isAbsent ? "Absent" : (e.rank ? placeLabel(e.rank) : "Participated")}</td>
        <td>${escapeHTML(e.grade || "")}</td>
      </tr>`).join("");

    return `<div class="cert">
      <div class="cert-school">${escapeHTML(schoolName)}</div>
      <div class="cert-fest">${escapeHTML(festName)}</div>
      <div class="cert-rule"></div>
      <div class="cert-label">Certificate of Participation</div>
      <div class="cert-name">${escapeHTML(p.name)}</div>
      <div class="cert-meta">Chest ${escapeHTML(String(p.chestNumber ?? ""))}
        &nbsp;·&nbsp; ${escapeHTML(house)}
        ${p.categoryName ? "&nbsp;·&nbsp; " + escapeHTML(p.categoryName) : ""}</div>
      <table class="cert-table">
        <thead><tr><th>Event</th><th>Category</th><th>Result</th><th>Grade</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="cert-sign">
        <div><div class="cert-line"></div>Convenor</div>
        <div><div class="cert-line"></div>Principal</div>
      </div>
    </div>`;
  }

  /* ── Winner posters ─────────────────────────────────────────────── */
  function posterDialog() {
    const options = published.map(r => ({ value: r.id, label: r.eventName }));
    if (!options.length) { toast("No published events yet.", true); return; }
    const picker = select([{ value: "__all", label: "Every published event" }, ...options]);

    modal({
      title: "Winner posters",
      body: el("div", {}, [
        el("p.hint", { text: "One page per event with the top three placements." }),
        field("Event", picker)
      ]),
      actions: [
        { label: "Cancel" },
        { label: "Generate", kind: "accent", busyLabel: "Building…", closes: false,
          onClick: guard(async close => {
            const chosen = picker.value === "__all" ? published : published.filter(r => r.id === picker.value);
            printDocument({
              title: festName + " — Winners",
              subtitle: chosen.length + " events",
              bodyHTML: chosen.map(posterHTML).join("")
            });
            close(true);
          })
        }
      ]
    });
  }

  function posterHTML(res) {
    const top = (res.entries || []).filter(e => !e.isAbsent && e.rank && e.rank <= 3);
    const rows = top.map(e => `<div class="poster-row">
        <div class="poster-rank rank-${e.rank}">${placeLabel(e.rank)}</div>
        <div class="poster-who">
          <div class="poster-name">${escapeHTML((e.participantNames || []).join(", "))}</div>
          <div class="poster-house">${escapeHTML(e.houseName || "")}</div>
        </div>
      </div>`).join("");

    return `<div class="poster">
      <div class="cert-school">${escapeHTML(schoolName)}</div>
      <div class="cert-fest">${escapeHTML(festName)}</div>
      <div class="cert-rule"></div>
      <div class="poster-event">${escapeHTML(res.eventName)}</div>
      <div class="poster-class">${escapeHTML(classLabel(res.eventClass))}</div>
      ${rows || '<div class="poster-empty">No placements recorded.</div>'}
    </div>`;
  }

  /* ── House rosters ──────────────────────────────────────────────── */
  function rosterDialog() {
    const houseSel = select([{ value: "", label: "All houses" },
      ...houses.map(h => ({ value: h.id, label: h.name }))]);

    modal({
      title: "House roster posters",
      body: el("div", {}, [field("House", houseSel)]),
      actions: [
        { label: "Cancel" },
        { label: "Generate", kind: "accent", busyLabel: "Building…", closes: false,
          onClick: guard(async close => {
            const chosen = houseSel.value ? houses.filter(h => h.id === houseSel.value) : houses;
            if (!chosen.length) { toast("No houses exist yet.", true); return false; }
            printDocument({
              title: festName + " — House rosters",
              bodyHTML: chosen.map(rosterHTML).join("")
            });
            close(true);
          })
        }
      ]
    });
  }

  function rosterHTML(house) {
    const members = participants
      .filter(p => p.houseId === house.id)
      .sort((a, b) => (a.chestNumber || 0) - (b.chestNumber || 0));
    const rows = members.map(p => `<tr>
        <td class="mono">${escapeHTML(String(p.chestNumber ?? ""))}</td>
        <td>${escapeHTML(p.name)}</td>
        <td>${escapeHTML(p.categoryName || "")}</td>
        <td>${escapeHTML(p.className || "")}</td>
      </tr>`).join("");

    return `<div class="roster">
      <div class="cert-fest">${escapeHTML(house.name)}</div>
      <div class="cert-rule"></div>
      <div class="cert-meta">${members.length} participants · ${escapeHTML(festName)}</div>
      <table class="cert-table">
        <thead><tr><th>Chest</th><th>Name</th><th>Category</th><th>Class</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  /* ── ID cards ───────────────────────────────────────────────────── */
  function idCardDialog() {
    const houseSel = select([{ value: "", label: "All houses" },
      ...houses.map(h => ({ value: h.id, label: h.name }))]);

    modal({
      title: "Participant ID cards",
      body: el("div", {}, [
        el("p.hint", { text: "Eight cards per A4 sheet, cut along the boxes." }),
        field("House", houseSel)
      ]),
      actions: [
        { label: "Cancel" },
        { label: "Generate", kind: "accent", busyLabel: "Building…", closes: false,
          onClick: guard(async close => {
            let list = participants;
            if (houseSel.value) list = list.filter(p => p.houseId === houseSel.value);
            if (!list.length) { toast("No participants match.", true); return false; }
            list = [...list].sort((a, b) => (a.chestNumber || 0) - (b.chestNumber || 0));

            printDocument({
              title: festName + " — ID cards",
              subtitle: list.length + " cards",
              bodyHTML: `<div class="cards">` + list.map(p => {
                const house = houses.find(h => h.id === p.houseId)?.name || "";
                return `<div class="idcard">
                  <div class="idcard-fest">${escapeHTML(festName)}</div>
                  <div class="idcard-chest">${escapeHTML(String(p.chestNumber ?? ""))}</div>
                  <div class="idcard-name">${escapeHTML(p.name)}</div>
                  <div class="idcard-meta">${escapeHTML(house)}${p.categoryName ? " · " + escapeHTML(p.categoryName) : ""}</div>
                </div>`;
              }).join("") + `</div>`
            });
            close(true);
          })
        }
      ]
    });
  }

  /* ── Shared ─────────────────────────────────────────────────────── */
  function collectByParticipant() {
    const map = {};
    for (const res of published) {
      for (const e of res.entries || []) {
        for (const pid of e.participantIds || []) {
          (map[pid] ||= []).push({
            eventName: res.eventName, eventClass: res.eventClass,
            rank: e.rank, grade: e.grade, isAbsent: e.isAbsent
          });
        }
      }
    }
    return map;
  }
}

function placeLabel(rank) {
  return { 1: "First", 2: "Second", 3: "Third" }[rank] || (rank + "th");
}
