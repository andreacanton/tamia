import type { DomainEvent } from "@tamia/domain";
import type { StreamListener, Transport } from "./types.ts";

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
/** Delay before opening the stream again after the browser gave up on it (an HTTP error, not a lost network). */
const REOPEN_MS = 30_000;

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

/** Opens `GET /api/stream`; the browser reconnects by itself with `Last-Event-ID` unless the server answered an error. */
function openStream(base: string, after: () => number, listener: StreamListener): () => void {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const open = () => {
    const es = new EventSource(`${base}/api/stream?after=${after()}`);
    source = es;
    es.onopen = () => listener.connected(true);
    es.addEventListener("events", (message) => {
      try {
        const events = JSON.parse((message as MessageEvent<string>).data) as DomainEvent[];
        listener.events(events, Number((message as MessageEvent<string>).lastEventId) || 0);
      } catch {
        // A malformed message is skipped: the next pull recovers whatever it carried.
      }
    });
    es.onerror = () => {
      listener.connected(false);
      if (es.readyState === EventSource.CLOSED && !closed) {
        es.close();
        timer = setTimeout(open, REOPEN_MS);
      }
    };
  };
  open();
  return () => {
    closed = true;
    clearTimeout(timer);
    source?.close();
  };
}

/** Plain HTTP: `POST /api/events` and `GET /api/events?after=`, with `GET /api/stream` for live events. */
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
    subscribe: (after, listener) => openStream(base, after, listener),
  };
}

/** A server log shared by several in-memory transports, for tests. */
export interface MemoryServer {
  /** The accepted events, in log order, each with its `seq`. */
  readonly events: readonly DomainEvent[];
  /** A client connection; set `offline` to make every call fail and silence its stream. */
  connect(): Transport & { offline: boolean };
}

export interface MemoryServerOptions {
  /** Makes a push containing a matching event fail with status 400 and store nothing, like the real server. */
  reject?: (event: DomainEvent) => boolean;
}

export function createMemoryServer(pageSize = 100, options: MemoryServerOptions = {}): MemoryServer {
  const events: DomainEvent[] = [];
  const ids = new Set<string>();
  const streams = new Set<() => void>();
  return {
    events,
    connect() {
      const transport = {
        offline: false,
        async push(batch: readonly DomainEvent[]) {
          if (transport.offline) throw new TransportError(0, "Server non raggiungibile");
          if (options.reject && batch.some(options.reject)) throw new TransportError(400, "Errore 400");
          for (const e of batch) {
            if (ids.has(e.id)) continue;
            ids.add(e.id);
            events.push({ ...e, seq: events.length + 1 });
          }
          for (const wake of [...streams]) wake();
        },
        async pull(after: number) {
          if (transport.offline) throw new TransportError(0, "Server non raggiungibile");
          const page = events.slice(after, after + pageSize);
          return { events: page.map((e) => ({ ...e })), seq: after + page.length, more: after + page.length < events.length };
        },
        subscribe(after: () => number, listener: StreamListener) {
          let sent = after();
          const wake = () => {
            if (transport.offline || sent >= events.length) return;
            const fresh = events.slice(sent).map((e) => ({ ...e }));
            sent = events.length;
            queueMicrotask(() => listener.events(fresh, sent));
          };
          streams.add(wake);
          listener.connected(true);
          wake();
          return () => void streams.delete(wake);
        },
      };
      return transport;
    },
  };
}
