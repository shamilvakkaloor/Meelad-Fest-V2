import { el, card, field, input, button, table, toast, guard, notice, empty,
         modal, confirmDialog, badge } from "../../lib/ui.js";
import { getAll, put, add, patch, remove } from "../../lib/db.js";
import { createAccount, revokeAccount, reissueLogin, slugify, validatePassword, loginNames } from "../../lib/session.js";
import { rebuildPublicSnapshots } from "../../domain/publish.js";

const TABS = [
  { id: "house",   label: "Houses",    collection: "houses"   },
  { id: "judge",   label: "Judges",    collection: "judges"   },
  { id: "coAdmin", label: "Co-Admins", collection: "coAdmins" }
];

export default async function accounts(root) {
  let tab = "house";
  root.appendChild(el("h1", { text: "Accounts" }));
  root.appendChild(notice("info",
    "Each person logs in by picking their name from a dropdown and typing a password. Nobody needs an email address."));

  const tabs = el("div.tabs");
  const panel = el("div");
  TABS.forEach(t => tabs.appendChild(button(t.label, {
    class: t.id === tab ? "active" : "", onclick: () => { tab = t.id; paint(); }
  })));
  root.append(tabs, panel);

  async function paint() {
    tabs.querySelectorAll("button").forEach((b, i) => b.className = TABS[i].id === tab ? "active" : "");
    panel.innerHTML = "";
    await renderTab(panel, TABS.find(t => t.id === tab), paint);
  }
  await paint();
}

async function renderTab(panel, spec, refresh) {
  const [records, directory] = await Promise.all([getAll(spec.collection), loginNames(spec.id)]);
  const dirBySlug = Object.fromEntries(directory.map(d => [d.slug, d]));
  const isHouse = spec.id === "house";

  panel.appendChild(card(el("div.btn-row", {}, [
    button("Add " + spec.label.replace(/s$/, ""), { class: "btn-accent", onclick: () => addDialog(spec, records, refresh) })
  ]), spec.label));

  if (!records.length) { panel.appendChild(empty("No " + spec.label.toLowerCase() + " yet")); return; }

  const columns = [
    { key: "name", label: "Name" },
    { key: "slug", label: "Login name", render: r => el("span.mono", { text: r.slug || slugify(r.name) }) }
  ];
  if (isHouse) {
    columns.push({ key: "code", label: "Code", render: r => el("span.mono", { text: r.code || "" }) });
    columns.push({ key: "adjustmentPoints", label: "Adjustment", num: true, render: r => String(r.adjustmentPoints || 0) });
  }
  columns.push({ key: "status", label: "Access", render: r =>
    dirBySlug[r.slug || slugify(r.name)] ? badge("Active", "badge-ok") : badge("No login", "badge-warn") });
  columns.push({ key: "act", label: "", render: r => el("div.btn-row", {}, [
    button("Edit", { class: "btn-sm", onclick: () => editDialog(spec, r, refresh) }),
    button("Password", { class: "btn-sm", onclick: () => passwordDialog(spec, r, dirBySlug, refresh) }),
    button("Delete", { class: "btn-sm btn-danger", onclick: guard(async () => {
      if (!await confirmDialog("Delete " + r.name,
        "This removes the record and revokes the login. Any data already recorded against it stays.", "Delete")) return;
      const slug = r.slug || slugify(r.name);
      const entry = dirBySlug[slug];
      if (entry) await revokeAccount({ slug, uid: entry.uid });
      await remove(spec.collection, r.id);
      toast("Deleted."); refresh();
    })})
  ])});

  panel.appendChild(card(table(columns, records.sort((a, b) => a.name.localeCompare(b.name)))));
}

