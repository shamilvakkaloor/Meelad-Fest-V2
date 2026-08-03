// First-run wizard. Creates the Admin account and the config documents.
//
// Security Rules allow self-service Admin creation only while
// config/festSettings does not exist. Writing it at the end of this flow is
// what closes that door permanently.
import { el, field, input, card, notice, button, toast, guard } from "../lib/ui.js";
import { getOne, put } from "../lib/db.js";
import { bootstrapAdmin, validatePassword, session } from "../lib/session.js";
import { DEFAULTS, EVENT_CLASSES } from "../domain/constants.js";
import { navigate } from "../lib/router.js";

export default async function setupPage(root) {
  const existing = await getOne("config", "festSettings").catch(() => null);
  if (existing) {
    root.appendChild(el("div.wrap.wrap-narrow", {}, card(el("div", {}, [
      notice("info", "This fest is already set up."),
      el("a.btn.btn-primary", { href: "#/login", text: "Go to login" })
    ]), "Setup complete")));
    return;
  }

  const festName = input({ placeholder: "e.g. Sargam 2026", required: true });
  const school   = input({ placeholder: "School or college name" });
  const pw       = input({ type: "password", autocomplete: "new-password" });
  const pw2      = input({ type: "password", autocomplete: "new-password" });
  const status   = el("div");

  const submit = button("Create fest", { class: "btn-accent", onclick: guard(async () => {
    status.innerHTML = "";
    if (!festName.value.trim()) { status.appendChild(notice("danger", "Give the fest a name.")); return; }
    const pwErr = validatePassword(pw.value, pw2.value);
    if (pwErr) { status.appendChild(notice("danger", pwErr)); return; }

    submit.disabled = true;
    submit.textContent = "Creating…";
    try {
      // Signing in happens INSIDE bootstrapAdmin, before the Admin's own
      // role document is written — Security Rules require that order.
      await bootstrapAdmin({ password: pw.value, name: "Admin" });

      // Seed the config documents. Order matters: festSettings goes last
      // because writing it is what locks out further Admin self-creation.
      await put("config", "gradePoints", DEFAULTS.gradePoints);
      await put("config", "participantLimits", DEFAULTS.participantLimits);
      await put("config", "leaderboard", DEFAULTS.leaderboard);
      await put("config", "counters", { chestNumber: 0, eventCode: 0 });
      for (const c of EVENT_CLASSES) {
        await put("pointsConfig", c.id, { rankPoints: { ...DEFAULTS.rankPoints } });
      }
      await put("config", "festSettings", {
        ...DEFAULTS.festSettings,
        festName: festName.value.trim(),
        schoolName: school.value.trim()
      });

      toast("Fest created. You are signed in as Admin.");
      window.__NEEDS_SETUP__ = false;
      window.__FEST_NAME__ = festName.value.trim();
      navigate("/admin/dashboard");
    } catch (err) {
      submit.disabled = false;
      submit.textContent = "Create fest";
      throw err;
    }
  })});

  root.appendChild(el("div.hero", {}, el("div.wrap.wrap-narrow", {}, [
    el("h1", { text: "Set up your fest" }),
    el("div.rule"),
    el("div.sub", { text: "This runs once. It creates the Admin account and the starting configuration." })
  ])));

  root.appendChild(el("div.wrap.wrap-narrow", {}, card(el("div", {}, [
    status,
    field("Fest name", festName),
    field("School / college", school),
    el("hr", { style: "border:none;border-top:1px solid var(--line);margin:1.2rem 0" }),
    el("h3", { text: "Admin password" }),
    el("p.hint", { text: "You log in as Admin with this password alone — there is no username. Write it down; there is no email reset." }),
    field("Password", pw, "At least 6 characters."),
    field("Confirm password", pw2),
    el("div.btn-row", {}, submit)
  ]), "Fest details")));
}
