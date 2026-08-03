import { el, empty } from "../../lib/ui.js";
import { topbar } from "../../app.js";
import { is } from "../../lib/session.js";

// Section modules are loaded on demand — the browser fetches only the screen
// actually being opened, which keeps first paint fast on a phone at a venue.
const SECTIONS = [
  { id: "dashboard",     label: "Dashboard",     load: () => import("./dashboard.js") },
  { id: "settings",      label: "Settings",      load: () => import("./settings.js"),      adminOnly: true },
  { id: "accounts",      label: "Accounts",      load: () => import("./accounts.js"),      adminOnly: true },
  { id: "events",        label: "Events",        load: () => import("./events.js") },
  { id: "participants",  label: "Participants",  load: () => import("./participants.js") },
  { id: "registrations", label: "Registrations", load: () => import("./registrations.js") },
  { id: "judging",       label: "Judging",       load: () => import("./judging.js") },
  { id: "publish",       label: "Results",       load: () => import("./publish.js") },
  { id: "venues",        label: "Schedule",      load: () => import("./venues.js") },
  { id: "generator",     label: "Certificates",  load: () => import("./generator.js") },
  { id: "downloads",     label: "Downloads",     load: () => import("./downloads.js") }
];

export default async function adminPage(root, params) {
  const wanted = params.section || "dashboard";
  root.appendChild(topbar());

  const nav = el("nav.sidenav", { "aria-label": "Admin sections" });
  for (const s of SECTIONS) {
    if (s.adminOnly && !is.admin()) continue;
    nav.appendChild(el("a", {
      href: "#/admin/" + s.id,
      text: s.label,
      class: s.id === wanted ? "active" : "",
      "aria-current": s.id === wanted ? "page" : null
    }));
  }
  root.appendChild(nav);

  const body = el("div.wrap");
  root.appendChild(body);

  const section = SECTIONS.find(s => s.id === wanted);
  if (!section || (section.adminOnly && !is.admin())) {
    body.appendChild(empty("Not available", "This section is Admin-only."));
    return;
  }

  body.appendChild(el("div.hint", { text: "Loading " + section.label.toLowerCase() + "…" }));
  const mod = await section.load();
  body.innerHTML = "";
  return mod.default(body);
}
