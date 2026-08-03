import { el, card, field, input, select, checkbox, button, table, toast, guard,
         notice, empty, modal, confirmDialog, badge, toLocalInput, fromLocalInput } from "../../lib/ui.js";
import { getAll, getOne, add, patch, remove, nextCounter, raiseCounter, batchWrite } from "../../lib/db.js";
import { EVENT_CLASSES, STAGES, classLabel, isGroupClass, isGeneralClass } from "../../domain/constants.js";
import { parseCSVObjects, readFile, toCSV, downloadText } from "../../lib/csv.js";

export default async function events(root) {
  root.appendChild(el("h1", { text: "Events" }));
  const panel = el("div");
  root.appendChild(panel);
  await paint();

  async function paint() {
    panel.innerHTML = "";
    const [rows, categories, settings] = await Promise.all([
      getAll("events"), getAll("categories"), getOne("config", "festSettings")
    ]);
    const catName = Object.fromEntries(categories.map(c => [c.id, c.name]));

    panel.appendChild(card(el("div.btn-row", {}, [
      button("Add event", { class: "btn-accent", onclick: () => eventDialog(null, categories, settings, paint) }),
      button("Import CSV", { onclick: () => importDialog(categories, settings, paint) }),
      button("Download template", { onclick: () => downloadText("events-template.csv", toCSV([
        { label: "code", key: "code" }, { label: "name", key: "name" }, { label: "eventClass", key: "eventClass" },
        { label: "category", key: "category" }, { label: "stage", key: "stage" },
        { label: "maxParticipantsPerEntry", key: "a" }, { label: "maxEntriesPerHouse", key: "b" }
      ], [{ code: "E01", name: "Solo Song", eventClass: "categoryIndividual", category: "Junior", stage: "onStage", a: 1, b: 2 },
          { code: "", name: "Skit", eventClass: "generalGroup", category: "", stage: "onStage", a: 6, b: 1 }])) })
    ]), `${rows.length} events`));

    if (!rows.length) { panel.appendChild(empty("No events yet", "Add them one at a time or import a CSV.")); return; }

    panel.appendChild(card(table([
      { key: "code", label: "Code", render: r => el("span.mono", { text: r.code || "" }) },
      { key: "name", label: "Event" },
      { key: "eventClass", label: "Class", render: r => badge(classLabel(r.eventClass)) },
      { key: "categoryId", label: "Category", render: r => isGeneralClass(r.eventClass) ? "All" : (catName[r.categoryId] || "—") },
      { key: "stage", label: "Stage", render: r => r.stage === "onStage" ? "On stage" : "Off stage" },
      { key: "cap", label: "Entry cap", render: r => isGroupClass(r.eventClass)
          ? `${r.maxParticipantsPerEntry || 1}/entry · ${r.maxEntriesPerHouse || 1}/house` : "1" },
      { key: "blind", label: "Blind", render: r => (r.blindJudging ?? settings?.blindJudgingDefault) ? badge("Blind", "badge-live") : "—" },
      { key: "act", label: "", render: r => el("div.btn-row", {}, [
          button("Edit", { class: "btn-sm", onclick: () => eventDialog(r, categories, settings, paint) }),
          button("Delete", { class: "btn-sm btn-danger", onclick: guard(async () => {
            if (!await confirmDialog("Delete event", `Delete "${r.name}"? Registrations and scores for it are not removed automatically.`, "Delete")) return;
            await remove("events", r.id); toast("Deleted."); paint();
          })})
        ])}
    ], rows.sort((a, b) => String(a.code || "").localeCompare(String(b.code || "")) || a.name.localeCompare(b.name)))));
  }
}

