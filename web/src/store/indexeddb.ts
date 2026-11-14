import type { DomainEvent } from "@tamia/domain";
import type { Persistence } from "./types.ts";

// Append-only and safe with several tabs: no operation deletes an event it merely does not know about.
// `events` holds one record per event keyed by its id (a put is idempotent), `pending` holds the ids not
// yet accepted by the server, `meta` holds the highest server position.
const EVENTS = "events";
const PENDING = "pending";
const META = "meta";
const SEQ = "seq";

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });

const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Never deletes: a version bump only creates the stores that are missing, so unsent changes survive. */
function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    let failed = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(EVENTS)) db.createObjectStore(EVENTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(PENDING)) db.createObjectStore(PENDING);
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    request.onblocked = () => {
      failed = true;
      reject(new Error("IndexedDB blocked by another tab"));
    };
    request.onerror = () => {
      failed = true;
      reject(request.error ?? new Error("IndexedDB unavailable"));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (failed) return db.close();
      // Let a newer version of the app in another tab upgrade the database.
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/** Keeps the log, the pending ids and the server position in the browser's IndexedDB. */
export function createIndexedDbPersistence(name = "tamia"): Persistence {
  const db = open(name);
  const run = async (stores: string[], work: (tx: IDBTransaction) => void) => {
    const tx = (await db).transaction(stores, "readwrite");
    work(tx);
    await finished(tx);
  };

  return {
    async load() {
      const tx = (await db).transaction([EVENTS, PENDING, META], "readonly");
      const [events, pending, seq] = await Promise.all([
        result(tx.objectStore(EVENTS).getAll() as IDBRequest<DomainEvent[]>),
        result(tx.objectStore(PENDING).getAllKeys() as IDBRequest<string[]>),
        result(tx.objectStore(META).get(SEQ) as IDBRequest<number | undefined>),
      ]);
      events.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
      return { events, pending, seq: seq ?? 0 };
    },

    append(events, options) {
      return run([EVENTS, PENDING], (tx) => {
        for (const e of events) {
          tx.objectStore(EVENTS).put(e);
          if (options.pending) tx.objectStore(PENDING).put(true, e.id);
        }
      });
    },

    acknowledge(ids) {
      return run([PENDING], (tx) => {
        for (const id of ids) tx.objectStore(PENDING).delete(id);
      });
    },

    discard(ids) {
      return run([EVENTS, PENDING], (tx) => {
        for (const id of ids) {
          tx.objectStore(EVENTS).delete(id);
          tx.objectStore(PENDING).delete(id);
        }
      });
    },

    setSeq(seq) {
      return run([META], (tx) => {
        const meta = tx.objectStore(META);
        const get = meta.get(SEQ);
        get.onsuccess = () => {
          const current = typeof get.result === "number" ? get.result : 0;
          if (seq > current) meta.put(seq, SEQ);
        };
      });
    },
  };
}
