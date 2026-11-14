// Same limits as the server's validation (domain/src/model.ts): checked here first so a too-long paste
// is refused with a clear message before anything is dispatched, never leaving a half-created item.
export const MAX_TEXT = 500;
export const MAX_CENTS = 100_000_000;

/** Italian error when `value` is longer than the server accepts, otherwise undefined. */
export function textError(label: string, value: string): string | undefined {
  return value.length > MAX_TEXT ? `${label} è troppo lungo (massimo ${MAX_TEXT} caratteri).` : undefined;
}

/** Italian error when an amount in cents is more than the server accepts, otherwise undefined. */
export function centsError(label: string, cents: number | null | undefined): string | undefined {
  return cents != null && cents > MAX_CENTS ? `${label} è troppo alto (massimo ${MAX_CENTS / 100} €).` : undefined;
}
