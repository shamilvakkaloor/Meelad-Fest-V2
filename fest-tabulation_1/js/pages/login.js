import { el, field, input, select, card, notice, button, guard, toast } from "../lib/ui.js";
import { login, loginNames, session } from "../lib/session.js";
import { topbar, homeForRole } from "../app.js";
import { navigate } from "../lib/router.js";

const ROLE_CHIPS = [
  { value: "admin",   label: "Admin"         },
  { value: "coAdmin", label: "Co-Admin"      },
  { value: "judge",   label: "Judge"         },
  { value: "house",   label: "House Manager" }
];

export default async function loginPage(root) {
  root.appendChild(topbar());
  if (session.user) { navigate(homeForRole()); return; }

  let role = "admin";
  const wrap = el("div.wrap.wrap-narrow");
  root.appendChild(wrap);

  const chips = el("div.btn-row", { style: "margin-bottom:1rem" });
  const formBox = el("div");
  const status = el("div");

  ROLE_CHIPS.forEach(r => {
    const b = button(r.label, {
      class: r.value === role ? "btn-primary" : "",
      onclick: () => { role = r.value; paintChips(); renderForm(); }
    });
    b.dataset.role = r.value;
    chips.appendChild(b);
  });
  function paintChips() {
    chips.querySelectorAll("button").forEach(b =>
      b.className = b.dataset.role === role ? "btn-primary" : "");
  }

  wrap.appendChild(card(el("div", {}, [
    el("p.hint", { text: "Pick who you are, then enter your password. There are no usernames." }),
    chips, status, formBox
  ]), "Log in"));

  async function renderForm() {
    status.innerHTML = "";
    formBox.innerHTML = "";
    const pw = input({ type: "password", autocomplete: "current-password" });

    let slugOf = () => "admin";
    if (role !== "admin") {
      const names = await loginNames(role).catch(() => []);
      if (!names.length) {
        formBox.appendChild(notice("warn", "No accounts of this type exist yet. Ask your Admin to create one."));
        return;
      }
      const picker = select(names.map(n => ({ value: n.slug, label: n.name })));
      slugOf = () => picker.value;
      formBox.appendChild(field("Your name", picker));
    }

    formBox.appendChild(field("Password", pw));
    const go = button("Log in", { class: "btn-accent", onclick: guard(async () => {
      status.innerHTML = "";
      go.disabled = true; go.textContent = "Checking…";
      try {
        await login(slugOf(), pw.value);
        toast("Welcome back.");
        navigate(homeForRole());
      } finally { go.disabled = false; go.textContent = "Log in"; }
    })});
    pw.addEventListener("keydown", e => { if (e.key === "Enter") go.click(); });
    formBox.appendChild(el("div.btn-row", {}, go));
    pw.focus();
  }

  renderForm();
}
