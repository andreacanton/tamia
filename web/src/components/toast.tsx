/** @jsxImportSource preact */
import type { ComponentChildren } from "preact";
import { PinIcon } from "./icons.tsx";

export interface ToastProps {
  children: ComponentChildren;
  actionLabel: string;
  onAction(): void;
  /** Adds the place pin: the offers that come from the GPS. */
  pin?: boolean;
  testId?: string;
}

/** The one toast of the app, floating above the bottom add bar: a short text and one action. */
export function Toast({ children, actionLabel, onAction, pin = false, testId }: ToastProps) {
  return (
    <div class="toast-wrap">
      <div class="toast" role="status" data-testid={testId}>
        {pin ? <PinIcon size={18} class="toast-pin" /> : null}
        <span class="toast-label">{children}</span>
        <button type="button" class="toast-action" onClick={onAction}>
          {actionLabel}
        </button>
      </div>
    </div>
  );
}
