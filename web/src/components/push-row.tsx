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
}

export function PushSwitch({ state, busy, failure, onToggle }: PushSwitchProps) {
  const note = failure ?? (state ? NOTES[state] : undefined);
  return (
    <div class="push-row">
      <div class="push-row-text">
        <p class="push-row-title" id="push-title">
          Notifica alle 9:00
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
      {/* Always there, so that a new message is announced. */}
      <p class="push-row-note" id="push-note" aria-live="polite">
        {note}
      </p>
    </div>
  );
}

/** The switch of this device's daily notification, at the bottom of the "Memo" screen. */
export function PushRow({ push = appPush }: { push?: Push }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const read = () => push.state().then(setState, () => setState("unsupported"));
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

  return <PushSwitch state={state} busy={busy} failure={failure} onToggle={toggle} />;
}
