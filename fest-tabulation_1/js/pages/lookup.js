// Participant lookup. Costs 1–2 reads per search: participants are queried
// by chest number or name, and the result card comes from one pre-built
// participantPublic document.
import { el, card, input, field, empty, badge, debounce, notice } from "../lib/ui.js";
import { getAll, getOne, where, limit, orderBy } from "../lib/db.js";
import { topbar } from "../app.js";
import { queryParams } from "../lib/router.js";

export default async function lookupPage(root) {
  root.appendChild(topbar());
  const wrap = el("div.wrap.wrap-narrow");
  root.appendChild(wrap);

  const box = input({ placeholder: "Chest number or name", autocomplete: "off" });
  const out = el("div");
  wrap.appendChild(card(el("div", {}, [
    field("Search", box, "Type at least two characters."), out
  ]), "Find a participant"));

  const run = debounce(async () => {
    const term = box.value.trim();
    out.innerHTML = "";
    if (term.length < 2) return;
    out.appendChild(el("div.hint", { text: "Searching…" }));

    let matches = [];
    try {
      if (/^\d+$/.test(term)) {
        matches = await getAll("participants", where("chestNumber", "==", Number(term)), limit(5));
        if (!matches.length) matches = await getAll("participants", where("chestNumber", "==", term), limit(5));
      } else {
        const start = term.toLowerCase();
        matches = await getAll("participants",
          orderBy("nameLower"), where("nameLower", ">=", start), where("nameLower", "<=", start + "\uf8ff"), limit(8));
      }
    } catch (err) {
      out.innerHTML = "";
      out.appendChild(notice("danger", "Search failed. " + (err.message || "")));
      return;
    }

    out.innerHTML = "";
    if (!matches.length) { out.appendChild(empty("No match", "Check the spelling or the chest number.")); return; }
    for (const p of matches) out.appendChild(await renderCard(p));
  }, 350);

  box.addEventListener("input", run);

  const q = queryParams();
  if (q.chest) { box.value = q.chest; run(); }
  box.focus();
}

async function renderCard(p) {
  const pub = await getOne("participantPublic", p.id).catch(() => null);
  const events = Object.entries(pub?.events || {}).map(([id, e]) => ({ id, ...e }));

  const head = el("div", { style: "display:flex;gap:.9rem;align-items:center;margin-bottom:.8rem" }, [
    p.photoURL ? el("img", {
      src: p.photoURL, alt: "",
      style: "width:58px;height:58px;border-radius:8px;object-fit:cover;border:1px solid var(--line)",
      onerror: e => e.target.remove()
    }) : null,
    el("div", {}, [
      el("h3", { text: p.name, style: "margin:0" }),
      el("div.hint", { style: "margin:0" }, [
        el("span.mono", { text: "#" + (p.chestNumber ?? "—") }),
        " · ", p.houseName || "", " · ", p.categoryName || ""
      ])
    ])
  ]);

  const list = events.length
    ? el("div", {}, events.map(e => el("div", {
        style: "display:flex;gap:.6rem;align-items:center;padding:.4rem 0;border-top:1px solid var(--line)"
      }, [
        el("div", { style: "flex:1;min-width:0" }, [
          el("div", { text: e.name }),
          e.code ? el("div.hint", { text: e.code, style: "margin:0" }) : null
        ]),
        e.published
          ? el("div.btn-row", {}, [
              e.isAbsent ? badge("Absent", "badge-danger")
                : el("span.rank-medal", { text: e.rank ? "#" + e.rank : "—" }),
              badge(e.grade || "—"),
              el("span.mono", { text: (e.points ?? 0) + " pts" })
            ])
          : badge("Not published", "badge-warn")
      ])))
    : el("div.hint", { text: "Not registered for any event yet." });

  return card(el("div", {}, [head, list]));
}