function eventDialog(existing, categories, settings, refresh) {
  const name  = input({ value: existing?.name || "" });
  const code  = input({ value: existing?.code || "", placeholder: "Leave blank to auto-number" });
  const cls   = select(EVENT_CLASSES.map(c => ({ value: c.id, label: c.label })), { value: existing?.eventClass || EVENT_CLASSES[0].id });
  const cat   = select([{ value: "", label: "—" }, ...categories.map(c => ({ value: c.id, label: c.name }))], { value: existing?.categoryId || "" });
  const stage = select(STAGES, { value: existing?.stage || "onStage" });
  const perEntry = input({ type: "number", min: 1, value: existing?.maxParticipantsPerEntry || 1 });
  const perHouse = input({ type: "number", min: 1, value: existing?.maxEntriesPerHouse || 1 });
  const regStart = input({ type: "datetime-local", value: toLocalInput(existing?.registrationStart) });
  const regEnd   = input({ type: "datetime-local", value: toLocalInput(existing?.registrationEnd) });
  let blind = existing?.blindJudging ?? !!settings?.blindJudgingDefault;

  const catField = field("Category", cat, "Ignored for general events.");
  const groupBox = el("div.grid.grid-2", {}, [
    field("Maximum participants per entry", perEntry),
    field("Maximum entries per house", perHouse)
  ]);

  function syncClass() {
    const group = isGroupClass(cls.value);
    groupBox.style.display = group ? "" : "none";
    catField.style.display = isGeneralClass(cls.value) ? "none" : "";
  }
  cls.addEventListener("change", syncClass);

  modal({
    title: existing ? "Edit event" : "Add event",
    body: el("div", {}, [
      field("Event name", name),
      field("Event code", code),
      field("Event class", cls),
      catField,
      field("Stage", stage),
      groupBox,
      el("fieldset", {}, [
        el("legend", { text: "Registration window override" }),
        el("div.hint", { text: "Leave blank to use the fest-wide window." }),
        el("div.grid.grid-2", {}, [field("Opens", regStart), field("Deadline", regEnd)])
      ]),
      checkbox("Blind judging for this event", blind, v => blind = v)
    ]),
    actions: [
      { label: "Cancel" },
      { label: "Save", kind: "accent", closes: false, busyLabel: "Saving…", onClick: guard(async close => {
          if (!name.value.trim()) { toast("Event name is required.", true); return; }
          let finalCode = code.value.trim();
          if (!finalCode) finalCode = "E" + String(await nextCounter("eventCode")).padStart(2, "0");
          const data = {
            name: name.value.trim(),
            code: finalCode,
            eventClass: cls.value,
            categoryId: isGeneralClass(cls.value) ? null : (cat.value || null),
            stage: stage.value,
            maxParticipantsPerEntry: isGroupClass(cls.value) ? Math.max(1, Number(perEntry.value) || 1) : 1,
            maxEntriesPerHouse: isGroupClass(cls.value) ? Math.max(1, Number(perHouse.value) || 1) : 1,
            blindJudging: blind,
            registrationStart: fromLocalInput(regStart.value),
            registrationEnd: fromLocalInput(regEnd.value),
            status: existing?.status || "open"
          };
          if (existing) await patch("events", existing.id, data);
          else await add("events", data);
          toast("Saved."); close(true); refresh();
        })
      }
    ]
  });
  syncClass();
}

function importDialog(categories, settings, refresh) {
  const file = el("input", { type: "file", accept: ".csv,text/csv" });
  const out  = el("div");

  modal({
    title: "Import events from CSV",
    body: el("div", {}, [
      el("p.hint", { text: "Columns: code, name, eventClass, category, stage, maxParticipantsPerEntry, maxEntriesPerHouse. Only name and eventClass are required; a blank code is auto-numbered." }),
      field("CSV file", file),
      out
    ]),
    actions: [
      { label: "Close" },
      { label: "Import", kind: "accent", closes: false, busyLabel: "Importing…", onClick: guard(async close => {
          if (!file.files?.length) { toast("Choose a file first.", true); return; }
          const { rows } = parseCSVObjects(await readFile(file.files[0]));
          const catByName = Object.fromEntries(categories.map(c => [c.name.toLowerCase(), c.id]));
          const validClasses = EVENT_CLASSES.map(c => c.id.toLowerCase());
          const ops = [], errors = [];
          let auto = 0;

          for (const [i, r] of rows.entries()) {
            const rowNo = i + 2;
            if (!r.name) { errors.push(`Row ${rowNo}: missing name.`); continue; }
            const clsRaw = (r.eventclass || "").replace(/\s/g, "").toLowerCase();
            const cls = EVENT_CLASSES.find(c => c.id.toLowerCase() === clsRaw)?.id;
            if (!cls) { errors.push(`Row ${rowNo}: eventClass must be one of ${EVENT_CLASSES.map(c => c.id).join(", ")}.`); continue; }
            const general = isGeneralClass(cls);
            const catId = general ? null : (catByName[(r.category || "").toLowerCase()] || null);
            if (!general && r.category && !catId) errors.push(`Row ${rowNo}: unknown category "${r.category}" — left blank.`);
            ops.push({
              name: r.name,
              code: r.code || null,
              eventClass: cls,
              categoryId: catId,
              stage: (r.stage || "").toLowerCase().includes("off") ? "offStage" : "onStage",
              maxParticipantsPerEntry: isGroupClass(cls) ? Math.max(1, Number(r.maxparticipantsperentry) || 1) : 1,
              maxEntriesPerHouse: isGroupClass(cls) ? Math.max(1, Number(r.maxentriesperhouse) || 1) : 1,
              blindJudging: !!settings?.blindJudgingDefault,
              registrationStart: null, registrationEnd: null, status: "open"
            });
            if (!r.code) auto++;
          }

          out.innerHTML = "";
          if (errors.length) out.appendChild(notice("warn", errors.slice(0, 8).join(" ")));
          if (!ops.length) { out.appendChild(notice("danger", "Nothing to import.")); return; }

          const start = auto ? await nextCounter("eventCode", auto) : 0;
          let n = start;
          for (const o of ops) if (!o.code) o.code = "E" + String(n++).padStart(2, "0");
          for (const o of ops) await add("events", o);

          toast(`Imported ${ops.length} events.`);
          close(true); refresh();
        })
      }
    ]
  });
}
