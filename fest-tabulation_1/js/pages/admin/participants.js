import { el, card, field, input, select, button, table, toast, guard, notice, empty,
         modal, confirmDialog, badge, debounce } from "../../lib/ui.js";
import { getAll, getOne, add, patch, remove, put, nextCounter, raiseCounter, where } from "../../lib/db.js";
import { parseCSVObjects, readFile, toCSV, downloadText } from "../../lib/csv.js";
import { resolvePhotoLink, PHOTO_HELP } from "../../lib/photo.js";

export default async function participants(root) {
  root.appendChild(el("h1", { text: "Participants" }));
  const panel = el("div");
  root.appendChild(panel);

  let filterHouse = "", search = "";
  await paint();

  async function paint() {
    panel.innerHTML = "";
    const [rows, houses, categories] = await Promise.all([
      getAll("participants"), getAll("houses"), getAll("categories")
    ]);
    const houseName = Object.fromEntries(houses.map(h => [h.id, h.name]));
    const catName   = Object.fromEntries(categories.map(c => [c.id, c.name]));

    const houseFilter = select([{ value: "", label: "All houses" },
      ...houses.map(h => ({ value: h.id, label: h.name }))], { value: filterHouse });
    houseFilter.addEventListener("change", () => { filterHouse = houseFilter.value; paint(); });

    const searchBox = input({ placeholder: "Search name or chest number", value: search });
    searchBox.addEventListener("input", debounce(() => { search = searchBox.value; paintTable(); }, 250));

    panel.appendChild(card(el("div", {}, [
      el("div.btn-row", { style: "margin-bottom:.8rem" }, [
        button("Add participant", { class: "btn-accent", onclick: () => participantDialog(null, houses, categories, paint) }),
        button("Import CSV", { onclick: () => importDialog(houses, categories, paint) }),
        button("Download template", { onclick: () => downloadText("participants-template.csv", toCSV([
          { label: "chestNumber", key: "chest" }, { label: "name", key: "name" }, { label: "house", key: "house" },
          { label: "category", key: "category" }, { label: "class", key: "cls" }, { label: "photoUrl", key: "photo" }
        ], [{ chest: "", name: "Ann Mary", house: "Falcons", category: "Junior", cls: "8A", photo: "" },
            { chest: "250", name: "Rahul K", house: "Eagles", category: "Senior", cls: "11B", photo: "" }])) }),
        button("Export CSV", { onclick: () => downloadText("participants.csv", toCSV([
          { label: "Chest", key: "chestNumber" }, { label: "Name", key: "name" },
          { label: "House", value: r => houseName[r.houseId] || "" },
          { label: "Category", value: r => catName[r.categoryId] || "" },
          { label: "Class", key: "className" }
        ], rows)) })
      ]),
      el("div.grid.grid-2", {}, [field("House", houseFilter), field("Search", searchBox)])
    ]), `${rows.length} participants`));

    const tableBox = el("div");
    panel.appendChild(tableBox);
    paintTable();

    function paintTable() {
      const term = search.trim().toLowerCase();
      const list = rows
        .filter(r => !filterHouse || r.houseId === filterHouse)
        .filter(r => !term || String(r.name).toLowerCase().includes(term) || String(r.chestNumber).includes(term))
        .sort((a, b) => (a.chestNumber || 0) - (b.chestNumber || 0));

      tableBox.innerHTML = "";
      if (!list.length) { tableBox.appendChild(empty("No participants match")); return; }
      tableBox.appendChild(card(table([
        { key: "chestNumber", label: "Chest", render: r => el("span.mono", { text: String(r.chestNumber ?? "") }) },
        { key: "name", label: "Name" },
        { key: "houseId", label: "House", render: r => houseName[r.houseId] || "—" },
        { key: "categoryId", label: "Category", render: r => catName[r.categoryId] || "—" },
        { key: "className", label: "Class" },
        { key: "photo", label: "Photo", render: r => r.photoURL
            ? (r.photoLinkUnverified ? badge("Unverified", "badge-warn") : badge("Yes", "badge-ok")) : "—" },
        { key: "act", label: "", render: r => el("div.btn-row", {}, [
            button("Edit", { class: "btn-sm", onclick: () => participantDialog(r, houses, categories, paint) }),
            button("Delete", { class: "btn-sm btn-danger", onclick: guard(async () => {
              if (!await confirmDialog("Delete participant", `Delete ${r.name}? Their registrations are not removed automatically.`, "Delete")) return;
              await remove("participants", r.id); toast("Deleted."); paint();
            })})
          ])}
      ], list)));
    }
  }
}

