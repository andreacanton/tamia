/** @jsxImportSource preact */
import { useEffect, useState } from "preact/hooks";
import { push as appPush, type Push, type PushState } from "../push.ts";

const NOTES: Partial<Record<PushState, string>> = {
  denied: "Le notifiche sono bloccate: riattivale per Tamia nelle impostazioni del telefono o del browser.",
  unsupported: "Questo browser non supporta le notifiche.",
  "ios-install": "Aggiungi Tamia alla schermata Home per ricevere le notifiche",
};

export interface PushSwitchProps {
  /** null while it is being read. */
  state: PushState | null;
  busy: boolean;
  /** What went wrong with the last tap. */
  failure: string | null;
  onToggle(): void;
  /** "HH:MM" of the notification; the time field shows only when it is on and this is known. */
  time?: string | null;
  onTime?(time: string): void;
}

export function PushSwitch({ state, busy, failure, onToggle, time = null, onTime }: PushSwitchProps) {
  const note = failure ?? (state ? NOTES[state] : undefined);
  return (
    <div class="push-row">
      <div class="push-row-text">
        <p class="push-row-title" id="push-title">
          Notifica giornaliera
        </p>
        <p class="push-row-sub" id="push-sub">
          Una al giorno, solo se c'è qualcosa da fare o da consumare
        </p>
      </div>
      <button
        type="button"
        role="switch"
        class="push-switch"
        aria-checked={state === "on"}
        aria-busy={busy || state === null}
        aria-labelledby="push-title"
        aria-describedby="push-sub push-note"
        disabled={busy || (state !== "on" && state !== "off")}
        onClick={onToggle}
      >
        <span class="push-switch-knob" />
      </button>
      {state === "on" && time !== null && onTime ? (
        <label class="push-time">
          <span>A che ora</span>
          <input
            type="time"
            required
            value={time}
            disabled={busy}
            onChange={(e) => {
              const value = (e.currentTarget as HTMLInputElement).value;
              // An empty field, half typed, changes nothing.
              if (value) onTime(value);
            }}
          />
        </label>
      ) : null}
      {/* Always there, so that a new message is announced. */}
      <p class="push-row-note" id="push-note" aria-live="polite">
        {note}
      </p>
    </div>
  );
}

/** The switch of this device's daily notification, at the bottom of the "Promemoria" screen. */
export function PushRow({ push = appPush }: { push?: Push }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);

  const read = () => push.state().then(setState, () => setState("unsupported"));
  // The time is the server's: read whenever the notification is on.
  useEffect(() => {
    if (state !== "on") return setTime(null);
    let current = true;
    void push.time().then((t) => current && setTime(t));
    return () => {
      current = false;
    };
  }, [push, state]);
  useEffect(() => {
    void read();
    // The permission may have been changed in the settings meanwhile.
    const onVisible = () => {
      if (document.visibilityState === "visible") void read();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [push]);

  const toggle = () => {
    const on = state === "on";
    // First, so that the permission is asked within the tap.
    const change = on ? push.disable() : push.enable();
    setBusy(true);
    setFailure(null);
    void change
      .then(setState, async () => {
        setFailure(
          on ? "Non sono riuscito a disattivarla: riprova." : "Non sono riuscito ad attivarla: controlla la connessione e riprova.",
        );
        await read();
      })
      .finally(() => setBusy(false));
  };

  const changeTime = (next: string) => {
    const before = time;
    setTime(next);
    setFailure(null);
    push.setTime(next).catch(() => {
      setTime(before);
      setFailure("Non sono riuscito a cambiare l'ora: riprova.");
    });
  };

  return <PushSwitch state={state} busy={busy} failure={failure} onToggle={toggle} time={time} onTime={changeTime} />;
}
