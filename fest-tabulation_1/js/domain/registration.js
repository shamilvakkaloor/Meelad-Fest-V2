// Registering and withdrawing an entry.
//
// A registration touches three things at once — the registration document,
// every participant's event counters, and the participant's public lookup
// card. The first two run inside a Firestore transaction so two House
// Managers clicking at the same moment cannot both slip past the same cap.
import { db, docRef, getOne, getAll, put, remove, where, runTransaction, serverTimestamp, deleteField } from "../lib/db.js";
import { checkCaps, applyCounts } from "./limits.js";
import { isGroupClass } from "./constants.js";

/** Effective window for an event: its own override, else the fest default. */
export function registrationWindow(event, settings) {
  const start = event.registrationStart ?? settings?.registrationWindow?.start ?? null;
  const end   = event.registrationEnd   ?? settings?.registrationWindow?.end   ?? null;
  return { start, end };
}

export function windowState(event, settings, now = Date.now()) {
  const { start, end } = registrationWindow(event, settings);
  if (start && now < start) return { open: false, reason: "Registration has not opened yet." };
  if (end && now > end)     return { open: false, reason: "The registration deadline has passed." };
  return { open: true, reason: null };
}

/**
 * Register one entry. `participants` is the full participant records, so a
 * group entry passes several and an individual entry passes one.
 * Throws with a message naming the specific cap when one is hit.
 */
export async function registerEntry({ event, house, participants, settings, limits, registeredBy }) {
  if (!participants.length) throw new Error("Choose at least one participant.");
  const state = windowState(event, settings);
  if (!state.open) throw new Error(state.reason);

  const max = isGroupClass(event.eventClass) ? (event.maxParticipantsPerEntry || 1) : 1;
  if (participants.length > max) {
    throw new Error(`This event allows at most ${max} participant${max > 1 ? "s" : ""} per entry.`);
  }

  // Category events only accept participants from that category.
  if (event.categoryId) {
    const wrong = participants.filter(p => p.categoryId !== event.categoryId);
    if (wrong.length) throw new Error(`${wrong[0].name} is not in this event's category.`);
  }

  const existing = await getAll("registrations",
    where("eventId", "==", event.id), where("houseId", "==", house.id));
  const entryCap = isGroupClass(event.eventClass) ? (event.maxEntriesPerHouse || 1) : 999;
  if (existing.length >= entryCap) {
    throw new Error(`${house.name} has already entered the maximum of ${entryCap} for this event.`);
  }
  const already = existing.find(r => (r.participantIds || []).some(id => participants.some(p => p.id === id)));
  if (already) throw new Error("One of those participants is already entered in this event.");

  const regId = `${event.id}_${house.id}_${existing.length + 1}_${Date.now().toString(36)}`;

  await runTransaction(db, async tx => {
    const snaps = [];
    for (const p of participants) {
      const snap = await tx.get(docRef("participants", p.id));
      if (!snap.exists()) throw new Error(`${p.name} no longer exists.`);
      snaps.push({ id: p.id, data: snap.data() });
    }
    for (const s of snaps) {
      const blocked = checkCaps(s.data.eventCounts, event, limits);
      if (blocked) throw new Error(`${s.data.name}: ${blocked}`);
    }
    for (const s of snaps) {
      tx.update(docRef("participants", s.id), {
        eventCounts: applyCounts(s.data.eventCounts, event, limits, +1)
      });
    }
    tx.set(docRef("registrations", regId), {
      eventId: event.id,
      eventName: event.name,
      eventClass: event.eventClass,
      houseId: house.id,
      houseName: house.name,
      categoryId: event.categoryId || null,
      entryNumber: existing.length + 1,
      participantIds: participants.map(p => p.id),
      participantNames: participants.map(p => p.name),
      chestNumbers: participants.map(p => p.chestNumber ?? ""),
      codeLetter: "",
      status: "registered",
      registeredBy: registeredBy || "",
      timestamp: serverTimestamp()
    });
  });

  // Lookup card — merged so it never clobbers other events.
  for (const p of participants) {
    await put("participantPublic", p.id, {
      name: p.name, chestNumber: p.chestNumber ?? "", houseName: house.name,
      events: { [event.id]: { name: event.name, code: event.code || "", published: false } }
    });
  }
  return regId;
}

/** Withdraw an entry and give the counters back. */
export async function withdrawEntry({ registration, event, limits }) {
  await runTransaction(db, async tx => {
    const snaps = [];
    for (const pid of registration.participantIds || []) {
      const snap = await tx.get(docRef("participants", pid));
      if (snap.exists()) snaps.push({ id: pid, data: snap.data() });
    }
    for (const s of snaps) {
      tx.update(docRef("participants", s.id), {
        eventCounts: applyCounts(s.data.eventCounts, event, limits, -1)
      });
    }
    tx.delete(docRef("registrations", registration.id));
  });

  for (const pid of registration.participantIds || []) {
    await put("participantPublic", pid, { events: { [event.id]: deleteField() } });
  }
}

/** Can this entry still be withdrawn by its House Manager? */
export function canWithdraw(registration, event, settings) {
  if (registration.codeLetter) return { ok: false, reason: "Code letters have been assigned." };
  const state = windowState(event, settings);
  if (!state.open) return { ok: false, reason: state.reason };
  return { ok: true };
}
