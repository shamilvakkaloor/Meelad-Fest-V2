import { route, setNotFound, startRouter, navigate, currentPath } from "./lib/router.js";
import { startSessionWatch, session, is, logout } from "./lib/session.js";
import { el, empty, button, toast } from "./lib/ui.js";
import { getOne } from "./lib/db.js";

import homePage      from "./pages/home.js";
import loginPage     from "./pages/login.js";
import setupPage     from "./pages/setup.js";
import resultsPage   from "./pages/results.js";
import lookupPage    from "./pages/lookup.js";
import schedulePage  from "./pages/schedule.js";
import slideshowPage from "./pages/slideshow.js";
import judgePage     from "./pages/judge.js";
import housePage     from "./pages/house.js";
import adminPage     from "./pages/admin/index.js";

/** Top bar shared by every page. */
export function topbar(extra) {
  const bar = el("header.topbar", {}, [
    el("a.brand", { href: "#/", text: window.__FEST_NAME__ || "Fest Tabulation", style: "color:inherit;text-decoration:none" }),
    el("div.spacer")
  ]);
  if (extra) bar.appendChild(extra);
  if (session.user) {
    bar.appendChild(el("span.who", { text: `${session.name} · ${roleLabel(session.role)}` }));
    bar.appendChild(button("Sign out", {
      class: "btn-sm",
      onclick: async () => { await logout(); navigate("/"); }
    }));
  } else {
    bar.appendChild(el("a.btn.btn-sm.btn-accent", { href: "#/login", text: "Log in" }));
  }
  return bar;
}

function roleLabel(r) {
  return { admin: "Admin", coAdmin: "Co-Admin", judge: "Judge", house: "House Manager" }[r] || "";
}

/** Guard a page behind one or more roles. */
export function requireRole(roles, render) {
  return async (root, params, query) => {
    if (!session.user) { navigate("/login"); return; }
    if (!roles.includes(session.role)) {
      root.appendChild(topbar());
      root.appendChild(el("div.wrap", {}, empty(
        "Not available for your account",
        "This area is for " + roles.map(roleLabel).join(" or ") + "."
      )));
      return;
    }
    return render(root, params, query);
  };
}

/** Send a signed-in user to their own home area. */
export function homeForRole() {
  if (is.staff()) return "/admin/dashboard";
  if (is.judge()) return "/judge";
  if (is.house()) return "/house";
  return "/";
}

async function boot() {
  await startSessionWatch();

  // If the fest has never been configured, everything redirects to first-run
  // setup. That is also the only moment the rules allow an Admin to be made.
  const settings = await getOne("config", "festSettings").catch(() => null);
  window.__FEST_NAME__ = settings?.festName || "Fest Tabulation";
  window.__NEEDS_SETUP__ = !settings;
  if (settings?.festName) document.title = settings.festName;

  route("/",          homePage);
  route("/login",     loginPage);
  route("/setup",     setupPage);
  route("/results",   resultsPage);
  route("/lookup",    lookupPage);
  route("/schedule",  schedulePage);
  route("/slideshow", slideshowPage);
  route("/judge",     requireRole(["judge"], judgePage));
  route("/house",     requireRole(["house"], housePage));
  route("/admin/:section", requireRole(["admin", "coAdmin"], adminPage));
  route("/admin",     requireRole(["admin", "coAdmin"], (r, p, q) => adminPage(r, { section: "dashboard" }, q)));

  setNotFound(root => {
    root.appendChild(topbar());
    root.appendChild(el("div.wrap", {}, [
      empty("Page not found", "That address does not exist."),
      el("div.btn-row", { style: "justify-content:center" }, el("a.btn", { href: "#/", text: "Go to home" }))
    ]));
  });

  if (window.__NEEDS_SETUP__ && currentPath() !== "/setup") navigate("/setup");
  startRouter();
}

boot().catch(err => {
  console.error(err);
  document.getElementById("app").innerHTML =
    `<div class="wrap wrap-narrow"><div class="notice notice-danger">
       <strong>Could not start.</strong><br>${err.message}
       <br><br>The usual cause is config.js still holding placeholder values,
       or Firestore not being enabled yet. See SETUP.md.
     </div></div>`;
});
