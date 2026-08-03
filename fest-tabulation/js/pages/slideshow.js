// Auto-rotating display board for a projector. Reads the same snapshots as
// /results, refreshed every two minutes rather than held on a live listener.
import { el } from "../lib/ui.js";
import { getOne, getAll } from "../lib/db.js";

export default async function slideshowPage(root) {
  const stage = el("div.slideshow");
  root.appendChild(stage);

  let slides = [], index = 0;

  async function load() {
    const [board, events] = await Promise.all([
      getOne("publicLeaderboard", "main").catch(() => null),
      getAll("publicResults").catch(() => [])
    ]);
    slides = [];
    if (board?.houses?.length) {
      slides.push({ title: "House Rankings", items: board.houses.slice(0, 10).map(h => `#${h.rank}  ${h.name} — ${h.total} pts`) });
    }
    if (board?.students?.length) {
      slides.push({ title: "Student Talent", items: board.students.slice(0, 10).map(s => `#${s.rank}  ${s.name} (${s.houseName}) — ${s.total} pts`) });
    }
    for (const ev of events.slice(-12)) {
      const top = (ev.entries || []).filter(e => !e.isAbsent && e.rank <= 3);
      if (top.length) slides.push({ title: ev.eventName, items: top.map(e => `#${e.rank}  ${(e.names || []).join(", ")} — ${e.houseName}`) });
    }
    if (!slides.length) slides = [{ title: "No results published yet", items: [] }];
  }

  function paint() {
    const s = slides[index % slides.length];
    stage.innerHTML = "";
    stage.append(
      el("h1", { text: s.title }),
      el("div", { style: "height:4px;width:80px;background:var(--marigold);margin:1rem 0 2rem" }),
      ...s.items.map(t => el("div.item", { text: t }))
    );
    index++;
  }

  await load();
  paint();
  const tick = setInterval(paint, 8000);
  const refresh = setInterval(() => load().catch(() => {}), 120000);
  return () => { clearInterval(tick); clearInterval(refresh); };
}
