/** @jsxImportSource preact */
import type { ComponentChildren } from "preact";
import { CloseIcon } from "./icons.tsx";
import { sheetDrag } from "./sheet-drag.ts";

/** Escape presses the button for as long as it is on the page. */
function pressOnEscape(button: HTMLButtonElement | null) {
  if (button === null) return;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.defaultPrevented) button.click();
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}

/**
 * A panel over the bottom of the screen. "Chiudi", Escape, a tap outside and a drag down close it. `label` names it for
 * screen readers; `actions` go in the header, before "Chiudi".
 */
export function Sheet({
  label,
  title,
  class: extra,
  actions,
  onClose,
  children,
}: {
  label: string;
  title: string;
  class?: string;
  actions?: ComponentChildren;
  onClose(): void;
  children: ComponentChildren;
}) {
  return (
    <div class="sheet-backdrop">
      {/* What is outside the panel, to tap. Hidden from the keyboard and screen readers, which have "Chiudi". */}
      <button type="button" class="sheet-outside" tabIndex={-1} aria-hidden="true" ref={pressOnEscape} onClick={onClose} />
      <section class={`sheet bottom-sheet${extra ? ` ${extra}` : ""}`} role="dialog" aria-modal="true" aria-label={label} {...sheetDrag(onClose)}>
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>
        <div class="sheet-header">
          <h3 class="sheet-title">{title}</h3>
          {actions}
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
