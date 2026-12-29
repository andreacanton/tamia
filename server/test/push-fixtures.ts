// The values of the RFC 8291 example (section 5 and appendix A), and a database with push devices.
import type { Database } from "bun:sqlite";
import { lotKey, type DomainEvent } from "@tamia/domain";
import { appendEvents } from "../src/db/events.ts";
import { upsertUser } from "../src/db/users.ts";
import { saveDevice } from "../src/push/devices.ts";

export const RFC = {
  plaintext: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

export const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
export const subscription = (name: string) => ({ endpoint: endpoint(name), p256dh: RFC.uaPublic, auth: RFC.auth });

export function addDevice(db: Database, name: string, firstDay: string | null = null, login = "alice@example.com"): void {
  saveDevice(db, upsertUser(db, login, null).id, subscription(name), firstDay);
}

let n = 0;
/** `lots` are the pieces at home by day, "" for no date. */
export function addItem(db: Database, name: string, fields: Record<string, unknown>, lots: Record<string, number> = {}): void {
  const id = `item-${++n}`;
  const changes = [
    ...Object.entries({ name, state: "reminder", ...fields }).map(([field, value]) => ({ entity: "item", entityId: id, field, value })),
    ...Object.entries(lots).map(([day, value]) => ({ entity: "lot", entityId: lotKey(id, day || null), field: "pieces", value })),
  ];
  const events = changes.map((change, i) => ({
    id: `${id}-${i}`,
    ...change,
    at: 1_700_000_000_000 + n,
    clientId: "phone-1",
  }));
  appendEvents(db, events as DomainEvent[], upsertUser(db, "alice@example.com", null).id);
}
