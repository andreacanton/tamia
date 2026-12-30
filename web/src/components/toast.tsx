/** @jsxImportSource preact */
import type { ComponentChildren } from "preact";
import { PinIcon } from "./icons.tsx";

export interface ToastProps {
  children: ComponentChildren;
  actionLabel: string;
  onAction(): void;
  /** A second button, before the main one. */
  extra?: { label: string; run(): void };
  /** Adds the place pin: the offers that come from the GPS. */
  pin?: boolean;
  testId?: string;
}

/** The one toast of the app, floating above the bottom bar: a short text and one action, rarely two. */
export function Toast({ children, actionLabel, onAction, extra, pin = false, testId }: ToastProps) {
  return (
    <div class="toast-wrap">
      <div class={extra ? "toast toast--two" : "toast"} role="status" data-testid={testId}>
        {pin ? <PinIcon size={18} class="toast-pin" /> : null}
        <span class="toast-label">{children}</span>
        {extra ? (
          <button type="button" class="toast-action" onClick={extra.run}>
            {extra.label}
          </button>
        ) : null}
        <button type="button" class="toast-action" onClick={onAction}>
          {actionLabel}
        </button>
      </div>
    </div>
  );
}