function addDialog(spec, existing, refresh) {
  const name = input({ placeholder: spec.id === "house" ? "e.g. Falcons" : "Full name" });
  const code = input({ placeholder: "Short code, e.g. FAL", maxlength: 6 });
  const pw   = input({ type: "password", autocomplete: "new-password" });
  const pw2  = input({ type: "password", autocomplete: "new-password" });

  modal({
    title: "Add " + spec.label.replace(/s$/, ""),
    body: el("div", {}, [
      field("Name", name),
      spec.id === "house" ? field("House code", code, "Shown on posters and exports.") : null,
      field("Password", pw, "At least 6 characters. Share it with them directly."),
      field("Confirm password", pw2)
    ]),
    actions: [
      { label: "Cancel" },
      { label: "Create", kind: "accent", closes: false, busyLabel: "Creating…", onClick: guard(async close => {
          if (!name.value.trim()) { toast("Name is required.", true); return; }
          const err = validatePassword(pw.value, pw2.value);
          if (err) { toast(err, true); return; }

          let slug = slugify(name.value);
          const taken = new Set(existing.map(r => r.slug || slugify(r.name)));
          let n = 2;
          while (taken.has(slug)) slug = slugify(name.value) + "-" + n++;

          const record = { name: name.value.trim(), slug, status: "active" };
          if (spec.id === "house") { record.code = code.value.trim().toUpperCase(); record.adjustmentPoints = 0; }
          const id = await add(spec.collection, record);

          await createAccount({ slug, password: pw.value, role: spec.id, name: record.name, refId: id });
          toast(record.name + " created.");
          close(true);
          refresh();
        })
      }
    ]
  });
}

function passwordDialog(spec, record, dirBySlug, refresh) {
  const slug = record.slug || slugify(record.name);
  const entry = dirBySlug[slug];
  const pw  = input({ type: "password", autocomplete: "new-password" });
  const pw2 = input({ type: "password", autocomplete: "new-password" });

  modal({
    title: "New password — " + record.name,
    body: el("div", {}, [
      entry
        ? el("p.hint", { text: `${record.name} keeps their name and all their data. Only the password changes. Tell them the new one directly — nothing is emailed.` })
        : notice("warn", "This person has no login yet. Setting a password here creates one."),
      field("New password", pw, "At least 6 characters."),
      field("Confirm password", pw2)
    ]),
    actions: [
      { label: "Cancel" },
      { label: "Set password", kind: "accent", closes: false, busyLabel: "Updating…",
        onClick: guard(async close => {
          const err = validatePassword(pw.value, pw2.value);
          if (err) { toast(err, true); return false; }

          const { slug: newSlug } = await reissueLogin({
            oldSlug: entry ? slug : null,
            oldUid: entry?.uid || null,
            role: spec.id,
            name: record.name,
            refId: record.id,
            password: pw.value
          });
          await patch(spec.collection, record.id, { slug: newSlug });

          toast("Password updated for " + record.name + ".");
          close(true);
          refresh();
        })
      }
    ]
  });
}

function editDialog(spec, record, refresh) {
  const name = input({ value: record.name });
  const code = input({ value: record.code || "", maxlength: 6 });
  const adj  = input({ type: "number", value: record.adjustmentPoints || 0 });

  modal({
    title: "Edit " + record.name,
    body: el("div", {}, [
      field("Name", name, "The login dropdown keeps the original entry, so this is a display name change."),
      spec.id === "house" ? field("House code", code) : null,
      spec.id === "house" ? field("Adjustment points", adj, "Added to this house's total. Use negatives to deduct.") : null
    ]),
    actions: [
      { label: "Cancel" },
      { label: "Save", kind: "accent", closes: false, busyLabel: "Saving…", onClick: guard(async close => {
          const data = { name: name.value.trim() };
          if (spec.id === "house") {
            data.code = code.value.trim().toUpperCase();
            data.adjustmentPoints = Number(adj.value) || 0;
          }
          await patch(spec.collection, record.id, data);
          if (spec.id === "house") await rebuildPublicSnapshots();
          toast("Saved.");
          close(true);
          refresh();
        })
      }
    ]
  });
}
