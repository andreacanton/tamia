/** @jsxImportSource preact */
import { useEffect, useState } from "preact/hooks";

/** How long the first tap waits for the second one. */
const CONFIRM_MS = 4000;

/** "Elimina" in the footer of a sheet: the first tap turns it into "Confermi?", the second calls `onDelete`. */
export function DeleteButton({ onDelete }: { onDelete(): void }) {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [confirming]);

  function handleClick() {
    setConfirming(!confirming);
    if (confirming) onDelete();
  }

  return (
    <button type="button" class={`btn-danger-outline btn-flex${confirming ? " is-confirming" : ""}`} onClick={handleClick}>
      {confirming ? "Confermi?" : "Elimina"}
    </button>
  );
}