function participantDialog(existing, houses, categories, refresh) {
  const name  = input({ value: existing?.name || "" });
  const chest = input({ type: "number", value: existing?.chestNumber ?? "", placeholder: "Leave blank to auto-assign" });
  const house = select(houses.map(h => ({ value: h.id, label: h.name })), { value: existing?.houseId || houses[0]?.id });
  const cat   = select([{ value: "", label: "—" }, ...categories.map(c => ({ value: c.id, label: c.name }))], { value: existing?.categoryId || "" });
  const cls   = input({ value: existing?.className || "", placeholder: "e.g. 9B" });
  const photo = input({ value: existing?.photoOriginalLink || existing?.photoURL || "", placeholder: "https://drive.google.com/file/d/…" });
  const warn  = el("div");

  photo.addEventListener("input", () => {
    warn.innerHTML = "";
    const r = resolvePhotoLink(photo.value);
    if (r.warning) warn.appendChild(notice("warn", r.warning));
  });

  modal({
    title: existing ? "Edit participant" : "Add participant",
    body: el("div", {}, [
      field("Name", name),
      field("Chest number", chest, "Blank means the next number in sequence is used."),
      field("House", house),
      field("Category", cat),
      field("Class / grade", cls),
      field("Photo link", photo, PHOTO_HELP),
      warn
    ]),
    actions: [
      { label: "Cancel" },
      { label: "Save", kind: "accent", closes: false, busyLabel: "Saving…", onClick: guard(async close => {
          if (!name.value.trim()) { toast("Name is required.", true); return; }
          if (!house.value) { toast("Create at least one house first.", true); return; }

          let chestNumber = chest.value === "" ? null : Number(chest.value);
          if (chestNumber === null) chestNumber = await nextCounter("chestNumber");
          else await raiseCounter("chestNumber", chestNumber);

          const clash = await getAll("participants", where("chestNumber", "==", chestNumber));
          if (clash.some(c => c.id !== existing?.id)) { toast("Chest number " + chestNumber + " is already used.", true); return; }

          const p = resolvePhotoLink(photo.value);
          const data = {
            name: name.value.trim(),
            nameLower: name.value.trim().toLowerCase(),
            chestNumber,
            houseId: house.value,
            houseName: houses.find(h => h.id === house.value)?.name || "",
            categoryId: cat.value || null,
            categoryName: categories.find(c => c.id === cat.value)?.name || "",
            className: cls.value.trim(),
            photoURL: p.photoURL, photoSource: p.photoSource,
            photoOriginalLink: p.photoOriginalLink, photoLinkUnverified: !!p.photoLinkUnverified,
            eventCounts: existing?.eventCounts || { overall: 0 }
          };
          if (existing) await patch("participants", existing.id, data);
          else await add("participants", data);
          toast("Saved."); close(true); refresh();
        })
      }
    ]
  });
}

function importDialog(houses, categories, refresh) {
  const file = el("input", { type: "file", accept: ".csv,text/csv" });
  const out  = el("div");

  modal({
    title: "Import participants from CSV",
    body: el("div", {}, [
      el("p.hint", { text: "Columns: chestNumber, name, house, category, class, photoUrl. Only name and house are required. Blank chest numbers are auto-assigned in sequence; supplied ones are used as-is." }),
      field("CSV file", file),
      out
    ]),
    actions: [
      { label: "Close" },
      { label: "Import", kind: "accent", closes: false, busyLabel: "Importing…", onClick: guard(async close => {
          if (!file.files?.length) { toast("Choose a file first.", true); return; }
          const { rows } = parseCSVObjects(await readFile(file.files[0]));
          const houseByName = Object.fromEntries(houses.map(h => [h.name.toLowerCase(), h]));
          const catByName   = Object.fromEntries(categories.map(c => [c.name.toLowerCase(), c]));
          const existing    = await getAll("participants");
          const usedChests  = new Set(existing.map(p => Number(p.chestNumber)).filter(n => !isNaN(n)));

          const staged = [], errors = [];
          let autoNeeded = 0, maxSupplied = 0;

          for (const [i, r] of rows.entries()) {
            const rowNo = i + 2;
            if (!r.name) { errors.push(`Row ${rowNo}: missing name.`); continue; }
            const h = houseByName[(r.house || "").toLowerCase()];
            if (!h) { errors.push(`Row ${rowNo}: unknown house "${r.house}".`); continue; }
            const c = catByName[(r.category || "").toLowerCase()] || null;
            if (r.category && !c) errors.push(`Row ${rowNo}: unknown category "${r.category}" — left blank.`);

            let chestNumber = null;
            if (r.chestnumber) {
              chestNumber = Number(r.chestnumber);
              if (isNaN(chestNumber)) { errors.push(`Row ${rowNo}: chest number is not a number.`); continue; }
              if (usedChests.has(chestNumber)) { errors.push(`Row ${rowNo}: chest ${chestNumber} already used — skipped.`); continue; }
              usedChests.add(chestNumber);
              maxSupplied = Math.max(maxSupplied, chestNumber);
            } else autoNeeded++;

            const photo = resolvePhotoLink(r.photourl);
            staged.push({
              chestNumber,
              name: r.name, nameLower: r.name.toLowerCase(),
              houseId: h.id, houseName: h.name,
              categoryId: c?.id || null, categoryName: c?.name || "",
              className: r.class || "",
              photoURL: photo.photoURL, photoSource: photo.photoSource,
              photoOriginalLink: photo.photoOriginalLink, photoLinkUnverified: !!photo.photoLinkUnverified,
              eventCounts: { overall: 0 }
            });
          }

          out.innerHTML = "";
          if (errors.length) out.appendChild(notice("warn", errors.slice(0, 10).join(" ")));
          if (!staged.length) { out.appendChild(notice("danger", "Nothing to import.")); return; }

          if (maxSupplied) await raiseCounter("chestNumber", maxSupplied);
          if (autoNeeded) {
            let next = await nextCounter("chestNumber", autoNeeded);
            for (const p of staged) if (p.chestNumber === null) {
              while (usedChests.has(next)) next++;
              p.chestNumber = next; usedChests.add(next); next++;
            }
          }

          out.appendChild(el("div.hint", { text: `Importing ${staged.length}…` }));
          for (const p of staged) await add("participants", p);
          toast(`Imported ${staged.length} participants.`);
          close(true); refresh();
        })
      }
    ]
  });
}
