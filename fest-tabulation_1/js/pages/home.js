import { el, card, badge } from "../lib/ui.js";
import { getOne, getAll } from "../lib/db.js";
import { topbar, homeForRole } from "../app.js";
import { session } from "../lib/session.js";

export default async function homePage(root) {
  root.appendChild(topbar());

  const settings = await getOne("config", "festSettings").catch(() => null);
  const board = await getOne("publicLeaderboard", "main").catch(() => null);

  root.appendChild(el("div.hero", {}, el("div.wrap", {}, [
    el("h1", { text: settings?.festName || "Fest Tabulation" }),
    el("div.rule"),
    el("div.sub", { text: settings?.subtitle || settings?.schoolName || "Live results, schedule and participant lookup." })
  ])));

  const wrap = el("div.wrap");
  root.appendChild(wrap);

  const stats = el("div.grid.grid-3", { style: "margin-bottom:1rem" }, [
    stat(board?.eventCount ?? 0, "Events published"),
    stat(board?.houses?.length ?? 0, "Houses"),
    stat(board?.students?.length ?? 0, "Participants on the board")
  ]);
  wrap.appendChild(stats);

  const links = [
    ["#/results", "Results & leaderboards", "Published standings, house totals and per-event tables."],
    ["#/lookup", "Find a participant", "Search by chest number or name to see events and results."],
    ["#/schedule", "Schedule", "Browse the programme by venue and time."]
  ];
  wrap.appendChild(el("div.grid.grid-2", {}, links.map(([href, title, desc]) =>
    el("a.card", { href, style: "text-decoration:none;color:inherit;display:block" }, [
      el("h3", { text: title }),
      el("p.hint", { text: desc, style: "margin:0" })
    ])
  )));

  if (session.user) {
    wrap.appendChild(card(el("div.btn-row", {}, [
      el("a.btn.btn-primary", { href: "#" + homeForRole(), text: "Open my panel" })
    ]), "You are signed in"));
  }

  if (board?.houses?.length) {
    const top = board.houses.slice(0, 3);
    wrap.appendChild(card(el("div", {}, top.map(h =>
      el("div", { style: "display:flex;gap:.75rem;align-items:center;padding:.4rem 0;border-bottom:1px solid var(--line)" }, [
        el("span.rank-medal.rank-" + h.rank, { text: "#" + h.rank }),
        el("strong", { text: h.name }),
        el("div.spacer", { style: "flex:1" }),
        el("span.mono", { text: h.total + " pts" })
      ])
    )), "Leading houses"));
  }

  function stat(n, label) {
    return el("div.stat", {}, [el("div.n", { text: String(n) }), el("div.l", { text: label })]);
  }
}
