import type { DomainEvent } from "@tamia/domain";
import type { Transport } from "./types.ts";

export class TransportError extends Error {
  constructor(
    /** HTTP status, 0 when the server was not reached. */
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const BATCH = 500;

async function call(path: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new TransportError(0, "Server non raggiungibile");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new TransportError(res.status, `Errore ${res.status}`);
  return data;
}

/** Plain HTTP: `POST /api/events` and `GET /api/events?after=`. */
export function createHttpTransport(base = ""): Transport {
  return {
    async push(events) {
      for (let i = 0; i < events.length; i += BATCH) {
        await call(`${base}/api/events`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ events: events.slice(i, i + BATCH) }),
        });
      }
    },
    async pull(after) {
      return (await call(`${base}/api/events?after=${after}`)) as { events: DomainEvent[]; seq: number; more: boolean };
    },
  };
}

/** A server log shared by several in-memory transports, for tests. */
export interface MemoryServer {
  /** The accepted events, in log order, each with its `seq`. */
  readonly events: readonly DomainEvent[];
  /** A client connection; set `offline` to make every call fail. */
  connect(): Transport & { offline: boolean };
}

export function createMemoryServer(pageSize = 100): MemoryServer {
  const events: DomainEvent[] = [];
  const ids = new Set<string>();
  return {
    events,
    connect() {
      const transport = {
        offline: false,
        async push(batch: readonly DomainEvent[]) {
          if (transport.offline) throw new TransportError(0, "Server non raggiungibile");
          for (const e of batch) {
            if (ids.has(e.id)) continue;
            ids.add(e.id);
            events.push({ ...e, seq: events.length + 1 });
          }
        },
        async pull(after: number) {
          if (transport.offline) throw new TransportError(0, "Server non raggiungibile");
          const page = events.slice(after, after + pageSize);
          return { events: page.map((e) => ({ ...e })), seq: after + page.length, more: after + page.length < events.length };
        },
      };
      return transport;
    },
  };
}
