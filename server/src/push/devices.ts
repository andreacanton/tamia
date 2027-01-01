// The two push tables: device data, outside the event log.

import type { Database } from "bun:sqlite";
import { generateVapidKeys, type VapidKeys } from "./crypto.ts";
import type { Subscription } from "./subscription.ts";

export const MAX_DEVICES_PER_USER = 20;

export interface Device extends Subscription {
  id: number;
  /** Minutes after local midnight. */
  notifyAt: number;
}

/** The server's key pair, made the first time it is needed. */
export async function vapidKeys(db: Database): Promise<VapidKeys> {
  const read = () =>
    db.query<VapidKeys, []>("SELECT public_key AS publicKey, private_key AS privateKey FROM push_key WHERE id = 1").get();
  const stored = read();
  if (stored) return stored;
  const made = await generateVapidKeys();
  // Another request may have made one meanwhile: the first stays.
  db.query("INSERT OR IGNORE INTO push_key (id, public_key, private_key) VALUES (1, $publicKey, $privateKey)").run({ ...made });
  return read()!;
}

/**
 * Stores a subscription of `userId`, keyed by endpoint. A known device keeps the day it was last dealt
 * with; a new one gets `firstDay`. Beyond the cap the user's oldest devices are dropped.
 */
export function saveDevice(db: Database, userId: number, device: Subscription, firstDay: string | null): void {
  db.transaction(() => {
    db.query(
      `INSERT INTO push_device (endpoint, p256dh, auth, user_id, last_notified_on)
       VALUES ($endpoint, $p256dh, $auth, $userId, $firstDay)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = $p256dh, auth = $auth, user_id = $userId`,
    ).run({ ...device, userId, firstDay });
    db.query(
      `DELETE FROM push_device WHERE user_id = $userId AND id NOT IN
         (SELECT id FROM push_device WHERE user_id = $userId ORDER BY created_at DESC, id DESC LIMIT $max)`,
    ).run({ userId, max: MAX_DEVICES_PER_USER });
  })();
}

export function removeOwnDevice(db: Database, userId: number, endpoint: string): void {
  db.query("DELETE FROM push_device WHERE endpoint = $endpoint AND user_id = $userId").run({ endpoint, userId });
}

export function deleteDevice(db: Database, id: number): void {
  db.query("DELETE FROM push_device WHERE id = $id").run({ id });
}

/** The time of an own device, in minutes after midnight; null when it is not stored. */
export function ownNotifyAt(db: Database, userId: number, endpoint: string): number | null {
  return (
    db
      .query<{ notifyAt: number }, { endpoint: string; userId: number }>(
        "SELECT notify_at AS notifyAt FROM push_device WHERE endpoint = $endpoint AND user_id = $userId",
      )
      .get({ endpoint, userId })?.notifyAt ?? null
  );
}

/**
 * Sets the time of an own device; false when there is no such device. A time already past today starts
 * tomorrow, like a device subscribing then: a notification is never sent twice in a day.
 */
export function setOwnNotifyAt(db: Database, userId: number, endpoint: string, notifyAt: number, now: { day: string; minutes: number }): boolean {
  return db.transaction(() => {
    const changed = db
      .query("UPDATE push_device SET notify_at = $notifyAt WHERE endpoint = $endpoint AND user_id = $userId")
      .run({ notifyAt, endpoint, userId }).changes;
    if (changed === 1 && now.minutes >= notifyAt) {
      db.query(
        "UPDATE push_device SET last_notified_on = $day WHERE endpoint = $endpoint AND (last_notified_on IS NULL OR last_notified_on < $day)",
      ).run({ day: now.day, endpoint });
    }
    return changed === 1;
  })();
}

/** The devices not yet dealt with on `day`. */
export function pendingDevices(db: Database, day: string): Device[] {
  return db
    .query<Device, { day: string }>(
      "SELECT id, endpoint, p256dh, auth, notify_at AS notifyAt FROM push_device WHERE last_notified_on IS NULL OR last_notified_on < $day ORDER BY id",
    )
    .all({ day });
}

/** Marks the device as dealt with on `day`; false when it already was, or is gone. */
export function claimDay(db: Database, id: number, day: string): boolean {
  return (
    db
      .query("UPDATE push_device SET last_notified_on = $day WHERE id = $id AND (last_notified_on IS NULL OR last_notified_on < $day)")
      .run({ id, day }).changes === 1
  );
}
